package migrations

import "backend/settings"

// The server that is asked for the way between the stops of a day. It stays
// off until an administrator turns it on, because it is sent where they are.
func init() {
	registerMapService("1799500000_add_day_routes_setting.go", settings.DayRoutesKey, settings.DefaultDayRoutesURL)
}
