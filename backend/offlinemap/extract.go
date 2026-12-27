package offlinemap

import (
	"backend/useragent"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"
)

const (
	// closest zoom of a trip's map; streets and most names of places are on it
	closestZoom = 15
	// less detail than this is of no use on foot
	farthestZoom = 11
	// tiles this close together in the archive are fetched with what is between them
	smallGap = 64 << 10
	maxFetch = 8 << 20
	maxSpots = 150
	// a daily build is kept for a week
	daysBack = 7
)

var (
	client = &http.Client{Timeout: 2 * time.Minute}

	ErrNoPlaces = errors.New("nothing on this trip has a position yet")
	ErrTooBig   = errors.New("the area of this trip is too large for a map to take along")
)

// Plan is what a map of the area takes, before any of it is fetched.
type Plan struct {
	Bytes   int64 `json:"bytes"`
	MaxZoom uint8 `json:"maxZoom"`

	source  *source
	spots   []Spot
	entries []entry // with offsets as in the archive
}

type source struct {
	url  string
	etag string
	head header
	root []entry
	// directories that were read already, by offset
	leaves map[uint64][]entry
}

// open finds the archive. An address with {latest} in it stands for daily
// builds, named after their day.
func open(ctx context.Context, address string, now time.Time) (*source, error) {
	candidates := []string{address}
	if strings.Contains(address, "{latest}") {
		candidates = nil
		for back := range daysBack {
			day := now.UTC().AddDate(0, 0, -back).Format("20060102")
			candidates = append(candidates, strings.ReplaceAll(address, "{latest}", day))
		}
	}
	var lastErr error
	for _, candidate := range candidates {
		s := &source{url: candidate, leaves: map[uint64][]entry{}}
		first, err := s.read(ctx, 0, firstPart)
		if err != nil {
			lastErr = err
			if errors.Is(err, errMissing) {
				continue
			}
			return nil, err
		}
		if s.head, err = parseHeader(first); err != nil {
			return nil, err
		}
		end := s.head.rootOffset + s.head.rootLength
		if end > uint64(len(first)) {
			return nil, errFormat
		}
		if s.root, err = directory(first[s.head.rootOffset:end], s.head.internalCompression); err != nil {
			return nil, err
		}
		return s, nil
	}
	return nil, lastErr
}

func directory(data []byte, compression uint8) ([]entry, error) {
	unpacked, err := unpack(data, compression)
	if err != nil {
		return nil, err
	}
	return parseDirectory(unpacked)
}

var errMissing = errors.New("the map archive is not there")

// request asks for a part of the archive.
func (s *source) request(ctx context.Context, offset, length uint64) (*http.Response, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, s.url, nil)
	if err != nil {
		return nil, err
	}
	useragent.Apply(request)
	request.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", offset, offset+length-1))
	if s.etag != "" {
		request.Header.Set("If-Match", s.etag)
	}
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	switch response.StatusCode {
	case http.StatusPartialContent:
		if s.etag == "" && !strings.HasPrefix(response.Header.Get("ETag"), "W/") {
			s.etag = response.Header.Get("ETag")
		}
		return response, nil
	case http.StatusNotFound, http.StatusForbidden:
		err = errMissing
	case http.StatusOK:
		err = errors.New("the server of the map archive does not send parts of it")
	default:
		err = fmt.Errorf("the server of the map archive answered %d", response.StatusCode)
	}
	_ = response.Body.Close()
	return nil, err
}

func (s *source) read(ctx context.Context, offset, length uint64) ([]byte, error) {
	if length == 0 || length > maxDirectory {
		return nil, errFormat
	}
	response, err := s.request(ctx, offset, length)
	if err != nil {
		return nil, err
	}
	defer func() { _ = response.Body.Close() }()
	return io.ReadAll(io.LimitReader(response.Body, int64(length)))
}

// locate finds where a tile is, reading the directories on the way.
func (s *source) locate(ctx context.Context, id uint64) (entry, bool, error) {
	entries := s.root
	for range 4 {
		found, ok := find(entries, id)
		if !ok || found.run > 0 {
			return found, ok, nil
		}
		leaf, known := s.leaves[found.offset]
		if !known {
			data, err := s.read(ctx, s.head.leafOffset+found.offset, uint64(found.length))
			if err != nil {
				return entry{}, false, err
			}
			if leaf, err = directory(data, s.head.internalCompression); err != nil {
				return entry{}, false, err
			}
			s.leaves[found.offset] = leaf
		}
		entries = leaf
	}
	return entry{}, false, errFormat
}

