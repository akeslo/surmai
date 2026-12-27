package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// Whether a booking is still pending or has been confirmed. Empty is not known,
// which is what every booking from before this field is.
var statusBookings = []string{"transportations", "lodgings", "activities"}

func init() {
	m.Register(func(app core.App) error {
		for _, name := range statusBookings {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			if collection.Fields.GetByName("status") != nil {
				continue
			}
			collection.Fields.Add(&core.SelectField{Name: "status", Values: []string{"pending", "confirmed"}, MaxSelect: 1})
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, name := range statusBookings {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				continue
			}
			collection.Fields.RemoveByName("status")
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	})
}
