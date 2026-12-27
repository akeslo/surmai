package routes_test

import (
	"backend/testutil"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const nominatimPlaces = `[
  {"osm_type":"way","osm_id":7,"lat":"48.8606","lon":"2.3376","type":"museum","name":"Louvre","display_name":"Louvre, Paris, France",
   "address":{"tourism":"Louvre","road":"Rue de Rivoli","city":"Paris","county":"Paris","state":"Île-de-France","postcode":"75001","country":"France"}},
  {"osm_type":"node","osm_id":8,"lat":"48.86","lon":"2.34","type":"restaurant","name":"The Corner Table","display_name":"x","address":{"house_number":"3","road":"Shore Road","town":"Paris"}},
  {"osm_type":"node","osm_id":9,"lat":"95","lon":"2","type":"house","name":"Beyond the pole","display_name":"x","address":{}},
  {"osm_type":"way","osm_id":10,"lat":"48.8","lon":"2.3","type":"house","name":"","display_name":"5, Example Street, Paris","address":{"house_number":"5","road":"Example Street","city":"Paris"}}
]`

func TestSearchPlaces(t *testing.T) {
	f := newExploreFixture(t, http.StatusOK, overpassPlaces)
	var asked []*http.Request
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r)
		if strings.Contains(r.URL.Query().Get("q"), "broken") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		_, _ = w.Write([]byte(nominatimPlaces))
	}))
	t.Cleanup(server.Close)
	path := "/api/surmai/trip/" + f.trip.Id + "/place-search"
	search := func(body string) (int, string) {
		recorder := f.client.Request(http.MethodPost, path, body, f.owner)
		return recorder.Code, testutil.Body(t, recorder)
	}

	// off until an administrator turns it on
	if code, _ := search(`{"query":"louvre"}`); code != http.StatusServiceUnavailable || len(asked) != 0 {
		t.Fatalf("a search while it is off: %d, asked %d times", code, len(asked))
	}
	if body := testutil.Body(t, f.client.Request(http.MethodGet, "/site-settings.json", "", nil)); !strings.Contains(body, `"placeSearchEnabled":false`) {
		t.Errorf("site settings: %s", body)
	}
	writeSetting(t, f.app, "place_search", map[string]any{"enabled": true, "url": server.URL + "/search"})

	code, body := search(`{"query":"  louvre   museum ","destinationId":"paris","language":"en"}`)
	if code != http.StatusOK || len(asked) != 1 {
		t.Fatalf("got %d, asked %d times: %s", code, len(asked), body)
	}
	for _, want := range []string{
		`"id":"way/7"`, `"address":"Rue de Rivoli, Paris, Île-de-France 75001, France"`, `"name":"The Corner Table"`,
		`"food":true`, `"address":"3 Shore Road, Paris"`, `"name":"5 Example Street"`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("the answer is missing %s: %s", want, body)
		}
	}
	if strings.Contains(body, "Beyond the pole") {
		t.Error("a place with impossible coordinates was kept")
	}
	query := asked[0].URL.Query()
	if query.Get("q") != "louvre museum" || query.Get("viewbox") != "2.0,49.3,2.8,48.5" || query.Get("accept-language") != "en" {
		t.Errorf("asked %v", query)
	}
	if !strings.HasPrefix(asked[0].UserAgent(), "Surmai") {
		t.Errorf("asked as %q", asked[0].UserAgent())
	}
	for key, values := range query {
		if strings.Contains(strings.Join(values, " "), f.trip.Id) || strings.Contains(strings.Join(values, " "), "owner@example.com") {
			t.Errorf("%s tells who is asking: %v", key, values)
		}
	}

	// the same again is answered from the cache
	if code, again := search(`{"query":"Louvre museum","destinationId":"paris","language":"en"}`); code != http.StatusOK || again != body || len(asked) != 1 {
		t.Errorf("a repeated search: %d, asked %d times", code, len(asked))
	}
	for _, refused := range []string{`{"query":"x"}`, `{"query":"` + strings.Repeat("a", 201) + `"}`} {
		if code, _ := search(refused); code != http.StatusBadRequest {
			t.Errorf("%.30s: %d", refused, code)
		}
	}
	if code, body := search(`{"query":"broken server"}`); code != http.StatusBadGateway || strings.Contains(body, server.URL) {
		t.Errorf("a server that refuses: %d %s", code, body)
	}

	stranger := testutil.CreateUser(t, f.app, "stranger@example.com")
	if recorder := f.client.Request(http.MethodPost, path, `{"query":"louvre"}`, stranger); recorder.Code == http.StatusOK {
		t.Error("someone who is not on the trip could search with it")
	}
	if recorder := f.client.Request(http.MethodPost, path, `{"query":"louvre"}`, nil); recorder.Code != http.StatusUnauthorized {
		t.Errorf("a search without signing in: %d", recorder.Code)
	}
}

func TestPlaceSearchSettingIsForAdministratorsOnly(t *testing.T) {
	assertSettingIsForAdministratorsOnly(t, "place_search")
}
