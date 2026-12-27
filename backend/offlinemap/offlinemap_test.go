package offlinemap

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTileIds(t *testing.T) {
	// from the format's description
	for _, tile := range []struct {
		zoom uint8
		x, y uint32
		id   uint64
	}{{0, 0, 0, 0}, {1, 0, 0, 1}, {1, 0, 1, 2}, {1, 1, 1, 3}, {1, 1, 0, 4}, {2, 0, 0, 5}, {12, 3423, 1763, 19078479}} {
		if got := tileId(tile.zoom, tile.x, tile.y); got != tile.id {
			t.Errorf("tile %d/%d/%d is %d, want %d", tile.zoom, tile.x, tile.y, got, tile.id)
		}
	}
	seen := map[uint64]bool{}
	for x := range uint32(16) {
		for y := range uint32(16) {
			seen[tileId(4, x, y)] = true
		}
	}
	if len(seen) != 256 || !seen[85] || !seen[340] {
		t.Errorf("the 256 tiles of zoom 4 have %d ids", len(seen))
	}
}

func TestDirectoriesSurviveARoundTrip(t *testing.T) {
	entries := []entry{}
	for i := range uint64(30000) {
		entries = append(entries, entry{id: i * 3, offset: i * 977 % 100000, length: uint32(i%700 + 1), run: 1 + uint32(i%2)})
	}
	root, leaves := packDirectories(entries)
	if len(root) > firstPart-headerSize || len(leaves) == 0 {
		t.Fatalf("root of %d bytes, leaves of %d", len(root), len(leaves))
	}
	pointers, err := directory(root, compressionGzip)
	if err != nil {
		t.Fatal(err)
	}
	got := []entry{}
	for _, pointer := range pointers {
		leaf, err := directory(leaves[pointer.offset:pointer.offset+uint64(pointer.length)], compressionGzip)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, leaf...)
	}
	if fmt.Sprint(got) != fmt.Sprint(entries) {
		t.Error("the entries came back different")
	}
}

func TestBrokenDirectoriesAreRefused(t *testing.T) {
	for _, data := range [][]byte{nil, {0xff}, {0xff, 0xff, 0xff, 0xff, 0x0f, 1}, {2, 1, 1, 1}, {1, 1, 1, 1, 0}} {
		if _, err := parseDirectory(data); err == nil {
			t.Errorf("%v was taken for a directory", data)
		}
	}
	if _, err := parseHeader(bytes.Repeat([]byte{1}, headerSize)); err == nil {
		t.Error("anything passes for a header")
	}
}

// world is an archive with every tile up to a zoom level, each with its own
// words in it, except that the southern half of the deepest level looks the same.
func world(t *testing.T, maxZoom uint8) []byte {
	t.Helper()
	entries, data := []entry{}, []byte{}
	same := entry{}
	for zoom := range maxZoom + 1 {
		ids := make([]string, 1<<(2*zoom))
		south := map[uint64]bool{}
		first := tileId(zoom, 0, 0)
		for x := range uint32(1) << zoom {
			for y := range uint32(1) << zoom {
				id := tileId(zoom, x, y)
				ids[id-first] = fmt.Sprintf("tile %d/%d/%d", zoom, x, y)
				south[id] = zoom == maxZoom && y >= 1<<zoom/2
			}
		}
		for i, words := range ids {
			id := first + uint64(i)
			if south[id] && same.length > 0 {
				entries = append(entries, entry{id: id, offset: same.offset, length: same.length, run: 1})
				continue
			}
			if south[id] {
				words = "ocean"
			}
			e := entry{id: id, offset: uint64(len(data)), length: uint32(len(words)), run: 1}
			if south[id] {
				same = e
			}
			entries = append(entries, e)
			data = append(data, words...)
		}
	}
	root, leaves := packDirectories(entries)
	h := header{rootOffset: headerSize, rootLength: uint64(len(root)), leafOffset: headerSize + uint64(len(root)), leafLength: uint64(len(leaves)),
		dataLength: uint64(len(data)), internalCompression: compressionGzip, tileCompression: 1, tileType: 1, maxZoom: maxZoom}
	h.dataOffset = h.leafOffset + h.leafLength
	return append(append(append(h.bytes(), root...), leaves...), data...)
}

