package settings

import "ganigeorgiev.com/pocketbase/pocketbase/core"

// FlightAlertsOn reports whether this server follows flights to tell people
// about them: an administrator turned that on, and the provider has live data.
// One that follows aircraft tells of the take-off and the landing, one with
// data from airlines and airports of delays, gates and cancellations.
func FlightAlertsOn(app core.App) bool {
	config, provider := FetchFlightStatusProvider(app)
	return provider != nil && config.Alerts
}
