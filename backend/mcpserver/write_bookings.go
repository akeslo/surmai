package mcpserver

import (
	"backend/expenses"
	"backend/textmatch"
	"backend/tripdates"
	"backend/untimed"
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// The write tools for journeys, stays and activities. Each saves a booking as
// the web app's form for it does, so that it can be edited there afterwards.
//
// A field that is left out of a change keeps its value, and an empty one is
// cleared. That is why the fields are pointers.

// TransportationFields are the fields of a journey, a car rental or a parked car.
type TransportationFields struct {
	Origin             *string   `json:"origin,omitempty" jsonschema:"where it starts. For a flight the three letter IATA code of the airport, such as JFK; for a rental car the pickup place; for parking the address"`
	Destination        *string   `json:"destination,omitempty" jsonschema:"where it ends. For a flight the IATA code of the airport; for a rental car the drop-off place, the pickup place if left out; not used for parking"`
	Departure          *string   `json:"departure,omitempty" jsonschema:"when it leaves, a car is picked up or a parked car dropped off: YYYY-MM-DDTHH:MM in the local time there, without a UTC offset, or YYYY-MM-DD when no time is known"`
	Arrival            *string   `json:"arrival,omitempty" jsonschema:"when it arrives, a rental car is returned or a parked car picked up, in the same form and in the local time there. Its day alone when the time is not known"`
	Provider           *string   `json:"provider,omitempty" jsonschema:"the airline by name or code, the rental company, the car park or the operator"`
	FlightNumber       *string   `json:"flightNumber,omitempty" jsonschema:"flights only: such as BA117"`
	ConfirmationCode   *string   `json:"confirmationCode,omitempty"`
	Seats              *string   `json:"seats,omitempty" jsonschema:"flights only: such as 23A, 23B"`
	SpotNumber         *string   `json:"spotNumber,omitempty" jsonschema:"parking only"`
	OriginAddress      *string   `json:"originAddress,omitempty" jsonschema:"not for flights, rental cars and parking: the street address it starts from"`
	DestinationAddress *string   `json:"destinationAddress,omitempty" jsonschema:"not for flights, rental cars and parking: the street address it goes to"`
	TripDestination    *string   `json:"tripDestination,omitempty" jsonschema:"rental cars and parking only: the trip destination it is in, by name, which gives it its time zone"`
	Notes              *string   `json:"notes,omitempty" jsonschema:"plain text"`
	Status             *string   `json:"status,omitempty" jsonschema:"pending while it still has to be booked or confirmed, else confirmed"`
	Link               *string   `json:"link,omitempty" jsonschema:"a web address"`
	Amount             *float64  `json:"amount,omitempty" jsonschema:"what it costs, which is kept as an expense of the trip. 0 removes the cost"`
	Currency           *string   `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	Travellers         *[]string `json:"travellers,omitempty" jsonschema:"who it is for, by name as get_trip gives them. Leave out for everyone"`
	Position
}

type AddTransportationInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Type   string `json:"type" jsonschema:"flight, train, bus, car, boat, bike, rental_car or parking"`
	TransportationFields
}

type UpdateTransportationInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Id     string `json:"id" jsonschema:"the id of the transportation, from get_trip"`
	TransportationFields
}

type TransportationOutput struct {
	TripId         string         `json:"tripId"`
	Transportation Transportation `json:"transportation"`
}

// LodgingFields are the fields of a stay.
type LodgingFields struct {
	Name             *string   `json:"name,omitempty"`
	Address          *string   `json:"address,omitempty" jsonschema:"the street address, or the town when that is all that is known"`
	CheckIn          *string   `json:"checkIn,omitempty" jsonschema:"YYYY-MM-DDTHH:MM in the local time there, without a UTC offset, or YYYY-MM-DD when no time is known"`
	CheckOut         *string   `json:"checkOut,omitempty" jsonschema:"in the same form"`
	ConfirmationCode *string   `json:"confirmationCode,omitempty"`
	Destination      *string   `json:"destination,omitempty" jsonschema:"the trip destination it is in, by name, which gives it its time zone. Leave out when the trip has only one"`
	Notes            *string   `json:"notes,omitempty" jsonschema:"plain text"`
	Status           *string   `json:"status,omitempty" jsonschema:"pending while it still has to be booked or confirmed, else confirmed"`
	Link             *string   `json:"link,omitempty" jsonschema:"a web address"`
	Amount           *float64  `json:"amount,omitempty" jsonschema:"what it costs, which is kept as an expense of the trip. 0 removes the cost"`
	Currency         *string   `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	Travellers       *[]string `json:"travellers,omitempty" jsonschema:"who it is for, by name as get_trip gives them. Leave out for everyone"`
	Position
}

type AddLodgingInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Type   string `json:"type,omitempty" jsonschema:"hotel, home, vacation_rental or camp_site. Defaults to hotel"`
	LodgingFields
}

type UpdateLodgingInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Id     string `json:"id" jsonschema:"the id of the lodging, from get_trip"`
	LodgingFields
}

type LodgingOutput struct {
	TripId  string  `json:"tripId"`
	Lodging Lodging `json:"lodging"`
}

type UpdateActivityInput struct {
	TripId           string    `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Id               string    `json:"id" jsonschema:"the id of the activity, from get_trip"`
	Name             *string   `json:"name,omitempty"`
	Start            *string   `json:"start,omitempty" jsonschema:"YYYY-MM-DDTHH:MM in the local time there, without a UTC offset, or YYYY-MM-DD when no time is known"`
	End              *string   `json:"end,omitempty" jsonschema:"in the same form. An empty text removes it"`
	Address          *string   `json:"address,omitempty"`
	Destination      *string   `json:"destination,omitempty" jsonschema:"the trip destination it is in, by name, which gives it its time zone"`
	Description      *string   `json:"description,omitempty" jsonschema:"plain text"`
	ConfirmationCode *string   `json:"confirmationCode,omitempty"`
	Status           *string   `json:"status,omitempty" jsonschema:"pending while it still has to be booked or confirmed, else confirmed"`
	Link             *string   `json:"link,omitempty" jsonschema:"a web address"`
	Amount           *float64  `json:"amount,omitempty" jsonschema:"what it costs, which is kept as an expense of the trip. 0 removes the cost"`
	Currency         *string   `json:"currency,omitempty" jsonschema:"the ISO 4217 currency code of amount, such as EUR"`
	Travellers       *[]string `json:"travellers,omitempty" jsonschema:"who it is for, by name as get_trip gives them"`
	Type             *string   `json:"type,omitempty" jsonschema:"restaurant for a table or a meal, empty for any other activity"`
	PartySize        *int      `json:"partySize,omitempty" jsonschema:"restaurant only: for how many people the table is, 0 for none given"`
	Position
}

type UpdateActivityOutput struct {
	TripId   string   `json:"tripId"`
	Activity Activity `json:"activity"`
}

var transportationTypes = []string{"flight", "train", "bus", "car", "boat", "bike", "rental_car", "parking"}
var lodgingTypes = []string{"hotel", "home", "vacation_rental", "camp_site"}

// ---- the tools

func enterTransportation(_ context.Context, c *caller, in AddTransportationInput) (TransportationOutput, error) {
	kind := strings.ToLower(strings.TrimSpace(in.Type))
	if kind == "car_rental" {
		kind = "rental_car"
	}
	if !slices.Contains(transportationTypes, kind) {
		return TransportationOutput{}, fmt.Errorf("type must be one of %s", strings.Join(transportationTypes, ", "))
	}
	return c.saveTransportation(in.TripId, "", kind, in.TransportationFields)
}

func updateTransportation(_ context.Context, c *caller, in UpdateTransportationInput) (TransportationOutput, error) {
	if in.Id == "" {
		return TransportationOutput{}, errors.New("id is required")
	}
	return c.saveTransportation(in.TripId, in.Id, "", in.TransportationFields)
}

func (c *caller) saveTransportation(tripId, id, kind string, in TransportationFields) (TransportationOutput, error) {
	saved, index, err := c.saveBooking(bookingChange{
		tripId: tripId, id: id, collection: "transportations", noun: "transportation", category: "transportation",
		start: in.Departure, end: in.Arrival, startName: "departure", endName: "arrival", endRequired: true,
		status: in.Status, link: in.Link, amount: in.Amount, currency: in.Currency, travellers: in.Travellers,
		apply: func(app core.App, trip, r *core.Record, metadata map[string]any) error {
			if kind != "" {
				r.Set("type", kind)
			}
			return in.apply(app, trip, r, metadata)
		},
		expenseName: transportationExpense,
	})
	if err != nil {
		return TransportationOutput{}, err
	}
	return TransportationOutput{TripId: tripId, Transportation: toTransportation(saved, index)}, nil
}

// apply sets the fields that are only a journey's, where the form of its type
// keeps them.
func (in TransportationFields) apply(app core.App, trip, r *core.Record, metadata map[string]any) error {
	kind := r.GetString("type")
	flight, atPlace := kind == "flight", kind == "rental_car" || kind == "parking"
	for _, field := range []struct {
		name  string
		value *string
		used  bool
	}{
		{"flightNumber", in.FlightNumber, flight},
		{"seats", in.Seats, flight},
		{"spotNumber", in.SpotNumber, kind == "parking"},
		{"originAddress", in.OriginAddress, !flight && !atPlace},
		{"destinationAddress", in.DestinationAddress, !flight && !atPlace},
		{"notes", in.Notes, true},
	} {
		if field.value == nil {
			continue
		}
		if !field.used {
			return fmt.Errorf("%s is not used for a %s", field.name, strings.ReplaceAll(kind, "_", " "))
		}
		setText(metadata, field.name, *field.value)
	}
	if in.TripDestination != nil && !atPlace {
		return errors.New("tripDestination is only used for a rental car or parking")
	}
	if (in.Latitude != nil || in.Longitude != nil) && !atPlace {
		return errors.New("latitude and longitude are only used for a rental car or parking")
	}
	if err := in.Position.set(metadata); err != nil {
		return err
	}

	// a rental comes back to where it was picked up, and a parked car stays
	// where it is, unless the call says otherwise
	destination := in.Destination
	if kind == "parking" || kind == "rental_car" && r.IsNew() && destination == nil {
		destination = in.Origin
	}
	for _, end := range []struct {
		name  string
		value *string
	}{{"origin", in.Origin}, {"destination", destination}} {
		if end.value == nil {
			continue
		}
		text := strings.TrimSpace(*end.value)
		delete(metadata, end.name)
		if flight {
			airport, err := airportOf(app, text)
			if err != nil {
				return fmt.Errorf("%s: %w", end.name, err)
			}
			if airport != nil {
				text, _ = airport["iataCode"].(string)
				metadata[end.name] = airport
			}
		} else if !atPlace {
			if place, err := destinationNamed(trip, text); err == nil && place != nil && text != "" {
				metadata[end.name] = place
			}
		}
		r.Set(end.name, text)
	}
	if r.GetString("origin") == "" || r.GetString("destination") == "" {
		return errors.New("origin and destination are required")
	}

	if atPlace && (in.TripDestination != nil || r.IsNew()) {
		if err := setPlace(trip, metadata, in.TripDestination); err != nil {
			return err
		}
	}

	provider, code := "provider", "reservation"
	if kind == "rental_car" {
		provider = "rentalCompany"
	}
	if atPlace {
		code = "confirmationCode"
	}
	if in.ConfirmationCode != nil {
		setText(metadata, code, *in.ConfirmationCode)
	}
	switch {
	case flight && (in.Provider != nil || in.FlightNumber != nil && metadata["provider"] == nil):
		number, _ := metadata["flightNumber"].(string)
		delete(metadata, "provider")
		if airline := airlineOf(app, valueOf(in.Provider), number); airline != nil {
			metadata["provider"] = airline
		}
	case !flight && in.Provider != nil:
		setText(metadata, provider, *in.Provider)
	}
	return nil
}

func transportationExpense(r *core.Record, metadata map[string]any) string {
	origin, destination := r.GetString("origin"), r.GetString("destination")
	switch r.GetString("type") {
	case "flight":
		return fmt.Sprintf("Flight: %s to %s", origin, destination)
	case "rental_car":
		company, _ := metadata["rentalCompany"].(string)
		return "Car Rental: " + firstOf(company, origin)
	case "parking":
		provider, _ := metadata["provider"].(string)
		return "Parking: " + firstOf(provider, origin)
	}
	return fmt.Sprintf("Transportation: %s -> %s", origin, destination)
}

func enterLodging(_ context.Context, c *caller, in AddLodgingInput) (LodgingOutput, error) {
	kind := strings.ToLower(strings.TrimSpace(in.Type))
	if kind == "" {
		kind = "hotel"
	}
	if !slices.Contains(lodgingTypes, kind) {
		return LodgingOutput{}, fmt.Errorf("type must be one of %s", strings.Join(lodgingTypes, ", "))
	}
	return c.saveLodging(in.TripId, "", kind, in.LodgingFields)
}

func updateLodging(_ context.Context, c *caller, in UpdateLodgingInput) (LodgingOutput, error) {
	if in.Id == "" {
		return LodgingOutput{}, errors.New("id is required")
	}
	return c.saveLodging(in.TripId, in.Id, "", in.LodgingFields)
}

func (c *caller) saveLodging(tripId, id, kind string, in LodgingFields) (LodgingOutput, error) {
	saved, index, err := c.saveBooking(bookingChange{
		tripId: tripId, id: id, collection: "lodgings", noun: "lodging", category: "lodging",
		start: in.CheckIn, end: in.CheckOut, startName: "checkIn", endName: "checkOut", endRequired: true,
		status: in.Status, link: in.Link, amount: in.Amount, currency: in.Currency, travellers: in.Travellers,
		apply: func(_ core.App, trip, r *core.Record, metadata map[string]any) error {
			if kind != "" {
				r.Set("type", kind)
			}
			setField(r, "name", in.Name)
			setField(r, "address", in.Address)
			setField(r, "confirmationCode", in.ConfirmationCode)
			if in.Notes != nil {
				setText(metadata, "notes", *in.Notes)
			}
			if r.GetString("name") == "" || r.GetString("address") == "" {
				return errors.New("name and address are required")
			}
			if err := in.Position.set(metadata); err != nil {
				return err
			}
			if in.Destination != nil || r.IsNew() {
				return setPlace(trip, metadata, in.Destination)
			}
			return nil
		},
		expenseName: func(r *core.Record, _ map[string]any) string { return "Lodging: " + r.GetString("name") },
	})
	if err != nil {
		return LodgingOutput{}, err
	}
	return LodgingOutput{TripId: tripId, Lodging: toLodging(saved, index)}, nil
}

func updateActivity(_ context.Context, c *caller, in UpdateActivityInput) (UpdateActivityOutput, error) {
	if in.Id == "" {
		return UpdateActivityOutput{}, errors.New("id is required")
	}
	var kind string
	if in.Type != nil {
		var err error
		if kind, err = activityType(*in.Type); err != nil {
			return UpdateActivityOutput{}, err
		}
	}
	saved, index, err := c.saveBooking(bookingChange{
		tripId: in.TripId, id: in.Id, collection: "activities", noun: "activity", category: "activities",
		start: in.Start, end: in.End, startName: "start", endName: "end",
		status: in.Status, link: in.Link, amount: in.Amount, currency: in.Currency, travellers: in.Travellers,
		apply: func(_ core.App, trip, r *core.Record, metadata map[string]any) error {
			setField(r, "name", in.Name)
			setField(r, "address", in.Address)
			setField(r, "description", in.Description)
			setField(r, "confirmationCode", in.ConfirmationCode)
			if r.GetString("name") == "" {
				return errors.New("name is required")
			}
			if in.Type != nil {
				r.Set("type", kind)
			}
			if err := setPartySize(metadata, r.GetString("type"), in.PartySize); err != nil {
				return err
			}
			if err := in.Position.set(metadata); err != nil {
				return err
			}
			if in.Destination != nil {
				return setPlace(trip, metadata, in.Destination)
			}
			return nil
		},
		expenseName: func(r *core.Record, _ map[string]any) string { return "Activity: " + r.GetString("name") },
	})
	if err != nil {
		return UpdateActivityOutput{}, err
	}
	return UpdateActivityOutput{TripId: in.TripId, Activity: toActivity(saved, index)}, nil
}

// ---- saving

// bookingChange is a booking to add, or with an id one to change.
type bookingChange struct {
	tripId, id, collection string
	noun, category         string // what messages call it, and its cost's category

	start, end         *string
	startName, endName string
	endRequired        bool

	status, link *string
	amount       *float64
	currency     *string
	travellers   *[]string

	// apply sets the fields that only this kind of booking has
	apply       func(app core.App, trip, r *core.Record, metadata map[string]any) error
	expenseName func(r *core.Record, metadata map[string]any) string
}

func (change bookingChange) categoryOf(r *core.Record) string {
	if change.collection == "activities" {
		return activityCategory(r.GetString("type"))
	}
	return change.category
}

// saveBooking saves a change to a booking and its cost, all of it or nothing.
// It returns the booking, and its expense by id.
func (c *caller) saveBooking(change bookingChange) (*core.Record, map[string]*core.Record, error) {
	trip, err := c.writableTrip(change.tripId)
	if err != nil {
		return nil, nil, err
	}

	var saved *core.Record
	index := map[string]*core.Record{}
	err = c.app.RunInTransaction(func(txApp core.App) error {
		var record *core.Record
		if change.id != "" {
			if record, err = entryOfTrip(txApp, trip, change.collection, change.id, change.noun); err != nil {
				return err
			}
		} else {
			collection, err := txApp.FindCollectionByNameOrId(change.collection)
			if err != nil {
				return err
			}
			record = core.NewRecord(collection)
			record.Set("trip", trip.Id)
		}

		metadata := map[string]any{}
		_ = record.UnmarshalJSONField("metadata", &metadata)
		if metadata == nil {
			metadata = map[string]any{}
		}
		if err := change.apply(txApp, trip, record, metadata); err != nil {
			return err
		}
		record.Set("metadata", metadata)

		if change.status != nil {
			status, err := bookingStatus(*change.status)
			if err != nil {
				return err
			}
			record.Set("status", status)
		}
		if change.link != nil {
			link, err := webAddress(*change.link)
			if err != nil {
				return err
			}
			record.Set("link", link)
		}
		if change.travellers != nil {
			ids, err := c.travellerIds(trip, *change.travellers)
			if err != nil {
				return err
			}
			record.Set("travellers", ids)
		}
		if err := change.setTimes(record, trip, zone(c.user)); err != nil {
			return err
		}
		if record.IsNew() {
			if err := change.refuseTwice(txApp, record); err != nil {
				return err
			}
		}
		if err := change.saveCost(txApp, record, metadata, index); err != nil {
			return err
		}
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("could not save the %s: %w", change.noun, err)
		}
		if id := record.GetString("expenseId"); id != "" && index[id] == nil {
			if expense, err := txApp.FindRecordById("trip_expenses", id); err == nil {
				index[id] = expense
			}
		}
		saved = record
		return nil
	})
	return saved, index, err
}

// setTimes sets the ends of the booking the call gives, and checks the whole.
func (change bookingChange) setTimes(record, trip *core.Record, loc *time.Location) error {
	fields := untimed.Collections[change.collection]
	ends := record.GetStringSlice(untimed.Field)
	for _, end := range []struct {
		name, field, end string
		value            *string
	}{
		{change.startName, fields[untimed.Start], untimed.Start, change.start},
		{change.endName, fields[untimed.End], untimed.End, change.end},
	} {
		if end.value == nil {
			continue
		}
		ends = slices.DeleteFunc(ends, func(e string) bool { return e == end.end })
		if strings.TrimSpace(*end.value) == "" {
			record.Set(end.field, nil)
			continue
		}
		at, dayOnly, err := parseBookingTime(end.name, *end.value, end.end)
		if err != nil {
			return err
		}
		if dayOnly {
			ends = append(ends, end.end)
		}
		stored, _ := types.ParseDateTime(at)
		record.Set(end.field, stored)
	}
	record.Set(untimed.Field, ends)

	start, end := record.GetDateTime(fields[untimed.Start]).Time(), record.GetDateTime(fields[untimed.End]).Time()
	if start.IsZero() {
		return fmt.Errorf("%s is required", change.startName)
	}
	if end.IsZero() && change.endRequired {
		return fmt.Errorf("%s is required", change.endName)
	}
	earliest := start
	if change.collection == "transportations" {
		// a flight across the date line lands on the day before it left
		earliest = start.Add(-24 * time.Hour)
	}
	if !end.IsZero() && end.Before(earliest) {
		return fmt.Errorf("%s must not be before %s", change.endName, change.startName)
	}
	if change.start == nil && change.end == nil {
		return nil
	}
	first, last, ok := tripdates.Days(trip, loc)
	if !ok || first.IsZero() || last.IsZero() {
		return nil
	}
	afterTrip := tripdates.Day(last).AddDate(0, 0, 1)
	if start.Before(tripdates.Day(first)) || !start.Before(afterTrip) || !end.Before(afterTrip.AddDate(0, 0, 1)) {
		return fmt.Errorf("the %s must be within the trip, which is from %s to %s", change.noun, dayString(first), dayString(last))
	}
	return nil
}

// refuseTwice keeps a call that is made again, because its answer was lost,
// from adding the booking a second time.
func (change bookingChange) refuseTwice(app core.App, record *core.Record) error {
	field := untimed.Collections[change.collection][untimed.Start]
	others, err := app.FindAllRecords(change.collection, dbx.HashExp{
		"trip": record.GetString("trip"), field: record.GetDateTime(field).String(),
	})
	if err != nil {
		return err
	}
	same := func(name string, other *core.Record) bool {
		return textmatch.Fold(other.GetString(name)) == textmatch.Fold(record.GetString(name))
	}
	for _, other := range others {
		if change.collection == "transportations" && same("type", other) && same("origin", other) && same("destination", other) ||
			change.collection != "transportations" && same("name", other) {
			return fmt.Errorf("the trip already has this %s, with the id %s", change.noun, other.Id)
		}
	}
	return nil
}

// saveCost keeps the booking's cost as an expense of the trip, as the web
// app's forms do.
func (change bookingChange) saveCost(app core.App, record *core.Record, metadata map[string]any, index map[string]*core.Record) error {
	if change.amount == nil && change.currency == nil {
		return nil
	}
	var expense *core.Record
	if id := record.GetString("expenseId"); id != "" {
		if found, err := app.FindRecordById("trip_expenses", id); err == nil && found.GetString("trip") == record.GetString("trip") {
			expense = found
		}
	}

	if change.amount != nil && *change.amount == 0 {
		if expense != nil {
			if err := app.Delete(expense); err != nil {
				return fmt.Errorf("could not remove the cost: %w", err)
			}
		}
		record.Set("cost", nil)
		record.Set("expenseId", "")
		return nil
	}

	before := expenses.CostOf(record, "cost")
	if expense != nil {
		before = expenses.CostOf(expense, "cost")
	}
	cost, err := changedCost(before, change.amount, change.currency)
	if err != nil {
		return err
	}
	if expense == nil {
		collection, err := app.FindCollectionByNameOrId("trip_expenses")
		if err != nil {
			return err
		}
		expense = core.NewRecord(collection)
		expense.Set("trip", record.GetString("trip"))
		expense.Set("name", change.expenseName(record, metadata))
		expense.Set("occurredOn", record.GetDateTime(untimed.Collections[change.collection][untimed.Start]))
		expense.Set("category", change.categoryOf(record))
	} else if err := refuseSplit(expense); err != nil {
		return err
	}
	expense.Set("cost", cost)
	if err := app.Save(expense); err != nil {
		return fmt.Errorf("could not save the cost: %w", err)
	}
	record.Set("cost", cost)
	record.Set("expenseId", expense.Id)
	index[expense.Id] = expense
	return nil
}

// ---- helpers

// entryOfTrip finds something on a trip by its id. What belongs to another
// trip is as good as missing, so that the answer gives nothing away.
func entryOfTrip(app core.App, trip *core.Record, collection, id, noun string) (*core.Record, error) {
	record, err := app.FindRecordById(collection, id)
	if err != nil || record.GetString("trip") != trip.Id {
		return nil, fmt.Errorf("there is no %s with this id on this trip", noun)
	}
	return record, nil
}

// changedCost is a cost after a change to its amount, its currency or both.
func changedCost(before *expenses.Cost, amount *float64, currency *string) (map[string]any, error) {
	cost := expenses.Cost{}
	if before != nil {
		cost = *before
	}
	if amount != nil {
		cost.Value = *amount
	}
	if currency != nil {
		cost.Currency = *currency
	}
	return costFrom(cost.Value, cost.Currency)
}

// refuseSplit keeps an expense whose shares would no longer add up.
func refuseSplit(expense *core.Record) error {
	var splits []any
	_ = expense.UnmarshalJSONField("splits", &splits)
	if len(splits) > 0 {
		return errors.New("this cost is split between travellers, so its amount can only be changed in Surmai")
	}
	return nil
}

func bookingStatus(status string) (string, error) {
	status = strings.ToLower(strings.TrimSpace(status))
	if status != "" && status != "pending" && status != "confirmed" {
		return "", errors.New("status must be pending or confirmed")
	}
	return status, nil
}

func (c *caller) travellerIds(trip *core.Record, wanted []string) ([]string, error) {
	names, err := c.travellersOn(trip)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	for _, name := range wanted {
		id, err := travellerNamed(name, names)
		if err != nil {
			return nil, err
		}
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	return ids, nil
}

// parseBookingTime reads a local time, or a day alone for a booking whose time
// is not known, which gives the placeholder that is stored for it.
func parseBookingTime(field, value, end string) (at time.Time, dayOnly bool, err error) {
	if day, err := time.Parse(dateLayout, strings.TrimSpace(value)); err == nil {
		return untimed.Placeholder(day, end), true, nil
	}
	at, err = parseLocal(field, value)
	if err != nil {
		return at, false, fmt.Errorf("%w, or a day as YYYY-MM-DD when no time is known", err)
	}
	return at, false, nil
}

func valueOf(text *string) string {
	if text == nil {
		return ""
	}
	return strings.TrimSpace(*text)
}

func setField(r *core.Record, name string, value *string) {
	if value != nil {
		r.Set(name, strings.TrimSpace(*value))
	}
}

func setText(metadata map[string]any, name, value string) {
	if value = strings.TrimSpace(value); value == "" {
		delete(metadata, name)
	} else {
		metadata[name] = value
	}
}

// setPlace links a booking to one of the trip's destinations, which gives it a
// time zone.
func setPlace(trip *core.Record, metadata map[string]any, name *string) error {
	place, err := destinationNamed(trip, valueOf(name))
	if err != nil {
		return err
	}
	delete(metadata, "place")
	if place != nil {
		metadata["place"] = place
	}
	return nil
}

// airportOf looks an airport up in the airport list. Without the list any
// text is taken as it is, as the web app does.
func airportOf(app core.App, code string) (map[string]any, error) {
	if code == "" {
		return nil, nil
	}
	record, err := app.FindFirstRecordByFilter("airports", "iataCode = {:code}", dbx.Params{"code": strings.ToUpper(code)})
	if err == nil {
		return listed(record), nil
	}
	if count, err := app.CountRecords("airports"); err == nil && count == 0 {
		return nil, nil
	}
	return nil, fmt.Errorf("%q is not in Surmai's list of airports; give the three letter IATA code", code)
}

// airlineOf looks an airline up by its name or its code, or by the code a
// flight number starts with.
func airlineOf(app core.App, name, flightNumber string) map[string]any {
	number := strings.ToUpper(strings.ReplaceAll(flightNumber, " ", ""))
	code := ""
	if len(number) > 2 {
		code = number[:2]
	}
	if name != "" {
		record, err := app.FindFirstRecordByFilter("airlines", "code = {:code} || name = {:name}", dbx.Params{"code": strings.ToUpper(name), "name": name})
		if err == nil {
			return listed(record)
		}
	}
	if code != "" {
		if record, err := app.FindFirstRecordByFilter("airlines", "code = {:code}", dbx.Params{"code": code}); err == nil {
			return listed(record)
		}
	}
	if name == "" {
		return nil
	}
	return map[string]any{"name": name}
}

func listed(record *core.Record) map[string]any {
	data := maps.Clone(record.FieldsData())
	delete(data, "created")
	delete(data, "updated")
	return data
}
