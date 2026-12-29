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
	"encoding/json"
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
	// overdue is how much longer a flight that was not heard to leave is looked
	// for: it may be hours late, and a feed may start late. Not up to the next
	// day's flight, which has the same call sign: see nextDay.
	overdue = 12 * time.Hour
	nextDay = 20 * time.Hour

	// atAirport is how near an aircraft on the ground is to its airport, in
	// kilometers; a big one is 10 km across
	atAirport = 12.0
	// taxi is about how long an aircraft rolls between the gate, where booked
	// times are counted, and the runway
	taxi = 12 * time.Minute
	// lost is how long an aircraft on its approach is not heard before it is
	// taken to have landed: near the ground, few receivers hear it
	lost = 6 * time.Minute
	// approach is how near its airport and how low that has to be: 40 km away an
	// aircraft on its way in is still some 6000 feet up. One that is much lower
	// than that is landing somewhere else.
	approach     = 40.0
	approachFeet = 5000
	feetPerKm    = 85.0
	// rolling is the most speed of an aircraft on the ground, in knots, for those
	// that send an altitude there
	rolling = 50
	// fastest is more than an airliner covers in an hour, in kilometers
	fastest = 1200.0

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

// Tracks remembers what was seen of the flights under way, in memory. Seen and
// Recall carry it over a restart.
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
	// silent is when the feed that heard it last answered that it does not hear
	// it any more. A feed that fails says no such thing.
	silent time.Time
}

// kept is a track as it is saved, to go on with it after a restart.
type kept struct {
	Last     *flights.Position `json:"last,omitempty"`
	Feed     string            `json:"feed,omitempty"`
	Waiting  bool              `json:"waiting,omitempty"`
	TookOff  time.Time         `json:"tookOff,omitzero"`
	Airborne bool              `json:"airborne,omitempty"`
	Landed   time.Time         `json:"landed,omitzero"`
}

// Forget drops what is in memory, as a restart does. It is for tests.
func Forget() {
	shared.mu.Lock()
	defer shared.mu.Unlock()
	shared.flying, shared.gate = map[string]*track{}, newGate()
}

func keyOf(leg flights.Leg) string {
	return CallSign(leg.FlightNumber) + leg.Departure.Format("20060102")
}

// Seen returns what was seen of a flight so far, or nil when that is nothing.
func (provider Provider) Seen(leg flights.Leg) []byte {
	tracks := provider.tracks()
	tracks.mu.Lock()
	path := tracks.flying[keyOf(leg)]
	tracks.mu.Unlock()
	if path == nil {
		return nil
	}
	path.mu.Lock()
	defer path.mu.Unlock()
	if path.last == nil {
		return nil
	}
	position := path.last.Position
	saved, err := json.Marshal(kept{Last: &position, Feed: path.last.feed, Waiting: path.waiting,
		TookOff: path.tookOff, Airborne: path.airborne, Landed: path.landed})
	if err != nil {
		return nil
	}
	return saved
}

// Recall goes on with what Seen returned before a restart. What was seen since
// counts more.
func (provider Provider) Recall(leg flights.Leg, saved []byte) {
	before := kept{}
	if json.Unmarshal(saved, &before) != nil || before.Last == nil {
		return
	}
	path := provider.tracks().of(keyOf(leg), forgetAfter(leg), provider.now())
	path.mu.Lock()
	defer path.mu.Unlock()
	if path.last != nil {
		return
	}
	path.last = &sighting{Position: *before.Last, feed: before.Feed}
	path.waiting, path.tookOff, path.airborne, path.landed = before.Waiting, before.TookOff, before.Airborne, before.Landed
}

func forgetAfter(leg flights.Leg) time.Time {
	return latest(leg.Arrives, leg.Departs).Add(24 * time.Hour)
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
	case last != nil && last.Position == nil && now.After(leg.Departs.Add(6*time.Hour)):
		// Nobody has heard it so far
		return 10 * time.Minute
	case last != nil && last.Position == nil && now.After(leg.Departs.Add(90*time.Minute)):
		return 5 * time.Minute
	case last != nil && last.Status == flights.StatusDelayed && now.After(leg.Departs.Add(90*time.Minute)):
		return 2 * time.Minute
	}
	return time.Minute
}

