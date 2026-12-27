package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// How much a to-do matters, and what an entry of a list is grouped under. Both
// are empty on every entry from before these fields.
func init() {
	m.Register(func(app core.App) error {
		items, err := app.FindCollectionByNameOrId("trip_list_items")
		if err != nil {
			return err
		}
		if items.Fields.GetByName("priority") == nil {
			items.Fields.Add(&core.SelectField{Name: "priority", Values: []string{"high", "medium", "low"}, MaxSelect: 1})
		}
		if items.Fields.GetByName("category") == nil {
			items.Fields.Add(&core.TextField{Name: "category", Max: 60})
		}
		return app.Save(items)
	}, func(app core.App) error {
		items, err := app.FindCollectionByNameOrId("trip_list_items")
		if err != nil {
			return err
		}
		items.Fields.RemoveByName("priority")
		items.Fields.RemoveByName("category")
		return app.Save(items)
	})
}
