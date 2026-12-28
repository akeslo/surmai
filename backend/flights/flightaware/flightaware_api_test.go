package flightaware_test

import (
	"backend/flights"
	"backend/flights/flightaware"
	"backend/testutil"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// flightResponse builds an AeroAPI response for one flight.
func flightResponse(extra string) string {
	return fmt.Sprintf(`{
	  "num_pages": 1,
	  "flights": [{
	    "ident": "AA100",
	    "operator": "American Airlines",
	    "flight_number": "100",
	    "origin": {"code_iata": "JFK", "name": "John F Kennedy Intl", "timezone": "America/New_York"},
	    "destination": {"code_iata": "LHR", "name": "London Heathrow", "timezone": "Europe/London"}
	    %s
	  }]
	}`, extra)
}

func serve(t testing.TB, handler http.HandlerFunc) *httptest.Server {
	t.Helper()

	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	return server
}

func TestGetFlightRoute(t *testing.T) {
	var path, query, apiKey string
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		path, query, apiKey = r.URL.Path, r.URL.RawQuery, r.Header.Get("x-apikey")
		_, _ = w.Write([]byte(flightResponse(`,"scheduled_out": "2026-06-01T10:00:00Z", "scheduled_in": "2026-06-01T22:00:00Z"`)))
	})

	provider := flightaware.FlightAware{BaseURL: server.URL}
	config := &flights.FlightInfoProviderConfig{ApiKey: "secret-key"}

	route, err := provider.GetFlightRoute("AA100", config, testutil.TimezoneFinder())
	if err != nil {
		t.Fatal(err)
	}

	if path != "/flights/AA100" {
		t.Errorf("requested path %q, want /flights/AA100", path)
	}
	if query != "ident_type=designator" {
		t.Errorf("query = %q, want ident_type=designator", query)
	}
	if apiKey != "secret-key" {
		t.Errorf("x-apikey header = %q, want the configured key", apiKey)
	}

	if route.Origin.IataCode != "JFK" || route.Destination.IataCode != "LHR" {
		t.Errorf("route = %s -> %s, want JFK -> LHR", route.Origin.IataCode, route.Destination.IataCode)
	}
	// unlike adsbdb, FlightAware reports the airport time zones itself
	if route.Origin.Timezone != "America/New_York" || route.Destination.Timezone != "Europe/London" {
		t.Errorf("time zones = %s / %s", route.Origin.Timezone, route.Destination.Timezone)
	}
	if route.Airline.Name != "American Airlines" {
		t.Errorf("airline = %q, want American Airlines", route.Airline.Name)
	}
	if got := route.DepartureTime.UTC().Format("2006-01-02T15:04:05Z"); got != "2026-06-01T10:00:00Z" {
		t.Errorf("departure = %q, want the scheduled time", got)
	}
	if got := route.ArrivalTime.UTC().Format("2006-01-02T15:04:05Z"); got != "2026-06-01T22:00:00Z" {
		t.Errorf("arrival = %q, want the scheduled time", got)
	}
}

// Actual times are preferred over estimated, and estimated over scheduled.
func TestGetFlightRoutePrefersTheMostCertainTimes(t *testing.T) {
	cases := []struct {
		name  string
		extra string
		want  string
	}{
		{"actual wins", `,"actual_out":"2026-06-01T10:30:00Z","estimated_out":"2026-06-01T10:15:00Z","scheduled_out":"2026-06-01T10:00:00Z"`, "2026-06-01T10:30:00Z"},
		{"estimated next", `,"estimated_out":"2026-06-01T10:15:00Z","scheduled_out":"2026-06-01T10:00:00Z"`, "2026-06-01T10:15:00Z"},
		{"scheduled last", `,"scheduled_out":"2026-06-01T10:00:00Z"`, "2026-06-01T10:00:00Z"},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			server := serve(t, func(w http.ResponseWriter, r *http.Request) {
				_, _ = w.Write([]byte(flightResponse(c.extra)))
			})

			provider := flightaware.FlightAware{BaseURL: server.URL}
			route, err := provider.GetFlightRoute("AA100", &flights.FlightInfoProviderConfig{}, testutil.TimezoneFinder())
			if err != nil {
				t.Fatal(err)
			}
			if got := route.DepartureTime.UTC().Format("2006-01-02T15:04:05Z"); got != c.want {
				t.Errorf("departure = %q, want %q", got, c.want)
			}
		})
	}
}

