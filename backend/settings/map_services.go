package settings

import (
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	PlaceSearchKey = "place_search"
	// DefaultPlaceSearchURL is suggested to administrators, not used until they turn the search on.
	DefaultPlaceSearchURL = "https://nominatim.openstreetmap.org/search"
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
