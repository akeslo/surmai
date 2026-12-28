package flightwatch_test

import (
	"backend/flights"
	"backend/flightwatch"
	"backend/settings"
	"backend/testutil"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// aeroAPI stands in for FlightAware's service, with one flight.
type aeroAPI struct {
	*httptest.Server
	lock      sync.Mutex
	flight    map[string]any
	position  map[string]any
	code      int // what it answers instead, when not 0
	statuses  int
	positions int
}

func (d *day) aero(budget float64, alerts bool) *aeroAPI {
	d.t.Helper()
	fake := &aeroAPI{flight: d.flight, position: map[string]any{}}
	d.flight["fa_flight_id"] = "invented-1"
	fake.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fake.lock.Lock()
		defer fake.lock.Unlock()
		var answer any = map[string]any{"flights": []any{fake.flight}}
		switch {
		case r.URL.Path == "/flights/invented-1/position":
			fake.positions++
			answer = fake.position
		case strings.HasPrefix(r.URL.Path, "/flights/"):
			fake.statuses++
		default:
			d.t.Errorf("asked for %s", r.URL)
		}
		if fake.code != 0 {
			w.WriteHeader(fake.code)
			return
		}
		_ = json.NewEncoder(w).Encode(answer)
	}))
	d.t.Cleanup(fake.Close)
	testutil.SetSetting(d.t, d.app, "flight_info_provider", map[string]any{"enabled": true, "provider": "flightaware",
		"apiKey": "k", "baseUrl": fake.URL, "alerts": alerts, "monthlyBudget": budget})
	return fake
}

func (fake *aeroAPI) set(values map[string]any) {
	fake.lock.Lock()
	defer fake.lock.Unlock()
	for name, value := range values {
		if at, ok := value.(time.Time); ok {
			value = at.Format(time.RFC3339)
		}
		fake.flight[name] = value
	}
}

func (fake *aeroAPI) at(seen time.Time) {
	fake.lock.Lock()
	defer fake.lock.Unlock()
	fake.position = map[string]any{"actual_on": nil, "last_position": map[string]any{"altitude": 350, "groundspeed": 450,
		"heading": 60, "latitude": 45.0, "longitude": -40.0, "timestamp": seen.Format(time.RFC3339), "update_type": "A"}}
}

func (fake *aeroAPI) answers(code int) {
	fake.lock.Lock()
	defer fake.lock.Unlock()
	fake.code = code
}

func (d *day) view(flight *core.Record) *flights.FlightStatus {
	d.t.Helper()
	booking, ok := flightwatch.BookingFrom(flight)
	if !ok {
		d.t.Fatal("not a flight")
	}
	status, err := flightwatch.View(d.app, booking, d.now)
	if err != nil {
		d.t.Fatal(err)
	}
	return status
}

// minutes lets time go by with everything that runs on a server, and with
// people looking at the trip all the time when flight is given.
func (d *day) minutes(count int, flight *core.Record, each func()) {
	clock := func() time.Time { return d.now }
	for i := range count {
		d.now = d.now.Add(time.Minute)
		if i%5 == 0 {
			flightwatch.Run(d.app, clock)
		}
		flightwatch.Track(d.app, clock)
		if flight != nil {
			d.view(flight)
			d.view(flight)
		}
		if each != nil {
			each()
		}
	}
}

func (fake *aeroAPI) expect(t testing.TB, what string, statuses, positions int) {
	t.Helper()
	if fake.statuses != statuses || fake.positions != positions {
		t.Errorf("%s: %d status and %d position lookups, want %d and %d", what, fake.statuses, fake.positions, statuses, positions)
	}
}