func serve(t *testing.T, path string, archive []byte) (string, *[]string) {
	asked := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.Path+" "+r.Header.Get("Range"))
		if r.URL.Path != path {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("ETag", `"one"`)
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(archive))
	}))
	t.Cleanup(server.Close)
	return server.URL, &asked
}

// tileIn reads a tile out of an archive on disk, as a map would.
func tileIn(t *testing.T, archive []byte, zoom uint8, x, y uint32) string {
	t.Helper()
	url, _ := serve(t, "/map", archive)
	s, err := open(context.Background(), url+"/map", time.Now())
	if err != nil {
		t.Fatal(err)
	}
	found, ok, err := s.locate(context.Background(), tileId(zoom, x, y))
	if err != nil {
		t.Fatal(err)
	}
	if !ok {
		return ""
	}
	from := s.head.dataOffset + found.offset
	return string(archive[from : from+uint64(found.length)])
}

func TestAnAreaIsCutOut(t *testing.T) {
	archive := world(t, 8)
	now := time.Date(2026, 3, 2, 1, 0, 0, 0, time.UTC)
	// today's is not there yet
	url, asked := serve(t, "/20260301.pmtiles", archive)
	address := url + "/{latest}.pmtiles"
	paris := Spot{Latitude: 48.85, Longitude: 2.35, Kilometers: 15}
	sydney := Spot{Latitude: -33.87, Longitude: 151.21, Kilometers: 15}

	plan, err := Measure(context.Background(), address, []Spot{paris, sydney}, 1<<20, now)
	if err != nil {
		t.Fatal(err)
	}
	if plan.MaxZoom != 8 || plan.Bytes == 0 || !strings.HasPrefix((*asked)[0], "/20260302") || !strings.HasPrefix((*asked)[1], "/20260301") {
		t.Fatalf("plan %+v after asking %v", plan, *asked)
	}

	file, err := os.Create(filepath.Join(t.TempDir(), "map"))
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = file.Close() }()
	last := int64(0)
	if err := plan.Fetch(context.Background(), file, func(done int64) { last = done }); err != nil {
		t.Fatal(err)
	}
	if last != plan.Bytes {
		t.Errorf("fetched %d bytes, planned %d", last, plan.Bytes)
	}
	cut, err := os.ReadFile(file.Name())
	if err != nil {
		t.Fatal(err)
	}
	for _, tile := range []struct {
		zoom uint8
		x, y uint32
		want string
	}{
		{0, 0, 0, "tile 0/0/0"}, {8, 129, 88, "tile 8/129/88"}, {8, 235, 153, "ocean"},
		{7, 64, 44, "tile 7/64/44"}, {8, 10, 10, ""},
	} {
		if got := tileIn(t, cut, tile.zoom, tile.x, tile.y); got != tile.want {
			t.Errorf("tile %d/%d/%d is %q, want %q", tile.zoom, tile.x, tile.y, got, tile.want)
		}
	}
	head, err := parseHeader(cut)
	if err != nil || head.maxZoom != 8 || head.dataOffset+head.dataLength != uint64(len(cut)) {
		t.Errorf("header %+v for %d bytes, %v", head, len(cut), err)
	}
}

func TestTheLimitIsKept(t *testing.T) {
	url, _ := serve(t, "/map", world(t, 8))
	spot := []Spot{{Latitude: 48.85, Longitude: 2.35, Kilometers: 15}}
	if _, err := Measure(context.Background(), url+"/map", spot, 20, time.Now()); !errors.Is(err, ErrTooBig) {
		t.Errorf("got %v, want ErrTooBig", err)
	}
	if _, err := Measure(context.Background(), url+"/map", nil, 1<<20, time.Now()); !errors.Is(err, ErrNoPlaces) {
		t.Errorf("got %v, want ErrNoPlaces", err)
	}
	if _, err := Measure(context.Background(), url+"/{latest}", spot, 1<<20, time.Now()); err == nil {
		t.Error("a missing archive was read")
	}
}

func TestABoxAcrossTheDateLine(t *testing.T) {
	ids := map[uint64]bool{}
	Spot{Latitude: 0.5, Longitude: 179.99, Kilometers: 5}.box().tiles(3, 0, ids)
	if len(ids) != 2 || !ids[tileId(3, 7, 3)] || !ids[tileId(3, 0, 3)] {
		t.Errorf("tiles %v", ids)
	}
}
