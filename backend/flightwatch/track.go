package flightwatch

import (
	"backend/flights"
	"backend/localtime"
	"backend/notices"
	"backend/settings"
	"encoding/json"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

// trackedKey marks the state of flights that were followed by their aircraft.
// It is never mixed with what a paid provider said: that has keys of its own,
// so a flight starts over when the provider changes.
const trackedKey = "tracked:"

// landedFor is how long after it a landing is still news.
const landedFor = 3 * time.Hour

var tracking sync.Mutex

// tracked is what is kept of a flight that is followed by its aircraft.
type tracked struct {
	// What people were told, once each
	TookOff bool `json:"tookOff,omitempty"`
	Landed  bool `json:"landed,omitempty"`
	// What the provider saw, to go on with after a restart
	Seen json.RawMessage `json:"seen,omitempty"`
}

// Track follows the flights under way when the provider follows aircraft, so
// that a take-off or a landing is seen while nobody has the trip open, and
// tells the people on them. Called every minute, it asks only as often as the
// provider wants, and for flights around the time they fly only.
func Track(app core.App, clock func() time.Time) {
	if !tracking.TryLock() {
		return
	}
	defer tracking.Unlock()

	config, provider := settings.FetchFlightStatusProvider(app)
	tracker, tracks := provider.(flights.Tracker)
	if !tracks {
		return
	}
	flying, err := around(app, clock())
	if err != nil {
		app.Logger().Error("Could not read the flights to track", "error", err)
		return
	}
	// A flight that is on two trips of the same person is news once
	heard := map[string]bool{}
	for _, each := range flying {
		tell(app, each, config, tracker, clock(), heard)
	}
}

// tell looks a flight up when it is time to, and tells the people on it when
// it took off or landed.
func tell(app core.App, each followed, config *flights.FlightInfoProviderConfig, tracker flights.Tracker, now time.Time, heard map[string]bool) {
	// The answer is shared by everyone on the same flight
	status, err := track(app, each.booking, config, tracker, now)
	if err != nil {
		return
	}
	seen := tracker.Seen(each.booking.Leg)
	if seen == nil {
		return
	}
	check := checkFor(app, each, trackedKey+each.booking.key())
	if check == nil {
		return
	}
	known := tracked{}
	_ = check.UnmarshalJSONField("told", &known)
	kind, next := "", known
	if config.Alerts {
		kind, next = milestone(known, status, now)
	}
	next.Seen = seen
	if !check.IsNew() && kind == "" && next.TookOff == known.TookOff && next.Landed == known.Landed && string(known.Seen) == string(seen) {
		return
	}
	check.Set("told", next)
	// Saved first: if that fails, everyone would get the same news every minute
	if err := app.Save(check); err != nil {
		app.Logger().Error("Could not save the state of a flight", "flight", each.flight.Id, "error", err)
		return
	}
	if kind == "" {
		return
	}

	notice := milestoneNotice(kind, each.booking, status)
	notice.Link = "/trips/" + each.flight.GetString("trip")
	notice.Key = "flight-" + each.flight.Id
	notice.Replace = true
	until := latest(each.booking.arrival(status), now).Add(6 * time.Hour)
	notice.Expiry, _ = types.ParseDateTime(until)
	for _, user := range audience(app, each.flight) {
		once := user.Id + each.booking.key() + kind
		if !heard[once] {
			heard[once] = true
			notices.Tell(app, user.Id, notice)
		}
	}
}

// milestone returns the kind of notice to send, or "", and what people know
// after it.
func milestone(known tracked, status *flights.FlightStatus, now time.Time) (string, tracked) {
	switch status.Status {
	case flights.StatusDeparted:
		if !known.TookOff && !known.Landed {
			known.TookOff = true
			return notices.FlightTookOff, known
		}
	case flights.StatusLanded:
		if !known.Landed {
			// The take-off is no news any more
			known.TookOff, known.Landed = true, true
			if status.ActualArrival != nil && now.Sub(*status.ActualArrival) <= landedFor {
				return notices.FlightLanded, known
			}
		}
	}
	return "", known
}

func milestoneNotice(kind string, booking Booking, status *flights.FlightStatus) notices.Notice {
	name := booking.name()
	data := map[string]any{"flight": name}
	parts, text := []string{}, []string{}
	subject, part, words := name+" took off", "arrives_about", "Arrives about "
	if kind == notices.FlightLanded {
		subject, part, words = name+" landed", "at_about", "At about "
	}
	if at, ok := booking.arrivalClock(status); ok {
		data["time"] = at.Format(localtime.Layout)
		parts, text = append(parts, part), append(text, words+at.Format("15:04"))
	}
	data[notices.Parts] = parts
	return notices.Notice{Kind: kind, Subject: subject, Text: strings.Join(text, " · "), Data: data}
}

// arrivalClock is when a flight lands or landed, as the clock at its
// destination shows it. It reports false when that is not known.
func (booking Booking) arrivalClock(status *flights.FlightStatus) (time.Time, bool) {
	at := status.EstimatedArrival
	if status.ActualArrival != nil {
		at = status.ActualArrival
	}
	if at == nil || booking.DestinationZone == nil {
		return time.Time{}, false
	}
	return at.Round(time.Minute).In(booking.DestinationZone), true
}

// recall gives a tracker that knows nothing of a flight what was saved of it
// before a restart.
func recall(app core.App, booking Booking, tracker flights.Tracker) {
	if tracker.Seen(booking.Leg) != nil {
		return
	}
	check, err := app.FindFirstRecordByData(checksCollection, "booking", trackedKey+booking.key())
	if err != nil {
		return
	}
	known := tracked{}
	if check.UnmarshalJSONField("told", &known) == nil && len(known.Seen) > 0 {
		tracker.Recall(booking.Leg, known.Seen)
	}
}
