package flightwatch

import (
	"backend/access"
	"backend/flights"
	"backend/notices"
	"backend/settings"
	"cmp"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"ganigeorgiev.com/pocketbase/pocketbase/tools/types"
)

const (
	checksCollection = "flight_checks"

	// Every is how often Run is called.
	Every = 5 * time.Minute
	// tolerance lets a lookup that is due just after a run happen in it
	tolerance = 2 * time.Minute

	// keepChecks is how long what was told about a flight is kept
	keepChecks = 14 * 24 * time.Hour
)

// between keeps lookups under the 10 a minute a personal FlightAware account
// may make. Tests shorten it.
var between = 7 * time.Second

var running sync.Mutex

type followed struct {
	flight  *core.Record
	booking Booking
}

// Run looks up the flights that are due and tells the people on them what
// changed. A run that is still going when the next one starts keeps going.
func Run(app core.App, clock func() time.Time) {
	if !running.TryLock() {
		return
	}
	defer running.Unlock()

	now := clock()
	// Also once flights are no longer followed: it came from the provider
	forgetOld(app, now)
	if !settings.FlightAlertsOn(app) {
		return
	}
	if _, provider := settings.FetchFlightStatusProvider(app); isTracker(provider) {
		return // Track tells about those
	}

	flying, err := around(app, now)
	if err != nil {
		app.Logger().Error("Could not read the flights to follow", "error", err)
		return
	}
	asked := false
	for _, each := range flying {
		if !follow(app, each, clock, &asked) {
			return
		}
	}
}

func isTracker(provider flights.StatusProvider) bool {
	_, tracks := provider.(flights.Tracker)
	return tracks
}

// around returns the flights that may be due, the first to leave first.
func around(app core.App, now time.Time) ([]followed, error) {
	// Booked times are local ones, up to 14 hours off, and a flight can be
	// under way for a day and a half with its delay
	records, err := app.FindRecordsByFilter("transportations",
		"type = 'flight' && departureTime >= {:from} && departureTime <= {:to}", "", 0, 0,
		dbx.Params{
			"from": stamp(now.Add(-50 * time.Hour)),
			"to":   stamp(now.Add(followFrom + 14*time.Hour)),
		})
	if err != nil {
		return nil, err
	}
	flying := []followed{}
	for _, record := range records {
		if booking, ok := BookingFrom(record); ok && booking.departs().Sub(now) <= followFrom {
			flying = append(flying, followed{flight: record, booking: booking})
		}
	}
	slices.SortStableFunc(flying, func(a, b followed) int {
		return cmp.Compare(a.booking.departs().Unix(), b.booking.departs().Unix())
	})
	return flying, nil
}

func stamp(at time.Time) string {
	formatted, _ := types.ParseDateTime(at)
	return formatted.String()
}

// follow looks one flight up when it is due. It reports false when no more
// lookups may be made.
func follow(app core.App, each followed, clock func() time.Time, asked *bool) bool {
	logger := app.Logger()
	now := clock()
	check, known := checkOf(app, each)
	if check == nil {
		return true
	}
	if !check.IsNew() {
		next := check.GetDateTime("next")
		if next.IsZero() || next.Time().After(now.Add(tolerance)) {
			return true
		}
	}

	// A lookup costs, so it has to be of use to someone away from the app
	users := audience(app, each.flight)
	if !slices.ContainsFunc(users, func(user *core.Record) bool {
		return notices.Reaches(app, user.Id, notices.FlightDelayed)
	}) {
		return true
	}

	config, provider := settings.FetchFlightStatusProvider(app)
	if provider == nil {
		return false
	}
	if last := answersOf(each.booking, config.ApiKey); last.asked.IsZero() || now.Sub(last.asked) >= Every {
		if *asked {
			time.Sleep(between)
			now = clock()
		}
		*asked = true
	}
	status, err := paidLook(app, each.booking, config, provider, now, Every)
	switch {
	case errors.Is(err, flights.ErrBudgetSpent):
		logger.Warn("Flights are no longer followed this month: the budget for lookups is spent")
		return false
	case flights.NotAsked(err):
		// It stays due, and the next run tries again
		return false
	}

	kind := ""
	if err != nil {
		check.Set("failures", check.GetInt("failures")+1)
	} else {
		check.Set("failures", 0)
		kind, known = news(known, each.booking, status, now)
	}
	next, _ := types.ParseDateTime(again(each.booking, status, check.GetInt("failures"), now))
	check.Set("next", next)
	check.Set("told", known)
	// Saved first: if that fails, everyone would get the same news at every run
	if err := app.Save(check); err != nil {
		logger.Error("Could not save the state of a flight", "flight", each.flight.Id, "error", err)
		return true
	}
	if kind == "" {
		return true
	}

	notice := noticeOf(kind, each.booking, status)
	notice.Link = "/trips/" + each.flight.GetString("trip")
	notice.Key = "flight-" + each.flight.Id
	notice.Replace = true
	// Of no use once it has left, or once people are on their way from the airport
	until := each.booking.departure(status).Add(time.Hour)
	if kind == notices.FlightBaggage || kind == notices.FlightDiverted {
		until = each.booking.arrival(status).Add(6 * time.Hour)
	}
	notice.Expiry, _ = types.ParseDateTime(latest(until, now.Add(time.Hour)))
	for _, user := range users {
		notices.Tell(app, user.Id, notice)
	}
	return true
}

