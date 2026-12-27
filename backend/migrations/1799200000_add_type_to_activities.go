package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// What kind of activity it is. Empty is any other activity, which is what
// every one from before this field is.
func init() {
	m.Register(func(app core.App) error {
		activities, err := app.FindCollectionByNameOrId("activities")
		if err != nil {
			return err
		}
		if activities.Fields.GetByName("type") != nil {
			return nil
		}
		activities.Fields.Add(&core.SelectField{Name: "type", Values: []string{"restaurant"}, MaxSelect: 1})
		return app.Save(activities)
	}, func(app core.App) error {
		activities, err := app.FindCollectionByNameOrId("activities")
		if err != nil {
			return err
		}
		activities.Fields.RemoveByName("type")
		return app.Save(activities)
	})
}
