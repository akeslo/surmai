package adsb

import (
	"backend/flights"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCallSign(t *testing.T) {
	for number, want := range map[string]string{
		"B6 417": "JBU417", "b6417": "JBU417", "B6-0417": "JBU417", "DL42": "DAL42", "9E4567": "EDV4567",
		"JBU417": "JBU417", "UA 12A": "UAL12A",
		// nothing is sent for what is not a flight of a known airline
		"ZZ123": "", "417": "", "": "", "B6": "", "HELLO WORLD": "", "B6/../417": "",
	} {
		if got := CallSign(number); got != want {
			t.Errorf("CallSign(%q) = %q, want %q", number, got, want)
		}
	}
}

// An invented flight between two real airports about 1700 km apart.
var (
	boston  = flights.Point{Latitude: 42.3643, Longitude: -71.0052}
	atlanta = flights.Point{Latitude: 33.6367, Longitude: -84.4281}
	halfway = flights.Point{Latitude: 35.4, Longitude: -76.5}
	leaves  = time.Date(2096, 6, 1, 14, 0, 0, 0, time.UTC)
	lands   = leaves.Add(3 * time.Hour)
)

func testLeg() flights.Leg {
	return flights.Leg{
		FlightNumber: "B6 9417", Departure: leaves.Add(-4 * time.Hour), Origin: "BOS", Destination: "ATL",
		Departs: leaves, Arrives: lands, OriginAt: &boston, DestinationAt: &atlanta,
	}
}

// sky is a feed that knows of the aircraft a test puts there.
type sky struct {
	t        *testing.T
	provider Provider
	now      time.Time
	body     string
	code     int
	header   map[string]string
	asked    int
	paths    []string
}

func newSky(t *testing.T) *sky {
	s := &sky{t: t, now: leaves, body: `{"ac":[]}`, code: http.StatusOK, header: map[string]string{}}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.asked++
		s.paths = append(s.paths, r.URL.String())
		for key, value := range s.header {
			w.Header().Set(key, value)
		}
		w.WriteHeader(s.code)
		_, _ = w.Write([]byte(s.body))
	}))
	t.Cleanup(server.Close)
	tracks := NewTracks()
	tracks.gate.sleep = func(wait time.Duration) { s.now = s.now.Add(wait) }
	s.provider = Provider{BaseURL: server.URL, Tracks: tracks, Now: func() time.Time { return s.now }}
	return s
}

func (s *sky) plane(at flights.Point, altitude string, knots int) {
	s.body = fmt.Sprintf(`{"ac":[{"flight":"JBU9417 ","lat":%f,"lon":%f,"alt_baro":%s,"gs":%d,"track":210,"seen_pos":2}]}`,
		at.Latitude, at.Longitude, altitude, knots)
}

func (s *sky) nothing() { s.body = `{"ac":[]}` }

func (s *sky) look(at time.Duration) *flights.FlightStatus {
	s.t.Helper()
	s.now = leaves.Add(at)
	status, err := s.provider.GetFlightStatus(testLeg(), nil)
	if err != nil {
		s.t.Fatalf("at %s: %v", at, err)
	}
	return status
}

func near(point flights.Point, latitude float64) flights.Point {
	return flights.Point{Latitude: point.Latitude + latitude, Longitude: point.Longitude}
}