// Measure works out what a map around the spots takes, with as much detail as
// fits in the limit.
func Measure(ctx context.Context, address string, spots []Spot, limit int64, now time.Time) (*Plan, error) {
	if len(spots) == 0 {
		return nil, ErrNoPlaces
	}
	if len(spots) > maxSpots {
		return nil, ErrTooBig
	}
	s, err := open(ctx, address, now)
	if err != nil {
		return nil, err
	}
	plan := &Plan{source: s, spots: spots}
	seen := map[uint64]bool{}
	for zoom := s.head.minZoom; zoom <= min(s.head.maxZoom, closestZoom); zoom++ {
		level, size := []entry{}, int64(0)
		for _, id := range tilesOn(spots, zoom) {
			found, ok, err := s.locate(ctx, id)
			if err != nil {
				return nil, err
			}
			if !ok {
				continue
			}
			if !seen[found.offset] {
				seen[found.offset] = true
				size += int64(found.length)
			}
			if plan.Bytes+size > limit {
				break
			}
			level = append(level, entry{id: id, offset: found.offset, length: found.length, run: 1})
		}
		if plan.Bytes+size > limit {
			if zoom <= farthestZoom {
				return nil, ErrTooBig
			}
			break
		}
		plan.entries = append(plan.entries, level...)
		plan.Bytes += size
		plan.MaxZoom = zoom
	}
	return plan, nil
}

type piece struct{ from, length, to uint64 }

// Fetch writes the map into a file, as an archive of its own. It tells how
// many of the plan's bytes are in as it goes.
func (p *Plan) Fetch(ctx context.Context, file *os.File, progress func(done int64)) error {
	// Where each tile goes: one after the other in the order they were in,
	// each only once, however many places it is shown in
	contents := slices.Clone(p.entries)
	slices.SortFunc(contents, func(a, b entry) int { return cmp.Compare(a.offset, b.offset) })
	contents = slices.CompactFunc(contents, func(a, b entry) bool { return a.offset == b.offset })
	moved := map[uint64]uint64{}
	pieces := []piece{}
	size := uint64(0)
	for _, tile := range contents {
		moved[tile.offset] = size
		pieces = append(pieces, piece{from: tile.offset, length: uint64(tile.length), to: size})
		size += uint64(tile.length)
	}

	entries := []entry{}
	for _, tile := range p.entries {
		tile.offset = moved[tile.offset]
		if last := len(entries) - 1; last >= 0 && entries[last].offset == tile.offset &&
			entries[last].id+uint64(entries[last].run) == tile.id {
			entries[last].run++
			continue
		}
		entries = append(entries, tile)
	}

	root, leaves := packDirectories(entries)
	// the credit the data asks for goes with it
	about, err := json.Marshal(map[string]any{"attribution": "© OpenStreetMap", "type": "baselayer"})
	if err != nil {
		return err
	}
	metadata := pack(about)
	bounds := boundsOf(p.spots)
	head := header{
		rootOffset: headerSize, rootLength: uint64(len(root)),
		metadataOffset: headerSize + uint64(len(root)), metadataLength: uint64(len(metadata)),
		addressed: uint64(len(p.entries)), entries: uint64(len(entries)), contents: uint64(len(contents)),
		clustered: false, internalCompression: compressionGzip,
		tileCompression: p.source.head.tileCompression, tileType: p.source.head.tileType,
		minZoom: p.source.head.minZoom, maxZoom: p.MaxZoom,
		west: bounds.west, south: bounds.south, east: bounds.east, north: bounds.north,
	}
	head.leafOffset, head.leafLength = head.metadataOffset+head.metadataLength, uint64(len(leaves))
	head.dataOffset, head.dataLength = head.leafOffset+head.leafLength, size
	for _, part := range [][]byte{head.bytes(), root, metadata, leaves} {
		if _, err := file.Write(part); err != nil {
			return err
		}
	}

	done := int64(0)
	for len(pieces) > 0 {
		// as many as lie close together, in one request
		count := 1
		for count < len(pieces) {
			end := pieces[count-1].from + pieces[count-1].length
			if pieces[count].from-end > smallGap || pieces[count].from+pieces[count].length-pieces[0].from > maxFetch {
				break
			}
			count++
		}
		if err := p.fetchPieces(ctx, file, pieces[:count]); err != nil {
			return err
		}
		for _, got := range pieces[:count] {
			done += int64(got.length)
		}
		progress(done)
		pieces = pieces[count:]
	}
	return nil
}

// fetchPieces appends the tiles to the file, and leaves out what is between them.
func (p *Plan) fetchPieces(ctx context.Context, file io.Writer, pieces []piece) error {
	first, last := pieces[0], pieces[len(pieces)-1]
	response, err := p.source.request(ctx, p.source.head.dataOffset+first.from, last.from+last.length-first.from)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	at := first.from
	for _, next := range pieces {
		if _, err := io.CopyN(io.Discard, response.Body, int64(next.from-at)); err != nil {
			return err
		}
		if _, err := io.CopyN(file, response.Body, int64(next.length)); err != nil {
			return err
		}
		at = next.from + next.length
	}
	return nil
}
