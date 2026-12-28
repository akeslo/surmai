package settings

import (
	"backend/flights"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// FlightAlertsOn reports whether this server follows flights to tell people
// about changes: an administrator turned that on, and the provider has live
// data from airlines and airports.
func FlightAlertsOn(app core.App) bool {
	config, provider := FetchFlightStatusProvider(app)
	if _, tracks := provider.(flights.Tracker); tracks {
		return false
	}
	return provider != nil && config.Alerts
}
