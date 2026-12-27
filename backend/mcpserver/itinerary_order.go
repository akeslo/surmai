package mcpserver

import (
	"backend/textmatch"
	"backend/untimed"
	"regexp"
	"strings"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// A ride without a time stands next to the flight it belongs to, after a
// landing where it starts and before a take-off where it goes, as in the web
// app's itinerary (src/lib/dayOrder.ts).

var (
	notWords    = regexp.MustCompile(`[^\p{L}\p{N}]+`)
	airportWord = regexp.MustCompile(`\b(airport|aeroport|aeropuerto|aeroporto|flughafen|luchthaven)\b`)
)

func words(text string) string {
	return strings.TrimSpace(notWords.ReplaceAllString(textmatch.Fold(text), " "))
}

// surePlace says how surely a ride starts or ends at the airport a flight
// leaves from or lands at, from 0 for not at all.
func surePlace(ride, flight *core.Record, rideSide, flightSide string) int {
	holds := func(text, part string) bool { return strings.Contains(" "+text+" ", " "+part+" ") }
	of := func(record *core.Record, side string) []string {
		metadata := map[string]any{}
		_ = record.UnmarshalJSONField("metadata", &metadata)
		place, _ := metadata[side].(map[string]any)
		texts := []string{}
		for _, value := range []any{record.GetString(side), place["iataCode"], place["name"], metadata[side+"Address"]} {
			if text, _ := value.(string); words(text) != "" {
				texts = append(texts, words(text))
			}
		}
		return texts
	}
	sure := 0
	for _, text := range of(ride, rideSide) {
		for _, name := range of(flight, flightSide) {
			switch {
			case len(name) > 2 && holds(text, name):
				return 3
			case len(text) > 3 && holds(name, text) && !airportWord.MatchString(text):
				sure = max(sure, 2)
			}
		}
		if airportWord.MatchString(text) {
			sure = max(sure, 1)
		}
	}
	return sure
}

// besideFlight gives where in its day a ride without a time stands, if there
// is a flight it goes with.
func besideFlight(ride *core.Record, transportations []*core.Record) (time.Time, bool) {
	day := ride.GetDateTime("departureTime").Time()
	var at time.Time
	best, bestAfter := 0, false
	for _, flight := range transportations {
		if flight.GetString("type") != "flight" || untimed.At(flight, untimed.Start) {
			continue
		}
		leaves, lands := flight.GetDateTime("departureTime").Time(), flight.GetDateTime("arrivalTime").Time()
		if sameDay(lands, day, time.UTC) {
			after := lands
			if sameDay(leaves, day, time.UTC) && (leaves.After(lands) || untimed.At(flight, untimed.End)) {
				after = leaves
			}
			after = after.Add(time.Millisecond)
			if sure := surePlace(ride, flight, "origin", "destination"); sure > best || sure > 0 && sure == best && (!bestAfter || after.After(at)) {
				best, bestAfter, at = sure, true, after
			}
		}
		if sameDay(leaves, day, time.UTC) {
			before := leaves.Add(-time.Millisecond)
			if sure := surePlace(ride, flight, "destination", "origin"); sure > best || sure > 0 && sure == best && !bestAfter && before.Before(at) {
				best, bestAfter, at = sure, false, before
			}
		}
	}
	return at, best > 0
}
