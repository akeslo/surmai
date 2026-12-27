package routes

import (
	"backend/localtime"
	"backend/tripdates"
	"backend/trips"
	bt "backend/types"
	"backend/untimed"
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	ics "github.com/arran4/golang-ical"
	"github.com/samber/lo"
)

func GenerateIcsData(e *core.RequestEvent) error {
	// Get the trip record
	tripRecord := e.Get("trip").(*core.Record)

	// Create calendar
	cal := ics.NewCalendar()
	cal.SetMethod(ics.MethodPublish)

	allTimezonesAvailable := addTripEvents(e, cal, tripRecord)

	base64Str := base64.StdEncoding.EncodeToString([]byte(cal.Serialize()))
	return e.JSON(http.StatusOK, map[string]interface{}{
		"data":                  base64Str,
		"allTimezonesAvailable": allTimezonesAvailable,
	})
}

// addTripEvents adds a trip and everything on it to a calendar. It reports
// whether the time zones of all of it are known.
func addTripEvents(e *core.RequestEvent, cal *ics.Calendar, tripRecord *core.Record) bool {
	// Convert the trip record to Trip type
	trip := bt.Trip{
		Id:           tripRecord.Id,
		Name:         tripRecord.GetString("name"),
		Description:  tripRecord.GetString("description"),
		StartDate:    tripRecord.GetDateTime("startDate"),
		EndDate:      tripRecord.GetDateTime("endDate"),
		Destinations: trips.Destinations(e.App, tripRecord),
	}
	if first, last, ok := tripdates.Days(tripRecord, nil); ok {
		trip.StartDay, _ = types.ParseDateTime(first)
		trip.EndDay, _ = types.ParseDateTime(last)
	}

	// Get transportations, lodgings, and activities
	transportations := trips.Transportations(e.App, tripRecord)
	lodgings := trips.Lodgings(e.App, tripRecord)
	activities := trips.Activities(e.App, tripRecord)

	allTimezonesAvailable := true

	// Add a trip as a full-day event, not busy
	addFullDatTripEvent(e, cal, &trip)

	// Add transportation events
	for _, transportation := range transportations {
		timezoneOk := addTransportationEvent(cal, transportation, &trip, e)
		allTimezonesAvailable = allTimezonesAvailable && timezoneOk
	}

	// Add lodging events
	for _, lodging := range lodgings {
		timezoneOk := createLodgingEvent(cal, lodging, &trip, e)
		allTimezonesAvailable = allTimezonesAvailable && timezoneOk

	}

	// Add activity events (1 hr with end date)
	for _, activity := range activities {
		timezoneOk := createActivityEvent(cal, activity, &trip, e)
		allTimezonesAvailable = allTimezonesAvailable && timezoneOk

	}

	return allTimezonesAvailable
}

func createActivityEvent(cal *ics.Calendar, activity *bt.Activity, trip *bt.Trip, e *core.RequestEvent) bool {

	timezoneAvailable := true

	activityEvent := cal.AddEvent(fmt.Sprintf("activity-%s@surmai.app", activity.Id))
	activityEvent.SetCreatedTime(time.Now())
	activityEvent.SetDtStampTime(time.Now())
	activityEvent.SetSummary(activity.Name)
	setEventStatus(activityEvent, activity.Status)
	description := activity.Description
	if people, ok := activity.Metadata["partySize"].(float64); ok && people > 0 {
		description = strings.TrimSpace(fmt.Sprintf("Table for %.0f\n%s", people, description))
	}
	if activity.Type == "restaurant" && activity.ConfirmationCode != "" {
		description = strings.TrimSpace(description + "\nConfirmation: " + activity.ConfirmationCode)
	}
	if names := getTravellerNames(e.App, activity.Travellers); len(names) > 0 {
		if description != "" {
			description += "\n"
		}
		description += "Travellers: " + strings.Join(names, ", ")
	}
	activityEvent.SetDescription(description)
	activityEvent.SetLocation(activity.Address)

	if activity.Link != "" {
		activityEvent.SetURL(activity.Link)
	} else {
		activityEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	}

	placeTz := activity.Timezone

	if placeTz == "" {
		timezoneAvailable = false
	}

	setBookingTimes(activityEvent, activity.StartDate.Time(), placeTz, activity.EndDate.Time(), placeTz, activity.Untimed)

	return timezoneAvailable
}

