package routes_test

import (
	"backend/testutil"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestFindDayRoute(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)
	var asked []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.String())
		switch {
		case strings.Contains(r.URL.Path, "9.00000"):
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"code":"NoRoute"}`))
		case strings.Contains(r.URL.Path, "8.00000"):
			w.WriteHeader(http.StatusTooManyRequests)
		default:
			_, _ = w.Write([]byte(`{"code":"Ok","routes":[{"geometry":{"coordinates":[[2.3376,48.8606],[2.35,48.857],[2.36,48.85]]},
				"legs":[{"distance":1200.4,"duration":901.2},{"distance":800,"duration":600}]}],"waypoints":[]}`))
		}
	}))
	t.Cleanup(server.Close)
	path := "/api/surmai/trip/" + f.trip.Id + "/day-route"
	find := func(body string) (int, string) {
		recorder := f.client.Request(http.MethodPost, path, body, f.owner)
		return recorder.Code, testutil.Body(t, recorder)
	}
	stops := `{"mode":"foot","stops":[[48.8606,2.3376],[48.857,2.35],[48.85,2.36]]}`

	if code, _ := find(stops); code != http.StatusServiceUnavailable || len(asked) != 0 {
		t.Fatalf("a route while it is off: %d, asked %d times", code, len(asked))
	}
	writeSetting(t, f.app, "day_routes", map[string]any{"enabled": true, "url": server.URL + "/routed-{mode}/route/v1/driving"})

	code, body := find(stops)
	if code != http.StatusOK {
		t.Fatalf("got %d: %s", code, body)
	}
	for _, want := range []string{`"legs":[{"meters":1200,"seconds":901},{"meters":800,"seconds":600}]`, `"line":[[48.8606,2.3376],[48.857,2.35],[48.85,2.36]]`} {
		if !strings.Contains(body, want) {
			t.Errorf("the answer is missing %s: %s", want, body)
		}
	}
	// coordinates and the way of travelling are all that is sent
	want := "/routed-foot/route/v1/driving/2.33760,48.86060;2.35000,48.85700;2.36000,48.85000?overview=full&geometries=geojson&steps=false"
	if len(asked) != 1 || asked[0] != want {
		t.Errorf("asked %v, want %s", asked, want)
	}
	if code, _ := find(stops); code != http.StatusOK || len(asked) != 1 {
		t.Errorf("the same route again: %d, asked %d times", code, len(asked))
	}

	for name, refused := range map[string]string{
		"one stop":       `{"mode":"foot","stops":[[48.8,2.3]]}`,
		"no such mode":   `{"mode":"../x","stops":[[48.8,2.3],[48.9,2.3]]}`,
		"off the earth":  `{"mode":"car","stops":[[98.8,2.3],[48.9,2.3]]}`,
		"too many stops": `{"mode":"car","stops":[` + strings.Repeat(`[48.8,2.3],`, 25) + `[48.9,2.3]]}`,
	} {
		if code, _ := find(refused); code != http.StatusBadRequest {
			t.Errorf("%s: %d", name, code)
		}
	}
	if code, _ := find(`{"mode":"car","stops":[[48.8,2.3],[48.9,9]]}`); code != http.StatusNotFound {
		t.Errorf("no way there: %d", code)
	}
	if code, body := find(`{"mode":"car","stops":[[48.8,2.3],[48.9,8]]}`); code != http.StatusBadGateway || strings.Contains(body, "48.9") {
		t.Errorf("a server that refuses: %d %s", code, body)
	}
	stranger := testutil.CreateUser(t, f.app, "stranger@example.com")
	if recorder := f.client.Request(http.MethodPost, path, stops, stranger); recorder.Code == http.StatusOK {
		t.Error("someone who is not on the trip got a route")
	}
}

func TestDayRoutesSettingIsForAdministratorsOnly(t *testing.T) {
	assertSettingIsForAdministratorsOnly(t, "day_routes")
}
