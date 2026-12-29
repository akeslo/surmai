package flights

import (
	"errors"
	"time"
)

// The states a flight can be in on the day it flies.
const (
	StatusScheduled = "scheduled"
	StatusDelayed   = "delayed"
	StatusDeparted  = "departed"
	StatusLanded    = "landed"
	StatusCancelled = "cancelled"
	StatusDiverted  = "diverted"
	// StatusUnknown is said by providers that follow the aircraft itself, when
	// nobody hears it.
	StatusUnknown = "unknown"
)

// ErrNothingKnown means a provider cannot say anything about a flight, or not
// at this time. It is no failure.
var ErrNothingKnown = errors.New("nothing is known about this flight")

// Point is a place on the map.
type Point struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

// Position is where an aircraft was last heard.
type Position struct {
	Point
	AltitudeFeet int       `json:"altitudeFeet"`
	OnGround     bool      `json:"onGround"`
	SpeedKnots   int       `json:"speedKnots"`
	Heading      int       `json:"heading"`
	SeenAt       time.Time `json:"seenAt"`
	// Projected means that nobody heard the aircraft there: the provider worked
	// the place out from the flight's course
	Projected bool `json:"projected,omitempty"`
}

// DelayedAfter is how late a flight has to be expected before it counts as
// delayed, the threshold airlines and airports use.
const DelayedAfter = 15 * time.Minute

// FlightStatus is where a flight stands on the day it flies: its gates and
// terminals, how late it is, and its expected and actual times.
type FlightStatus struct {
	Status string `json:"status"`

	DepartureGate     string `json:"departureGate,omitempty"`
	DepartureTerminal string `json:"departureTerminal,omitempty"`
	ArrivalGate       string `json:"arrivalGate,omitempty"`
	ArrivalTerminal   string `json:"arrivalTerminal,omitempty"`
	BaggageClaim      string `json:"baggageClaim,omitempty"`

	// Minutes late; negative when early
	DepartureDelayMinutes int `json:"departureDelayMinutes"`
	ArrivalDelayMinutes   int `json:"arrivalDelayMinutes"`

	ScheduledDeparture *time.Time `json:"scheduledDeparture,omitempty"`
	EstimatedDeparture *time.Time `json:"estimatedDeparture,omitempty"`
	ActualDeparture    *time.Time `json:"actualDeparture,omitempty"`
	ScheduledArrival   *time.Time `json:"scheduledArrival,omitempty"`
	EstimatedArrival   *time.Time `json:"estimatedArrival,omitempty"`
	ActualArrival      *time.Time `json:"actualArrival,omitempty"`

	// Where the aircraft is, from providers that follow it
	Position *Position `json:"position,omitempty"`
	// Estimated means that no airline or airport said any of this: it was
	// worked out from where the aircraft is
	Estimated bool `json:"estimated,omitempty"`
	// Source is who to credit for the position
	Source string `json:"source,omitempty"`

	// When the provider was asked
	CheckedAt time.Time `json:"checkedAt"`
	// NoLiveData means that the provider has no answer now: the rest is what it
	// said at CheckedAt, or nothing when the status is unknown
	NoLiveData bool `json:"noLiveData,omitempty"`

	// FlightID is the provider's own name for the flight, and InTheAir whether it
	// is between its runways. They are for asking for the position.
	FlightID string `json:"-"`
	InTheAir bool   `json:"-"`
}

// Leg says which flight to look up. A number alone is not enough: one number
// can fly several legs in a day, such as Sydney to Singapore and on to London.
type Leg struct {
	FlightNumber string

	// Departure is when it is booked to leave, as the local time at its origin
	// marked UTC, the way trips keep times
	Departure time.Time

	// The IATA codes of the booked airports, empty when not known
	Origin      string
	Destination string

	// The booked times as instants, hours off at worst when a time zone is not
	// known, and where the airports are, nil when not known
	Departs       time.Time
	Arrives       time.Time
	OriginAt      *Point
	DestinationAt *Point
}

// StatusProvider looks up a flight on the day it leaves its origin. Only
// providers with live data implement it.
type StatusProvider interface {
	GetFlightStatus(leg Leg, config *FlightInfoProviderConfig) (*FlightStatus, error)
}

// AskedPosition is what a PositionProvider says about a flight in the air.
type AskedPosition struct {
	Position *Position // nil when it has none
	Landed   *time.Time
}

// PositionProvider is a StatusProvider that gives the position of an aircraft
// for a lookup of its own, which costs more than the status.
type PositionProvider interface {
	StatusProvider
	GetFlightPosition(flightID string, config *FlightInfoProviderConfig) (*AskedPosition, error)
}

// Tracker is a StatusProvider that follows the aircraft. It costs nothing, so
// its lookups are not counted, and it says itself how often to ask. It can tell
// that a flight took off and landed, and nothing about gates or cancellations:
// silence means nothing to it.
type Tracker interface {
	StatusProvider
	RefreshEvery(leg Leg, last *FlightStatus, now time.Time) time.Duration
	// Seen is what the tracker saw of a flight so far, for Recall to go on with
	// after a restart. It is nil when it saw nothing.
	Seen(leg Leg) []byte
	Recall(leg Leg, saved []byte)
}