func TestGetFlightRouteLeavesUnparsableTimesUnset(t *testing.T) {
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(flightResponse(`,"scheduled_out": "not a timestamp"`)))
	})

	provider := flightaware.FlightAware{BaseURL: server.URL}
	route, err := provider.GetFlightRoute("AA100", &flights.FlightInfoProviderConfig{}, testutil.TimezoneFinder())
	if err != nil {
		t.Fatal(err)
	}
	if !route.DepartureTime.IsZero() {
		t.Errorf("departure = %v, want the zero time", route.DepartureTime)
	}
}

func TestGetFlightRouteErrors(t *testing.T) {
	cases := []struct {
		name   string
		status int
		body   string
	}{
		{"bad api key", http.StatusUnauthorized, `{"title":"Unauthorized"}`},
		{"rate limited", http.StatusTooManyRequests, ``},
		{"body is not json", http.StatusOK, `<html>nope</html>`},
		{"no flights for the number", http.StatusOK, `{"num_pages":1,"flights":[]}`},
		{"flight is cancelled", http.StatusOK, `{"flights":[{"ident":"AA100","cancelled":true}]}`},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			server := serve(t, func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(c.status)
				_, _ = w.Write([]byte(c.body))
			})

			provider := flightaware.FlightAware{BaseURL: server.URL}
			if _, err := provider.GetFlightRoute("AA100", &flights.FlightInfoProviderConfig{}, testutil.TimezoneFinder()); err == nil {
				t.Error("expected an error, got none")
			}
		})
	}
}

// statusResponse is AeroAPI's answer for two flights with one number: one a
// day earlier, so the lookup has to pick the flight that leaves on the day.
func statusResponse(extra string) string {
	return fmt.Sprintf(`{
	  "num_pages": 1,
	  "flights": [
	    {"ident": "AA100", "scheduled_out": "2026-05-31T22:00:00Z", "gate_origin": "WRONG",
	     "origin": {"timezone": "America/New_York"}, "destination": {"timezone": "Europe/London"}},
	    {"ident": "AA100", "scheduled_out": "2026-06-01T22:00:00Z", "scheduled_in": "2026-06-02T10:00:00Z",
	     "origin": {"timezone": "America/New_York"}, "destination": {"timezone": "Europe/London"}
	     %s}
	  ]
	}`, extra)
}

// aa100 is a booking of AA100 from New York on a day in June 2026.
func aa100(day int) flights.Leg {
	return flights.Leg{FlightNumber: "AA100", Departure: time.Date(2026, 6, day, 18, 0, 0, 0, time.UTC)}
}

