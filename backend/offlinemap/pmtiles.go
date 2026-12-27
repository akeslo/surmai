// Package offlinemap cuts the area of a trip out of a map archive on another
// server, for devices to keep and use without a connection.
//
// The archives are in the PMTiles format, version 3, which is in the public
// domain: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md. One
// file holds every tile, with directories that say where in it each one is, so
// that a few range requests get at any part of it.
package offlinemap

import (
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"errors"
	"io"
	"math"
	"sort"
)

const (
	headerSize = 127
	// the header and the root directory together have to fit in this
	firstPart = 16384

	compressionNone = 1
	compressionGzip = 2

	maxDirectory = 64 << 20
)

var errFormat = errors.New("this is not a PMTiles archive that can be read")

type header struct {
	rootOffset, rootLength         uint64
	metadataOffset, metadataLength uint64
	leafOffset, leafLength         uint64
	dataOffset, dataLength         uint64
	addressed, entries, contents   uint64
	clustered                      bool
	internalCompression            uint8
	tileCompression, tileType      uint8
	minZoom, maxZoom               uint8
	west, south, east, north       float64
}

func parseHeader(data []byte) (header, error) {
	if len(data) < headerSize || string(data[:7]) != "PMTiles" || data[7] != 3 {
		return header{}, errFormat
	}
	long := func(at int) uint64 { return binary.LittleEndian.Uint64(data[at:]) }
	degrees := func(at int) float64 { return float64(int32(binary.LittleEndian.Uint32(data[at:]))) / 1e7 }
	h := header{
		rootOffset: long(8), rootLength: long(16), metadataOffset: long(24), metadataLength: long(32),
		leafOffset: long(40), leafLength: long(48), dataOffset: long(56), dataLength: long(64),
		addressed: long(72), entries: long(80), contents: long(88), clustered: data[96] == 1,
		internalCompression: data[97], tileCompression: data[98], tileType: data[99], minZoom: data[100], maxZoom: data[101],
		west: degrees(102), south: degrees(106), east: degrees(110), north: degrees(114),
	}
	if h.internalCompression != compressionNone && h.internalCompression != compressionGzip {
		return header{}, errFormat
	}
	return h, nil
}

func (h header) bytes() []byte {
	data := make([]byte, headerSize)
	copy(data, "PMTiles")
	data[7] = 3
	for i, value := range []uint64{
		h.rootOffset, h.rootLength, h.metadataOffset, h.metadataLength, h.leafOffset, h.leafLength,
		h.dataOffset, h.dataLength, h.addressed, h.entries, h.contents,
	} {
		binary.LittleEndian.PutUint64(data[8+8*i:], value)
	}
	if h.clustered {
		data[96] = 1
	}
	data[97], data[98], data[99], data[100], data[101] = h.internalCompression, h.tileCompression, h.tileType, h.minZoom, h.maxZoom
	degrees := func(at int, value float64) {
		binary.LittleEndian.PutUint32(data[at:], uint32(int32(math.Round(value*1e7))))
	}
	degrees(102, h.west)
	degrees(106, h.south)
	degrees(110, h.east)
	degrees(114, h.north)
	data[118] = min(h.maxZoom, 10)
	degrees(119, (h.west+h.east)/2)
	degrees(123, (h.south+h.north)/2)
	return data
}

// entry says where a tile is, and the ones after it that look the same. With
// run 0 it is where the directory for the tiles from id on is.
type entry struct {
	id, offset uint64
	length     uint32
	run        uint32
}

func unpack(data []byte, compression uint8) ([]byte, error) {
	if compression == compressionNone {
		return data, nil
	}
	reader, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		return nil, errFormat
	}
	unpacked, err := io.ReadAll(io.LimitReader(reader, maxDirectory))
	if err != nil {
		return nil, errFormat
	}
	return unpacked, nil
}

func parseDirectory(data []byte) ([]entry, error) {
	reader := bytes.NewReader(data)
	count, err := binary.ReadUvarint(reader)
	// an entry takes at least four bytes
	if err != nil || count > uint64(len(data)/4)+1 {
		return nil, errFormat
	}
	entries := make([]entry, count)
	failed := false
	next := func() uint64 {
		value, err := binary.ReadUvarint(reader)
		failed = failed || err != nil
		return value
	}
	last := uint64(0)
	for i := range entries {
		last += next()
		entries[i].id = last
	}
	for i := range entries {
		entries[i].run = uint32(next())
	}
	for i := range entries {
		entries[i].length = uint32(next())
	}
	for i := range entries {
		value := next()
		switch {
		case value > 0:
			entries[i].offset = value - 1
		case i > 0:
			entries[i].offset = entries[i-1].offset + uint64(entries[i-1].length)
		default:
			failed = true
		}
	}
	if failed {
		return nil, errFormat
	}
	return entries, nil
}

func packDirectory(entries []entry) []byte {
	raw := binary.AppendUvarint(nil, uint64(len(entries)))
	last := uint64(0)
	for _, e := range entries {
		raw = binary.AppendUvarint(raw, e.id-last)
		last = e.id
	}
	for _, e := range entries {
		raw = binary.AppendUvarint(raw, uint64(e.run))
	}
	for _, e := range entries {
		raw = binary.AppendUvarint(raw, uint64(e.length))
	}
	for i, e := range entries {
		if i > 0 && e.offset == entries[i-1].offset+uint64(entries[i-1].length) {
			raw = binary.AppendUvarint(raw, 0)
		} else {
			raw = binary.AppendUvarint(raw, e.offset+1)
		}
	}
	return pack(raw)
}

func pack(raw []byte) []byte {
	var packed bytes.Buffer
	writer := gzip.NewWriter(&packed)
	_, _ = writer.Write(raw)
	_ = writer.Close()
	return packed.Bytes()
}

// packDirectories gives the root directory and, when it would not fit in the
// first part of the file, the leaves it points to.
func packDirectories(entries []entry) (root, leaves []byte) {
	if root = packDirectory(entries); len(root) <= firstPart-headerSize {
		return root, nil
	}
	for size := 2048; ; size *= 2 {
		leaves = nil
		pointers := []entry{}
		for from := 0; from < len(entries); from += size {
			leaf := packDirectory(entries[from:min(from+size, len(entries))])
			pointers = append(pointers, entry{id: entries[from].id, offset: uint64(len(leaves)), length: uint32(len(leaf))})
			leaves = append(leaves, leaf...)
		}
		if root = packDirectory(pointers); len(root) <= firstPart-headerSize {
			return root, leaves
		}
	}
}

// find returns the entry a tile falls under, if there is one.
func find(entries []entry, id uint64) (entry, bool) {
	i := sort.Search(len(entries), func(i int) bool { return entries[i].id > id }) - 1
	if i < 0 {
		return entry{}, false
	}
	found := entries[i]
	if found.run == 0 || id < found.id+uint64(found.run) {
		return found, true
	}
	return entry{}, false
}

// tileId numbers the tiles of all zoom levels, each level along a Hilbert
// curve, which keeps tiles that are side by side close together in the file.
func tileId(zoom uint8, x, y uint32) uint64 {
	id := (uint64(1)<<(2*zoom) - 1) / 3
	for side := uint32(1) << zoom >> 1; side > 0; side >>= 1 {
		var right, down uint64
		if x&side != 0 {
			right = 1
		}
		if y&side != 0 {
			down = 1
		}
		id += uint64(side) * uint64(side) * ((3 * right) ^ down)
		if down == 0 {
			if right == 1 {
				x, y = side-1-x&(side-1), side-1-y&(side-1)
			}
			x, y = y, x
		}
	}
	return id
}