func TestAFlightFromGateToGate(t *testing.T) {
	s := newSky(t)

	if status := s.look(-50 * time.Minute); status.Status != flights.StatusUnknown || status.Position != nil {
		t.Errorf("before it is heard: %+v", status)
	}

	s.plane(boston, `"ground"`, 0)
	if status := s.look(-10 * time.Minute); status.Status != flights.StatusScheduled || !status.Position.OnGround {
		t.Errorf("at its gate: %+v", status)
	}
	if status := s.look(25 * time.Minute); status.Status != flights.StatusDelayed || status.DepartureDelayMinutes != 25 {
		t.Errorf("still at its gate: %+v", status)
	}

	s.plane(near(boston, -0.2), "4000", 220)
	status := s.look(40 * time.Minute)
	if status.Status != flights.StatusDeparted || status.ActualDeparture == nil || status.DepartureDelayMinutes != 28 {
		t.Errorf("after take-off: %+v", status)
	}

	s.plane(halfway, "36000", 450)
	status = s.look(100 * time.Minute)
	if status.Status != flights.StatusDeparted || status.Position.AltitudeFeet != 36000 || status.Source != "adsb.lol" || !status.Estimated {
		t.Errorf("under way: %+v", status)
	}
	if left := status.EstimatedArrival.Sub(s.now); left < 60*time.Minute || left > 95*time.Minute {
		t.Errorf("expected to land in %s", left)
	}

	// out of hearing over the sea: it is still under way, where it was last heard
	s.nothing()
	if status = s.look(120 * time.Minute); status.Status != flights.StatusDeparted || s.now.Sub(status.Position.SeenAt) < 19*time.Minute {
		t.Errorf("out of hearing: %+v", status)
	}

	s.plane(atlanta, `"ground"`, 15)
	status = s.look(200 * time.Minute)
	if status.Status != flights.StatusLanded || status.ActualArrival == nil || status.ArrivalDelayMinutes < 15 {
		t.Errorf("on the ground: %+v", status)
	}
	asked := s.asked
	if status = s.look(210 * time.Minute); status.Status != flights.StatusLanded || s.asked != asked {
		t.Error("a flight that landed is not looked up again")
	}
	for _, path := range s.paths {
		if path != "/v2/callsign/JBU9417" {
			t.Errorf("only the call sign may be sent, not %q", path)
		}
	}
	if status.DepartureGate+status.ArrivalGate+status.DepartureTerminal+status.ArrivalTerminal+status.BaggageClaim != "" {
		t.Error("a signal says nothing about gates and terminals")
	}
}

func TestAnAircraftThatDropsOutOnItsApproachHasLanded(t *testing.T) {
	s := newSky(t)
	s.plane(near(atlanta, 0.1), "1500", 140)
	if status := s.look(3 * time.Hour); status.Status != flights.StatusDeparted {
		t.Errorf("on its approach: %+v", status)
	}
	s.nothing()
	if status := s.look(3*time.Hour + 2*time.Minute); status.Status != flights.StatusDeparted {
		t.Errorf("two minutes later: %+v", status)
	}
	if status := s.look(3*time.Hour + 8*time.Minute); status.Status != flights.StatusLanded {
		t.Errorf("after it dropped out: %+v", status)
	}
}

func TestSilenceIsNoNews(t *testing.T) {
	s := newSky(t)
	// Not heard at all: nothing is claimed, least of all that it is late or cancelled
	if status := s.look(2 * time.Hour); status.Status != flights.StatusUnknown || status.DepartureDelayMinutes != 0 {
		t.Errorf("never heard: %+v", status)
	}
	// Lost far from anywhere and long overdue
	s.plane(halfway, "36000", 450)
	s.look(100 * time.Minute)
	s.nothing()
	if status := s.look(5 * time.Hour); status.Status != flights.StatusUnknown {
		t.Errorf("long overdue: %+v", status)
	}
}

func TestOtherAircraftWithTheCallSign(t *testing.T) {
	london := flights.Point{Latitude: 51.47, Longitude: -0.45}
	for name, test := range map[string]struct {
		at       flights.Point
		altitude string
		when     time.Duration
	}{
		"far off the route":                       {london, "36000", time.Hour},
		"in the air before it leaves":             {halfway, "36000", -40 * time.Minute},
		"on the ground where it lands, too early": {atlanta, `"ground"`, 0},
		"on the ground somewhere else":            {london, `"ground"`, 0},
	} {
		s := newSky(t)
		s.plane(test.at, test.altitude, 400)
		if status := s.look(test.when); status.Status != flights.StatusUnknown || status.Position != nil {
			t.Errorf("%s: %+v", name, status)
		}
	}
}

func TestAFlightIsLookedUpAroundItsTimeOnly(t *testing.T) {
	s := newSky(t)
	for _, at := range []time.Duration{-25 * time.Hour, -2 * time.Hour, 16 * time.Hour, 48 * time.Hour} {
		s.now = leaves.Add(at)
		if _, err := s.provider.GetFlightStatus(testLeg(), nil); !errors.Is(err, flights.ErrNothingKnown) {
			t.Errorf("at %s: %v", at, err)
		}
	}
	other := testLeg()
	other.FlightNumber = "ZZ1"
	s.now = leaves
	if _, err := s.provider.GetFlightStatus(other, nil); !errors.Is(err, flights.ErrNothingKnown) {
		t.Errorf("an unknown airline: %v", err)
	}
	if s.asked != 0 {
		t.Errorf("asked %d times, want none", s.asked)
	}
}

