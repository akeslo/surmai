package flights

import (
	"backend/types"
	"time"

	"github.com/ringsaturn/tzf"
)

type FlightRoute struct {
	Origin        types.Airport `json:"origin"`
	Destination   types.Airport `json:"destination"`
	Airline       types.Airline `json:"airline"`
	DepartureTime time.Time     `json:"departureTime"`
	ArrivalTime   time.Time     `json:"arrivalTime"`
}

type DataProvider interface {
	GetFlightRoute(flightNumber string, config *FlightInfoProviderConfig, tzf tzf.F) (*FlightRoute, error)
}

type FlightInfoProviderConfig struct {
	Enabled  bool   `json:"enabled"`
	Provider string `json:"provider"`
	ApiKey   string `json:"apiKey"`

	// BaseUrl points the provider at a different address, for a proxy or a
	// test server. Empty means the provider's own public API.
	BaseUrl string `json:"baseUrl"`

	// Alerts tells people about changes to their flights, which takes lookups
	// nobody asked for.
	Alerts bool `json:"alerts"`

	// MonthlyBudget is how many US dollars of paid lookups may be made in a
	// month, whoever they are for. Not set means the default, 0 none at all.
	// MonthlyLookups is what it was before: a number of status lookups.
	MonthlyBudget  *float64 `json:"monthlyBudget,omitempty"`
	MonthlyLookups int      `json:"monthlyLookups"`

	// Meter is asked before every paid request. It is set with the provider.
	Meter Meter `json:"-"`
	// Now is the time to count a request at; nil means the clock.
	Now func() time.Time `json:"-"`
}
