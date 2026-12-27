package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Bookings whose time is not known name the ends without one in this field; see
// the untimed package. It is empty for every booking there is, so none changes.
var untimedBookings = []string{"transportations", "lodgings", "activities"}

func init() {
	m.Register(func(app core.App) error {
		for _, name := range untimedBookings {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			if collection.Fields.GetByName("untimed") != nil {
				continue
			}
			collection.Fields.Add(&core.SelectField{Name: "untimed", Values: []string{"start", "end"}, MaxSelect: 2})
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, name := range untimedBookings {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				continue
			}
			collection.Fields.RemoveByName("untimed")
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	})
}
