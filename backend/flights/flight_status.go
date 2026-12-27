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

// Tracker is a StatusProvider that follows the aircraft. It costs nothing, so
// its lookups are not counted, and it says itself how often to ask. It cannot
// tell people about changes to their flight: silence means nothing to it.
type Tracker interface {
	StatusProvider
	RefreshEvery(leg Leg, last *FlightStatus, now time.Time) time.Duration
}