func TestRequestsAreFarApartAndFew(t *testing.T) {
	s := newSky(t)
	s.look(0)
	start := s.now
	if _, err := s.provider.GetFlightStatus(testLeg(), nil); err != nil {
		t.Fatal(err)
	}
	if waited := s.now.Sub(start); waited < time.Second {
		t.Errorf("the next request came after %s", waited)
	}

	// Someone who asks every ten seconds for an hour
	for i := range 360 {
		s.look(time.Duration(i) * 10 * time.Second)
	}
	if s.asked > perHour {
		t.Errorf("asked %d times in an hour, want at most %d", s.asked, perHour)
	}
}

func TestADayHasALimit(t *testing.T) {
	g := newGate()
	now := leaves
	g.sleep = func(wait time.Duration) { now = now.Add(wait) }
	entered := 0
	for range 24 * 60 {
		if g.enter("adsb.lol", func() time.Time { return now }) == nil {
			entered++
		}
		now = now.Add(time.Minute - time.Second)
	}
	if entered > perDay {
		t.Errorf("asked %d times in a day, want at most %d", entered, perDay)
	}
}

func TestErrorsPauseTheFeed(t *testing.T) {
	s := newSky(t)
	try := func(at time.Duration) { s.now = leaves.Add(at); _, _ = s.provider.GetFlightStatus(testLeg(), nil) }

	s.code = http.StatusInternalServerError
	try(0)
	try(4 * time.Minute)
	if s.asked != 1 {
		t.Errorf("asked %d times within 5 minutes of an error, want 1", s.asked)
	}
	try(6 * time.Minute)
	try(14 * time.Minute)
	if s.asked != 2 {
		t.Errorf("asked %d times, want the second pause to be longer", s.asked)
	}

	// as long as the feed says
	s.code, s.header["Retry-After"] = http.StatusTooManyRequests, "5400"
	try(20 * time.Minute)
	try(100 * time.Minute)
	if s.asked != 3 {
		t.Errorf("asked %d times, want it to wait as long as it was told", s.asked)
	}
	s.code = http.StatusOK
	try(111 * time.Minute)
	if s.asked != 4 {
		t.Errorf("asked %d times, want it to go on after the pause", s.asked)
	}
}

func TestAnswersThatMakeNoSense(t *testing.T) {
	for _, body := range []string{"", "<html>", `{"ac":[{"flight":"JBU9417"}]}`, `{"ac":` + strings.Repeat("[", 100), `{"ac":null}`} {
		s := newSky(t)
		s.body = body
		s.now = leaves
		status, err := s.provider.GetFlightStatus(testLeg(), nil)
		if err == nil && status.Position != nil {
			t.Errorf("%q gave a position", body)
		}
	}
}

func TestAFlightThatLeavesHoursLateIsStillFound(t *testing.T) {
	// The feed knows nothing until it is in the air, long after it should have landed
	s := newSky(t)
	for at := -time.Hour; at < 9*time.Hour; at += 10 * time.Minute {
		if status := s.look(at); status.Status != flights.StatusUnknown {
			t.Fatalf("at %s: %+v", at, status)
		}
	}
	s.plane(near(boston, -0.2), "4000", 220)
	if status := s.look(9 * time.Hour); status.Status != flights.StatusDeparted || status.DepartureDelayMinutes < 500 {
		t.Errorf("after take-off: %+v", status)
	}
	s.plane(atlanta, `"ground"`, 15)
	if status := s.look(12 * time.Hour); status.Status != flights.StatusLanded {
		t.Errorf("on the ground: %+v", status)
	}
}