func createLodgingEvent(cal *ics.Calendar, lodging *bt.Lodging, trip *bt.Trip, e *core.RequestEvent) bool {

	timezoneAvailable := true

	// Check-in event (30 min)
	checkInEvent := cal.AddEvent(fmt.Sprintf("lodging-checkin-%s@surmai.app", lodging.Id))
	checkInEvent.SetCreatedTime(time.Now())
	checkInEvent.SetDtStampTime(time.Now())
	checkInEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)

	placeTz := lodging.Timezone

	if placeTz == "" {
		timezoneAvailable = false
	}

	travellerNames := getTravellerNames(e.App, lodging.Travellers)
	lodgingDescription := ""
	if len(travellerNames) > 0 {
		lodgingDescription = "Travellers: " + strings.Join(travellerNames, ", ")
	}

	if untimed.In(lodging.Untimed, untimed.Start) {
		setEventDays(checkInEvent, lodging.StartDate.Time(), lodging.StartDate.Time())
	} else {
		setEventStart(checkInEvent, lodging.StartDate.Time(), placeTz, 30*time.Minute)
	}
	checkInEvent.SetSummary(fmt.Sprintf("Check-in: %s", lodging.Name))
	setEventStatus(checkInEvent, lodging.Status)
	checkInEvent.SetLocation(lodging.Address)
	if lodgingDescription != "" {
		checkInEvent.SetDescription(lodgingDescription)
	}

	// Stay event (full day)
	stayEvent := cal.AddEvent(fmt.Sprintf("lodging-stay-%s@surmai.app", lodging.Id))
	stayEvent.SetCreatedTime(time.Now())
	stayEvent.SetDtStampTime(time.Now())
	stayEvent.SetAllDayStartAt(lodging.StartDate.Time())
	stayEvent.SetAllDayEndAt(lodging.EndDate.Time())
	stayEvent.SetSummary(fmt.Sprintf("Stay: %s", lodging.Name))
	setEventStatus(stayEvent, lodging.Status)
	stayEvent.SetLocation(lodging.Address)
	stayEvent.SetTimeTransparency(ics.TransparencyTransparent) // Not busy
	if lodgingDescription != "" {
		stayEvent.SetDescription(lodgingDescription)
	}

	if lodging.Link != "" {
		stayEvent.SetURL(lodging.Link)
	} else {
		stayEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	}

	// Check-out event (30 min)
	checkOutEvent := cal.AddEvent(fmt.Sprintf("lodging-checkout-%s@surmai.app", lodging.Id))
	checkOutEvent.SetCreatedTime(time.Now())
	checkOutEvent.SetDtStampTime(time.Now())

	if untimed.In(lodging.Untimed, untimed.End) {
		setEventDays(checkOutEvent, lodging.EndDate.Time(), lodging.EndDate.Time())
	} else {
		setEventStart(checkOutEvent, lodging.EndDate.Time(), placeTz, 30*time.Minute)
	}
	checkOutEvent.SetSummary(fmt.Sprintf("Check-out: %s", lodging.Name))
	setEventStatus(checkOutEvent, lodging.Status)
	checkOutEvent.SetLocation(lodging.Address)
	checkOutEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	if lodgingDescription != "" {
		checkOutEvent.SetDescription(lodgingDescription)
	}

	return timezoneAvailable

}

