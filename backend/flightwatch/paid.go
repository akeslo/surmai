package flightwatch

import (
	"backend/cache"
	"backend/flights"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	// positionEvery is the least time between two lookups of a position
	positionEvery = 5 * time.Minute
	// keepAnswers is how long the last answers about a flight are kept, in
	// memory: until after the days it flies
	keepAnswers = 48 * time.Hour
)

// paidAnswers is what a provider that is paid by the lookup last said about a
// flight. Everyone on the flight shares it.
type paidAnswers struct {
	apiKey string // failures with another key say nothing about this one

	status   *flights.FlightStatus // the last there was
	asked    time.Time
	failures int // since that

	position         *flights.Position
	landed           *time.Time
	positionAsked    time.Time
	positionFailures int
}

// flightLocks lets one lookup of a flight happen at a time, so that two people
// opening a trip together do not pay twice.
var flightLocks sync.Map

func lockFlight(booking Booking) func() {
	lock, _ := flightLocks.LoadOrStore(booking.key(), &sync.Mutex{})
	lock.(*sync.Mutex).Lock()
	return lock.(*sync.Mutex).Unlock
}

func answersKey(booking Booking) string { return "flight-paid-" + booking.key() }

func answersOf(booking Booking, apiKey string) paidAnswers {
	kept, _ := cache.Get(answersKey(booking))
	last, _ := kept.(paidAnswers)
	if last.apiKey != apiKey {
		last.apiKey = apiKey
		if last.failures > 0 {
			last.failures, last.asked = 0, time.Time{}
		}
		if last.positionFailures > 0 {
			last.positionFailures, last.positionAsked = 0, time.Time{}
		}
	}
	return last
}

func (last paidAnswers) keep(booking Booking) {
	cache.Set(answersKey(booking), last, keepAnswers)
}

// backoff is how long to wait after lookups that failed in a row.
func backoff(failures int) time.Duration {
	return min(10*time.Minute<<min(failures-1, 3), time.Hour)
}

// paidLook returns the status of a flight as the provider gives it, from an
// answer no older than maxAge or from a new lookup. The watch goes by this. The
// position has no part in it.
func paidLook(app core.App, booking Booking, config *flights.FlightInfoProviderConfig, provider flights.StatusProvider, now time.Time, maxAge time.Duration) (*flights.FlightStatus, error) {
	defer lockFlight(booking)()
	last := answersOf(booking, config.ApiKey)
	err := last.askStatus(app, booking, config, provider, now, maxAge)
	if err != nil {
		return nil, err
	}
	return last.status, nil
}

func (last *paidAnswers) askStatus(app core.App, booking Booking, config *flights.FlightInfoProviderConfig, provider flights.StatusProvider, now time.Time, maxAge time.Duration) error {
	if !last.asked.IsZero() && now.Sub(last.asked) < maxAge {
		if last.failures > 0 {
			return errRecentlyFailed
		}
		return nil
	}
	config.Now = func() time.Time { return now }
	status, err := provider.GetFlightStatus(booking.Leg, config)
	if flights.NotAsked(err) {
		// It may be asked as soon as that is over
		return err
	}
	last.asked = now
	if err != nil {
		last.failures++
		app.Logger().Warn("Could not look up the flight's status", "flight", booking.Leg.FlightNumber, "error", err)
	} else {
		status.CheckedAt = now.UTC()
		last.status, last.failures = status, 0
	}
	last.keep(booking)
	return err
}

// viewPaid is what a trip page shows: the status, and the position while the
// flight is in the air. When the provider has no answer, it is the last one
// with its time, and says so.
func viewPaid(app core.App, booking Booking, config *flights.FlightInfoProviderConfig, provider flights.StatusProvider, now time.Time) *flights.FlightStatus {
	defer lockFlight(booking)()
	last := answersOf(booking, config.ApiKey)
	err := last.askStatus(app, booking, config, provider, now, last.showFor(booking, now))

	if last.status == nil {
		return &flights.FlightStatus{Status: flights.StatusUnknown, NoLiveData: true, CheckedAt: now.UTC()}
	}
	if positions, ok := provider.(flights.PositionProvider); ok {
		last.askPosition(app, booking, config, positions, now)
	}
	shown := *last.status
	shown.NoLiveData = err != nil
	if shown.Status == flights.StatusCancelled {
		return &shown
	}
	shown.Position = last.position
	// The position may know of the landing first
	if last.landed != nil && shown.InTheAir && shown.Status == flights.StatusDeparted {
		shown.Status, shown.ActualArrival = flights.StatusLanded, last.landed
	}
	return &shown
}

func (last *paidAnswers) askPosition(app core.App, booking Booking, config *flights.FlightInfoProviderConfig, provider flights.PositionProvider, now time.Time) {
	if !last.status.InTheAir || last.status.FlightID == "" || last.landed != nil ||
		now.After(booking.arrival(last.status).Add(3*time.Hour)) {
		return
	}
	wait := positionEvery
	if last.positionFailures > 0 {
		wait = backoff(last.positionFailures)
	}
	if !last.positionAsked.IsZero() && now.Sub(last.positionAsked) < wait {
		return
	}
	config.Now = func() time.Time { return now }
	answer, err := provider.GetFlightPosition(last.status.FlightID, config)
	if flights.NotAsked(err) {
		return
	}
	last.positionAsked = now
	if err != nil {
		last.positionFailures++
		app.Logger().Warn("Could not look up the flight's position", "flight", booking.Leg.FlightNumber, "error", err)
	} else {
		last.positionFailures = 0
		last.landed = answer.Landed
		if answer.Position != nil {
			last.position = answer.Position
		}
	}
	last.keep(booking)
}

// showFor is how long a page shows a status before the provider is asked again:
// longer while nothing is about to change.
func (last paidAnswers) showFor(booking Booking, now time.Time) time.Duration {
	if last.failures > 0 {
		return backoff(last.failures)
	}
	departs, lands := booking.departure(last.status), booking.arrival(last.status)
	if lands.Before(departs) {
		lands = departs
	}
	where := ""
	if last.status != nil {
		where = last.status.Status
	}
	switch where {
	case flights.StatusCancelled:
		return 2 * time.Hour
	case flights.StatusLanded:
		if last.status.BaggageClaim != "" || now.Sub(lands) >= bagsFor {
			return 6 * time.Hour
		}
		return 15 * time.Minute
	case flights.StatusDeparted, flights.StatusDiverted:
		if now.After(lands.Add(3 * time.Hour)) {
			return 2 * time.Hour
		}
		if last.status.InTheAir && last.landed == nil && lands.Sub(now) > 20*time.Minute {
			return 30 * time.Minute
		}
		return 10 * time.Minute
	}
	switch left := departs.Sub(now); {
	case left > soon:
		return min(30*time.Minute, max(left-soon, 10*time.Minute))
	case left < -time.Hour:
		return time.Hour
	}
	return 10 * time.Minute
}
