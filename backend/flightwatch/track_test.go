package flightwatch_test

import (
	"backend/flights/adsb"
	"backend/flightwatch"
	"backend/testutil"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// A spot is where the aircraft of a test is heard, from a time after it should
// have left until the next spot.
type spot struct {
	from                time.Duration
	latitude, longitude float64
	altitude            string // empty: it is not heard
}

// The way from New York to London, JFK to LHR.
var (
	atGate   = spot{0, 40.64, -73.78, `"ground"`}
	climbing = spot{0, 40.80, -73.40, "6000"}
	cruising = spot{0, 52.0, -35.0, "36000"}
	final    = spot{0, 51.48, -0.35, "1200"}
	arrived  = spot{0, 51.47, -0.45, `"ground"`}
	unheard  = spot{}
)

func (s spot) at(from time.Duration) spot { s.from = from; return s }

// follows has the free provider watch the flights of a day.
type follows struct {
	*day
	path  []spot
	down  bool
	asked atomic.Int32
	feed  string
}

func newFollows(t *testing.T, path ...spot) *follows {
	f := &follows{day: newDay(t, 0), path: path}
	adsb.Forget()
	t.Cleanup(adsb.Forget)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.asked.Add(1)
		if f.down {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		now := unheard
		for _, each := range f.path {
			if f.now.Sub(f.leaves) >= each.from {
				now = each
			}
		}
		if now.altitude == "" {
			_, _ = w.Write([]byte(`{"ac":[]}`))
			return
		}
		_, _ = fmt.Fprintf(w, `{"ac":[{"flight":%q,"lat":%f,"lon":%f,"alt_baro":%s,"gs":200,"seen_pos":1}]}`,
			r.URL.Path[len("/v2/callsign/"):], now.latitude, now.longitude, now.altitude)
	}))
	t.Cleanup(server.Close)
	f.feed = server.URL
	f.alerts(true)
	f.now = f.leaves.Add(-90 * time.Minute)
	return f
}

func (f *follows) alerts(on bool) {
	testutil.SetSetting(f.t, f.app, "flight_info_provider", map[string]any{"enabled": true, "provider": "adsb",
		"baseUrl": f.feed, "alerts": on})
}

func (f *follows) fly(user *core.Record, number string) *core.Record {
	flight := f.book(testutil.CreateTrip(f.t, f.app, user, nil), number)
	metadata, _ := json.Marshal(map[string]any{"flightNumber": number,
		"origin":      map[string]any{"iataCode": "JFK", "latitude": "40.6398", "longitude": "-73.7789"},
		"destination": map[string]any{"iataCode": "LHR", "latitude": "51.4706", "longitude": "-0.4619"}})
	flight.Set("metadata", string(metadata))
	if err := f.app.Save(flight); err != nil {
		f.t.Fatal(err)
	}
	return flight
}

// to lets time go by until this long after the flight should have left, with
// both jobs running.
func (f *follows) to(after time.Duration) {
	for end := f.leaves.Add(after); f.now.Before(end); {
		f.now = f.now.Add(time.Minute)
		flightwatch.Track(f.app, func() time.Time { return f.now })
		if f.now.Minute()%5 == 0 {
			flightwatch.Run(f.app, func() time.Time { return f.now })
		}
	}
}

// expectLast checks the notice there is, and how many went to phones in all:
// newer ones take the place of older ones.
func (f *follows) expectLast(user *core.Record, pushes int32, want ...string) {
	f.t.Helper()
	f.expect(user, want...)
	f.pushed(pushes)
}

func TestTakeOffAndLandingAreToldOnce(t *testing.T) {
	f := newFollows(t, atGate.at(-time.Hour), climbing.at(20*time.Minute), cruising.at(3*time.Hour), final.at(400*time.Minute), arrived.at(405*time.Minute), unheard.at(420*time.Minute))
	ada := testutil.CreateUser(t, f.app, "ada@example.com")
	f.phone(ada)
	flight := f.fly(ada, "B6 9001")
	f.to(19 * time.Minute)
	f.expectLast(ada, 0)
	f.to(30 * time.Minute)
	if told := f.told(ada); len(told) != 1 || !strings.HasPrefix(told[0], "B69001 JFK → LHR took off | Arrives about ") {
		t.Errorf("after take-off: %q", told)
	}
	f.pushed(1)
	f.to(399 * time.Minute)
	f.pushed(1)
	f.to(20 * time.Hour)
	// 13:20 in New York and 405 minutes, in London
	f.expectLast(ada, 2, "B69001 JFK → LHR landed | At about "+f.leaves.Add(405*time.Minute).In(london(t)).Format("15:04"))
	record, _ := f.app.FindFirstRecordByData("notifications", "userId", ada.Id)
	if record.GetString("kind") != "flight_landed" || record.GetString("link") != "/trips/"+flight.GetString("trip") {
		t.Errorf("the notice is %s to %s", record.GetString("kind"), record.GetString("link"))
	}
	if got := f.asked.Load(); got > 400 {
		t.Errorf("the feed was asked %d times, it allows 500 a day", got)
	}
}

