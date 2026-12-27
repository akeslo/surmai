package routes

import (
	"backend/cache"
	"backend/pace"
	"backend/placesearch"
	"backend/settings"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// PlaceSearchesPerMinute is how many searches one user can make in a minute.
// The public server allows one a second for everybody together.
const PlaceSearchesPerMinute = 20

// SearchPlaces finds a place by name or address, near one of the trip's
// destinations. Only what was typed and roughly where that is are sent on.
func SearchPlaces(e *core.RequestEvent) error {
	config := settings.FetchPlaceSearch(e.App)
	if !config.Enabled {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"error": "the place search is not enabled"})
	}
	var payload struct {
		Query         string `json:"query"`
		DestinationId string `json:"destinationId"`
		Language      string `json:"language"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, 4<<10)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}
	if len(payload.Language) > 20 {
		return e.BadRequestError("invalid language", nil)
	}
	var near *placesearch.Point
	if payload.DestinationId != "" {
		trip, _ := e.Get("trip").(*core.Record)
		if lat, lon, ok := destinationCoordinates(trip, payload.DestinationId); ok {
			near = &placesearch.Point{Latitude: lat, Longitude: lon}
		}
	}
	if e.Auth != nil && cache.Count("place-searches-"+e.Auth.Id, time.Minute) > PlaceSearchesPerMinute {
		return e.TooManyRequestsError("Too many searches. Try again in a minute.", nil)
	}

	places, err := placesearch.Search(e.Request.Context(), config.Url, payload.Query, payload.Language, near)
	switch {
	case errors.Is(err, placesearch.ErrNoQuery):
		return e.BadRequestError(err.Error(), nil)
	case errors.Is(err, pace.ErrBusy):
		return e.TooManyRequestsError("Too many searches. Try again in a minute.", nil)
	case err != nil:
		e.App.Logger().Error("Place search failed", "endpoint", config.Url, "error", err)
		return e.JSON(http.StatusBadGateway, map[string]string{"error": "the place search could not be reached"})
	}
	return e.JSON(http.StatusOK, map[string]any{"places": places})
}