func TestGetFlightStatus(t *testing.T) {
	var path, start, end, apiKey, agent string
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		path, apiKey, agent = r.URL.Path, r.Header.Get("x-apikey"), r.UserAgent()
		start, end = r.URL.Query().Get("start"), r.URL.Query().Get("end")
		_, _ = w.Write([]byte(statusResponse(`,
		  "gate_origin": "B12", "terminal_origin": "8", "gate_destination": "C7", "terminal_destination": "3",
		  "baggage_claim": "5", "departure_delay": 1500, "arrival_delay": 600,
		  "estimated_out": "2026-06-01T22:25:00Z"`)))
	})

	provider := flightaware.FlightAware{BaseURL: server.URL}
	// 22:00 UTC on 1 June is 18:00 in New York, on 1 June
	status, err := provider.GetFlightStatus(aa100(1),
		&flights.FlightInfoProviderConfig{ApiKey: "secret-key"})
	if err != nil {
		t.Fatal(err)
	}

	if path != "/flights/AA100" || apiKey != "secret-key" {
		t.Errorf("asked %q with key %q", path, apiKey)
	}
	if !strings.HasPrefix(agent, "Surmai") {
		t.Errorf("User-Agent = %q, want Surmai's own", agent)
	}
	if start == "" || end == "" {
		t.Errorf("the lookup is not limited to the day: start %q, end %q", start, end)
	}
	if status.DepartureGate != "B12" || status.DepartureTerminal != "8" || status.ArrivalGate != "C7" ||
		status.ArrivalTerminal != "3" || status.BaggageClaim != "5" {
		t.Errorf("gates and terminals = %+v", status)
	}
	// FlightAware counts delays in seconds
	if status.DepartureDelayMinutes != 25 || status.ArrivalDelayMinutes != 10 {
		t.Errorf("delays = %d and %d minutes, want 25 and 10", status.DepartureDelayMinutes, status.ArrivalDelayMinutes)
	}
	if status.Status != flights.StatusDelayed {
		t.Errorf("status = %q, want delayed", status.Status)
	}
	if status.EstimatedDeparture == nil || status.EstimatedDeparture.Format(time.RFC3339) != "2026-06-01T22:25:00Z" {
		t.Errorf("estimated departure = %v", status.EstimatedDeparture)
	}
}

func TestGetFlightStatusSaysWhereTheFlightIs(t *testing.T) {
	for _, test := range []struct {
		name  string
		extra string
		want  string
	}{
		{"on time", `,"departure_delay": 300`, flights.StatusScheduled},
		{"late", `,"departure_delay": 900`, flights.StatusDelayed},
		{"in the air", `,"departure_delay": 1500, "actual_off": "2026-06-01T22:30:00Z"`, flights.StatusDeparted},
		{"landed", `,"actual_out": "2026-06-01T22:30:00Z", "actual_in": "2026-06-02T10:05:00Z"`, flights.StatusLanded},
		{"cancelled", `,"cancelled": true`, flights.StatusCancelled},
		{"diverted", `,"diverted": true, "actual_out": "2026-06-01T22:30:00Z"`, flights.StatusDiverted},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := serve(t, func(w http.ResponseWriter, r *http.Request) {
				_, _ = w.Write([]byte(statusResponse(test.extra)))
			})
			status, err := flightaware.FlightAware{BaseURL: server.URL}.GetFlightStatus(aa100(1), &flights.FlightInfoProviderConfig{})
			if err != nil {
				t.Fatal(err)
			}
			if status.Status != test.want {
				t.Errorf("status = %q, want %q", status.Status, test.want)
			}
		})
	}
}

func TestGetFlightStatusWhenNoFlightLeavesThatDay(t *testing.T) {
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(statusResponse("")))
	})
	_, err := flightaware.FlightAware{BaseURL: server.URL}.GetFlightStatus(aa100(5), &flights.FlightInfoProviderConfig{})
	if err == nil {
		t.Error("found a flight on a day none leaves")
	}
}

// qf1 is a number that flies Sydney to Singapore and on to London, the later
// leg first, as AeroAPI lists them.
const qf1 = `{"flights": [
  {"ident": "QF1", "scheduled_out": "2026-06-01T15:00:00Z", "scheduled_in": "2026-06-02T05:00:00Z",
   "gate_origin": "B5", "gate_destination": "30",
   "origin": {"code_iata": "SIN", "timezone": "Asia/Singapore"}, "destination": {"code_iata": "LHR", "timezone": "Europe/London"}},
  {"ident": "QF1", "scheduled_out": "2026-06-01T05:00:00Z", "scheduled_in": "2026-06-01T13:00:00Z",
   "gate_origin": "10", "gate_destination": "C1", "departure_delay": 5400, "actual_in": "2026-06-01T14:30:00Z",
   "origin": {"code_iata": "SYD", "timezone": "Australia/Sydney"}, "destination": {"code_iata": "SIN", "timezone": "Asia/Singapore"}}
]}`