func london(t *testing.T) *time.Location {
	zone, err := time.LoadLocation("Europe/London")
	if err != nil {
		t.Fatal(err)
	}
	return zone
}

func TestALateFlightWithAFeedThatStartsLateAndHasGaps(t *testing.T) {
	late := 5 * time.Hour
	f := newFollows(t, unheard, climbing.at(late), unheard.at(late+10*time.Minute), cruising.at(late+3*time.Hour), unheard.at(late+4*time.Hour), final.at(late+7*time.Hour), unheard.at(late+7*time.Hour+3*time.Minute))
	ada := testutil.CreateUser(t, f.app, "ada@example.com")
	f.phone(ada)
	f.fly(ada, "B6 9002")
	f.to(late - time.Minute)
	f.expectLast(ada, 0)
	f.to(late + 9*time.Minute)
	f.pushed(1)
	f.to(late + 7*time.Hour + 2*time.Minute)
	f.pushed(1) // hours of silence over the ocean are no landing
	f.to(late + 7*time.Hour + 15*time.Minute)
	if told := f.told(ada); len(told) != 1 || !strings.HasPrefix(told[0], "B69002 JFK → LHR landed | At about ") {
		t.Errorf("after it dropped out: %q", told)
	}
	f.to(late + 20*time.Hour)
	f.pushed(2)
}

func TestSilenceAtCruiseHeightIsNoLanding(t *testing.T) {
	f := newFollows(t, climbing.at(10*time.Minute), cruising.at(3*time.Hour), unheard.at(4*time.Hour))
	ada := testutil.CreateUser(t, f.app, "ada@example.com")
	f.phone(ada)
	f.fly(ada, "B6 9003")
	f.to(24 * time.Hour)
	f.pushed(1)
}

func TestARestartRepeatsAndForgetsNothing(t *testing.T) {
	f := newFollows(t, atGate.at(-time.Hour), climbing.at(15*time.Minute), unheard.at(25*time.Minute), cruising.at(3*time.Hour), final.at(400*time.Minute), unheard.at(402*time.Minute))
	ada := testutil.CreateUser(t, f.app, "ada@example.com")
	f.phone(ada)
	f.fly(ada, "B6 9004")
	restart := func() { adsb.Forget(); flightwatch.ForgetAnswers() }
	for _, at := range []time.Duration{10, 17, 30, 200, 300, 401, 403, 420, 500} {
		f.to(at * time.Minute)
		restart()
	}
	f.to(12 * time.Hour)
	f.pushed(2)
	if told := f.told(ada); len(told) != 1 || !strings.HasPrefix(told[0], "B69004 JFK → LHR landed | At about ") {
		t.Errorf("told %q", told)
	}
}

func TestAServerThatWasDownDoesNotTellOldNews(t *testing.T) {
	f := newFollows(t, climbing.at(10*time.Minute), arrived.at(405*time.Minute))
	ada := testutil.CreateUser(t, f.app, "ada@example.com")
	f.phone(ada)
	f.fly(ada, "B6 9005")
	// It starts when the flight is on the ground: the landing is news, the take-off is not
	f.now = f.leaves.Add(410 * time.Minute)
	f.to(420 * time.Minute)
	f.pushed(1)
	if told := f.told(ada); len(told) != 1 || !strings.HasPrefix(told[0], "B69005 JFK → LHR landed | At about ") {
		t.Errorf("told %q", told)
	}
}

func TestTrackedAlertsAreAChoice(t *testing.T) {
	f := newFollows(t, climbing.at(10*time.Minute), cruising.at(3*time.Hour))
	f.alerts(false)
	ada := testutil.CreateUser(t, f.app, "ada@example.com")
	bea := testutil.CreateUser(t, f.app, "bea@example.com")
	f.phone(ada, "flights")
	f.fly(ada, "B6 9006")
	f.fly(ada, "B6 9006") // on another of her trips
	f.fly(bea, "B6 9006")
	f.to(30 * time.Minute)
	f.expectLast(ada, 0)
	f.alerts(true)
	f.to(40 * time.Minute)
	// In the app, though not on the phone she turned flights off for
	if len(f.told(ada)) != 1 || len(f.told(bea)) != 1 {
		t.Errorf("told %q and %q", f.told(ada), f.told(bea))
	}
	f.pushed(0)
}

func TestTrackedStateIsNotForThePaidProvider(t *testing.T) {
	f := newFollows(t, climbing.at(-10*time.Minute))
	ada := testutil.CreateUser(t, f.app, "ada@example.com")
	f.phone(ada)
	f.fly(ada, "B6 9007")
	f.to(-5 * time.Minute)
	f.pushed(1)
	f.day.follow(true, 0)
	f.set(map[string]any{"gate_origin": "B1"})
	asked := f.asked.Load()
	f.to(10 * time.Minute)
	if told := f.told(ada); len(told) != 1 || told[0] != "B69007 JFK → LHR: gate B1 | Leaves 13:20" {
		t.Errorf("told %q", told)
	}
	if f.asked.Load() != asked {
		t.Error("the feed was asked while another provider is chosen")
	}
	f.pushed(2)
}
