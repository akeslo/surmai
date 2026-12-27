package mcpserver

import (
	"backend/pace"
	"backend/placesearch"
	"backend/settings"
	"context"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// Position is exactly where a booking is, for the map and the way between the
// stops of a day.
type Position struct {
	Latitude  *float64 `json:"latitude,omitempty" jsonschema:"exactly where it is, in degrees, as find_place gives it. Give it together with longitude, or leave both out"`
	Longitude *float64 `json:"longitude,omitempty" jsonschema:"see latitude"`
}

// set puts the position where the app keeps it, next to the trip's destination
// in metadata.place, which is only the town.
func (p Position) set(metadata map[string]any) error {
	if p.Latitude == nil && p.Longitude == nil {
		return nil
	}
	if p.Latitude == nil || p.Longitude == nil {
		return errors.New("latitude and longitude go together")
	}
	if math.Abs(*p.Latitude) > 90 || math.Abs(*p.Longitude) > 180 || (*p.Latitude == 0 && *p.Longitude == 0) {
		return errors.New("latitude and longitude must be a place on earth, in degrees")
	}
	metadata["location"] = map[string]any{"latitude": *p.Latitude, "longitude": *p.Longitude}
	return nil
}

// positionOf reads the position back.
func positionOf(r *core.Record) *At {
	metadata := map[string]any{}
	if r.UnmarshalJSONField("metadata", &metadata) != nil {
		return nil
	}
	location, _ := metadata["location"].(map[string]any)
	lat, latOk := location["latitude"].(float64)
	lon, lonOk := location["longitude"].(float64)
	if !latOk || !lonOk {
		return nil
	}
	return &At{Latitude: lat, Longitude: lon}
}

// At is a position in an answer.
type At struct {
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
}

type FindPlaceInput struct {
	TripId      string `json:"tripId" jsonschema:"the trip id, from list_trips"`
	Query       string `json:"query" jsonschema:"the name of a public place or a street address, such as Eiffel Tower. Never the name of a person, or anything else about the trip"`
	Destination string `json:"destination,omitempty" jsonschema:"the trip destination to look near, by name. Leave out when the trip has only one"`
}

type FindPlaceOutput struct {
	Places []placesearch.Place `json:"places"`
	Credit string              `json:"credit"`
}

func findPlace(ctx context.Context, c *caller, in FindPlaceInput) (FindPlaceOutput, error) {
	trip, err := c.writableTrip(in.TripId)
	if err != nil {
		return FindPlaceOutput{}, err
	}
	config := settings.FetchPlaceSearch(c.app)
	if !config.Enabled {
		return FindPlaceOutput{}, errors.New("the place search is turned off on this site; an administrator can turn it on in the site settings, under Maps")
	}
	destination, err := destinationNamed(trip, in.Destination)
	if err != nil {
		return FindPlaceOutput{}, err
	}
	if !placesearch.Allowed(c.user.Id) {
		return FindPlaceOutput{}, errors.New("too many searches; wait a minute")
	}
	places, err := placesearch.Search(ctx, config.Url, in.Query, "", pointOf(destination))
	switch {
	case errors.Is(err, placesearch.ErrNoQuery):
		return FindPlaceOutput{}, err
	case errors.Is(err, pace.ErrBusy):
		return FindPlaceOutput{}, errors.New("too many searches; wait a minute")
	case err != nil:
		c.app.Logger().Error("Place search failed", "endpoint", config.Url, "error", err)
		return FindPlaceOutput{}, errors.New("the place search could not be reached")
	}
	return FindPlaceOutput{Places: places, Credit: "© OpenStreetMap contributors"}, nil
}

// pointOf is where a trip destination is; its coordinates are kept as text.
func pointOf(destination map[string]any) *placesearch.Point {
	degrees := func(name string) (float64, error) {
		return strconv.ParseFloat(strings.TrimSpace(fmt.Sprint(destination[name])), 64)
	}
	lat, latErr := degrees("latitude")
	lon, lonErr := degrees("longitude")
	if latErr != nil || lonErr != nil {
		return nil
	}
	return &placesearch.Point{Latitude: lat, Longitude: lon}
}

// ---- restaurants

const maxPartySize = 999

// activityType reads what kind of activity it is; most have none.
func activityType(kind string) (string, error) {
	switch kind = strings.ToLower(strings.TrimSpace(kind)); kind {
	case "", "restaurant":
		return kind, nil
	}
	return "", errors.New("type must be restaurant, or empty for any other activity")
}

func setPartySize(metadata map[string]any, kind string, size *int) error {
	if kind != "restaurant" {
		delete(metadata, "partySize")
		if size != nil && *size != 0 {
			return errors.New("partySize is only used for a restaurant")
		}
		return nil
	}
	if size == nil {
		return nil
	}
	if *size < 0 || *size > maxPartySize {
		return fmt.Errorf("partySize must be between 1 and %d", maxPartySize)
	}
	if *size == 0 {
		delete(metadata, "partySize")
	} else {
		metadata["partySize"] = *size
	}
	return nil
}

func activityCategory(kind string) string {
	if kind == "restaurant" {
		return "food"
	}
	return "activities"
}
