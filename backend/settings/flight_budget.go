package settings

import (
	"backend/flights"
	"math"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	// FlightLookupsKey is the surmai_settings record with the number of paid
	// lookups this month and what they cost.
	FlightLookupsKey = "flight_lookups"

	// DefaultMonthlyBudget stays within the 5 dollars a month FlightAware gives
	// personal accounts for free.
	DefaultMonthlyBudget = 4.0

	// perMinute is how many requests FlightAware takes from a personal account
	perMinute = 10

	firstPause   = time.Minute
	longestPause = time.Hour
)

// FlightBudget is how much a month's lookups may cost.
func FlightBudget(config *flights.FlightInfoProviderConfig) flights.Price {
	dollars := DefaultMonthlyBudget
	switch {
	case config.MonthlyBudget != nil:
		dollars = min(max(*config.MonthlyBudget, 0), 1e6)
	case config.MonthlyLookups > 0:
		return flights.Price(min(config.MonthlyLookups, 1e8)) * flights.StatusPrice
	}
	return flights.Price(math.Floor(dollars*1000 + 1e-6))
}

type flightLookups struct {
	Month string `json:"month"`
	Count int    `json:"count"`
	// Mills is their cost in thousandths of a dollar. Before it was kept, all
	// lookups were for a status.
	Mills *flights.Price `json:"mills,omitempty"`
}

func monthOf(now time.Time) string { return now.UTC().Format("2006-01") }

func lookupsOf(app core.App, now time.Time) (int, flights.Price) {
	used := flightLookups{}
	if !readSetting(app, FlightLookupsKey, &used) || used.Month != monthOf(now) {
		return 0, 0
	}
	if used.Mills == nil {
		return used.Count, flights.Price(used.Count) * flights.StatusPrice
	}
	return used.Count, *used.Mills
}

// FlightLookups is how many paid lookups were made this month, whoever they
// were for.
func FlightLookups(app core.App, now time.Time) int {
	count, _ := lookupsOf(app, now)
	return count
}

// FlightLookupsCost is what they cost.
func FlightLookupsCost(app core.App, now time.Time) flights.Price {
	_, cost := lookupsOf(app, now)
	return cost
}

// pace is when requests were made lately, and until when none may be. It is
// kept in memory, one for each server.
type pace struct {
	mu          sync.Mutex
	asked       []time.Time
	pausedUntil time.Time
	pausedAt    time.Time
	refusals    int
}

func paceOf(app core.App) *pace {
	return app.Store().GetOrSet("flight_lookups_pace", func() any { return &pace{} }).(*pace)
}

// meter counts the paid lookups of an app and holds them to the budget.
type meter struct{ app core.App }

// Spend counts a lookup before it is made. One that cannot be counted is not
// made either.
func (m meter) Spend(config *flights.FlightInfoProviderConfig, price flights.Price, now time.Time) error {
	pace := paceOf(m.app)
	pace.mu.Lock()
	defer pace.mu.Unlock()

	count, cost := lookupsOf(m.app, now)
	if cost+price > FlightBudget(config) {
		return flights.ErrBudgetSpent
	}
	if now.Before(pace.pausedUntil) {
		return flights.ErrTooManyRequests
	}
	kept := []time.Time{}
	for _, at := range pace.asked {
		if now.Sub(at).Abs() < time.Minute {
			kept = append(kept, at)
		}
	}
	pace.asked = kept
	if len(kept) >= perMinute {
		return flights.ErrTooManyRequests
	}

	record, err := m.app.FindRecordById("surmai_settings", FlightLookupsKey)
	if err != nil {
		collection, err := m.app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}
		record = core.NewRecord(collection)
		record.Set("id", FlightLookupsKey)
	}
	cost += price
	record.Set("value", flightLookups{Month: monthOf(now), Count: count + 1, Mills: &cost})
	if err := m.app.Save(record); err != nil {
		return err
	}
	pace.asked = append(pace.asked, now)
	return nil
}

// Refused stops all lookups for as long as the provider asks, and longer each
// time it happens again soon after.
func (m meter) Refused(wait time.Duration, now time.Time) {
	pace := paceOf(m.app)
	pace.mu.Lock()
	defer pace.mu.Unlock()
	if now.Sub(pace.pausedAt).Abs() > 3*time.Hour {
		pace.refusals = 0
	}
	pause := min(firstPause<<min(pace.refusals, 6), longestPause)
	pace.refusals++
	pace.pausedAt = now
	pace.pausedUntil = now.Add(max(pause, wait))
}
