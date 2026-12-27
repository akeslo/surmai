// Package adsb follows flights by the signal their aircraft send, as volunteers
// around the world receive it. It needs no key.
//
// It knows where an aircraft is, how high and how fast, and no more: not
// whether a flight is cancelled, nor its gate. What it says about a delay or an
// arrival is worked out from the position and marked as estimated.
package adsb

import (
	"backend/flights"
	"backend/flights/adsdb"
	"math"
	"net/http"
	"sync"
	"time"

	"github.com/ringsaturn/tzf"
)

const (
	// A flight is looked up from this long before it is booked to leave until
	// this long after it is booked to land, or expected to.
	before = time.Hour
	after  = 3 * time.Hour

	// atAirport is how near an aircraft on the ground is to its airport, in
	// kilometers; a big one is 10 km across
	atAirport = 12.0
	// taxi is about how long an aircraft rolls between the gate, where booked
	// times are counted, and the runway
	taxi = 12 * time.Minute
	// lost is how long an aircraft on its approach is not heard before it is
	// taken to have landed: near the ground, few receivers hear it
	lost = 6 * time.Minute

	// cruise is the speed assumed for what is left of a flight that is still
	// climbing, in knots
	cruise = 400.0

	knotsToKmh = 1.852
)

// Provider follows flights by their aircraft's signal, and leaves routes to
// adsbdb.com, which has no positions.
//
// The zero value calls the public services. The fields are set by tests.
type Provider struct {
	BaseURL string
	Client  *http.Client
	Now     func() time.Time
	Tracks  *Tracks
}

// Tracks remembers what was seen of the flights under way. It is kept in
// memory: after a restart a flight is picked up where it is then.
type Tracks struct {
	mu     sync.Mutex
	flying map[string]*track
	gate   *gate
}

func NewTracks() *Tracks {
	return &Tracks{flying: map[string]*track{}, gate: newGate()}
}

var shared = NewTracks()

type track struct {
	mu       sync.Mutex
	until    time.Time // when it can be forgotten
	last     *sighting
	waiting  bool // seen on the ground where it leaves
	tookOff  time.Time
	airborne bool
	landed   time.Time
}

func (provider Provider) now() time.Time {
	if provider.Now != nil {
		return provider.Now()
	}
	return time.Now()
}

func (provider Provider) tracks() *Tracks {
	if provider.Tracks != nil {
		return provider.Tracks
	}
	return shared
}

func (provider Provider) feeds() []feed {
	if provider.BaseURL != "" {
		return []feed{{name: "adsb.lol", url: provider.BaseURL + "/v2/callsign/"}}
	}
	return publicFeeds
}

func (provider Provider) GetFlightRoute(flightNumber string, config *flights.FlightInfoProviderConfig, tzf tzf.F) (*flights.FlightRoute, error) {
	return adsdb.AdsbDbCom{Client: provider.Client}.GetFlightRoute(flightNumber, config, tzf)
}

// RefreshEvery is how long to show an answer before asking again: often while
// a flight leaves or lands, less in between.
func (provider Provider) RefreshEvery(leg flights.Leg, last *flights.FlightStatus, now time.Time) time.Duration {
	switch {
	case last != nil && last.Status == flights.StatusLanded:
		return 10 * time.Minute
	case now.Before(leg.Departs.Add(-15 * time.Minute)):
		return 5 * time.Minute
	case last != nil && last.Status == flights.StatusDeparted && last.EstimatedArrival != nil && last.EstimatedArrival.Sub(now) > time.Hour:
		return 2 * time.Minute
	case last != nil && last.Position == nil && now.After(leg.Departs.Add(90*time.Minute)):
		// Nobody has heard it so far
		return 10 * time.Minute
	}
	return time.Minute
}

