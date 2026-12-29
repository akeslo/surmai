package adsb

import (
	"backend/flights"
	"backend/useragent"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// apart is the least time between two requests, to whichever feed: both ask
	// for no more than one a second
	apart = 1100 * time.Millisecond
	// perHour and perDay are the most requests made to one feed. adsb.lol
	// allows 500 a day for each address.
	perHour = 90
	perDay  = 400

	firstPause   = 5 * time.Minute
	longestPause = time.Hour

	maxAnswer = 1 << 20
)

// errPaused means a feed may not be asked right now: it failed a moment ago,
// or enough has been asked of it.
var errPaused = errors.New("the feed is paused")

// feed is a public service that knows where aircraft are.
type feed struct {
	name string // also its credit
	url  string // the call sign goes at the end
}

var publicFeeds = []feed{
	{name: "adsb.lol", url: "https://api.adsb.lol/v2/callsign/"},
	{name: "adsb.fi", url: "https://opendata.adsb.fi/api/v2/callsign/"},
}

// sighting is one aircraft as a feed last heard it.
type sighting struct {
	flights.Position
	feed string
	slow bool // no faster than an aircraft on the ground
}

type aircraft struct {
	Flight    string          `json:"flight"`
	Latitude  *float64        `json:"lat"`
	Longitude *float64        `json:"lon"`
	Altitude  json.RawMessage `json:"alt_baro"` // feet, or "ground"
	Speed     *float64        `json:"gs"`       // knots
	Track     float64         `json:"track"`
	SeenAgo   float64         `json:"seen_pos"` // seconds
}

// gate spreads the requests to the feeds and holds back after errors. It is
// shared by everyone on this server.
type gate struct {
	mu    sync.Mutex
	last  time.Time
	feeds map[string]*use
	sleep func(time.Duration)
}

type use struct {
	asked       []time.Time
	failures    int
	pausedUntil time.Time
}

func newGate() *gate {
	return &gate{feeds: map[string]*use{}, sleep: time.Sleep}
}

func (g *gate) of(name string) *use {
	if g.feeds[name] == nil {
		g.feeds[name] = &use{}
	}
	return g.feeds[name]
}

// enter waits for its turn, or refuses. now is read again after waiting.
func (g *gate) enter(name string, clock func() time.Time) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := clock()
	feed := g.of(name)
	if now.Before(feed.pausedUntil) {
		return errPaused
	}
	hour, kept := 0, feed.asked[:0]
	for _, at := range feed.asked {
		if now.Sub(at) < 24*time.Hour {
			kept = append(kept, at)
			if now.Sub(at) < time.Hour {
				hour++
			}
		}
	}
	feed.asked = kept
	if hour >= perHour || len(kept) >= perDay {
		return errPaused
	}
	if wait := apart - now.Sub(g.last); !g.last.IsZero() && wait > 0 {
		// No longer than that, should the clock have been set back
		g.sleep(min(wait, apart))
		now = clock()
	}
	g.last = now
	feed.asked = append(feed.asked, now)
	return nil
}

func (g *gate) worked(name string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.of(name).failures = 0
}

// pause holds a feed back, longer after each failure in a row, and at least as
// long as it asks for.
func (g *gate) pause(name string, now time.Time, atLeast time.Duration) {
	g.mu.Lock()
	defer g.mu.Unlock()
	feed := g.of(name)
	pause := min(firstPause<<min(feed.failures, 8), longestPause)
	feed.failures++
	feed.pausedUntil = now.Add(max(pause, min(atLeast, 24*time.Hour)))
}

func seconds(header string) time.Duration {
	number, err := strconv.Atoi(strings.TrimSpace(header))
	if err != nil || number < 0 {
		return 0
	}
	return time.Duration(number) * time.Second
}

// ask returns the aircraft that fly under a call sign now. The call sign is
// all that is sent.
func (g *gate) ask(client *http.Client, from feed, callSign string, clock func() time.Time) ([]sighting, error) {
	if err := g.enter(from.name, clock); err != nil {
		return nil, err
	}
	request, err := http.NewRequest(http.MethodGet, from.url+url.PathEscape(callSign), nil)
	if err != nil {
		return nil, err
	}
	useragent.Apply(request)
	response, err := flights.Client(client).Do(request)
	now := clock()
	if err != nil {
		g.pause(from.name, now, 0)
		return nil, err
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode != http.StatusOK {
		g.pause(from.name, now, max(seconds(response.Header.Get("Retry-After")), seconds(response.Header.Get("X-RateLimit-Reset"))))
		return nil, fmt.Errorf("%s answered %d", from.name, response.StatusCode)
	}
	var answer struct {
		Aircraft []aircraft `json:"ac"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswer)).Decode(&answer); err != nil {
		g.pause(from.name, now, 0)
		return nil, fmt.Errorf("could not read the answer of %s: %w", from.name, err)
	}
	g.worked(from.name)
	if response.Header.Get("X-RateLimit-Remaining") == "0" {
		g.pause(from.name, now, seconds(response.Header.Get("X-RateLimit-Reset")))
	}

	seen := []sighting{}
	for _, each := range answer.Aircraft {
		if !strings.EqualFold(strings.TrimSpace(each.Flight), callSign) || each.Latitude == nil || each.Longitude == nil {
			continue
		}
		at := sighting{feed: from.name, Position: flights.Position{
			Point:   flights.Point{Latitude: *each.Latitude, Longitude: *each.Longitude},
			Heading: int(each.Track),
			SeenAt:  now.Add(-time.Duration(each.SeenAgo * float64(time.Second))).UTC(),
		}}
		if each.Speed != nil {
			at.SpeedKnots, at.slow = int(*each.Speed), *each.Speed < rolling
		}
		var feet float64
		if string(each.Altitude) == `"ground"` {
			at.OnGround = true
		} else if json.Unmarshal(each.Altitude, &feet) == nil {
			at.AltitudeFeet = int(feet)
		}
		seen = append(seen, at)
	}
	return seen, nil
}