// checkOf returns the state of a flight and what is known about it. A flight
// that is new, or whose booking changed, starts over.
func checkOf(app core.App, each followed) (*core.Record, told) {
	known := told{}
	check := checkFor(app, each, each.booking.key())
	if check != nil && !check.IsNew() {
		_ = check.UnmarshalJSONField("told", &known)
	}
	return check, known
}

// checkFor returns the state of a flight kept under a key, a new one when it
// has none under that, or nil when it cannot be read.
func checkFor(app core.App, each followed, key string) *core.Record {
	check, err := app.FindFirstRecordByData(checksCollection, "flight", each.flight.Id)
	if err == nil && check.GetString("booking") == key {
		return check
	}
	if err == nil {
		if err := app.Delete(check); err != nil {
			app.Logger().Error("Could not start over with a flight", "flight", each.flight.Id, "error", err)
			return nil
		}
	}
	collection, err := app.FindCollectionByNameOrId(checksCollection)
	if err != nil {
		app.Logger().Error("Could not read the state of a flight", "flight", each.flight.Id, "error", err)
		return nil
	}
	check = core.NewRecord(collection)
	check.Set("flight", each.flight.Id)
	check.Set("booking", key)
	return check
}

func forgetOld(app core.App, now time.Time) {
	_, err := app.DB().Delete(checksCollection,
		dbx.NewExp("updated < {:old}", dbx.Params{"old": stamp(now.Add(-keepChecks))})).Execute()
	if err != nil {
		app.Logger().Error("Could not remove the state of old flights", "error", err)
	}
}

// audience is who hears about a flight: the travelers booked on it who have an
// account, or everyone on the trip when there are none. Only those who can see
// the flight count.
func audience(app core.App, flight *core.Record) []*core.Record {
	trip, err := app.FindRecordById("trips", flight.GetString("trip"))
	if err != nil {
		return nil
	}
	users := readers(app, flight, accountsOf(app, flight.GetStringSlice("travellers")))
	if len(users) > 0 {
		return users
	}
	ids := append([]string{trip.GetString("ownerId")}, trip.GetStringSlice("collaborators")...)
	everyone, err := app.FindRecordsByIds("users", ids)
	if err != nil {
		app.Logger().Error("Could not read the people on a trip", "trip", trip.Id, "error", err)
	}
	return readers(app, flight, append(everyone, accountsOf(app, trip.GetStringSlice("travellers"))...))
}

// accountsOf returns the users that traveler profiles belong to, by their email.
func accountsOf(app core.App, profileIds []string) []*core.Record {
	if len(profileIds) == 0 {
		return nil
	}
	profiles, err := app.FindRecordsByIds("traveller_profiles", profileIds)
	if err != nil {
		app.Logger().Error("Could not read the travelers on a flight", "error", err)
		return nil
	}
	users := []*core.Record{}
	for _, profile := range profiles {
		if email := strings.TrimSpace(profile.GetString("email")); email != "" {
			if user, err := app.FindAuthRecordByEmail("users", email); err == nil {
				users = append(users, user)
			}
		}
	}
	return users
}

func readers(app core.App, flight *core.Record, users []*core.Record) []*core.Record {
	allowed := []*core.Record{}
	for _, user := range users {
		if slices.ContainsFunc(allowed, func(other *core.Record) bool { return other.Id == user.Id }) {
			continue
		}
		if ok, err := app.CanAccessRecord(flight, access.RequestInfo(user), flight.Collection().ViewRule); err == nil && ok {
			allowed = append(allowed, user)
		}
	}
	return allowed
}