func TestThePositionIsAskedForInTheAirOnly(t *testing.T) {
	d := newDay(t, 0)
	fake := d.aero(4, false)
	flight := d.book(testutil.CreateTrip(t, d.app, testutil.CreateUser(t, d.app, "ada@example.com"), nil), "PA100")

	d.now = d.leaves.Add(-30 * time.Minute)
	if status := d.view(flight); status.Status != flights.StatusScheduled || status.Position != nil || status.Source != "FlightAware" || status.NoLiveData {
		t.Errorf("before it leaves: %+v", status)
	}
	// Off its gate and not in the air yet
	fake.set(map[string]any{"actual_out": d.leaves})
	d.now = d.leaves.Add(5 * time.Minute)
	if status := d.view(flight); status.Status != flights.StatusDeparted {
		t.Errorf("off its gate: %+v", status)
	}
	fake.expect(t, "on the ground", 2, 0)

	fake.set(map[string]any{"actual_off": d.leaves.Add(12 * time.Minute)})
	d.now = d.leaves.Add(20 * time.Minute)
	seen := d.now.Add(-time.Minute)
	fake.at(seen)
	status := d.view(flight)
	if status.Position == nil || status.Position.AltitudeFeet != 35000 || !status.Position.SeenAt.Equal(seen.Truncate(time.Second)) || status.Estimated {
		t.Errorf("in the air: %+v", status)
	}
	fake.expect(t, "in the air", 3, 1)

	// Nobody looks, so nobody pays
	d.minutes(60, nil, nil)
	fake.expect(t, "nobody looks", 3, 1)
	// Two people look for an hour
	d.minutes(60, flight, nil)
	fake.expect(t, "two look for an hour", 5, 13)

	// The position knows of the landing first
	fake.lock.Lock()
	fake.position["actual_on"] = d.now.Format(time.RFC3339)
	fake.lock.Unlock()
	d.now = d.now.Add(5 * time.Minute)
	if status := d.view(flight); status.Status != flights.StatusLanded || status.ActualArrival == nil {
		t.Errorf("after landing: %+v", status)
	}
	positions := fake.positions
	d.minutes(60, flight, nil)
	if fake.positions != positions {
		t.Errorf("%d positions of a flight that has landed", fake.positions-positions)
	}
}

func TestACancelledFlightHasNoPosition(t *testing.T) {
	d := newDay(t, 0)
	fake := d.aero(4, false)
	flight := d.book(testutil.CreateTrip(t, d.app, testutil.CreateUser(t, d.app, "ada@example.com"), nil), "PA110")
	fake.set(map[string]any{"cancelled": true, "actual_off": d.leaves})
	fake.at(d.leaves)
	d.now = d.leaves.Add(time.Hour)
	if status := d.view(flight); status.Status != flights.StatusCancelled || status.Position != nil {
		t.Errorf("status = %+v", status)
	}
	fake.expect(t, "cancelled", 1, 0)
}

func TestWithoutAnAnswerTheLastOneStaysWithItsTime(t *testing.T) {
	d := newDay(t, 0)
	fake := d.aero(4, false)
	flight := d.book(testutil.CreateTrip(t, d.app, testutil.CreateUser(t, d.app, "ada@example.com"), nil), "PA120")
	fake.answers(http.StatusBadGateway)
	d.now = d.leaves.Add(-2 * time.Hour)
	if status := d.view(flight); status.Status != flights.StatusUnknown || !status.NoLiveData {
		t.Errorf("nothing is known: %+v", status)
	}

	fake.answers(0)
	fake.set(map[string]any{"gate_origin": "B1"})
	d.now = d.now.Add(10 * time.Minute)
	known := d.now
	if status := d.view(flight); status.DepartureGate != "B1" || status.NoLiveData {
		t.Errorf("status = %+v", status)
	}
	for _, code := range []int{http.StatusBadGateway, http.StatusTooManyRequests} {
		fake.answers(code)
		d.now = d.now.Add(15 * time.Minute)
		status := d.view(flight)
		if status.DepartureGate != "B1" || !status.NoLiveData || !status.CheckedAt.Equal(known) {
			t.Errorf("after %d: %+v", code, status)
		}
	}
	asked := fake.statuses
	d.view(flight)
	if fake.statuses != asked {
		t.Error("asked again right after it had too many requests")
	}
}

// The budget holds whoever asks: pages for status and position, and the watch.
func TestTheBudgetHoldsForEveryPath(t *testing.T) {
	d := newDay(t, 0)
	ada := testutil.CreateUser(t, d.app, "ada@example.com")
	d.phone(ada)
	fake := d.aero(0.1, true)
	flight := d.book(testutil.CreateTrip(t, d.app, ada, nil), "PA130")
	d.now = d.leaves.Add(-30 * time.Minute)
	fake.at(d.now)
	d.minutes(30, flight, nil)
	fake.set(map[string]any{"actual_out": d.leaves, "actual_off": d.leaves})
	d.minutes(300, flight, nil)

	cost := fake.statuses*5 + fake.positions*10
	if cost > 100 || cost < 95 {
		t.Errorf("%d status and %d position lookups cost %d, want up to 100", fake.statuses, fake.positions, cost)
	}
	month := settings.FlightLookupsCost(d.app, d.now)
	if d.now.UTC().Month() == d.leaves.Add(-30*time.Minute).UTC().Month() && int(month) != cost {
		t.Errorf("%d was counted, want %d", month, cost)
	}
	if status := d.view(flight); !status.NoLiveData || status.Position == nil {
		t.Errorf("after the budget: %+v", status)
	}
}