// GetFlightStatus says where a flight is around the time it flies.
func (provider Provider) GetFlightStatus(leg flights.Leg, _ *flights.FlightInfoProviderConfig) (*flights.FlightStatus, error) {
	callSign := CallSign(leg.FlightNumber)
	now := provider.now()
	if callSign == "" || leg.Departs.IsZero() || now.Before(leg.Departs.Add(-before)) {
		return nil, flights.ErrNothingKnown
	}

	tracks := provider.tracks()
	path := tracks.of(callSign+leg.Departure.Format("20060102"), latest(leg.Arrives, leg.Departs).Add(24*time.Hour), now)
	path.mu.Lock()
	defer path.mu.Unlock()
	if !path.landed.IsZero() {
		return path.status(leg, now), nil
	}
	ends := latest(leg.Arrives, leg.Departs)
	if path.airborne {
		ends = latest(ends, path.arrives(leg, now))
	}
	if now.After(ends.Add(after)) {
		return nil, flights.ErrNothingKnown
	}

	var failure error
	for _, from := range provider.feeds() {
		seen, err := tracks.gate.ask(provider.Client, from, callSign, provider.now)
		if err != nil {
			if err != errPaused {
				failure = err
			}
			continue
		}
		if found := path.pick(seen, leg, now); found != nil {
			path.saw(*found, leg)
			return path.status(leg, now), nil
		}
	}
	if path.last == nil && failure != nil {
		return nil, failure
	}
	return path.status(leg, now), nil
}

func (tracks *Tracks) of(key string, until, now time.Time) *track {
	tracks.mu.Lock()
	defer tracks.mu.Unlock()
	for other, path := range tracks.flying {
		if now.After(path.until) {
			delete(tracks.flying, other)
		}
	}
	if tracks.flying[key] == nil {
		tracks.flying[key] = &track{until: until}
	}
	return tracks.flying[key]
}

// pick finds the booked flight among the aircraft with its call sign. One
// number can fly several legs in a day, and yesterday's flight may be late.
func (path *track) pick(seen []sighting, leg flights.Leg, now time.Time) *sighting {
	var found *sighting
	for i := range seen {
		each := &seen[i]
		if now.Sub(each.SeenAt) > 15*time.Minute || !path.belongs(each, leg) {
			continue
		}
		if found == nil || each.SeenAt.After(found.SeenAt) {
			found = each
		}
	}
	return found
}

func (path *track) belongs(seen *sighting, leg flights.Leg) bool {
	fromOrigin, toDestination := distance(leg.OriginAt, &seen.Point), distance(leg.DestinationAt, &seen.Point)
	if seen.OnGround {
		// Before it has left, an aircraft waiting where it lands is another leg
		early := !path.airborne && seen.SeenAt.Before(leg.Departs.Add(20*time.Minute))
		return known(fromOrigin) && fromOrigin <= atAirport || known(toDestination) && toDestination <= atAirport && !early
	}
	if !path.airborne && seen.SeenAt.Before(leg.Departs.Add(-20*time.Minute)) {
		return false
	}
	route := distance(leg.OriginAt, leg.DestinationAt)
	if !known(route) || !known(fromOrigin) || !known(toDestination) {
		return true
	}
	return fromOrigin+toDestination <= 1.3*route+300
}

func (path *track) saw(seen sighting, leg flights.Leg) {
	fromOrigin, toDestination := distance(leg.OriginAt, &seen.Point), distance(leg.DestinationAt, &seen.Point)
	switch {
	case !seen.OnGround:
		// Only a take-off that was watched has a time
		if !path.airborne && (path.waiting || known(fromOrigin) && fromOrigin <= 60 && seen.AltitudeFeet < 12000) {
			path.tookOff = seen.SeenAt
		}
		path.airborne = true
	case known(toDestination) && toDestination <= atAirport && (path.airborne || !known(fromOrigin) || fromOrigin > atAirport):
		path.airborne = true
		path.landed = seen.SeenAt
	case known(fromOrigin) && fromOrigin <= atAirport:
		path.waiting = true
		// It came back
		path.airborne, path.tookOff = false, time.Time{}
	}
	path.last = &seen
}

