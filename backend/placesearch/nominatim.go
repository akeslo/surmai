// Package placesearch finds a place by its name or address on a Nominatim
// server. The public one allows one request a second for a whole application,
// no search while typing, and wants answers kept, so that is what Search does:
// https://operations.osmfoundation.org/policies/nominatim/
package placesearch

import (
	"backend/cache"
	"backend/pace"
	"backend/useragent"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	maxQuery    = 200
	maxResults  = 8
	maxResponse = 1 << 20
	keepAnswers = 24 * time.Hour
	// how far around the point, in degrees, results are preferred
	nearby = 0.4
)

var (
	client = &http.Client{Timeout: 15 * time.Second}
	turns  = &pace.Pace{Every: 1100 * time.Millisecond, Longest: 6 * time.Second}

	ErrNoQuery = fmt.Errorf("a search needs between 2 and %d characters", maxQuery)
)

// SearchesPerMinute is how many searches one user can make in a minute, in the
// app and through an assistant. The public server allows one a second for
// everybody together.
const SearchesPerMinute = 20

// Allowed counts a search of a user, and says whether it is not one too many.
func Allowed(userId string) bool {
	return cache.Count("place-searches-"+userId, time.Minute) <= SearchesPerMinute
}

// Place is one result.
type Place struct {
	Id        string  `json:"id" jsonschema:"the OpenStreetMap element, such as node/123"`
	Name      string  `json:"name"`
	Kind      string  `json:"kind,omitempty" jsonschema:"such as museum, restaurant or house"`
	Address   string  `json:"address,omitempty"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	// Food is whether people go there to eat or drink
	Food bool `json:"food,omitempty"`
}

// Point is where results are preferred.
type Point struct{ Latitude, Longitude float64 }

var food = map[string]bool{"restaurant": true, "cafe": true, "fast_food": true, "bar": true, "pub": true, "biergarten": true, "food_court": true, "ice_cream": true}

// Search looks a place up, near a point if there is one.
func Search(ctx context.Context, endpoint, query, language string, near *Point) ([]Place, error) {
	query = strings.Join(strings.Fields(query), " ")
	if count := len([]rune(query)); count < 2 || count > maxQuery {
		return nil, ErrNoQuery
	}

	values := url.Values{
		"q": {query}, "format": {"jsonv2"}, "addressdetails": {"1"}, "limit": {strconv.Itoa(maxResults)},
	}
	if language != "" {
		values.Set("accept-language", language)
	}
	if near != nil {
		// rounded, so that a search from the same trip is answered from the cache
		lat, lon := math.Round(near.Latitude*10)/10, math.Round(near.Longitude*10)/10
		values.Set("viewbox", fmt.Sprintf("%.1f,%.1f,%.1f,%.1f", lon-nearby, lat+nearby, lon+nearby, lat-nearby))
	}
	address := endpoint + "?" + values.Encode()
	if strings.Contains(endpoint, "?") {
		address = endpoint + "&" + values.Encode()
	}

	key := "place-search:" + strings.ToLower(address)
	if cached, found := cache.Get(key); found {
		if places, ok := cached.([]Place); ok {
			return places, nil
		}
	}

	if err := turns.Wait(ctx); err != nil {
		return nil, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	useragent.Apply(request)
	response, err := client.Do(request)
	if err != nil {
		return nil, withoutQuery(err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the search server answered %d", response.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, maxResponse))
	if err != nil {
		return nil, withoutQuery(err)
	}
	places, err := read(body)
	if err != nil {
		return nil, err
	}
	cache.Set(key, places, keepAnswers)
	return places, nil
}

// withoutQuery leaves out the address of a failed request, which has what the
// person typed in it, so that it is not written to the log.
func withoutQuery(err error) error {
	var failed *url.Error
	if errors.As(err, &failed) {
		return failed.Err
	}
	return err
}

type result struct {
	OsmType     string            `json:"osm_type"`
	OsmId       int64             `json:"osm_id"`
	Lat         string            `json:"lat"`
	Lon         string            `json:"lon"`
	Type        string            `json:"type"`
	Name        string            `json:"name"`
	DisplayName string            `json:"display_name"`
	Address     map[string]string `json:"address"`
}

func read(body []byte) ([]Place, error) {
	var results []result
	if err := json.Unmarshal(body, &results); err != nil {
		return nil, errors.New("the search server sent something else than places")
	}
	places := []Place{}
	for _, r := range results {
		lat, latErr := strconv.ParseFloat(r.Lat, 64)
		lon, lonErr := strconv.ParseFloat(r.Lon, 64)
		if latErr != nil || lonErr != nil || !(math.Abs(lat) <= 90) || !(math.Abs(lon) <= 180) {
			continue
		}
		address := shortAddress(r)
		name := r.Name
		if name == "" {
			name, _, _ = strings.Cut(address, ",")
		}
		if name == "" {
			continue
		}
		places = append(places, Place{
			Id: fmt.Sprintf("%s/%d", r.OsmType, r.OsmId), Name: name, Kind: r.Type, Address: address,
			Latitude: lat, Longitude: lon, Food: food[r.Type],
		})
	}
	return places, nil
}

// shortAddress is the address without the parts that nobody writes on a
// letter, such as the county.
func shortAddress(r result) string {
	first := func(keys ...string) string {
		for _, key := range keys {
			if r.Address[key] != "" {
				return r.Address[key]
			}
		}
		return ""
	}
	street := first("road", "pedestrian", "footway", "square")
	if number := r.Address["house_number"]; street != "" && number != "" {
		street = number + " " + street
	}
	region := strings.TrimSpace(first("state", "region") + " " + r.Address["postcode"])
	parts := []string{}
	for _, part := range []string{street, first("city", "town", "village", "municipality", "hamlet"), region, r.Address["country"]} {
		if part != "" {
			parts = append(parts, part)
		}
	}
	if len(parts) == 0 {
		return r.DisplayName
	}
	return strings.Join(parts, ", ")
}
