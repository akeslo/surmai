package untimed_test

import (
	"backend/testutil"
	"backend/untimed"
	"reflect"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func TestMain(m *testing.M) { testutil.Main(m) }

func seed(t testing.TB, app core.App) *core.Record {
	user := testutil.CreateUser(t, app, "owner@example.com")
	return testutil.CreateTrip(t, app, user, map[string]any{
		"name": "Test trip", "startDate": "2096-06-01 00:00:00.000Z", "endDate": "2096-06-05 00:00:00.000Z",
	})
}

func reload(t *testing.T, app core.App, record *core.Record) *core.Record {
	t.Helper()
	fresh, err := app.FindRecordById(record.Collection(), record.Id)
	if err != nil {
		t.Fatal(err)
	}
	return fresh
}

func expect(t *testing.T, r *core.Record, start, end string, ends ...string) {
	t.Helper()
	if got := r.GetString("startDate"); got != start {
		t.Errorf("start is %q, want %q", got, start)
	}
	if got := r.GetString("endDate"); got != end {
		t.Errorf("end is %q, want %q", got, end)
	}
	if got := r.GetStringSlice(untimed.Field); !reflect.DeepEqual(got, append([]string{}, ends...)) {
		t.Errorf("untimed is %v, want %v", got, ends)
	}
}

func TestBookingsWithoutATimeKeepTheirDay(t *testing.T) {
	app := testutil.NewApp(t)
	trip := seed(t, app)
	stay := testutil.CreateRecord(t, app, "lodgings", map[string]any{
		"trip": trip.Id, "type": "home", "name": "With family", "address": "1 Shore Road",
		"startDate": "2096-06-01 12:00:00.000Z", "endDate": "2096-06-03 12:00:00.000Z",
		"untimed": []string{"start", "end"},
	})
	expect(t, reload(t, app, stay), "2096-06-01 00:00:00.000Z", "2096-06-03 23:59:00.000Z", "start", "end")
}

func TestATimeGivenByAnOlderAppIsKept(t *testing.T) {
	app := testutil.NewApp(t)
	trip := seed(t, app)
	stay := testutil.CreateRecord(t, app, "lodgings", map[string]any{
		"trip": trip.Id, "type": "home", "name": "With family", "address": "1 Shore Road",
		"startDate": "2096-06-01 00:00:00.000Z", "endDate": "2096-06-03 00:00:00.000Z",
		"untimed": []string{"start", "end"},
	})

	stay = reload(t, app, stay)
	stay.Set("startDate", "2096-06-01 16:30:00.000Z")
	if err := app.Save(stay); err != nil {
		t.Fatal(err)
	}
	expect(t, reload(t, app, stay), "2096-06-01 16:30:00.000Z", "2096-06-03 23:59:00.000Z", "end")
}

func TestTakingATimeAway(t *testing.T) {
	app := testutil.NewApp(t)
	trip := seed(t, app)
	activity := testutil.CreateRecord(t, app, "activities", map[string]any{
		"trip": trip.Id, "name": "Beach", "address": "1 Shore Road", "startDate": "2096-06-02 09:00:00.000Z",
	})
	activity = reload(t, app, activity)
	expect(t, activity, "2096-06-02 09:00:00.000Z", "")

	// It has no end, so there is no time to take away there
	activity.Set("untimed", []string{"start", "end"})
	if err := app.Save(activity); err != nil {
		t.Fatal(err)
	}
	expect(t, reload(t, app, activity), "2096-06-02 00:00:00.000Z", "", "start")
}