// arrives estimates when the flight is at its gate.
func (path *track) arrives(leg flights.Leg, now time.Time) time.Time {
	left := distance(leg.DestinationAt, &path.last.Point)
	if !known(left) {
		return time.Time{}
	}
	speed := float64(path.last.SpeedKnots)
	if left > 300 {
		speed = max(speed, cruise)
	} else {
		speed = max(speed, 200)
	}
	// The way in is longer than a straight line, and slower
	detour := time.Duration(min(left/300, 1) * float64(8*time.Minute))
	at := path.last.SeenAt.Add(time.Duration(left / (speed * knotsToKmh) * float64(time.Hour))).Add(detour + taxi/2)
	return at.Truncate(time.Minute)
}

func (path *track) status(leg flights.Leg, now time.Time) *flights.FlightStatus {
	departs := leg.Departs
	status := &flights.FlightStatus{
		Status: flights.StatusUnknown, Estimated: true, CheckedAt: now.UTC(), ScheduledDeparture: utc(departs),
	}
	if !leg.Arrives.IsZero() {
		status.ScheduledArrival = utc(leg.Arrives)
	}
	if path.last == nil {
		return status
	}
	position := path.last.Position
	status.Position, status.Source = &position, path.last.feed

	late := func(at, booked time.Time) int {
		if booked.IsZero() {
			return 0
		}
		return int(at.Sub(booked).Round(time.Minute).Minutes())
	}
	if !path.tookOff.IsZero() {
		status.ActualDeparture = utc(path.tookOff)
		status.DepartureDelayMinutes = max(late(path.tookOff.Add(-taxi), departs), 0)
	}

	arrives := time.Time{}
	if path.airborne {
		arrives = path.arrives(leg, now)
	}
	// On its approach it drops out of hearing before it is on the ground
	left := distance(leg.DestinationAt, &path.last.Point)
	if path.landed.IsZero() && path.airborne && known(left) && left <= 40 && path.last.AltitudeFeet < 5000 &&
		now.Sub(path.last.SeenAt) >= lost {
		path.landed = path.last.SeenAt.Add(time.Duration(left / (150 * knotsToKmh) * float64(time.Hour)))
	}

	switch {
	case !path.landed.IsZero():
		status.Status = flights.StatusLanded
		status.ActualArrival = utc(path.landed)
		status.ArrivalDelayMinutes = late(path.landed.Add(taxi/2), leg.Arrives)
	case path.airborne && !arrives.IsZero() && now.After(arrives.Add(45*time.Minute)):
		// It was not heard again, and nobody can say where it is
		return status
	case path.airborne:
		status.Status = flights.StatusDeparted
		if !arrives.IsZero() {
			status.EstimatedArrival = utc(arrives)
			status.ArrivalDelayMinutes = late(arrives, leg.Arrives)
		}
	default:
		status.Status = flights.StatusScheduled
		// Still there after it should have left: at least this late
		if waited := path.last.SeenAt.Sub(departs); waited >= flights.DelayedAfter {
			status.Status = flights.StatusDelayed
			status.DepartureDelayMinutes = late(path.last.SeenAt, departs)
		}
	}
	return status
}

func utc(at time.Time) *time.Time {
	at = at.UTC()
	return &at
}

func latest(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

func known(kilometers float64) bool { return !math.IsNaN(kilometers) }

// distance is how far two points are apart in kilometers, NaN when one of them
// is not known.
func distance(a, b *flights.Point) float64 {
	if a == nil || b == nil {
		return math.NaN()
	}
	const radius = 6371.0
	rad := func(degrees float64) float64 { return degrees * math.Pi / 180 }
	dLat, dLon := rad(b.Latitude-a.Latitude), rad(b.Longitude-a.Longitude)
	h := math.Pow(math.Sin(dLat/2), 2) + math.Cos(rad(a.Latitude))*math.Cos(rad(b.Latitude))*math.Pow(math.Sin(dLon/2), 2)
	return 2 * radius * math.Asin(math.Min(1, math.Sqrt(h)))
}
