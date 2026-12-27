package migrations

import "backend/settings"

// The archive that maps to take along are cut out of. It stays off until an
// administrator turns it on, because its server learns where trips go.
func init() {
	registerMapService("1799600000_add_offline_maps_setting.go", settings.OfflineMapsKey, settings.DefaultOfflineMapsURL)
}