func TestNoLandingIsMadeUp(t *testing.T) {
	for name, test := range map[string]struct {
		at       flights.Point
		altitude string
	}{
		"at cruise height":                     {halfway, "36000"},
		"at cruise height over its airport":    {near(atlanta, 0.1), "36000"},
		"high on the way in":                   {near(atlanta, 0.5), "9000"},
		"low, but far away":                    {near(atlanta, 0.8), "2000"},
		"so low that it lands somewhere else":  {near(atlanta, 0.3), "600"},
		"just after take-off, near its origin": {near(boston, -0.1), "3000"},
	} {
		s := newSky(t)
		s.plane(test.at, test.altitude, 250)
		s.look(2 * time.Hour)
		s.nothing()
		for at := 2 * time.Hour; at < 6*time.Hour; at += 2 * time.Minute {
			if status := s.look(at); status.Status == flights.StatusLanded {
				t.Errorf("%s: landed at %s", name, at)
				break
			}
		}
	}
}

func TestAFeedThatFailsIsNoSilence(t *testing.T) {
	s := newSky(t)
	s.plane(near(atlanta, 0.1), "1500", 140)
	s.look(3 * time.Hour)
	s.code = http.StatusBadGateway
	if status := s.look(3*time.Hour + 20*time.Minute); status.Status != flights.StatusDeparted {
		t.Errorf("while the feed is down: %+v", status)
	}
	s.code = http.StatusOK
	s.nothing()
	if status := s.look(3*time.Hour + 30*time.Minute); status.Status != flights.StatusLanded {
		t.Errorf("once it works again: %+v", status)
	}
}

func TestARestartOnTheWay(t *testing.T) {
	s := newSky(t)
	restart := func() {
		saved := s.provider.Seen(testLeg())
		if saved == nil {
			t.Fatal("nothing to go on with")
		}
		s.provider.Tracks = NewTracks()
		s.provider.Tracks.gate.sleep = func(time.Duration) {}
		if s.provider.Seen(testLeg()) != nil {
			t.Fatal("something is known after a restart")
		}
		s.provider.Recall(testLeg(), saved)
	}
	if s.look(0); s.provider.Seen(testLeg()) != nil {
		t.Error("nothing was seen yet")
	}
	s.plane(boston, `"ground"`, 0)
	s.look(10 * time.Minute)
	restart()
	s.plane(near(boston, -0.2), "4000", 220)
	s.look(30 * time.Minute)
	restart()
	s.nothing()
	if status := s.look(40 * time.Minute); status.Status != flights.StatusDeparted || status.ActualDeparture == nil {
		t.Errorf("after take-off: %+v", status)
	}
	// Down while it lands, with its approach the last there was
	s.plane(near(atlanta, 0.1), "1500", 140)
	s.look(3 * time.Hour)
	restart()
	s.nothing()
	if status := s.look(3*time.Hour + 30*time.Minute); status.Status != flights.StatusLanded {
		t.Errorf("landed in between: %+v", status)
	}
	restart()
	if status := s.look(4 * time.Hour); status.Status != flights.StatusLanded {
		t.Errorf("after it landed: %+v", status)
	}
	for _, saved := range []string{"", "null", "{}", "[1]", `{"airborne":true}`} {
		empty := Provider{Tracks: NewTracks(), Now: s.provider.Now}
		if empty.Recall(testLeg(), []byte(saved)); empty.Seen(testLeg()) != nil {
			t.Errorf("%q was taken for a flight", saved)
		}
	}
}

func TestAnAircraftOnTheGroundThatSendsAnAltitude(t *testing.T) {
	s := newSky(t)
	s.plane(boston, "150", 12)
	if status := s.look(5 * time.Minute); status.Status != flights.StatusScheduled {
		t.Errorf("rolling: %+v", status)
	}
	// Without a speed there is no telling
	s.body = strings.Replace(s.body, `"gs":12,`, "", 1)
	if status := s.look(7 * time.Minute); status.Status != flights.StatusDeparted {
		t.Errorf("without a speed: %+v", status)
	}
}

func TestYesterdaysFlightIsAnother(t *testing.T) {
	s := newSky(t)
	s.plane(near(atlanta, 0.5), "9000", 300)
	if status := s.look(10 * time.Minute); status.Status != flights.StatusUnknown {
		t.Errorf("nearly there ten minutes after it was to leave: %+v", status)
	}
	s.plane(atlanta, `"ground"`, 10)
	if status := s.look(40 * time.Minute); status.Status != flights.StatusUnknown {
		t.Errorf("there after 40 minutes: %+v", status)
	}
}
