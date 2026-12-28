package settings_test

import (
	"backend/flights"
	"backend/settings"
	"backend/testutil"
	"errors"
	"sync"
	"testing"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/tests"
)

func metered(t testing.TB, app *tests.TestApp, value string) *flights.FlightInfoProviderConfig {
	t.Helper()
	storeConfig(t, app, "flight_info_provider", value)
	config, _, err := settings.FetchFlightInfoProvider(app)
	if err != nil {
		t.Fatal(err)
	}
	return config
}

func TestFlightBudget(t *testing.T) {
	for value, want := range map[string]flights.Price{
		`{"provider":"flightaware"}`:                                           4000,
		`{"provider":"flightaware","monthlyBudget":2.5}`:                       2500,
		`{"provider":"flightaware","monthlyBudget":0.29}`:                      290,
		`{"provider":"flightaware","monthlyBudget":0}`:                         0,
		`{"provider":"flightaware","monthlyBudget":-1}`:                        0,
		`{"provider":"flightaware","monthlyLookups":300}`:                      1500,
		`{"provider":"flightaware","monthlyLookups":300,"monthlyBudget":1.00}`: 1000,
	} {
		if got := settings.FlightBudget(metered(t, testutil.NewApp(t), value)); got != want {
			t.Errorf("%s: %d, want %d", value, got, want)
		}
	}
}

func TestSpendingStopsAtTheBudget(t *testing.T) {
	app := testutil.NewApp(t)
	config := metered(t, app, `{"provider":"flightaware","monthlyBudget":0.03}`)
	now := time.Date(2027, 1, 31, 23, 50, 0, 0, time.UTC)

	// 3 cents are three positions, or two and two statuses, whoever asks
	var waiting sync.WaitGroup
	for range 8 {
		waiting.Go(func() { _ = config.Meter.Spend(config, flights.PositionPrice, now) })
	}
	waiting.Wait()
	if got := settings.FlightLookupsCost(app, now); got != 30 {
		t.Errorf("%d were spent, want 30", got)
	}
	if err := config.Meter.Spend(config, flights.StatusPrice, now.Add(2*time.Minute)); !errors.Is(err, flights.ErrBudgetSpent) {
		t.Errorf("err = %v", err)
	}
	// The next month starts anew
	if err := config.Meter.Spend(config, flights.StatusPrice, now.Add(time.Hour)); err != nil {
		t.Error(err)
	}
	if count, cost := settings.FlightLookups(app, now.Add(time.Hour)), settings.FlightLookupsCost(app, now.Add(time.Hour)); count != 1 || cost != 5 {
		t.Errorf("%d lookups for %d", count, cost)
	}
}

func TestLookupsCountedBeforeTheirCostWas(t *testing.T) {
	app := testutil.NewApp(t)
	now := time.Date(2027, 1, 3, 0, 0, 0, 0, time.UTC)
	testutil.CreateRecord(t, app, "surmai_settings", map[string]any{
		"id": settings.FlightLookupsKey, "value": `{"month":"2027-01","count":7}`})
	config := metered(t, app, `{"provider":"flightaware"}`)
	if err := config.Meter.Spend(config, flights.PositionPrice, now); err != nil {
		t.Fatal(err)
	}
	if count, cost := settings.FlightLookups(app, now), settings.FlightLookupsCost(app, now); count != 8 || cost != 45 {
		t.Errorf("%d lookups for %d", count, cost)
	}
}

func TestTenRequestsAMinute(t *testing.T) {
	app := testutil.NewApp(t)
	config := metered(t, app, `{"provider":"flightaware"}`)
	now := time.Date(2027, 1, 3, 0, 0, 0, 0, time.UTC)
	spend := func(at time.Time) error { return config.Meter.Spend(config, flights.StatusPrice, at) }
	for range 10 {
		if err := spend(now); err != nil {
			t.Fatal(err)
		}
	}
	if err := spend(now.Add(59 * time.Second)); !errors.Is(err, flights.ErrTooManyRequests) {
		t.Errorf("the 11th: %v", err)
	}
	if err := spend(now.Add(time.Minute)); err != nil {
		t.Errorf("a minute later: %v", err)
	}
	if got := settings.FlightLookups(app, now); got != 11 {
		t.Errorf("%d were counted, want those made", got)
	}
}

func TestARefusalStopsAllLookupsForAWhile(t *testing.T) {
	app := testutil.NewApp(t)
	config := metered(t, app, `{"provider":"flightaware"}`)
	now := time.Date(2027, 1, 3, 0, 0, 0, 0, time.UTC)
	allowed := func(at time.Time) bool { return config.Meter.Spend(config, flights.StatusPrice, at) == nil }
	config.Meter.Refused(0, now)
	if allowed(now.Add(59*time.Second)) || !allowed(now.Add(time.Minute)) {
		t.Error("want a minute after the first")
	}
	now = now.Add(5 * time.Minute)
	config.Meter.Refused(0, now)
	if allowed(now.Add(119*time.Second)) || !allowed(now.Add(2*time.Minute)) {
		t.Error("want two minutes after the second")
	}
	now = now.Add(10 * time.Minute)
	config.Meter.Refused(30*time.Minute, now)
	if allowed(now.Add(29*time.Minute)) || !allowed(now.Add(30*time.Minute)) {
		t.Error("want as long as the provider asks for")
	}
}
