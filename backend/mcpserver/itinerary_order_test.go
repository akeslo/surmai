package mcpserver_test

import (
	"backend/mcpserver"
	"testing"
)

func TestAnEntryWithoutATimeIsNotAtMidnight(t *testing.T) {
	s := newWritingServer(t)
	day := "2096-06-04"
	add := func(tool string, args map[string]any) { s.addsTo(tool, args, nil) }
	ride := func(from, to string) {
		add("add_transportation", map[string]any{"type": "car", "origin": from, "destination": to, "departure": day, "arrival": day})
	}
	ride("Southbay Airport", "Harbour Street")
	ride("Hill Road", "Airport")
	add("add_activity", map[string]any{"name": "Walk", "start": day})
	add("add_activity", map[string]any{"name": "Dinner", "start": day + "T20:00"})
	add("add_transportation", map[string]any{"type": "flight", "origin": "Midvale", "destination": "Southbay", "departure": day + "T11:00", "arrival": day + "T13:00"})
	add("add_transportation", map[string]any{"type": "flight", "origin": "Northport", "destination": "Midvale", "departure": day + "T08:00", "arrival": day + "T10:00"})

	var out mcpserver.ItineraryOutput
	s.ok(tokens["owner"], "get_itinerary", map[string]any{"tripId": tripId, "date": day}, &out)
	got := []string{}
	for _, entry := range out.Days[0].Entries {
		if entry.Event == "departure" || entry.Event == "activity" {
			got = append(got, entry.Title)
		}
	}
	want := []string{
		"Car from Hill Road to Airport", "Flight from Northport to Midvale, arriving 10:00", "Flight from Midvale to Southbay, arriving 13:00",
		"Car from Southbay Airport to Harbour Street", "Dinner", "Walk",
	}
	if pretty(got) != pretty(want) {
		t.Errorf("got %s", pretty(got))
	}
}
