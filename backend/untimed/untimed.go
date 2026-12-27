// Package untimed is about bookings whose time is not known: a stay with
// family, a pickup nobody set an hour for.
//
// Such a booking still has its day. Its untimed field names the ends without a
// time, and the time stored for them is a placeholder: midnight for the start
// and a minute before midnight for the end, so that the booking covers its days
// and sorts first or last on them in anything that does not know the field.
package untimed

import (
	"slices"
	"time"

	"backend/localtime"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const (
	// Field is the field of a booking with the ends that have no time.
	Field = "untimed"
	// Start is a departure, a check-in or the start of an activity.
	Start = "start"
	// End is an arrival, a check-out or the end of an activity.
	End = "end"
)

// Collections are the bookings that can be without a time, with the fields of
// their two ends.
var Collections = map[string]map[string]string{
	"transportations": {Start: "departureTime", End: "arrivalTime"},
	"lodgings":        {Start: "startDate", End: "endDate"},
	"activities":      {Start: "startDate", End: "endDate"},
}

// At reports whether an end of a booking has no time, only its day.
func At(record *core.Record, end string) bool {
	return In(record.GetStringSlice(Field), end)
}

// In is At for a booking's untimed field on its own.
func In(ends []string, end string) bool {
	return slices.Contains(ends, end)
}

// Placeholder is the time that is stored for an end of a booking that has only a day.
func Placeholder(stored time.Time, end string) time.Time {
	day := localtime.Wall(stored).Truncate(24 * time.Hour)
	if end == End {
		return day.Add(24*time.Hour - time.Minute)
	}
	return day
}

// Settle makes the times and the untimed field of a booking agree. original is
// the booking before the change, nil for a new one.
func Settle(record, original *core.Record) {
	fields := Collections[record.Collection().Name]
	ends := record.GetStringSlice(Field)
	if fields == nil || len(ends) == 0 {
		return
	}
	kept := []string{}
	for _, end := range ends {
		at := record.GetDateTime(fields[end])
		if fields[end] == "" || at.IsZero() {
			continue
		}
		placeholder := Placeholder(at.Time(), end)
		if !at.Time().Equal(placeholder) {
			// An app from before this field, or one that does not know it, gave
			// the booking a time after all
			if original != nil && At(original, end) && !original.GetDateTime(fields[end]).Equal(at) {
				continue
			}
			stored, _ := types.ParseDateTime(placeholder)
			record.Set(fields[end], stored)
		}
		kept = append(kept, end)
	}
	record.Set(Field, kept)
}

// BindHooks keeps bookings settled however they are saved.
func BindHooks(app core.App) {
	for name := range Collections {
		app.OnRecordCreate(name).BindFunc(func(e *core.RecordEvent) error {
			Settle(e.Record, nil)
			return e.Next()
		})
		app.OnRecordUpdate(name).BindFunc(func(e *core.RecordEvent) error {
			Settle(e.Record, e.Record.Original())
			return e.Next()
		})
	}
}
