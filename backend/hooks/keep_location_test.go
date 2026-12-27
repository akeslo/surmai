package hooks_test

import (
	"backend/testutil"
	"testing"
)

func TestTheExactPositionStaysWithTheAddress(t *testing.T) {
	app := testutil.NewApp(t)
	owner := testutil.CreateUser(t, app, "owner@example.com")
	trip := testutil.CreateTrip(t, app, owner, map[string]any{})
	at := func(lat float64) map[string]any { return map[string]any{"latitude": lat, "longitude": 2.5} }
	town := map[string]any{"name": "Paris"}

	for _, test := range []struct {
		name     string
		address  string
		metadata map[string]any
		want     any
	}{
		{"a form that does not know it", "1 Shore Road", map[string]any{"place": town}, 48.5},
		{"no metadata at all", "1 Shore Road", nil, 48.5},
		{"a new address", "9 Hill Road", map[string]any{"place": town}, nil},
		{"a new address with the old position", "9 Hill Road", map[string]any{"place": town, "location": at(48.5)}, nil},
		{"a new address and position", "9 Hill Road", map[string]any{"location": at(49)}, 49.0},
		{"a new position", "1 Shore Road", map[string]any{"location": at(49)}, 49.0},
		{"taken away on purpose", "1 Shore Road", map[string]any{"location": nil}, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			record := testutil.CreateRecord(t, app, "activities", map[string]any{
				"trip": trip.Id, "name": "Tour", "address": "1 Shore Road", "startDate": "2026-06-02 10:00:00.000Z",
				"metadata": map[string]any{"place": town, "location": at(48.5)},
			})
			record, err := app.FindRecordById("activities", record.Id)
			if err != nil {
				t.Fatal(err)
			}
			record.Set("address", test.address)
			record.Set("metadata", test.metadata)
			if err := app.Save(record); err != nil {
				t.Fatal(err)
			}
			saved, err := app.FindRecordById("activities", record.Id)
			if err != nil {
				t.Fatal(err)
			}
			metadata := struct {
				Location map[string]any `json:"location"`
			}{}
			if err := saved.UnmarshalJSONField("metadata", &metadata); err != nil {
				t.Fatal(err)
			}
			if got := metadata.Location["latitude"]; got != test.want {
				t.Errorf("latitude = %v, want %v", got, test.want)
			}
		})
	}
}