func TestGetFlightStatusPicksTheBookedLeg(t *testing.T) {
	server := serve(t, func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(qf1)) })
	at := func(hour int) time.Time { return time.Date(2026, 6, 1, hour, 0, 0, 0, time.UTC) }

	for _, test := range []struct {
		name        string
		leg         flights.Leg
		gate        string
		arrivalGate string
		status      string
	}{
		{"first leg", flights.Leg{Origin: "SYD", Destination: "SIN", Departure: at(15)}, "10", "C1", flights.StatusLanded},
		{"second leg", flights.Leg{Origin: "SIN", Destination: "LHR", Departure: at(23)}, "B5", "30", flights.StatusScheduled},
		{"nearest time when the airports are not known", flights.Leg{Departure: at(16)}, "10", "C1", flights.StatusLanded},
		// landing in Singapore is not arriving in London
		{"booked right through", flights.Leg{Origin: "SYD", Destination: "LHR", Departure: at(15)}, "10", "", flights.StatusDeparted},
	} {
		t.Run(test.name, func(t *testing.T) {
			test.leg.FlightNumber = "QF1"
			status, err := flightaware.FlightAware{BaseURL: server.URL}.GetFlightStatus(test.leg, &flights.FlightInfoProviderConfig{})
			if err != nil {
				t.Fatal(err)
			}
			if status.DepartureGate != test.gate || status.ArrivalGate != test.arrivalGate || status.Status != test.status {
				t.Errorf("status = %+v", status)
			}
		})
	}

	// no status is better than another leg's
	if _, err := (flightaware.FlightAware{BaseURL: server.URL}).GetFlightStatus(
		flights.Leg{FlightNumber: "QF1", Origin: "PER", Destination: "LHR", Departure: at(15)}, &flights.FlightInfoProviderConfig{}); err == nil {
		t.Error("found a flight from an airport the number does not leave")
	}
}

// fakeMeter allows everything until it is told not to.
type fakeMeter struct {
	spent   []flights.Price
	refuses error
	wait    time.Duration
	refused int
}

func (meter *fakeMeter) Spend(_ *flights.FlightInfoProviderConfig, price flights.Price, _ time.Time) error {
	if meter.refuses != nil {
		return meter.refuses
	}
	meter.spent = append(meter.spent, price)
	return nil
}

func (meter *fakeMeter) Refused(wait time.Duration, _ time.Time) {
	meter.refused, meter.wait = meter.refused+1, wait
}

func TestGetFlightPosition(t *testing.T) {
	var path string
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.EscapedPath()
		_, _ = w.Write([]byte(`{"fa_flight_id": "TST1-1-airline-1", "actual_off": "2026-06-01T22:20:00Z", "actual_on": null,
		  "last_position": {"altitude": 350, "groundspeed": 451, "heading": 62, "latitude": 45.5, "longitude": -40.25,
		  "timestamp": "2026-06-02T01:00:00Z", "update_type": "P"}}`))
	})
	provider := flightaware.FlightAware{BaseURL: server.URL}
	answer, err := provider.GetFlightPosition("TST1-1/x", &flights.FlightInfoProviderConfig{})
	if err != nil {
		t.Fatal(err)
	}
	if path != "/flights/TST1-1%2Fx/position" {
		t.Errorf("asked for %s", path)
	}
	want := flights.Position{Point: flights.Point{Latitude: 45.5, Longitude: -40.25}, AltitudeFeet: 35000, SpeedKnots: 451,
		Heading: 62, SeenAt: time.Date(2026, 6, 2, 1, 0, 0, 0, time.UTC), Projected: true}
	if answer.Position == nil || *answer.Position != want || answer.Landed != nil {
		t.Errorf("answer = %+v, position %+v", answer, answer.Position)
	}
}

