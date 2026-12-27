package routes_test

import (
	"backend/testutil"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

const feedURL = "/api/surmai/calendar-feed"

func feedPath(t testing.TB, client *testutil.Client, method string, user *core.Record) string {
	t.Helper()
	recorder := client.Request(method, feedURL, "", user)
	if recorder.Code != http.StatusOK {
		t.Fatalf("%s %s: %d", method, feedURL, recorder.Code)
	}
	var answer struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal([]byte(testutil.Body(t, recorder)), &answer); err != nil {
		t.Fatal(err)
	}
	return answer.Path
}

func tripWithFlight(t testing.TB, app *tests.TestApp, owner *core.Record, name string, fields map[string]any) (*core.Record, *core.Record) {
	t.Helper()
	all := map[string]any{"name": name, "startDate": "2096-06-01 00:00:00.000Z", "endDate": "2096-06-05 23:59:59.000Z"}
	for key, value := range fields {
		all[key] = value
	}
	trip := testutil.CreateTrip(t, app, owner, all)
	flight := testutil.CreateRecord(t, app, "transportations", map[string]any{
		"trip": trip.Id, "type": "flight", "origin": "JFK", "destination": "LAX",
		"departureTime": "2096-06-01 06:40:00.000Z", "arrivalTime": "2096-06-01 10:25:00.000Z",
		"metadata": map[string]any{
			"origin":      map[string]any{"iataCode": "JFK", "timezone": "America/New_York"},
			"destination": map[string]any{"iataCode": "LAX", "timezone": "America/Los_Angeles"},
		},
	})
	return trip, flight
}

func TestCalendarFeed(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	other := testutil.CreateUser(t, app, "other@example.com")
	_, flight := tripWithFlight(t, app, owner, "West coast", nil)
	tripWithFlight(t, app, other, "Shared trip", map[string]any{"collaborators": []string{owner.Id}})
	tripWithFlight(t, app, other, "None of your business", nil)
	tripWithFlight(t, app, owner, "Years ago", map[string]any{"startDate": "2016-06-01 00:00:00.000Z", "endDate": "2016-06-05 00:00:00.000Z"})
	client := testutil.NewClient(t, app)

	if path := feedPath(t, client, http.MethodGet, owner); path != "" {
		t.Fatalf("nobody has a feed without asking for it, got %q", path)
	}
	path := feedPath(t, client, http.MethodPost, owner)
	if again := feedPath(t, client, http.MethodGet, owner); again != path || !strings.HasSuffix(path, ".ics") {
		t.Fatalf("got %q, then %q", path, again)
	}

	// a calendar app does not sign in
	recorder := client.Request(http.MethodGet, path, "", nil)
	calendar := strings.ReplaceAll(testutil.Body(t, recorder), "\r\n ", "")
	if recorder.Code != http.StatusOK || !strings.HasPrefix(recorder.Header().Get("Content-Type"), "text/calendar") {
		t.Fatalf("status %d, type %q", recorder.Code, recorder.Header().Get("Content-Type"))
	}
	for _, want := range []string{
		"SUMMARY:West coast", "SUMMARY:Shared trip", "REFRESH-INTERVAL;VALUE=DURATION:PT15M",
		// 06:40 in New York and 10:25 in Los Angeles, both in summer time
		"DTSTART:20960601T104000Z", "DTEND:20960601T172500Z",
	} {
		if !strings.Contains(calendar, want) {
			t.Errorf("the calendar is missing %q\n%s", want, calendar)
		}
	}
	for _, private := range []string{"None of your business", "Years ago"} {
		if strings.Contains(calendar, private) {
			t.Errorf("the calendar has %q", private)
		}
	}

	// it is the same until something changes, and then says so
	tag := recorder.Header().Get("ETag")
	if again := client.Request(http.MethodGet, path, "", nil); again.Header().Get("ETag") != tag {
		t.Error("nothing changed, but the calendar did")
	}
	flight.Set("departureTime", "2096-06-01 08:00:00.000Z")
	if err := app.Save(flight); err != nil {
		t.Fatal(err)
	}
	if moved := testutil.Body(t, client.Request(http.MethodGet, path, "", nil)); !strings.Contains(moved, "DTSTART:20960601T120000Z") {
		t.Error("the calendar does not have the new time")
	}
}

func TestCalendarFeedAddressesEnd(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	client := testutil.NewClient(t, app)
	expect := func(when, path string, code int) {
		t.Helper()
		if recorder := client.Request(http.MethodGet, path, "", nil); recorder.Code != code {
			t.Errorf("%s: %d, want %d", when, recorder.Code, code)
		}
	}
	reload := func() { owner, _ = app.FindRecordById("users", owner.Id) }

	first := feedPath(t, client, http.MethodPost, owner)
	expect("a new address", first, http.StatusOK)
	reload()
	second := feedPath(t, client, http.MethodPost, owner)
	expect("the address before it was renewed", first, http.StatusNotFound)
	expect("the renewed address", second, http.StatusOK)

	reload()
	if recorder := client.Request(http.MethodDelete, feedURL, "", owner); recorder.Code != http.StatusNoContent {
		t.Fatalf("turning it off: %d", recorder.Code)
	}
	expect("after it was turned off", second, http.StatusNotFound)

	reload()
	third := feedPath(t, client, http.MethodPost, owner)
	reload()
	owner.SetPassword("another-password-1")
	if err := app.Save(owner); err != nil {
		t.Fatal(err)
	}
	expect("after the password changed", third, http.StatusNotFound)
	reload()
	if path := feedPath(t, client, http.MethodGet, owner); path != "" {
		t.Errorf("an address that ended is not shown, got %q", path)
	}
}

func TestCalendarFeedKeepsItsSecret(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	client := testutil.NewClient(t, app)
	path := feedPath(t, client, http.MethodPost, owner)
	secret := strings.TrimSuffix(path[strings.LastIndex(path, "/")+1:], ".ics")

	for _, guess := range []string{"", ".ics", "x.ics", secret[:20] + ".ics", strings.Repeat("A", 43) + ".ics"} {
		if recorder := client.Request(http.MethodGet, "/api/surmai/calendar/"+guess, "", nil); recorder.Code == http.StatusOK &&
			strings.Contains(testutil.Body(t, recorder), "BEGIN:VCALENDAR") {
			t.Errorf("%q gave a calendar", guess)
		}
	}
	if recorder := client.Request(http.MethodPost, feedURL, "", nil); recorder.Code != http.StatusUnauthorized {
		t.Errorf("without signing in: %d", recorder.Code)
	}

	// neither the user's own record nor a change to it gives the secret away or sets it
	owner, _ = app.FindRecordById("users", owner.Id)
	recordURL := "/api/collections/users/records/" + owner.Id
	if body := testutil.Body(t, client.Request(http.MethodGet, recordURL, "", owner)); strings.Contains(body, secret) || strings.Contains(body, "calendarToken") {
		t.Error("the user's record has the secret")
	}
	chosen := strings.Repeat("B", 43)
	client.Request(http.MethodPatch, recordURL, `{"calendarToken":"`+chosen+`"}`, owner)
	if stored, _ := app.FindRecordById("users", owner.Id); stored.GetString("calendarToken") != secret {
		t.Error("the secret can be set through the API")
	}
}
