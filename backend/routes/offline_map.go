package routes

import (
	"backend/cache"
	"backend/offlinemap"
	"backend/settings"
	"context"
	"net/http"
	"os"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// OfflineMapsPerHour is how many maps one user can have measured or made in an hour.
const OfflineMapsPerHour = 20

func offlineMapTrip(e *core.RequestEvent) (*core.Record, error) {
	trip, ok := e.Get("trip").(*core.Record)
	if !ok || trip == nil {
		return nil, e.NotFoundError("", nil)
	}
	return trip, nil
}

// GetOfflineMap says whether there is a map of the trip's area to take along.
func GetOfflineMap(e *core.RequestEvent) error {
	trip, err := offlineMapTrip(e)
	if err != nil {
		return err
	}
	return e.JSON(http.StatusOK, offlinemap.Status(e.App, trip.Id))
}

// refuseOfflineMap answers a request that would go to the map server and may not.
func refuseOfflineMap(e *core.RequestEvent) (bool, error) {
	if !settings.FetchOfflineMaps(e.App).Enabled {
		return true, e.JSON(http.StatusServiceUnavailable, map[string]string{"error": "offline maps are not enabled"})
	}
	if e.Auth != nil && cache.Count("offline-maps-"+e.Auth.Id, time.Hour) > OfflineMapsPerHour {
		return true, e.TooManyRequestsError("Too many maps. Try again later.", nil)
	}
	return false, nil
}

// MeasureOfflineMap says how large a map of the trip's area would be.
func MeasureOfflineMap(e *core.RequestEvent) error {
	trip, err := offlineMapTrip(e)
	if err != nil {
		return err
	}
	if refused, err := refuseOfflineMap(e); refused {
		return err
	}
	ctx, cancel := context.WithTimeout(e.Request.Context(), time.Minute)
	defer cancel()
	plan, err := offlinemap.Measure(ctx, settings.FetchOfflineMaps(e.App).Url, offlinemap.SpotsOf(e.App, trip), offlinemap.Limit, time.Now())
	if err != nil {
		problem := offlinemap.Problem(err)
		if problem == "unreachable" {
			e.App.Logger().Error("Could not measure an offline map", "error", err)
		}
		return e.JSON(http.StatusOK, map[string]any{"problem": problem, "limit": offlinemap.Limit})
	}
	return e.JSON(http.StatusOK, map[string]any{"bytes": plan.Bytes, "maxZoom": plan.MaxZoom, "limit": offlinemap.Limit})
}

// MakeOfflineMap starts to put a map of the trip's area together.
func MakeOfflineMap(e *core.RequestEvent) error {
	trip, err := offlineMapTrip(e)
	if err != nil {
		return err
	}
	if refused, err := refuseOfflineMap(e); refused {
		return err
	}
	return e.JSON(http.StatusAccepted, offlinemap.Make(e.App, trip))
}

// DownloadOfflineMap sends the map, for a device to keep.
func DownloadOfflineMap(e *core.RequestEvent) error {
	trip, err := offlineMapTrip(e)
	if err != nil {
		return err
	}
	file, err := os.Open(offlinemap.Path(e.App, trip.Id))
	if err != nil {
		return e.NotFoundError("there is no map of this trip", nil)
	}
	defer func() { _ = file.Close() }()
	e.Response.Header().Set("Content-Type", "application/vnd.pmtiles")
	e.Response.Header().Set("Cache-Control", "private, no-store")
	http.ServeContent(e.Response, e.Request, "", time.Time{}, file)
	return nil
}