func TestGetFlightPositionWithoutOne(t *testing.T) {
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"actual_on": "2026-06-02T05:00:00Z", "last_position": null}`))
	})
	answer, err := flightaware.FlightAware{BaseURL: server.URL}.GetFlightPosition("a", &flights.FlightInfoProviderConfig{})
	if err != nil || answer.Position != nil || answer.Landed == nil {
		t.Errorf("answer = %+v, %v", answer, err)
	}
}

// Every kind of request is counted at its price before it is made, and none is
// made that may not be.
func TestEveryRequestIsMetered(t *testing.T) {
	calls := 0
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		calls++
		_, _ = w.Write([]byte(`{}`))
	})
	provider := flightaware.FlightAware{BaseURL: server.URL}
	meter := &fakeMeter{}
	config := &flights.FlightInfoProviderConfig{ApiKey: "k", Meter: meter}
	ask := func() []error {
		_, route := provider.GetFlightRoute("AA100", config, testutil.TimezoneFinder())
		_, status := provider.GetFlightStatus(aa100(1), config)
		_, position := provider.GetFlightPosition("a", config)
		return []error{route, status, position}
	}
	ask()
	if got := fmt.Sprint(meter.spent); got != "[5 5 10]" || calls != 3 {
		t.Errorf("counted %s for %d requests", got, calls)
	}
	meter.refuses = flights.ErrBudgetSpent
	for _, err := range ask() {
		if !flights.NotAsked(err) {
			t.Errorf("err = %v", err)
		}
	}
	meter.refuses, config.ApiKey = nil, " "
	for _, err := range ask() {
		if !flights.NotAsked(err) {
			t.Errorf("without a key: err = %v", err)
		}
	}
	if calls != 3 || len(meter.spent) != 3 {
		t.Errorf("%d requests, %d counted, want 3", calls, len(meter.spent))
	}
}

func TestTooManyRequests(t *testing.T) {
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Retry-After", "90")
		w.WriteHeader(http.StatusTooManyRequests)
	})
	meter := &fakeMeter{}
	_, err := flightaware.FlightAware{BaseURL: server.URL}.GetFlightStatus(aa100(1), &flights.FlightInfoProviderConfig{ApiKey: "k", Meter: meter})
	if !flights.NotAsked(err) || meter.refused != 1 || meter.wait != 90*time.Second {
		t.Errorf("err = %v, meter %+v", err, meter)
	}
}

// Errors end up in the log.
func TestErrorsCarryNeitherTheKeyNorTheAnswer(t *testing.T) {
	const key = "very-secret-key"
	answer := func(status int) string {
		return serve(t, func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`"the key ` + r.Header.Get("x-apikey") + ` is no good`))
		}).URL
	}
	for _, base := range []string{answer(401), answer(500), answer(200), "http://127.0.0.1:1", "::bad"} {
		for _, apiKey := range []string{key, key + "\n"} {
			provider, config := flightaware.FlightAware{BaseURL: base}, &flights.FlightInfoProviderConfig{ApiKey: apiKey}
			_, status := provider.GetFlightStatus(aa100(1), config)
			_, position := provider.GetFlightPosition("a", config)
			_, route := provider.GetFlightRoute("AA100", config, testutil.TimezoneFinder())
			for _, err := range []error{status, position, route} {
				if err == nil || strings.Contains(err.Error(), "secret") || strings.Contains(err.Error(), "no good") {
					t.Errorf("%s: err = %v", base, err)
				}
			}
		}
	}
}

// A flight number typed by someone cannot ask for more pages, which cost more.
func TestAFlightNumberCannotChangeTheRequest(t *testing.T) {
	server := serve(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.RawQuery != "ident_type=designator" {
			t.Errorf("query = %s", r.URL.RawQuery)
		}
	})
	_, _ = flightaware.FlightAware{BaseURL: server.URL}.GetFlightRoute("AA1?max_pages=40&x=", &flights.FlightInfoProviderConfig{}, testutil.TimezoneFinder())
}