// GetFlightStatus says where a flight is around the time it flies.
func (provider Provider) GetFlightStatus(leg flights.Leg, config *flights.FlightInfoProviderConfig) (*flights.FlightStatus, error) {
	if provider.Now == nil && config != nil {
		provider.Now = config.Now
	}
	callSign := CallSign(leg.FlightNumber)
	now := provider.now()
	if callSign == "" || leg.Departs.IsZero() || now.Before(leg.Departs.Add(-before)) {
		return nil, flights.ErrNothingKnown
	}

	tracks := provider.tracks()
	path := tracks.of(keyOf(leg), forgetAfter(leg), now)
	path.mu.Lock()
	defer path.mu.Unlock()
	if !path.landed.IsZero() {
		return path.status(leg, now), nil
	}
	if now.After(path.ends(leg, now)) {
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
		if path.last != nil && path.last.feed == from.name {
			path.silent = now
		}
	}
	if path.last == nil && failure != nil {
		return nil, failure
	}
	return path.status(leg, now), nil
}

// ends is until when a flight is looked up. It moves with the delay.
func (path *track) ends(leg flights.Leg, now time.Time) time.Time {
	ends := latest(leg.Arrives, leg.Departs).Add(after)
	if path.airborne {
		return latest(ends, path.arrives(leg, now).Add(after))
	}
	late := latest(leg.Arrives, leg.Departs).Add(overdue)
	if path.last != nil {
		late = latest(late, path.last.SeenAt.Add(after))
	}
	if limit := leg.Departs.Add(nextDay); late.After(limit) {
		late = limit
	}
	return latest(ends, late)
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
		each.settle(leg)
		if now.Sub(each.SeenAt) > 15*time.Minute || !path.belongs(each, leg) {
			continue
		}
		if found == nil || each.SeenAt.After(found.SeenAt) {
			found = each
		}
	}
	return found
}

// settle finds the aircraft that are on the ground without saying so.
func (seen *sighting) settle(leg flights.Leg) {
	if seen.OnGround || !seen.slow {
		return
	}
	for _, airport := range []*flights.Point{leg.OriginAt, leg.DestinationAt} {
		if away := distance(airport, &seen.Point); known(away) && away <= atAirport {
			seen.OnGround = true
		}
	}
}

func (path *track) belongs(seen *sighting, leg flights.Leg) bool {
	fromOrigin, toDestination := distance(leg.OriginAt, &seen.Point), distance(leg.DestinationAt, &seen.Point)
	if seen.OnGround {
		// Before it has left, an aircraft waiting where it lands is another leg
		least := 20 * time.Minute
		if route := distance(leg.OriginAt, leg.DestinationAt); known(route) {
			least = max(least, hours(route/fastest))
		}
		early := !path.airborne && seen.SeenAt.Before(leg.Departs.Add(least))
		return known(fromOrigin) && fromOrigin <= atAirport || known(toDestination) && toDestination <= atAirport && !early
	}
	if !path.airborne && seen.SeenAt.Before(leg.Departs.Add(-20*time.Minute)) {
		return false
	}
	route := distance(leg.OriginAt, leg.DestinationAt)
	if !known(route) || !known(fromOrigin) || !known(toDestination) {
		return true
	}
	// Farther than it can have come since it was to leave: yesterday's, late
	if !path.airborne && fromOrigin > 100+fastest*seen.SeenAt.Sub(leg.Departs.Add(-20*time.Minute)).Hours() {
		return false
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
	path.last, path.silent = &seen, time.Time{}
}

// droppedOut reports whether an aircraft was last heard on its approach, and
// a feed that works has not heard it for a while. It is on the ground then.
// Silence anywhere else says nothing.
func (path *track) droppedOut(leg flights.Leg) bool {
	left := distance(leg.DestinationAt, &path.last.Point)
	feet := float64(path.last.AltitudeFeet)
	return path.airborne && !path.last.OnGround && known(left) && left <= approach &&
		feet < approachFeet && feet >= feetPerKm*(left-15) &&
		path.silent.Sub(path.last.SeenAt) >= lost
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
	at := path.last.SeenAt.Add(hours(left / (speed * knotsToKmh))).Add(detour + taxi/2)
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
	if path.landed.IsZero() && path.droppedOut(leg) {
		path.landed = path.last.SeenAt.Add(hours(left / (150 * knotsToKmh)))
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

func hours(number float64) time.Duration { return time.Duration(number * float64(time.Hour)) }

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
