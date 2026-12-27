package mcpserver

import (
	"backend/tripdates"
	"backend/untimed"
	"context"
	"fmt"
	"sort"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// ---- get_itinerary

type ItineraryInput struct {
	TripId string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Date   string `json:"date,omitempty" jsonschema:"a single day to return, as YYYY-MM-DD. Leave out for the whole trip"`
}

// ItineraryOutput lays a trip out by day. Like the web app's itinerary, every
// time is the local time at its place, so a flight that leaves at 08:00 and
// lands at 15:30 local time is listed with those times, whichever time zones
// it crosses.
type ItineraryOutput struct {
	TripId   string `json:"tripId"`
	TripName string `json:"tripName"`
	Days     []Day  `json:"days"`
}

// Day is one calendar day of a trip. Days of the trip with nothing planned are
// included with no entries.
type Day struct {
	Date    string    `json:"date"`
	Weekday string    `json:"weekday"`
	Entries []Entry   `json:"entries"`
	Notes   []DayNote `json:"notes,omitempty" jsonschema:"notes people wrote about the day"`
}

// DayNote is a note about a day of a trip.
type DayNote struct {
	Id   string `json:"id"`
	Text string `json:"text"`
}

// Entry is one thing happening on a day.
type Entry struct {
	Time   string `json:"time,omitempty" jsonschema:"HH:MM local time; absent for an entry that lasts the whole day, such as a night at a lodging, and for one whose time is not known"`
	Kind   string `json:"kind" jsonschema:"transportation, lodging or activity"`
	Event  string `json:"event" jsonschema:"departure, arrival, in transit, check-in, check-out, stay or activity"`
	Title  string `json:"title"`
	Detail string `json:"detail,omitempty"`
	Status string `json:"status,omitempty" jsonschema:"pending or confirmed; absent when nobody has said"`
	Id     string `json:"id" jsonschema:"the id of the transportation, lodging or activity"`

	at time.Time
	// late entries have no time and come after the day's others
	late bool
	// plan is one whose time is not known: it comes after those with a time,
	// unless it stands beside a flight
	plan, beside bool
}

func getItinerary(_ context.Context, c *caller, in ItineraryInput) (ItineraryOutput, error) {
	var only string
	if in.Date != "" {
		day, err := time.Parse(dateLayout, strings.TrimSpace(in.Date))
		if err != nil {
			return ItineraryOutput{}, fmt.Errorf("date must be YYYY-MM-DD, not %q", in.Date)
		}
		only = day.Format(dateLayout)
	}

	trip, err := c.trip(in.TripId)
	if err != nil {
		return ItineraryOutput{}, err
	}
	contents, err := c.contents(trip)
	if err != nil {
		return ItineraryOutput{}, err
	}

	// Stored local times are read as UTC, so the calendar works in UTC, and
	// so do the trip's days.
	days := newCalendar(time.UTC)
	if first, last, ok := tripdates.Days(trip, zone(c.user)); ok {
		start, _ := types.ParseDateTime(first)
		end, _ := types.ParseDateTime(last)
		days.spanTrip(start, end, time.UTC)
	}

	for _, r := range contents.transportations {
		addTransportation(days, r, contents.transportations)
	}
	for _, r := range contents.lodgings {
		addLodging(days, r)
	}
	for _, r := range contents.activities {
		addActivity(days, r)
	}

	notes, err := c.tripContents("trip_list_items", trip, "position")
	if err != nil {
		return ItineraryOutput{}, err
	}
	for _, r := range notes {
		if r.GetString("kind") == "day_note" && !r.GetDateTime("due").IsZero() {
			day := days.day(r.GetDateTime("due").Time())
			day.Notes = append(day.Notes, DayNote{Id: r.Id, Text: firstOf(r.GetString("notes"), r.GetString("name"))})
		}
	}

	out := ItineraryOutput{TripId: trip.Id, TripName: trip.GetString("name"), Days: []Day{}}
	for _, day := range days.sorted() {
		if only == "" || day.Date == only {
			out.Days = append(out.Days, day)
		}
	}
	if only != "" && len(out.Days) == 0 {
		date, _ := time.Parse(dateLayout, only)
		out.Days = append(out.Days, Day{Date: only, Weekday: date.Weekday().String(), Entries: []Entry{}})
	}
	return out, nil
}

// calendar collects entries by local date.
type calendar struct {
	loc  *time.Location
	days map[string]*Day
}

func newCalendar(loc *time.Location) *calendar {
	return &calendar{loc: loc, days: map[string]*Day{}}
}

func (c *calendar) day(t time.Time) *Day {
	local := t.In(c.loc)
	key := local.Format(dateLayout)
	day, ok := c.days[key]
	if !ok {
		day = &Day{Date: key, Weekday: local.Weekday().String(), Entries: []Entry{}}
		c.days[key] = day
	}
	return day
}

// spanTrip adds every day of the trip, so that free days are listed too. The
// trip's start and end are instants, taken as dates in loc.
func (c *calendar) spanTrip(start, end types.DateTime, loc *time.Location) {
	if start.IsZero() {
		return
	}
	asLocalDate := func(dt types.DateTime) types.DateTime {
		t := dt.Time().In(loc)
		day, _ := types.ParseDateTime(time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC))
		return day
	}
	last := types.DateTime{}
	if !end.IsZero() {
		last = asLocalDate(end)
	}
	c.eachDay(asLocalDate(start), last, func(time.Time) {})
}

