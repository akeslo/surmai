package routes_test

import (
	"backend/offlinemap"
	"backend/testutil"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestOfflineMap(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)
	asked := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked++
		w.WriteHeader(http.StatusInternalServerError)
	}))
	t.Cleanup(server.Close)
	base := "/api/surmai/trip/" + f.trip.Id + "/offline-map"
	status := func() offlinemap.Info {
		t.Helper()
		info := offlinemap.Info{}
		recorder := f.client.Request(http.MethodGet, base, "", f.owner)
		if err := json.Unmarshal([]byte(testutil.Body(t, recorder)), &info); err != nil || recorder.Code != http.StatusOK {
			t.Fatalf("status: %d %v", recorder.Code, err)
		}
		return info
	}

	if info := status(); info.State != "none" {
		t.Errorf("a trip without a map: %+v", info)
	}
	for _, path := range []string{base, base + "/measure"} {
		if code := f.client.Request(http.MethodPost, path, "", f.owner).Code; code != http.StatusServiceUnavailable || asked != 0 {
			t.Errorf("%s while it is off: %d, asked %d times", path, code, asked)
		}
	}
	if code := f.client.Request(http.MethodGet, base+"/file", "", f.owner).Code; code != http.StatusNotFound {
		t.Errorf("the file before there is one: %d", code)
	}

	writeSetting(t, f.app, "offline_maps", map[string]any{"enabled": true, "url": server.URL + "/map.pmtiles"})
	if body := testutil.Body(t, f.client.Request(http.MethodPost, base+"/measure", "", f.owner)); !strings.Contains(body, `"problem":"unreachable"`) || strings.Contains(body, server.URL) {
		t.Errorf("measuring with a server that fails: %s", body)
	}
	if code := f.client.Request(http.MethodPost, base, "", f.owner).Code; code != http.StatusAccepted {
		t.Errorf("making it: %d", code)
	}
	for end := time.Now().Add(5 * time.Second); status().State == "working" && time.Now().Before(end); {
		time.Sleep(10 * time.Millisecond)
	}
	if info := status(); info.State != "failed" || info.Problem != "unreachable" {
		t.Errorf("after a failure: %+v", info)
	}

	// A map that is there is sent to who may read the trip, and goes with the trip
	other := testutil.CreateTrip(t, f.app, f.owner, map[string]any{})
	file := offlinemap.Path(f.app, other.Id)
	if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
		t.Fatal(err)
	}
	for path, content := range map[string]string{file: "PMTiles", strings.TrimSuffix(file, "pmtiles") + "json": `{"state":"ready","bytes":7}`} {
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	base = "/api/surmai/trip/" + other.Id + "/offline-map"
	if info := status(); info.State != "ready" || info.Bytes != 7 {
		t.Errorf("a map that is there: %+v", info)
	}
	if body := testutil.Body(t, f.client.Request(http.MethodGet, base+"/file", "", f.owner)); body != "PMTiles" {
		t.Errorf("the file: %q", body)
	}
	stranger := testutil.CreateUser(t, f.app, "stranger@example.com")
	for _, path := range []string{base, base + "/file"} {
		if code := f.client.Request(http.MethodGet, path, "", stranger).Code; code == http.StatusOK {
			t.Errorf("a stranger could read %s", path)
		}
	}
	if err := f.app.Delete(other); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Errorf("the map outlived its trip: %v", err)
	}
}

func TestAMapGoesWhereTheTripGoes(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)
	at := func(lat, lon any) map[string]any { return map[string]any{"latitude": lat, "longitude": lon} }
	for _, metadata := range []map[string]any{
		{"place": at("48.8566", "2.3522"), "location": at(48.9, 2.4)},
		{"place": at("48.8566", "2.3522")},
		{"place": map[string]any{"id": "node/42", "latitude": "48.7", "longitude": "2.2"}},
		{"place": at("0", "0")}, {"place": at("x", "2")}, {"place": "Paris"},
	} {
		testutil.CreateRecord(t, f.app, "activities", map[string]any{
			"trip": f.trip.Id, "name": "Tour", "startDate": "2026-06-02 10:00:00.000Z", "metadata": metadata,
		})
	}
	got := map[offlinemap.Spot]bool{}
	for _, spot := range offlinemap.SpotsOf(f.app, f.trip) {
		got[spot] = true
	}
	for _, want := range []offlinemap.Spot{{Latitude: 48.8566, Longitude: 2.3522, Kilometers: 10}, {Latitude: 48.9, Longitude: 2.4, Kilometers: 2}, {Latitude: 48.7, Longitude: 2.2, Kilometers: 2}} {
		if !got[want] {
			t.Errorf("missing %+v in %v", want, got)
		}
	}
	if len(got) != 3 {
		t.Errorf("got %d spots: %v", len(got), got)
	}
}

func TestOfflineMapsSettingIsForAdministratorsOnly(t *testing.T) {
	assertSettingIsForAdministratorsOnly(t, "offline_maps")
}
