// Package dayroute asks an OSRM server for the way between the stops of a day.
// The server is sent coordinates and the way of travelling, nothing else. The
// public one of FOSSGIS allows one request a second and no heavy use:
// https://routing.openstreetmap.de/about.html
package dayroute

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
	"strings"
	"time"
)

const (
	MaxStops    = 25
	maxResponse = 8 << 20
	keepRoutes  = 24 * time.Hour
)

// Modes are the ways of travelling, with what OSRM calls each.
var Modes = map[string]string{"car": "car", "foot": "foot", "bike": "bike"}

var (
	client = &http.Client{Timeout: 20 * time.Second}
	turns  = &pace.Pace{Every: 1100 * time.Millisecond, Longest: 8 * time.Second}

	ErrBadRequest = fmt.Errorf("a route needs a mode of car, foot or bike and between 2 and %d stops with coordinates", MaxStops)
	ErrNoRoute    = errors.New("there is no way between these stops")
)

// Point is a latitude and a longitude.
type Point [2]float64

// Leg is the way from one stop to the next.
type Leg struct {
	Meters  float64 `json:"meters"`
	Seconds float64 `json:"seconds"`
}

type Route struct {
	Legs []Leg   `json:"legs"`
	Line []Point `json:"line"`
}

// Find returns the way along the stops, in their order. The endpoint has
// {mode} where the way of travelling goes.
func Find(ctx context.Context, endpoint, mode string, stops []Point) (*Route, error) {
	profile, ok := Modes[mode]
	if !ok || len(stops) < 2 || len(stops) > MaxStops {
		return nil, ErrBadRequest
	}
	along := make([]string, len(stops))
	for i, stop := range stops {
		if !(math.Abs(stop[0]) <= 90) || !(math.Abs(stop[1]) <= 180) {
			return nil, ErrBadRequest
		}
		// a metre is close enough, and gives the same stops the same address
		along[i] = fmt.Sprintf("%.5f,%.5f", stop[1], stop[0])
	}
	address := strings.TrimRight(strings.ReplaceAll(endpoint, "{mode}", profile), "/") + "/" + strings.Join(along, ";") +
		"?overview=full&geometries=geojson&steps=false"

	key := "day-route:" + address
	if cached, found := cache.Get(key); found {
		if route, ok := cached.(*Route); ok {
			return route, nil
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
		// without the address, which says where somebody is going
		var failed *url.Error
		if errors.As(err, &failed) {
			err = failed.Err
		}
		return nil, err
	}
	defer func() { _ = response.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(response.Body, maxResponse))
	if err != nil {
		return nil, err
	}
	route, err := read(body, len(stops))
	if err != nil {
		if !errors.Is(err, ErrNoRoute) && response.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("the route server answered %d", response.StatusCode)
		}
		return nil, err
	}
	cache.Set(key, route, keepRoutes)
	return route, nil
}

func read(body []byte, stops int) (*Route, error) {
	var answer struct {
		Code   string `json:"code"`
		Routes []struct {
			Geometry struct {
				Coordinates [][2]float64 `json:"coordinates"`
			} `json:"geometry"`
			Legs []struct {
				Distance float64 `json:"distance"`
				Duration float64 `json:"duration"`
			} `json:"legs"`
		} `json:"routes"`
	}
	if err := json.Unmarshal(body, &answer); err != nil {
		return nil, errors.New("the route server sent something else than a route")
	}
	if answer.Code == "NoRoute" || answer.Code == "NoSegment" {
		return nil, ErrNoRoute
	}
	if answer.Code != "Ok" || len(answer.Routes) == 0 || len(answer.Routes[0].Legs) != stops-1 {
		return nil, errors.New("the route server sent no usable route")
	}
	route := &Route{Legs: []Leg{}, Line: []Point{}}
	for _, leg := range answer.Routes[0].Legs {
		route.Legs = append(route.Legs, Leg{Meters: math.Round(leg.Distance), Seconds: math.Round(leg.Duration)})
	}
	for _, at := range answer.Routes[0].Geometry.Coordinates {
		route.Line = append(route.Line, Point{at[1], at[0]})
	}
	return route, nil
}
