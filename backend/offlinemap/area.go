package offlinemap

import (
	"math"
	"slices"
)

// Spot is a place the map is needed around, up to a distance in kilometres.
type Spot struct {
	Latitude, Longitude float64
	Kilometers          float64
}

// Web maps end here, short of the poles.
const mapEdge = 85.0511

// overviewZoom is up to where the map covers everything between the spots, so
// that zooming out does not end in empty paper.
const overviewZoom = 7

// farOutZoom is up to where that goes a tile further on every side, since a
// screen shows more than the area then, and the tiles are few.
const farOutZoom = 5

type box struct{ west, south, east, north float64 }

func (s Spot) box() box {
	lat := s.Kilometers / 111.2
	lon := lat / math.Max(math.Cos(s.Latitude*math.Pi/180), 0.05)
	return box{west: s.Longitude - lon, east: s.Longitude + lon, south: s.Latitude - lat, north: s.Latitude + lat}
}

func boundsOf(spots []Spot) box {
	all := spots[0].box()
	for _, spot := range spots[1:] {
		b := spot.box()
		all = box{west: min(all.west, b.west), south: min(all.south, b.south), east: max(all.east, b.east), north: max(all.north, b.north)}
	}
	return box{west: max(all.west, -180), east: min(all.east, 180), south: max(all.south, -mapEdge), north: min(all.north, mapEdge)}
}

// tiles gives the ids of the tiles a box touches on one zoom level, and of as
// many more around it as margin says.
func (b box) tiles(zoom uint8, margin int, into map[uint64]bool) {
	size := float64(uint32(1) << zoom)
	column := func(lon float64) int { return int(math.Floor((lon + 180) / 360 * size)) }
	row := func(lat float64) int {
		lat = max(-mapEdge, min(mapEdge, lat)) * math.Pi / 180
		y := int(math.Floor((1 - math.Asinh(math.Tan(lat))/math.Pi) / 2 * size))
		return max(0, min(int(size)-1, y))
	}
	for x := column(b.west) - margin; x <= column(b.east)+margin; x++ {
		// a box across the date line goes on at the other side
		wrapped := ((x % int(size)) + int(size)) % int(size)
		for y := max(0, row(b.north)-margin); y <= min(int(size)-1, row(b.south)+margin); y++ {
			into[tileId(zoom, uint32(wrapped), uint32(y))] = true
		}
	}
}

// tilesOn gives the sorted ids of the tiles needed on a zoom level.
func tilesOn(spots []Spot, zoom uint8) []uint64 {
	ids := map[uint64]bool{}
	if zoom <= overviewZoom {
		margin := 0
		if zoom <= farOutZoom {
			margin = 1
		}
		boundsOf(spots).tiles(zoom, margin, ids)
	}
	for _, spot := range spots {
		spot.box().tiles(zoom, 0, ids)
	}
	sorted := make([]uint64, 0, len(ids))
	for id := range ids {
		sorted = append(sorted, id)
	}
	slices.Sort(sorted)
	return sorted
}
