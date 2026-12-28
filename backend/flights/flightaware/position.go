package flightaware

import (
	"backend/flights"
	"errors"
	"net/url"
)

// positionResponse is the part of AeroAPI's answer to /flights/{id}/position
// that is of use here.
type positionResponse struct {
	ActualOn     string `json:"actual_on"`
	LastPosition *struct {
		Altitude    int     `json:"altitude"` // hundreds of feet
		Groundspeed int     `json:"groundspeed"`
		Heading     *int    `json:"heading"`
		Latitude    float64 `json:"latitude"`
		Longitude   float64 `json:"longitude"`
		Timestamp   string  `json:"timestamp"`
		UpdateType  string  `json:"update_type"`
	} `json:"last_position"`
}

// projected is the update_type of a position nobody heard
const projected = "P"

// GetFlightPosition returns where a flight is, by the fa_flight_id its status
// came with.
func (fa FlightAware) GetFlightPosition(flightID string, config *flights.FlightInfoProviderConfig) (*flights.AskedPosition, error) {
	if flightID == "" {
		return nil, errors.New("FlightAware has no id for this flight")
	}
	var result positionResponse
	address := flights.BaseURL(fa.BaseURL, DefaultBaseURL) + "/flights/" + url.PathEscape(flightID) + "/position"
	if err := fa.get(address, flights.PositionPrice, config, &result); err != nil {
		return nil, err
	}
	answer := &flights.AskedPosition{Landed: parseTime(result.ActualOn)}
	last := result.LastPosition
	if last == nil {
		return answer, nil
	}
	seen := parseTime(last.Timestamp)
	if seen == nil {
		return answer, nil
	}
	answer.Position = &flights.Position{
		Point:        flights.Point{Latitude: last.Latitude, Longitude: last.Longitude},
		AltitudeFeet: last.Altitude * 100,
		SpeedKnots:   last.Groundspeed,
		SeenAt:       seen.UTC(),
		Projected:    last.UpdateType == projected,
	}
	if last.Heading != nil {
		answer.Position.Heading = *last.Heading
	}
	return answer, nil
}
