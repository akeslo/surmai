package routes

import (
	"backend/cache"
	"backend/dayroute"
	"backend/pace"
	"backend/settings"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// DayRoutesPerMinute is how many routes one user can ask for in a minute.
const DayRoutesPerMinute = 20

// FindDayRoute returns the way between the stops of a day. Anybody who may
// read the trip can ask, since it changes nothing.
func FindDayRoute(e *core.RequestEvent) error {
	config := settings.FetchDayRoutes(e.App)
	if !config.Enabled {
		return e.JSON(http.StatusServiceUnavailable, map[string]string{"error": "routes are not enabled"})
	}
	var payload struct {
		Mode  string           `json:"mode"`
		Stops []dayroute.Point `json:"stops"`
	}
	if err := json.NewDecoder(io.LimitReader(e.Request.Body, 8<<10)).Decode(&payload); err != nil {
		return e.BadRequestError("invalid request body", nil)
	}
	if e.Auth != nil && cache.Count("day-routes-"+e.Auth.Id, time.Minute) > DayRoutesPerMinute {
		return e.TooManyRequestsError("Too many routes. Try again in a minute.", nil)
	}
	route, err := dayroute.Find(e.Request.Context(), config.Url, payload.Mode, payload.Stops)
	switch {
	case errors.Is(err, dayroute.ErrBadRequest):
		return e.BadRequestError(err.Error(), nil)
	case errors.Is(err, dayroute.ErrNoRoute):
		return e.JSON(http.StatusNotFound, map[string]string{"error": err.Error()})
	case errors.Is(err, pace.ErrBusy):
		return e.TooManyRequestsError("Too many routes. Try again in a minute.", nil)
	case err != nil:
		e.App.Logger().Error("Route request failed", "endpoint", config.Url, "error", err)
		return e.JSON(http.StatusBadGateway, map[string]string{"error": "the route server could not be reached"})
	}
	return e.JSON(http.StatusOK, route)
}
