package migrations

import (
	"backend/settings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The server that places are looked up on by name. It stays off until an
// administrator turns it on, because it is sent what people search for.
func init() {
	registerMapService("1799400000_add_place_search_setting.go", settings.PlaceSearchKey, settings.DefaultPlaceSearchURL)
}

// registerMapService adds a setting for a service, turned off. The name of the
// file has to be given: a migration is otherwise named after this one.
func registerMapService(file, key, url string) {
	m.Register(func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("surmai_settings")
		if err != nil {
			return err
		}
		if existing, _ := app.FindRecordById(collection, key); existing != nil {
			return nil
		}
		record := core.NewRecord(collection)
		record.Set("id", key)
		record.Set("value", map[string]any{"enabled": false, "url": url})
		return app.Save(record)
	}, func(app core.App) error {
		record, _ := app.FindRecordById("surmai_settings", key)
		if record == nil {
			return nil
		}
		return app.Delete(record)
	}, file)
}
