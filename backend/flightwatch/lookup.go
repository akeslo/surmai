package flightwatch

import (
	"backend/cache"
	"backend/flights"
	"backend/settings"
	"errors"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// ShowFor is how long a trip page shows the position of an aircraft that can
// be asked for free at most, before the provider is asked again.
const ShowFor = 10 * time.Minute

// ErrNoProvider means there is no provider with live data, or it is off.
var ErrNoProvider = errors.New("no flight provider with live data")

var errRecentlyFailed = errors.New("the last lookup of this flight failed")

type answer struct {
	status *flights.FlightStatus // nil when the lookup failed
	at     time.Time
}

// View returns where a flight stands for a trip page, asking the provider when
// its last answer is too old. Everyone on the same flight shares the answers.
// What a page shows is of one provider only.
func View(app core.App, booking Booking, now time.Time) (*flights.FlightStatus, error) {
	config, provider := settings.FetchFlightStatusProvider(app)
	if provider == nil {
		return nil, ErrNoProvider
	}
	if tracker, ok := provider.(flights.Tracker); ok {
		return track(app, booking, config, tracker, now)
	}
	return viewPaid(app, booking, config, provider, now), nil
}

// track asks a provider that follows aircraft, as often as it wants to be.
func track(app core.App, booking Booking, config *flights.FlightInfoProviderConfig, tracker flights.Tracker, now time.Time) (*flights.FlightStatus, error) {
	key := "flight-track-" + booking.key()
	last := answer{}
	if kept, found := cache.Get(key); found {
		last, _ = kept.(answer)
	}
	if !last.at.IsZero() && now.Sub(last.at) < tracker.RefreshEvery(booking.Leg, last.status, now) {
		if last.status == nil {
			return nil, errRecentlyFailed
		}
		return last.status, nil
	}
	recall(app, booking, tracker)
	config.Now = func() time.Time { return now }
	status, err := tracker.GetFlightStatus(booking.Leg, config)
	if errors.Is(err, flights.ErrNothingKnown) {
		return nil, err
	}
	if err != nil {
		app.Logger().Warn("Could not look up the flight's status", "flight", booking.Leg.FlightNumber, "error", err)
		status = nil
	}
	cache.Set(key, answer{status: status, at: now}, ShowFor)
	return status, err
}