func addTransportationEvent(cal *ics.Calendar, transportation *bt.Transportation, trip *bt.Trip, e *core.RequestEvent) bool {
	if transportation.Type == "parking" {
		return addParkingEvents(cal, transportation, trip, e)
	}

	timezoneAvailable := true

	transportEvent := cal.AddEvent(fmt.Sprintf("transport-%s@surmai.app", transportation.Id))
	transportEvent.SetCreatedTime(time.Now())
	transportEvent.SetDtStampTime(time.Now())
	if transportation.Link != "" {
		transportEvent.SetURL(transportation.Link)
	} else {
		transportEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	}

	metadata := transportation.Metadata

	provider := metadata["provider"]
	reservation := metadata["reservation"]
	originAddress := metadata["originAddress"]
	destinationAddress := metadata["destinationAddress"]

	departureTz, arrivalTz := transportation.DepartureTimezone, transportation.ArrivalTimezone
	if departureTz == "" || arrivalTz == "" {
		timezoneAvailable = false
	}
	if len(transportation.Untimed) == 0 {
		setEventTimes(transportEvent, transportation.Departure.Time(), departureTz, transportation.Arrival.Time(), arrivalTz)
	} else {
		setBookingTimes(transportEvent, transportation.Departure.Time(), departureTz, transportation.Arrival.Time(), arrivalTz, transportation.Untimed)
	}

	setEventStatus(transportEvent, transportation.Status)

	eventDescription := make([]string, 0)

	if provider != nil && transportation.Type == "flight" {

		providerMap, ok := provider.(map[string]interface{})

		if !ok {
			eventDescription = append(eventDescription, fmt.Sprintf("Airline: %s", provider))
		} else {
			if providerName, _ := providerMap["name"].(string); providerName != "" {
				eventDescription = append(eventDescription, fmt.Sprintf("Airline: %s", providerName))
			}
		}

	} else if provider != nil && provider != "" {
		eventDescription = append(eventDescription, fmt.Sprintf("Provider: %s", provider))
	}

	if reservation == nil || reservation == "" {
		// Nothing to say
	} else if transportation.Type == "flight" {
		eventDescription = append(eventDescription, fmt.Sprintf("Confirmation Code: %s", reservation))
	} else {
		eventDescription = append(eventDescription, fmt.Sprintf("Reservation: %s", reservation))
	}

	if transportation.Type == "rental_car" {
		days := int64(transportation.Arrival.Time().Sub(transportation.Departure.Time()).Hours() / 24.0)
		summary := fmt.Sprintf("Car Rental for %d day(s)", days)
		transportEvent.SetSummary(summary)
		transportEvent.SetLocation(transportation.Origin)

		if originAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Pickup Address: %s", originAddress))
		}

		if destinationAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Drop Off Address: %s", destinationAddress))
		}

	} else {
		summary := fmt.Sprintf("%s from %s to %s", lo.Capitalize(transportation.Type), transportation.Origin, transportation.Destination)
		transportEvent.SetSummary(summary)

		if originAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Origin Address: %s", originAddress))
		}

		if destinationAddress != nil {
			eventDescription = append(eventDescription, fmt.Sprintf("Destination Address: %s", destinationAddress))
		}
	}

	if names := getTravellerNames(e.App, transportation.Travellers); len(names) > 0 {
		eventDescription = append(eventDescription, "Travellers: "+strings.Join(names, ", "))
	}

	transportEvent.SetDescription(strings.Join(eventDescription[:], "\n"))

	return timezoneAvailable

}

// addParkingEvents adds a parked car when it is dropped off and when it is
// picked up. As one event it would cover every day in between.
func addParkingEvents(cal *ics.Calendar, parking *bt.Transportation, trip *bt.Trip, e *core.RequestEvent) bool {
	text := func(key string) string {
		value, _ := parking.Metadata[key].(string)
		return strings.TrimSpace(value)
	}
	place := text("provider")
	if place == "" {
		place = parking.Origin
	}
	description := []string{}
	if spot := text("spotNumber"); spot != "" {
		description = append(description, "Spot: "+spot)
	}
	if code := text("confirmationCode"); code != "" {
		description = append(description, "Confirmation Code: "+code)
	}
	if names := getTravellerNames(e.App, parking.Travellers); len(names) > 0 {
		description = append(description, "Travellers: "+strings.Join(names, ", "))
	}
	link := parking.Link
	if link == "" {
		link = e.App.Settings().Meta.AppURL + "/trips/" + trip.Id
	}

	add := func(kind, summary string, at types.DateTime, zone, end string) {
		if at.IsZero() {
			return
		}
		event := cal.AddEvent(fmt.Sprintf("parking-%s-%s@surmai.app", kind, parking.Id))
		event.SetCreatedTime(time.Now())
		event.SetDtStampTime(time.Now())
		event.SetSummary(summary)
		event.SetLocation(parking.Origin)
		event.SetURL(link)
		event.SetDescription(strings.Join(description, "\n"))
		setEventStatus(event, parking.Status)
		if untimed.In(parking.Untimed, end) {
			setEventDays(event, at.Time(), at.Time())
			return
		}
		setEventStart(event, at.Time(), zone, 30*time.Minute)
	}
	add("dropoff", "Park the car: "+place, parking.Departure, parking.DepartureTimezone, untimed.Start)
	add("pickup", "Pick up the car: "+place, parking.Arrival, parking.ArrivalTimezone, untimed.End)
	return parking.DepartureTimezone != "" && parking.ArrivalTimezone != ""
}

