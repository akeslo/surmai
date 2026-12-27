package mcpserver_test

import (
	"backend/mcpserver"
	"backend/testutil"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestARestaurantIsEntered(t *testing.T) {
	s := newWritingServer(t)
	var out mcpserver.AddActivityOutput
	s.addsTo("add_activity", map[string]any{
		"name": "Chez Test", "start": "2096-06-03T19:30", "type": "Restaurant", "partySize": 4, "status": "confirmed",
		"latitude": 48.86, "longitude": 2.34, "amount": 80, "currency": "EUR",
	}, &out)
	got := out.Activity
	if got.Type != "restaurant" || got.Details["partySize"] != float64(4) || got.Position == nil || got.Position.Latitude != 48.86 {
		t.Fatalf("unexpected restaurant %s", pretty(out))
	}
	if category := s.record("trip_expenses", s.record("activities", got.Id).GetString("expenseId")).GetString("category"); category != "food" {
		t.Errorf("its cost went under %s", category)
	}

	// what a change does not name stays, and a new address is somewhere else
	var changed mcpserver.UpdateActivityOutput
	s.addsTo("update_activity", map[string]any{"id": got.Id, "partySize": 5}, &changed)
	if changed.Activity.Type != "restaurant" || changed.Activity.Details["partySize"] != float64(5) || changed.Activity.Position == nil {
		t.Errorf("after another party size: %s", pretty(changed))
	}
	changed = mcpserver.UpdateActivityOutput{}
	s.addsTo("update_activity", map[string]any{"id": got.Id, "address": "9 Other Street"}, &changed)
	if changed.Activity.Position != nil {
		t.Errorf("the position outlived its address: %s", pretty(changed))
	}
	changed = mcpserver.UpdateActivityOutput{}
	s.addsTo("update_activity", map[string]any{"id": got.Id, "type": ""}, &changed)
	if changed.Activity.Type != "" || changed.Activity.Details["partySize"] != nil {
		t.Errorf("no longer a restaurant: %s", pretty(changed))
	}

	for want, args := range map[string]map[string]any{
		"type must be":               {"type": "museum"},
		"only used for a restaurant": {"partySize": 2},
		"partySize must be":          {"type": "restaurant", "partySize": -1},
		"go together":                {"latitude": 1},
		"must be a place on earth":   {"latitude": 91, "longitude": 1},
	} {
		args["name"], args["start"] = "Wrong", "2096-06-03T12:00"
		s.refuses("add_activity", args, want)
	}
	s.refuses("add_transportation", map[string]any{
		"type": "train", "origin": "A", "destination": "B", "departure": "2096-06-03", "arrival": "2096-06-03", "latitude": 1, "longitude": 1,
	}, "only used for a rental car or parking")
}

func TestListEntriesHaveAPriorityAndACategory(t *testing.T) {
	s := newWritingServer(t)
	var added mcpserver.AddListItemsOutput
	s.addsTo("add_list_items", map[string]any{"list": "todo", "items": []map[string]any{{"name": "Renew pass", "priority": "High", "category": " Papers  and cards "}}}, &added)
	if item := added.Added[0]; item.Priority != "high" || item.Category != "Papers and cards" {
		t.Fatalf("unexpected entry %s", pretty(added))
	}
	var out mcpserver.UpdateListItemOutput
	s.addsTo("update_list_item", map[string]any{"id": added.Added[0].Id, "notes": "At the office"}, &out)
	if out.Item.Priority != "high" || out.Item.Category != "Papers and cards" {
		t.Errorf("a change of the notes lost something: %s", pretty(out))
	}
	out = mcpserver.UpdateListItemOutput{}
	s.addsTo("update_list_item", map[string]any{"id": added.Added[0].Id, "priority": ""}, &out)
	if out.Item.Priority != "" {
		t.Errorf("the priority was not cleared: %s", pretty(out))
	}
	add := func(list string, item map[string]any, want string) {
		t.Helper()
		item["name"] = "Wrong"
		s.refuses("add_list_items", map[string]any{"list": list, "items": []map[string]any{item}}, want)
	}
	add("todo", map[string]any{"priority": "urgent"}, "priority must be one of")
	add("packing", map[string]any{"priority": "high"}, "priority is not used on the packing list")
	add("idea", map[string]any{"category": "Food"}, "category is not used on the idea list")
	add("todo", map[string]any{"category": strings.Repeat("a", 61)}, "at most 60")
}

func TestFindPlace(t *testing.T) {
	s := newWritingServer(t)
	asked := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = append(asked, r.URL.RawQuery)
		_, _ = w.Write([]byte(`[{"osm_type":"node","osm_id":7,"lat":"48.1","lon":"2.1","type":"museum","name":"Test Museum","display_name":"Test Museum, Paris","address":{}}]`))
	}))
	t.Cleanup(server.Close)

	s.refuses("find_place", map[string]any{"query": "Test Museum"}, "turned off")
	if len(asked) != 0 {
		t.Fatal("the server was asked while the search is off")
	}
	testutil.SetSetting(t, s.app, "place_search", map[string]any{"enabled": true, "url": server.URL})
	var out mcpserver.FindPlaceOutput
	s.addsTo("find_place", map[string]any{"query": "Test Museum"}, &out)
	if len(out.Places) != 1 || out.Places[0].Latitude != 48.1 || out.Places[0].Id != "node/7" || len(asked) != 1 {
		t.Errorf("unexpected places %s after %v", pretty(out), asked)
	}
	s.refuses("find_place", map[string]any{"query": "x"}, "between 2 and")
}