// eachDay calls fn with noon of every local day from start to end, inclusive.
func (c *calendar) eachDay(start, end types.DateTime, fn func(day time.Time)) {
	if start.IsZero() {
		return
	}
	first := start.Time().In(c.loc)
	last := first
	if !end.IsZero() && end.Time().After(first) {
		last = end.Time().In(c.loc)
	}

	day := time.Date(first.Year(), first.Month(), first.Day(), 12, 0, 0, 0, c.loc)
	stop := time.Date(last.Year(), last.Month(), last.Day(), 12, 0, 0, 0, c.loc)
	for i := 0; !day.After(stop) && i < maxItineraryDays; i++ {
		c.day(day)
		fn(day)
		day = day.AddDate(0, 0, 1)
	}
}

func (c *calendar) add(at time.Time, timed bool, entry Entry) {
	if timed {
		entry.Time = at.In(c.loc).Format("15:04")
	}
	entry.at = at
	day := c.day(at)
	day.Entries = append(day.Entries, entry)
}

func (c *calendar) sorted() []Day {
	keys := make([]string, 0, len(c.days))
	for key := range c.days {
		keys = append(keys, key)
	}
	sort.Strings(keys)

	out := make([]Day, 0, len(keys))
	for _, key := range keys {
		day := c.days[key]
		// all-day entries first, then by time, then what has none, and last a stay or a car that begins that day
		place := func(e Entry) int {
			switch {
			case e.late:
				return 3
			case e.Time != "" || e.beside:
				return 1
			case e.plan:
				return 2
			}
			return 0
		}
		sort.SliceStable(day.Entries, func(i, j int) bool {
			a, b := day.Entries[i], day.Entries[j]
			if place(a) != place(b) {
				return place(a) < place(b)
			}
			return a.at.Before(b.at)
		})
		out = append(out, *day)
	}
	return out
}

func sameDay(a, b time.Time, loc *time.Location) bool {
	return a.In(loc).Format(dateLayout) == b.In(loc).Format(dateLayout)
}

func addTransportation(days *calendar, r *core.Record, all []*core.Record) {
	departure, arrival := r.GetDateTime("departureTime"), r.GetDateTime("arrivalTime")
	if departure.IsZero() {
		return
	}

	kind := r.GetString("type")
	if kind == "parking" {
		addParking(days, r, departure.Time(), arrival)
		return
	}
	leaves, plan, beside := departure.Time(), untimed.At(r, untimed.Start) && kind != "rental_car", false
	if plan && kind != "flight" {
		if at, ok := besideFlight(r, all); ok {
			leaves, beside = at, true
		}
	}
	route := fmt.Sprintf("%s to %s", r.GetString("origin"), r.GetString("destination"))
	detail := summarizeDetails(details(r))

	if arrival.IsZero() || sameDay(departure.Time(), arrival.Time(), days.loc) {
		title := fmt.Sprintf("%s from %s", capitalize(kind), route)
		if !arrival.IsZero() && !untimed.At(r, untimed.End) {
			title += ", arriving " + arrival.Time().In(days.loc).Format("15:04")
		}
		days.add(leaves, !untimed.At(r, untimed.Start), Entry{plan: plan, beside: beside, Kind: "transportation", Event: "departure", Title: title, Detail: detail, Id: r.Id, Status: r.GetString("status")})
		return
	}

	days.add(leaves, !untimed.At(r, untimed.Start), Entry{
		plan: plan, beside: beside,
		Kind: "transportation", Event: "departure", Id: r.Id, Status: r.GetString("status"), Detail: detail,
		late:  kind == "rental_car" && untimed.At(r, untimed.Start),
		Title: fmt.Sprintf("%s departs from %s", capitalize(kind), route),
	})
	// a long journey, such as a car rental, also covers the days in between
	days.eachDay(departure, arrival, func(day time.Time) {
		if sameDay(day, departure.Time(), days.loc) || sameDay(day, arrival.Time(), days.loc) {
			return
		}
		days.add(day, false, Entry{Kind: "transportation", Event: "in transit", Id: r.Id, Status: r.GetString("status"), Title: fmt.Sprintf("%s from %s", capitalize(kind), route)})
	})
	days.add(arrival.Time(), !untimed.At(r, untimed.End), Entry{
		Kind: "transportation", Event: "arrival", Id: r.Id, Status: r.GetString("status"),
		Title: fmt.Sprintf("%s arrives at %s", capitalize(kind), r.GetString("destination")),
	})
}

