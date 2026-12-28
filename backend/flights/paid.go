package flights

import (
	"errors"
	"time"
)

// Price is what a request costs, in thousandths of a US dollar.
type Price int

// What AeroAPI asks for a page of results: a flight's status or route, and its
// position.
const (
	StatusPrice   Price = 5
	PositionPrice Price = 10
)

var (
	// ErrBudgetSpent means that a request was not made, as it would cost more
	// than is left of the month's budget.
	ErrBudgetSpent = errors.New("this month's budget for flight lookups is spent")
	// ErrTooManyRequests means that a request was not made now, or was refused,
	// as there were too many in a short time.
	ErrTooManyRequests = errors.New("too many flight lookups in a short time")
	// ErrNoKey means that a request was not made for want of a key.
	ErrNoKey = errors.New("the flight provider needs an API key")
)

// NotAsked reports whether an error says nothing about the flight, because the
// provider was not asked or did not want to be.
func NotAsked(err error) bool {
	return errors.Is(err, ErrBudgetSpent) || errors.Is(err, ErrTooManyRequests) || errors.Is(err, ErrNoKey)
}

// Meter keeps the requests to a paid provider within what may be spent and what
// the provider takes.
type Meter interface {
	// Spend counts a request that is about to be made, or says why it may not be
	Spend(config *FlightInfoProviderConfig, price Price, now time.Time) error
	// Refused says that the provider had too many requests, and for how long it
	// wants none; 0 when it did not say
	Refused(wait time.Duration, now time.Time)
}

// Time is when a request with this config is made.
func (config *FlightInfoProviderConfig) Time() time.Time {
	if config.Now != nil {
		return config.Now()
	}
	return time.Now()
}