// One flight from the day before to its baggage claim, with alerts on and a
// trip page open the whole time.
func TestWhatOneFlightCosts(t *testing.T) {
	for name, looks := range map[string]bool{"alerts only": false, "a page open all the time": true} {
		t.Run(name, func(t *testing.T) {
			d := newDay(t, 0)
			ada := testutil.CreateUser(t, d.app, "ada@example.com")
			d.phone(ada)
			fake := d.aero(1000, true)
			// 3 hours in the air
			lands := d.leaves.Add(3 * time.Hour)
			fake.set(map[string]any{"scheduled_in": lands, "estimated_in": lands, "gate_origin": "B1"})
			number := "PA140"
			if looks {
				number = "PA141"
			}
			flight := d.book(testutil.CreateTrip(t, d.app, ada, nil), number)
			flight.Set("arrivalTime", lands)
			if err := d.app.Save(flight); err != nil {
				t.Fatal(err)
			}
			page := flight
			if !looks {
				page = nil
			}
			d.now = d.leaves.Add(-24 * time.Hour)
			d.minutes(24*60, page, nil)
			fake.set(map[string]any{"actual_out": d.leaves, "actual_off": d.leaves.Add(10 * time.Minute)})
			d.minutes(180, page, func() { fake.at(d.now) })
			fake.set(map[string]any{"actual_on": lands, "actual_in": lands, "baggage_claim": "6"})
			d.minutes(180, page, nil)

			t.Logf("%d status and %d position lookups: $%.3f", fake.statuses, fake.positions, float64(fake.statuses*5+fake.positions*10)/1000)
			if fake.statuses > 90 || fake.positions > 36 || !looks && (fake.statuses > 60 || fake.positions > 0) {
				t.Error("that is too many")
			}
			// The gate, then the bags: nothing twice, whatever the pages asked
			d.pushed(2)
		})
	}
}

// Nothing of one provider shows with another, not even from before the
// administrator chose it.
func TestProvidersAreNotMixed(t *testing.T) {
	d := newDay(t, 0)
	ada := testutil.CreateUser(t, d.app, "ada@example.com")
	// The feeds go by the real clock
	d.now = time.Now().UTC()
	d.leaves = d.now.Add(-30 * time.Minute)
	flight := d.book(testutil.CreateTrip(t, d.app, ada, nil), "B69814")
	heard := 0
	feed := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		heard++
		_, _ = w.Write([]byte(`{"ac": []}`))
	}))
	t.Cleanup(feed.Close)
	testutil.SetSetting(t, d.app, "flight_info_provider", map[string]any{"enabled": true, "provider": "adsb", "apiKey": "k", "baseUrl": feed.URL})
	if status := d.view(flight); !status.Estimated || heard != 1 {
		t.Fatalf("status = %+v after %d requests", status, heard)
	}

	fake := d.aero(4, true)
	fake.answers(http.StatusBadGateway)
	status := d.view(flight)
	if status.Estimated || status.Status != flights.StatusUnknown || !status.NoLiveData {
		t.Errorf("status = %+v", status)
	}
	d.minutes(30, flight, nil)
	if heard != 1 {
		t.Errorf("the feed was asked %d times while FlightAware is chosen", heard-1)
	}
}

func TestOldStateIsRemovedWithAlertsOff(t *testing.T) {
	d := newDay(t, 0)
	ada := testutil.CreateUser(t, d.app, "ada@example.com")
	d.phone(ada)
	d.book(testutil.CreateTrip(t, d.app, ada, nil), "PA150")
	d.until(23 * time.Hour)
	if count, _ := d.app.CountRecords("flight_checks"); count != 1 {
		t.Fatalf("%d checks", count)
	}
	d.follow(false, 0)
	flightwatch.Run(d.app, func() time.Time { return time.Now().Add(15 * 24 * time.Hour) })
	if count, _ := d.app.CountRecords("flight_checks"); count != 0 {
		t.Error("the state of an old flight is still there")
	}
}
