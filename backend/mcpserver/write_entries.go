package mcpserver

import (
	"backend/expenses"
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// The write tools for list entries, notes about days, the trip's notes and
// expenses, and the one that deletes. See write_bookings.go for how a change
// treats a field that is left out.

const maxNoteLength = 5000

// ---- update_list_item

type UpdateListItemInput struct {
	TripId    string  `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Id        string  `json:"id" jsonschema:"the id of the list entry, from get_trip"`
	Name      *string `json:"name,omitempty"`
	Quantity  *int    `json:"quantity,omitempty" jsonschema:"packing only: how many to pack, 0 for none given"`
	Traveller *string `json:"traveller,omitempty" jsonschema:"todo and packing only: who does it or packs it, by name as get_trip gives it. An empty text makes it everyone's"`
	Due       *string `json:"due,omitempty" jsonschema:"todo only: the day it is due, as YYYY-MM-DD"`
	Link      *string `json:"link,omitempty" jsonschema:"idea only: a web address"`
	Notes     *string `json:"notes,omitempty" jsonschema:"todo and idea only"`
	Priority  *string `json:"priority,omitempty" jsonschema:"todo only: high, medium or low"`
	Category  *string `json:"category,omitempty" jsonschema:"todo and packing only: what the entry is grouped under"`
}

type UpdateListItemOutput struct {
	TripId string   `json:"tripId"`
	Item   ListItem `json:"item"`
}

func updateListItem(_ context.Context, c *caller, in UpdateListItemInput) (UpdateListItemOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return UpdateListItemOutput{}, err
	}
	names, err := c.travellersOn(trip)
	if err != nil {
		return UpdateListItemOutput{}, err
	}

	var item ListItem
	err = c.app.RunInTransaction(func(txApp core.App) error {
		record, err := entryOfTrip(txApp, trip, "trip_list_items", in.Id, "list entry")
		if err != nil {
			return err
		}
		kind := record.GetString("kind")
		if !slices.Contains(listKinds, kind) {
			return errors.New("this is not on one of the trip's lists; a note about a day is changed with save_day_note")
		}

		// The entry as it would be added, with the changes in it, goes through
		// the checks for a new one
		changed := NewListItem{
			Name: record.GetString("name"), Quantity: record.GetInt("quantity"), Due: localDate(record.GetDateTime("due")),
			Link: record.GetString("link"), Notes: record.GetString("notes"),
			Priority: record.GetString("priority"), Category: record.GetString("category"),
		}
		for field, value := range map[*string]*string{&changed.Name: in.Name, &changed.Traveller: in.Traveller, &changed.Due: in.Due, &changed.Link: in.Link, &changed.Notes: in.Notes, &changed.Priority: in.Priority, &changed.Category: in.Category} {
			if value != nil {
				*field = strings.TrimSpace(*value)
			}
		}
		if in.Quantity != nil {
			changed.Quantity = *in.Quantity
		}
		values, err := changed.values(kind, names)
		if err != nil {
			return err
		}
		if changed.Due == "" {
			values["due"] = nil
		}
		if in.Traveller != nil && changed.Traveller == "" {
			values["traveller"] = ""
		}
		record.Load(values)
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("could not save the entry: %w", err)
		}
		item = toListItem(record, names)
		return nil
	})
	if err != nil {
		return UpdateListItemOutput{}, err
	}
	return UpdateListItemOutput{TripId: trip.Id, Item: item}, nil
}

// ---- save_day_note

type SaveDayNoteInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Id     string `json:"id,omitempty" jsonschema:"the id of the note to change, from get_itinerary. Leave out to write a new one"`
	Date   string `json:"date,omitempty" jsonschema:"the day the note is about, as YYYY-MM-DD. Required for a new one"`
	Text   string `json:"text,omitempty" jsonschema:"what the note says, as plain text. Required for a new one"`
}

type SaveDayNoteOutput struct {
	TripId string  `json:"tripId"`
	Date   string  `json:"date"`
	Note   DayNote `json:"note"`
}

func saveDayNote(_ context.Context, c *caller, in SaveDayNoteInput) (SaveDayNoteOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return SaveDayNoteOutput{}, err
	}
	text := strings.TrimSpace(in.Text)
	if len([]rune(text)) > maxNoteLength {
		return SaveDayNoteOutput{}, fmt.Errorf("text may have at most %d characters", maxNoteLength)
	}
	var day time.Time
	if in.Date != "" {
		if day, err = time.Parse(dateLayout, strings.TrimSpace(in.Date)); err != nil {
			return SaveDayNoteOutput{}, fmt.Errorf("date must be YYYY-MM-DD, not %q", in.Date)
		}
	}

	out := SaveDayNoteOutput{TripId: trip.Id}
	err = c.app.RunInTransaction(func(txApp core.App) error {
		var record *core.Record
		if in.Id != "" {
			var err error
			if record, err = entryOfTrip(txApp, trip, "trip_list_items", in.Id, "note about a day"); err != nil {
				return err
			}
			if record.GetString("kind") != "day_note" {
				return errors.New("there is no note about a day with this id on this trip")
			}
		} else {
			if text == "" || day.IsZero() {
				return errors.New("date and text are required for a new note")
			}
			collection, err := txApp.FindCollectionByNameOrId("trip_list_items")
			if err != nil {
				return err
			}
			record = core.NewRecord(collection)
			record.Set("trip", trip.Id)
			record.Set("kind", "day_note")
			record.Set("position", time.Now().UnixMilli())
		}
		if text != "" {
			// as the web app stores one, see src/lib/dayNotes.ts
			firstLine := []rune(strings.TrimSpace(strings.SplitN(text, "\n", 2)[0]))
			record.Set("name", string(firstLine[:min(len(firstLine), 200)]))
			record.Set("notes", text)
		}
		if !day.IsZero() {
			record.Set("due", day)
		}
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("could not save the note: %w", err)
		}
		out.Date = localDate(record.GetDateTime("due"))
		out.Note = DayNote{Id: record.Id, Text: firstOf(record.GetString("notes"), record.GetString("name"))}
		return nil
	})
	if err != nil {
		return SaveDayNoteOutput{}, err
	}
	return out, nil
}

// ---- replace_trip_notes

type ReplaceTripNotesInput struct {
	TripId  string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Text    string `json:"text" jsonschema:"the new notes, as plain text; blank lines start new paragraphs. An empty text removes the notes"`
	Current string `json:"current" jsonschema:"the notes as get_trip gives them now, to be sure that nothing written since is lost"`
}

func replaceTripNotes(_ context.Context, c *caller, in ReplaceTripNotesInput) (AddTripNoteOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddTripNoteOutput{}, err
	}
	err = c.app.RunInTransaction(func(txApp core.App) error {
		record, err := txApp.FindRecordById("trips", trip.Id)
		if err != nil {
			return err
		}
		if strings.TrimSpace(in.Current) != plainText(record.GetString("notes")) {
			return errors.New("current is not what the notes say now; read them again with get_trip")
		}
		record.Set("notes", richText(in.Text))
		trip = record
		return txApp.Save(record)
	})
	if err != nil {
		return AddTripNoteOutput{}, err
	}
	return AddTripNoteOutput{TripId: trip.Id, Notes: plainText(trip.GetString("notes"))}, nil
}

// ---- update_expense

type UpdateExpenseInput struct {
	TripId     string   `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Id         string   `json:"id" jsonschema:"the id of the expense, from list_expenses"`
	Name       *string  `json:"name,omitempty"`
	Amount     *float64 `json:"amount,omitempty" jsonschema:"a positive number"`
	Currency   *string  `json:"currency,omitempty" jsonschema:"ISO 4217 currency code such as EUR"`
	OccurredOn *string  `json:"occurredOn,omitempty" jsonschema:"the day it was paid, as YYYY-MM-DD"`
	Category   *string  `json:"category,omitempty" jsonschema:"one of lodging, transportation, food, entertainment, shopping, activities, healthcare, communication, insurance, visa_fees, souvenirs, tips or other"`
	Notes      *string  `json:"notes,omitempty"`
}

func updateExpense(_ context.Context, c *caller, in UpdateExpenseInput) (AddExpenseOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return AddExpenseOutput{}, err
	}
	out := AddExpenseOutput{TripId: trip.Id}
	err = c.app.RunInTransaction(func(txApp core.App) error {
		record, err := entryOfTrip(txApp, trip, "trip_expenses", in.Id, "expense")
		if err != nil {
			return err
		}
		setField(record, "name", in.Name)
		setField(record, "notes", in.Notes)
		if record.GetString("name") == "" {
			return errors.New("name is required")
		}
		if in.Amount != nil || in.Currency != nil {
			if err := refuseSplit(record); err != nil {
				return err
			}
			cost, err := changedCost(expenses.CostOf(record, "cost"), in.Amount, in.Currency)
			if err != nil {
				return err
			}
			record.Set("cost", cost)
		}
		if in.OccurredOn != nil {
			day, err := time.Parse(dateLayout, strings.TrimSpace(*in.OccurredOn))
			if err != nil {
				return fmt.Errorf("occurredOn must be YYYY-MM-DD, not %q", *in.OccurredOn)
			}
			record.Set("occurredOn", day)
		}
		if in.Category != nil {
			category := strings.ToLower(strings.TrimSpace(*in.Category))
			if !slices.Contains(ExpenseCategories, category) {
				return fmt.Errorf("category must be one of %s", strings.Join(ExpenseCategories, ", "))
			}
			record.Set("category", category)
		}
		if err := txApp.Save(record); err != nil {
			return fmt.Errorf("could not save the expense: %w", err)
		}
		out.Expense = toExpense(record, nil)
		return nil
	})
	if err != nil {
		return AddExpenseOutput{}, err
	}
	return out, nil
}

