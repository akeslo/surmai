package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

// The secret in the address of a user's calendar feed, empty while they have
// none, and a hash of the token key it was made under, which ends it when they
// change their password. Both are hidden: the API neither returns them nor
// lets anyone but an administrator set them. See the calendarfeed package.
var calendarFeedFields = []string{"calendarToken", "calendarTokenKey"}

func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		for _, name := range calendarFeedFields {
			if users.Fields.GetByName(name) == nil {
				users.Fields.Add(&core.TextField{Name: name, Max: 64, Hidden: true})
			}
		}
		users.AddIndex("idx_users_calendar_token", true, "calendarToken", "calendarToken != ''")
		return app.Save(users)
	}, func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		users.RemoveIndex("idx_users_calendar_token")
		for _, name := range calendarFeedFields {
			users.Fields.RemoveByName(name)
		}
		return app.Save(users)
	})
}
