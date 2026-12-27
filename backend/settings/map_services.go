package settings

import (
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	PlaceSearchKey = "place_search"
	// DefaultPlaceSearchURL is suggested to administrators, not used until they turn the search on.
	DefaultPlaceSearchURL = "https://nominatim.openstreetmap.org/search"

	DayRoutesKey = "day_routes"
	// DefaultDayRoutesURL is suggested in the same way. {mode} becomes car, foot or bike.
	DefaultDayRoutesURL = "https://routing.openstreetmap.de/routed-{mode}/route/v1/driving"

	OfflineMapsKey = "offline_maps"
	// DefaultOfflineMapsURL is suggested in the same way. {latest} becomes the day of the newest build.
	DefaultOfflineMapsURL = "https://build.protomaps.com/{latest}.pmtiles"
)

// MapService is a service on another server that maps make use of. Each is off
// until an administrator turns it on, because it learns where people travel.
type MapService struct {
	Enabled bool   `json:"enabled"`
	Url     string `json:"url"`
}

func fetchMapService(app core.App, key, defaultURL string) MapService {
	service := MapService{}
	if !readSetting(app, key, &service) {
		return MapService{Url: defaultURL}
	}
	service.Url = strings.TrimSpace(service.Url)
	if !ValidHttpURL(service.Url) {
		return MapService{Url: defaultURL}
	}
	return service
}

// FetchPlaceSearch returns the Nominatim server that places are looked up on.
func FetchPlaceSearch(app core.App) MapService {
	return fetchMapService(app, PlaceSearchKey, DefaultPlaceSearchURL)
}

// FetchDayRoutes returns the OSRM server that the way between stops comes from.
func FetchDayRoutes(app core.App) MapService {
	return fetchMapService(app, DayRoutesKey, DefaultDayRoutesURL)
}

// FetchOfflineMaps returns the PMTiles archive that maps to take along are cut out of.
func FetchOfflineMaps(app core.App) MapService {
	return fetchMapService(app, OfflineMapsKey, DefaultOfflineMapsURL)
}