// ---- delete_entry

// deletable are the kinds of things delete_entry takes, with where they are.
// A trip, a person or a setting is not among them.
var deletable = map[string]string{
	"transportation": "transportations",
	"lodging":        "lodgings",
	"activity":       "activities",
	"expense":        "trip_expenses",
	"list_item":      "trip_list_items",
	"day_note":       "trip_list_items",
}

type DeleteEntryInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Kind   string `json:"kind" jsonschema:"transportation, lodging, activity, expense, list_item or day_note"`
	Id     string `json:"id" jsonschema:"the id of the entry"`
	Name   string `json:"name" jsonschema:"the entry's name, or its origin for a transportation, or the first line of a day note, to be sure it is the right one"`
}

type DeleteEntryOutput struct {
	TripId  string   `json:"tripId"`
	Deleted string   `json:"deleted" jsonschema:"the name of what was deleted"`
	Expense *Expense `json:"expense,omitempty" jsonschema:"the booking's cost, which stays among the trip's expenses. Ask the user whether to delete it as well"`
}

func deleteEntry(_ context.Context, c *caller, in DeleteEntryInput) (DeleteEntryOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return DeleteEntryOutput{}, err
	}
	kind := strings.ToLower(strings.TrimSpace(in.Kind))
	collection, ok := deletable[kind]
	if !ok {
		return DeleteEntryOutput{}, errors.New("kind must be one of transportation, lodging, activity, expense, list_item, day_note")
	}
	noun := strings.ReplaceAll(kind, "_", " ")

	out := DeleteEntryOutput{TripId: trip.Id}
	err = c.app.RunInTransaction(func(txApp core.App) error {
		record, err := entryOfTrip(txApp, trip, collection, in.Id, noun)
		if err != nil {
			return err
		}
		if collection == "trip_list_items" && (record.GetString("kind") == "day_note") != (kind == "day_note") {
			return fmt.Errorf("there is no %s with this id on this trip", noun)
		}
		name := record.GetString("name")
		if kind == "transportation" {
			name = record.GetString("origin")
		}
		if !strings.EqualFold(strings.TrimSpace(in.Name), strings.TrimSpace(name)) {
			return fmt.Errorf("the %s with this id is %q, not %q; nothing was deleted", noun, name, in.Name)
		}
		if id := record.GetString("expenseId"); id != "" {
			if expense, err := entryOfTrip(txApp, trip, "trip_expenses", id, "expense"); err == nil {
				left := toExpense(expense, nil)
				out.Expense = &left
			}
		}
		out.Deleted = name
		if err := txApp.Delete(record); err != nil {
			return fmt.Errorf("could not delete the %s: %w", noun, err)
		}
		return nil
	})
	if err != nil {
		return DeleteEntryOutput{}, err
	}
	return out, nil
}
