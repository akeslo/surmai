package routes

import (
	"backend/access"
	"backend/calendarfeed"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
	ics "github.com/arran4/golang-ical"
)

const (
	// Trips stay in the calendar for this long after they end
	keepInCalendar = 366 * 24 * time.Hour
	// How often calendar apps are asked to look for changes; Apple's and
	// Google's have their own mind about it
	calendarRefresh = "PT15M"
)

type calendarFeedAnswer struct {
	// Path of the feed on this server, empty when there is none
	Path string `json:"path"`
}

// GetCalendarFeed tells the user the address of their calendar.
func GetCalendarFeed(e *core.RequestEvent) error {
	return e.JSON(http.StatusOK, calendarFeedAnswer{Path: calendarfeed.AddressOf(e.Auth)})
}

// RenewCalendarFeed gives the user's calendar a new address. The old one stops
// working at once.
func RenewCalendarFeed(e *core.RequestEvent) error {
	path, err := calendarfeed.Renew(e.App, e.Auth)
	if err != nil {
		return e.InternalServerError("Could not make an address for the calendar", err)
	}
	return e.JSON(http.StatusOK, calendarFeedAnswer{Path: path})
}

// TurnOffCalendarFeed ends the user's calendar.
func TurnOffCalendarFeed(e *core.RequestEvent) error {
	if err := calendarfeed.TurnOff(e.App, e.Auth); err != nil {
		return e.InternalServerError("Could not turn off the calendar", err)
	}
	return e.NoContent(http.StatusNoContent)
}

// ServeCalendarFeed gives a calendar app all trips the owner of the address can
// see in Surmai, as they are now.
func ServeCalendarFeed(e *core.RequestEvent) error {
	user, err := calendarfeed.UserFor(e.App, e.Request.PathValue("file"))
	if err != nil {
		return e.NotFoundError("", nil)
	}
	since, _ := types.ParseDateTime(time.Now().Add(-keepInCalendar))
	trips, err := access.Find(e.App, user, "trips", access.Query{
		Where:   dbx.NewExp("[[trips.endDate]] >= {:since}", dbx.Params{"since": since.String()}),
		OrderBy: "trips.startDate",
	})
	if err != nil {
		return e.InternalServerError("Could not read the trips", err)
	}

	cal := ics.NewCalendar()
	cal.SetMethod(ics.MethodPublish)
	cal.SetName("Surmai")
	cal.SetXWRCalName("Surmai")
	cal.SetRefreshInterval(calendarRefresh)
	cal.SetXPublishedTTL(calendarRefresh)
	changed := map[string]time.Time{}
	for _, trip := range trips {
		addTripEvents(e, cal, trip)
		changed[trip.Id] = trip.GetDateTime("updated").Time()
		for _, collection := range []string{"transportations", "lodgings", "activities"} {
			records, err := e.App.FindAllRecords(collection, dbx.HashExp{"trip": trip.Id})
			if err != nil {
				return e.InternalServerError("Could not read a trip", err)
			}
			for _, record := range records {
				changed[record.Id] = record.GetDateTime("updated").Time()
			}
		}
	}
	// An entry says when it last changed, not when it was asked for, so that
	// nothing looks new to a calendar app unless it is
	for _, event := range cal.Events() {
		id := strings.TrimSuffix(event.Id(), "@surmai.app")
		at, ok := changed[id[strings.LastIndex(id, "-")+1:]]
		if !ok || at.IsZero() {
			at = time.Unix(0, 0)
		}
		event.SetCreatedTime(at)
		event.SetDtStampTime(at)
		event.SetModifiedAt(at)
	}

	text := cal.Serialize()
	sum := sha256.Sum256([]byte(text))
	tag := fmt.Sprintf(`"%s"`, hex.EncodeToString(sum[:16]))
	header := e.Response.Header()
	header.Set("ETag", tag)
	header.Set("Cache-Control", "private, no-cache")
	header.Set("X-Robots-Tag", "noindex")
	header.Set("Content-Disposition", `inline; filename="surmai.ics"`)
	if e.Request.Header.Get("If-None-Match") == tag {
		return e.NoContent(http.StatusNotModified)
	}
	return e.Blob(http.StatusOK, "text/calendar; charset=utf-8", []byte(text))
}
