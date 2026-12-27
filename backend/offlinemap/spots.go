package offlinemap

import (
	"math"
	"regexp"
	"strconv"
	"strings"

	"ganigeorgiev.com/pocketbase/dbx"
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	aroundTown    = 10
	aroundAirport = 3
	aroundPlace   = 2
)

var foundOnMap = regexp.MustCompile(`^(node|way|relation)/`)

// SpotsOf gives where a trip goes: its destinations, and around what is
// planned, wherever that has a position.
func SpotsOf(app core.App, trip *core.Record) []Spot {
	widest := map[[2]float64]Spot{}
	add := func(place any, kilometers float64) {
		fields, _ := place.(map[string]any)
		lat, latOk := degrees(fields["latitude"], mapEdge)
		lon, lonOk := degrees(fields["longitude"], 180)
		if !latOk || !lonOk || (lat == 0 && lon == 0) {
			return
		}
		// about 100 metres: the same place twice is one spot
		key := [2]float64{math.Round(lat * 1000), math.Round(lon * 1000)}
		if widest[key].Kilometers < kilometers {
			widest[key] = Spot{Latitude: lat, Longitude: lon, Kilometers: kilometers}
		}
	}

	var destinations []any
	_ = trip.UnmarshalJSONField("destinations", &destinations)
	for _, destination := range destinations {
		add(destination, aroundTown)
	}
	for _, collection := range []string{"transportations", "lodgings", "activities"} {
		records, err := app.FindAllRecords(collection, dbx.HashExp{"trip": trip.Id})
		if err != nil {
			continue
		}
		for _, record := range records {
			metadata := map[string]any{}
			if record.UnmarshalJSONField("metadata", &metadata) != nil {
				continue
			}
			add(metadata["origin"], aroundAirport)
			add(metadata["destination"], aroundAirport)
			if metadata["location"] != nil {
				add(metadata["location"], aroundPlace)
				continue
			}
			place, _ := metadata["place"].(map[string]any)
			id, _ := place["id"].(string)
			if foundOnMap.MatchString(id) {
				add(place, aroundPlace)
			} else {
				add(place, aroundTown)
			}
		}
	}

	spots := make([]Spot, 0, len(widest))
	for _, spot := range widest {
		spots = append(spots, spot)
	}
	return spots
}

// degrees reads a coordinate, which is stored as a number or as text.
func degrees(value any, limit float64) (float64, bool) {
	number, ok := value.(float64)
	if text, isText := value.(string); isText {
		var err error
		number, err = strconv.ParseFloat(strings.TrimSpace(text), 64)
		ok = err == nil
	}
	return number, ok && math.Abs(number) <= limit
}