// addParking lists a parked car on the days it is dropped off and picked up,
// and not on the days it stands there, as the web app's itinerary does.
func addParking(days *calendar, r *core.Record, from time.Time, to types.DateTime) {
	values := details(r)
	place, _ := values["provider"].(string)
	if place == "" {
		place = r.GetString("origin")
	}
	days.add(from, !untimed.At(r, untimed.Start), Entry{
		Kind: "transportation", Event: "departure", Id: r.Id, Status: r.GetString("status"), Title: "Park the car at " + place, Detail: summarizeDetails(values),
	})
	if !to.IsZero() {
		days.add(to.Time(), !untimed.At(r, untimed.End), Entry{Kind: "transportation", Event: "arrival", Id: r.Id, Status: r.GetString("status"), Title: "Pick up the car at " + place, late: untimed.At(r, untimed.End)})
	}
}

func addLodging(days *calendar, r *core.Record) {
	checkIn, checkOut := r.GetDateTime("startDate"), r.GetDateTime("endDate")
	if checkIn.IsZero() {
		return
	}
	name := r.GetString("name")
	detail := placeDetail(r)

	days.add(checkIn.Time(), !untimed.At(r, untimed.Start), Entry{Kind: "lodging", Event: "check-in", Title: "Check in at " + name, Detail: detail, Id: r.Id, Status: r.GetString("status"), late: untimed.At(r, untimed.Start)})
	if checkOut.IsZero() || !checkOut.Time().After(checkIn.Time()) {
		return
	}
	days.eachDay(checkIn, checkOut, func(day time.Time) {
		if sameDay(day, checkIn.Time(), days.loc) || sameDay(day, checkOut.Time(), days.loc) {
			return
		}
		days.add(day, false, Entry{Kind: "lodging", Event: "stay", Title: "Staying at " + name, Id: r.Id, Status: r.GetString("status")})
	})
	days.add(checkOut.Time(), !untimed.At(r, untimed.End), Entry{Kind: "lodging", Event: "check-out", Title: "Check out of " + name, Id: r.Id, Status: r.GetString("status")})
}

func addActivity(days *calendar, r *core.Record) {
	start, end := r.GetDateTime("startDate"), r.GetDateTime("endDate")
	if start.IsZero() {
		return
	}
	title := r.GetString("name")
	if !end.IsZero() && end.Time().After(start.Time()) {
		if untimed.At(r, untimed.End) {
			if !sameDay(start.Time(), end.Time(), days.loc) {
				title += ", until " + localDate(end)
			}
		} else if sameDay(start.Time(), end.Time(), days.loc) {
			title += ", until " + end.Time().In(days.loc).Format("15:04")
		} else {
			title += ", until " + end.Time().In(days.loc).Format(localLayout)
		}
	}
	days.add(start.Time(), !untimed.At(r, untimed.Start), Entry{plan: untimed.At(r, untimed.Start), Kind: "activity", Event: "activity", Title: title, Detail: r.GetString("address"), Id: r.Id, Status: r.GetString("status")})
}

// summarizeDetails writes the most useful details of a journey on one line.
func summarizeDetails(values map[string]any) string {
	parts := []string{}
	for _, key := range []string{"provider", "rentalCompany", "flightNumber", "reservation", "confirmationCode", "seats"} {
		if value, ok := values[key]; ok {
			parts = append(parts, fmt.Sprintf("%s: %v", key, value))
		}
	}
	return strings.Join(parts, "; ")
}

func capitalize(text string) string {
	if text == "" {
		return "Journey"
	}
	return strings.ToUpper(text[:1]) + text[1:]
}
