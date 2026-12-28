package flightwatch

import (
	"backend/flights"
	"backend/settings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

var tracking sync.Mutex

// Track follows the flights under way when the provider follows aircraft, so
// that a take-off or a landing is seen while nobody has the trip open. Called
// every minute, it asks only as often as the provider wants, and for flights
// around their booked time only.
func Track(app core.App, clock func() time.Time) {
	if !tracking.TryLock() {
		return
	}
	defer tracking.Unlock()

	config, provider := settings.FetchFlightStatusProvider(app)
	tracker, tracks := provider.(flights.Tracker)
	if !tracks {
		return
	}
	flying, err := around(app, clock())
	if err != nil {
		app.Logger().Error("Could not read the flights to track", "error", err)
		return
	}
	seen := map[string]bool{}
	for _, each := range flying {
		// The same flight on two trips is one flight
		if key := each.booking.key(); !seen[key] {
			seen[key] = true
			_, _ = track(app, each.booking, config, tracker, clock())
		}
	}
}