func addFullDatTripEvent(e *core.RequestEvent, cal *ics.Calendar, trip *bt.Trip) {
	tripEvent := cal.AddEvent(fmt.Sprintf("trip-%s@surmai.app", trip.Id))
	tripEvent.SetCreatedTime(time.Now())
	tripEvent.SetDtStampTime(time.Now())
	tripEvent.SetModifiedAt(time.Now())
	// The trip's days are the same for everyone, whoever exports it.
	tripEvent.SetAllDayStartAt(trip.StartDay.Time())
	// DTEND of an all-day event is the day after the last one.
	tripEvent.SetAllDayEndAt(trip.EndDay.Time().AddDate(0, 0, 1))
	tripEvent.SetSummary(trip.Name)
	tripEvent.SetDescription(trip.Description)

	tripEvent.SetURL(e.App.Settings().Meta.AppURL + "/trips/" + trip.Id)
	tripEvent.SetTimeTransparency(ics.TransparencyTransparent) // Not busy
}

func getTravellerNames(app core.App, travellerIds []string) []string {
	if len(travellerIds) == 0 {
		return nil
	}
	var names []string
	for _, id := range travellerIds {
		record, err := app.FindRecordById("traveller_profiles", id)
		if err != nil {
			continue
		}
		name := record.GetString("legalName")
		if name != "" {
			names = append(names, name)
		}
	}
	return names
}

// floatingLayout is an iCalendar time without a Z or a TZID, which calendar
// apps show as it is, wherever they are (RFC 5545, 3.3.5).
const floatingLayout = "20060102T150405"

// setEventTimes sets when an event starts and ends from two stored local times
// and their zones. With both zones known they are instants. Otherwise both stay
// floating: an instant next to a floating time would give the event a wrong
// length, or an end before its start.
func setEventTimes(event *ics.VEvent, start time.Time, startZone string, end time.Time, endZone string) {
	from, startKnown := localtime.Instant(start, startZone)
	to, endKnown := localtime.Instant(end, endZone)
	if startKnown && endKnown {
		event.SetStartAt(from)
		if to.After(from) {
			event.SetEndAt(to)
		}
		return
	}

	event.SetProperty(ics.ComponentPropertyDtStart, localtime.Wall(start).Format(floatingLayout))
	// Going west, clocks can show an arrival before the departure. An event
	// may not end before it starts, so it then has only its start.
	if end.After(start) {
		event.SetProperty(ics.ComponentPropertyDtEnd, localtime.Wall(end).Format(floatingLayout))
	}
}

// setEventStart is setEventTimes for an event that lasts a set time.
func setEventStart(event *ics.VEvent, start time.Time, zone string, length time.Duration) {
	if instant, ok := localtime.Instant(start, zone); ok {
		event.SetStartAt(instant)
		event.SetEndAt(instant.Add(length))
		return
	}
	setEventTimes(event, start, "", start.Add(length), "")
}

// setBookingTimes is setEventTimes for a booking whose ends may be missing or
// have only a day. It lasts an hour when nothing says how long it takes.
func setBookingTimes(event *ics.VEvent, start time.Time, startZone string, end time.Time, endZone string, ends []string) {
	open := end.IsZero() || untimed.In(ends, untimed.End)
	switch {
	case untimed.In(ends, untimed.Start), open && !end.IsZero() && !localtime.Wall(end).Before(localtime.Wall(start).Truncate(24*time.Hour).AddDate(0, 0, 1)):
		setEventDays(event, start, end)
	case open:
		setEventStart(event, start, startZone, time.Hour)
	default:
		setEventTimes(event, start, startZone, end, endZone)
	}
}

// setEventDays makes an event last whole days, from the day of start to the
// day of end.
func setEventDays(event *ics.VEvent, start, end time.Time) {
	if end.Before(start) {
		end = start
	}
	event.SetAllDayStartAt(localtime.Wall(start))
	// DTEND of an all-day event is the day after the last one.
	event.SetAllDayEndAt(localtime.Wall(end).AddDate(0, 0, 1))
}

// setEventStatus tells calendar apps whether a booking still has to be
// confirmed. Many of them show a tentative event in a lighter color.
func setEventStatus(event *ics.VEvent, status string) {
	switch status {
	case "pending":
		event.SetStatus(ics.ObjectStatusTentative)
	case "confirmed":
		event.SetStatus(ics.ObjectStatusConfirmed)
	}
}
