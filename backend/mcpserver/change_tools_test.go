package mcpserver_test

import (
	"backend/expenses"
	"backend/mcpserver"
	"backend/testutil"
	"strings"
	"testing"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

func (s *testServer) record(collection, id string) *core.Record {
	s.t.Helper()
	record, err := s.app.FindRecordById(collection, id)
	if err != nil {
		s.t.Fatalf("%s %s: %v", collection, id, err)
	}
	return record
}

func (s *testServer) metadata(record *core.Record) map[string]any {
	s.t.Helper()
	metadata := map[string]any{}
	if err := record.UnmarshalJSONField("metadata", &metadata); err != nil {
		s.t.Fatal(err)
	}
	return metadata
}

func (s *testServer) addsTo(tool string, args map[string]any, out any) {
	s.t.Helper()
	s.ok(tokens["owner"], tool, withTrip(args, tripId), out)
}

func (s *testServer) refuses(tool string, args map[string]any, want string) {
	s.t.Helper()
	s.expectToolError(tokens["owner"], tool, withTrip(args, tripId), want)
}

func addAirports(t *testing.T, app core.App) {
	t.Helper()
	for code, zone := range map[string]string{"CDG": "Europe/Paris", "JFK": "America/New_York"} {
		testutil.CreateRecord(t, app, "airports", map[string]any{
			"iataCode": code, "name": code + " airport", "timezone": zone, "latitude": "1", "longitude": "2", "isoCountry": "XX",
		})
	}
	testutil.CreateRecord(t, app, "airlines", map[string]any{"code": "AT", "name": "Air Test"})
}

func TestEnterAFlightFromAConfirmation(t *testing.T) {
	s := newWritingServer(t)
	addAirports(t, s.app)

	var out mcpserver.TransportationOutput
	s.addsTo("add_transportation", map[string]any{
		"type": "flight", "origin": "cdg", "destination": "JFK", "departure": "2096-06-05T10:00", "arrival": "2096-06-05T12:30",
		"flightNumber": "AT 124", "confirmationCode": "QW-1", "seats": "12A", "amount": 250.5, "currency": "eur",
		"status": "confirmed", "travellers": []string{"tia traveller"}, "link": "https://example.com/booking",
	}, &out)

	flight := out.Transportation
	if flight.Origin != "CDG" || flight.Departure != "2096-06-05T10:00" || flight.Arrival != "2096-06-05T12:30" ||
		flight.OriginTimezone != "Europe/Paris" || flight.DestinationTimezone != "America/New_York" || flight.Status != "confirmed" ||
		flight.Cost == nil || flight.Cost.Amount != 250.5 || flight.Cost.Currency != "EUR" ||
		flight.Details["provider"] != "Air Test" || flight.Details["reservation"] != "QW-1" || flight.Details["seats"] != "12A" {
		t.Fatalf("unexpected flight %s", pretty(out))
	}

	// stored as the web app's form stores one
	record := s.record("transportations", flight.Id)
	metadata := s.metadata(record)
	if origin, _ := metadata["origin"].(map[string]any); origin["iataCode"] != "CDG" || origin["latitude"] == nil {
		t.Errorf("expected the airport in the metadata, got %v", metadata["origin"])
	}
	if got := record.GetStringSlice("travellers"); len(got) != 1 || got[0] != profileId {
		t.Errorf("unexpected travellers %v", got)
	}
	expense := s.record("trip_expenses", record.GetString("expenseId"))
	if expense.GetString("name") != "Flight: CDG to JFK" || expense.GetString("category") != "transportation" || expense.GetString("trip") != tripId {
		t.Errorf("unexpected expense %v", expense.FieldsData())
	}

	// the same call again, because its answer was lost
	s.refuses("add_transportation", map[string]any{
		"type": "flight", "origin": "CDG", "destination": "JFK", "departure": "2096-06-05T10:00", "arrival": "2096-06-05",
	}, "already has this transportation, with the id "+flight.Id)
}

func TestTransportationInputIsChecked(t *testing.T) {
	s := newWritingServer(t)
	addAirports(t, s.app)

	valid := map[string]any{"type": "train", "origin": "Paris", "destination": "Lyon", "departure": "2096-06-03T10:00", "arrival": "2096-06-03"}
	for want, change := range map[string]map[string]any{
		"type must be one of":                       {"type": "rocket"},
		"origin and destination are required":       {"destination": " "},
		"departure is required":                     {"departure": ""},
		"departure must be a local time":            {"departure": "2096-06-03T10:00Z"},
		"arrival is required":                       {"arrival": ""},
		"arrival must not be before departure":      {"arrival": "2096-06-01T10:00"},
		"must be within the trip":                   {"departure": "2095-06-03T10:00"},
		"not in Surmai's list of airports":          {"type": "flight", "origin": "XXX"},
		"flightNumber is not used for a train":      {"flightNumber": "AT1"},
		"tripDestination is only used":              {"tripDestination": "Paris"},
		"status must be pending or confirmed":       {"status": "maybe"},
		"link must be a full web address":           {"link": "javascript:alert(1)"},
		"amount must be a positive number":          {"amount": -5, "currency": "EUR"},
		"currency must be a three letter":           {"amount": 5},
		"no traveller on this trip is named \"Bo\"": {"travellers": []string{"Bo"}},
	} {
		args := map[string]any{}
		for _, fields := range []map[string]any{valid, change} {
			for key, value := range fields {
				args[key] = value
			}
		}
		s.refuses("add_transportation", args, want)
	}
	if records, _ := s.app.FindAllRecords("transportations"); len(records) != 1 {
		t.Fatalf("nothing should have been saved, got %d", len(records))
	}
	if records, _ := s.app.FindAllRecords("trip_expenses"); len(records) != 3 {
		t.Fatalf("no cost should have been saved, got %d", len(records))
	}
}

func TestEnterCarsAndParking(t *testing.T) {
	s := newWritingServer(t)

	var car mcpserver.TransportationOutput
	s.addsTo("add_transportation", map[string]any{
		"type": "rental_car", "origin": "Example Cars, Paris", "departure": "2096-06-02T09:00", "arrival": "2096-06-04",
		"provider": "Example Cars", "confirmationCode": "RC-7", "status": "pending",
	}, &car)
	if got := car.Transportation; got.Destination != got.Origin || got.Arrival != "2096-06-04" || got.Status != "pending" ||
		got.Details["rentalCompany"] != "Example Cars" || got.Details["confirmationCode"] != "RC-7" {
		t.Fatalf("unexpected rental car %s", pretty(car))
	}

	var parking mcpserver.TransportationOutput
	s.addsTo("add_transportation", map[string]any{
		"type": "parking", "origin": "1 Runway Road", "departure": "2096-06-01", "arrival": "2096-06-05", "provider": "Example Parking", "spotNumber": "P2",
	}, &parking)
	if got := parking.Transportation; got.Destination != "1 Runway Road" || got.Departure != "2096-06-01" || got.Details["spotNumber"] != "P2" {
		t.Fatalf("unexpected parking %s", pretty(parking))
	}
	if got := s.record("transportations", parking.Transportation.Id).GetStringSlice("untimed"); strings.Join(got, ",") != "start,end" {
		t.Errorf("expected both ends without a time, got %v", got)
	}
}

func TestChangesKeepWhatTheyDoNotName(t *testing.T) {
	s := newWritingServer(t)

	var out mcpserver.TransportationOutput
	s.addsTo("update_transportation", map[string]any{"id": transportId, "departure": "2096-06-01T09:15", "seats": "3C"}, &out)
	got := out.Transportation
	if got.Departure != "2096-06-01T09:15" || got.Arrival != "2096-06-01T15:30" || got.Origin != "JFK" ||
		got.Details["seats"] != "3C" || got.Details["flightNumber"] != "AT 123" || got.Details["provider"] != "Air Test" ||
		got.Cost == nil || got.Cost.Amount != 300 {
		t.Fatalf("unexpected flight %s", pretty(out))
	}
	if metadata := s.metadata(s.record("transportations", transportId)); metadata["trip"] != "internal" {
		t.Errorf("metadata the tools do not know was lost: %v", metadata)
	}

	// a day alone takes the time away, and a time gives one back
	s.addsTo("update_transportation", map[string]any{"id": transportId, "arrival": "2096-06-01"}, &out)
	if out.Transportation.Arrival != "2096-06-01" {
		t.Errorf("expected no time, got %q", out.Transportation.Arrival)
	}
	out = mcpserver.TransportationOutput{}
	s.addsTo("update_transportation", map[string]any{"id": transportId, "arrival": "2096-06-01T16:00", "seats": ""}, &out)
	if _, has := out.Transportation.Details["seats"]; has || out.Transportation.Arrival != "2096-06-01T16:00" {
		t.Errorf("unexpected flight %s", pretty(out))
	}
}

func TestChangeALodgingAndItsCost(t *testing.T) {
	s := newWritingServer(t)
	cost := func() *expenses.Cost {
		id := s.record("lodgings", lodgingId).GetString("expenseId")
		if id == "" {
			return nil
		}
		return expenses.CostOf(s.record("trip_expenses", id), "cost")
	}

	var out mcpserver.LodgingOutput
	s.addsTo("update_lodging", map[string]any{"id": lodgingId, "amount": 400, "currency": "EUR", "checkOut": "2096-06-05T10:00"}, &out)
	if out.Lodging.ConfirmationCode != "HP-42" || out.Lodging.CheckOut != "2096-06-05T10:00" || cost() == nil || cost().Value != 400 {
		t.Fatalf("unexpected lodging %s", pretty(out))
	}
	s.addsTo("update_lodging", map[string]any{"id": lodgingId, "amount": 420}, &out)
	if got := cost(); got == nil || got.Value != 420 || got.Currency != "EUR" {
		t.Errorf("the amount changes and the currency stays, got %v", got)
	}
	s.addsTo("update_lodging", map[string]any{"id": lodgingId, "amount": 0}, &out)
	if cost() != nil {
		t.Error("the cost should be gone")
	}
	if left, _ := s.app.FindRecordsByFilter("trip_expenses", "name ~ 'Lodging'", "", 0, 0); len(left) != 0 {
		t.Error("the expense should be gone")
	}

	s.refuses("update_lodging", map[string]any{"id": lodgingId, "checkOut": ""}, "checkOut is required")
	s.refuses("update_lodging", map[string]any{"id": lodgingId, "checkOut": "2096-05-01"}, "checkOut must not be before checkIn")
	s.refuses("add_lodging", map[string]any{"type": "castle", "name": "x", "checkIn": "2096-06-02", "checkOut": "2096-06-03"}, "type must be one of")

	s.refuses("add_lodging", map[string]any{"name": "x", "checkIn": "2096-06-02", "checkOut": "2096-06-03"}, "name and address are required")

	s.addsTo("add_lodging", map[string]any{"name": "With family", "address": "1 Shore Road", "type": "home", "checkIn": "2096-06-04", "checkOut": "2096-06-05"}, &out)
	if out.Lodging.Type != "home" || out.Lodging.CheckIn != "2096-06-04" || out.Lodging.CheckOut != "2096-06-05" {
		t.Errorf("unexpected lodging %s", pretty(out))
	}
}

func TestChangeAnActivity(t *testing.T) {
	s := newWritingServer(t)

	var out mcpserver.UpdateActivityOutput
	s.addsTo("update_activity", map[string]any{"id": activityId, "start": "2096-06-03", "end": "", "status": "pending", "travellers": []string{"Tia Traveller"}}, &out)
	if out.Activity.Name != "Louvre" || out.Activity.Start != "2096-06-03" || out.Activity.End != "" || out.Activity.Status != "pending" {
		t.Fatalf("unexpected activity %s", pretty(out))
	}

	var added mcpserver.AddActivityOutput
	s.addsTo("add_activity", map[string]any{"name": "Beach", "start": "2096-06-04", "status": "confirmed"}, &added)
	if added.Activity.Start != "2096-06-04" || added.Activity.Status != "confirmed" {
		t.Fatalf("unexpected activity %s", pretty(added))
	}
}

func TestChangeAListEntry(t *testing.T) {
	s := newWritingServer(t)

	var out mcpserver.UpdateListItemOutput
	s.addsTo("update_list_item", map[string]any{"id": packingId, "quantity": 2}, &out)
	if out.Item.Name != "Rain jacket" || out.Item.Quantity != 2 || out.Item.Traveller != "Tia Traveller" {
		t.Fatalf("unexpected entry %s", pretty(out))
	}
	s.addsTo("update_list_item", map[string]any{"id": packingId, "traveller": ""}, &out)
	if s.record("trip_list_items", packingId).GetString("traveller") != "" {
		t.Error("the entry should be everyone's")
	}
	s.addsTo("update_list_item", map[string]any{"id": todoId, "due": ""}, &out)
	if out.Item.Due != "" || out.Item.Name != "Buy insurance" {
		t.Errorf("unexpected entry %s", pretty(out))
	}
	s.refuses("update_list_item", map[string]any{"id": todoId, "quantity": 2}, "quantity is not used on the todo list")
	s.refuses("update_list_item", map[string]any{"id": todoId, "name": " "}, "name is required")
}

func TestNotesAboutADay(t *testing.T) {
	s := newWritingServer(t)

	var out mcpserver.SaveDayNoteOutput
	s.addsTo("save_day_note", map[string]any{"date": "2096-06-02", "text": "Street market\nuntil noon"}, &out)
	record := s.record("trip_list_items", out.Note.Id)
	if out.Date != "2096-06-02" || record.GetString("kind") != "day_note" || record.GetString("name") != "Street market" {
		t.Fatalf("unexpected note %s", pretty(out))
	}
	s.addsTo("save_day_note", map[string]any{"id": out.Note.Id, "date": "2096-06-03"}, &out)
	if out.Date != "2096-06-03" || out.Note.Text != "Street market\nuntil noon" {
		t.Fatalf("unexpected note %s", pretty(out))
	}
	s.refuses("save_day_note", map[string]any{"text": "When?"}, "date and text are required")
	s.refuses("save_day_note", map[string]any{"id": todoId, "text": "x"}, "no note about a day with this id")
	s.refuses("update_list_item", map[string]any{"id": out.Note.Id, "name": "x"}, "save_day_note")
}

func TestReplaceTheTripNotes(t *testing.T) {
	s := newWritingServer(t)

	s.refuses("replace_trip_notes", map[string]any{"text": "New", "current": "Something else"}, "current is not what the notes say now")

	var trip mcpserver.GetTripOutput
	s.addsTo("get_trip", nil, &trip)
	var out mcpserver.AddTripNoteOutput
	s.addsTo("replace_trip_notes", map[string]any{"text": "First\n\n<b>Second</b>", "current": trip.Notes}, &out)
	if got := s.record("trips", tripId).GetString("notes"); got != "<p>First</p><p>&lt;b&gt;Second&lt;/b&gt;</p>" {
		t.Errorf("unexpected notes %q", got)
	}
}

func TestChangeAnExpense(t *testing.T) {
	s := newWritingServer(t)

	var out mcpserver.AddExpenseOutput
	s.addsTo("update_expense", map[string]any{"id": expense2Id, "amount": 95.5, "category": "food"}, &out)
	if out.Expense.Cost.Amount != 95.5 || out.Expense.Cost.Currency != "USD" || out.Expense.Category != "food" || out.Expense.Name != "Museum passes" {
		t.Fatalf("unexpected expense %s", pretty(out))
	}
	s.refuses("update_expense", map[string]any{"id": expense2Id, "category": "yachts"}, "category must be one of")
	s.refuses("update_expense", map[string]any{"id": expense2Id, "amount": 0}, "amount must be a positive number")

	split := s.record("trip_expenses", expense2Id)
	split.Set("splits", []map[string]any{{"travellerId": profileId, "amount": 95.5}})
	if err := s.app.Save(split); err != nil {
		t.Fatal(err)
	}
	s.refuses("update_expense", map[string]any{"id": expense2Id, "amount": 10}, "split between travellers")
	s.addsTo("update_expense", map[string]any{"id": expense2Id, "name": "Dinner"}, &out)
}

func TestDeleteEntries(t *testing.T) {
	s := newWritingServer(t)

	s.refuses("delete_entry", map[string]any{"kind": "activity", "id": activityId, "name": "Orsay"}, `is "Louvre", not "Orsay"; nothing was deleted`)
	s.refuses("delete_entry", map[string]any{"kind": "lodging", "id": activityId, "name": "Louvre"}, "no lodging with this id")
	s.refuses("delete_entry", map[string]any{"kind": "day_note", "id": todoId, "name": "Buy insurance"}, "no day note with this id")
	for _, kind := range []string{"trip", "trips", "user", "users", "settings", "traveller"} {
		s.refuses("delete_entry", map[string]any{"kind": kind, "id": tripId, "name": "Paris in June"}, "kind must be one of")
	}

	var out mcpserver.DeleteEntryOutput
	s.addsTo("delete_entry", map[string]any{"kind": "transportation", "id": transportId, "name": "JFK"}, &out)
	if out.Deleted != "JFK" || out.Expense == nil || out.Expense.Id != expenseId {
		t.Fatalf("expected the cost that is left, got %s", pretty(out))
	}
	for _, entry := range []struct{ kind, collection, id, name string }{
		{"expense", "trip_expenses", expenseId, "Flight tickets"},
		{"activity", "activities", activityId, "louvre"},
		{"lodging", "lodgings", lodgingId, "Hotel Paris"},
		{"list_item", "trip_list_items", todoId, "Buy insurance"},
	} {
		s.addsTo("delete_entry", map[string]any{"kind": entry.kind, "id": entry.id, "name": entry.name}, nil)
		if _, err := s.app.FindRecordById(entry.collection, entry.id); err == nil {
			t.Errorf("the %s is still there", entry.kind)
		}
	}
	s.record("trips", tripId)
}

// An id from another trip is as good as missing, for every tool that takes one,
// also when the user may change both trips.
func TestChangesStayOnTheirTrip(t *testing.T) {
	s := newWritingServer(t)
	for tool, args := range tripTools {
		if args["id"] == nil {
			continue
		}
		s.expectToolError(tokens["owner"], tool, withTrip(args, pastTripId), "with this id on this trip")
	}
	if s.record("activities", activityId).GetString("name") != "Louvre" || s.record("trip_expenses", expenseId).GetString("name") != "Flight tickets" {
		t.Error("something was changed through another trip")
	}
}
