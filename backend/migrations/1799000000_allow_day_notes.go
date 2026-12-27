package migrations

import (
	"errors"
	"slices"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Notes about a day of a trip are kept with the trip's lists, which gives them
// the same access rules, offline copy and place in an archive. Their due field
// is the day they are about.
func init() {
	const dayNote = "day_note"
	change := func(app core.App, to func(kinds []string) []string) error {
		items, err := app.FindCollectionByNameOrId("trip_list_items")
		if err != nil {
			return err
		}
		kind, ok := items.Fields.GetByName("kind").(*core.SelectField)
		if !ok {
			return errors.New("trip_list_items.kind is not a select field")
		}
		kind.Values = to(kind.Values)
		return app.Save(items)
	}
	m.Register(func(app core.App) error {
		return change(app, func(kinds []string) []string {
			if slices.Contains(kinds, dayNote) {
				return kinds
			}
			return append(kinds, dayNote)
		})
	}, func(app core.App) error {
		return change(app, func(kinds []string) []string {
			return slices.DeleteFunc(kinds, func(kind string) bool { return kind == dayNote })
		})
	})
}
