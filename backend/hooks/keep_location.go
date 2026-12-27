package hooks

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

// addressFields are where each kind of booking has its address.
var addressFields = map[string]string{"activities": "address", "lodgings": "address", "transportations": "origin"}

// KeepLocation keeps the exact position of a booking, metadata.location, when
// something that does not know about it writes the metadata, as the forms do.
// A new address is somewhere else, so with one the position goes.
func KeepLocation(e *core.RecordEvent) error {
	const location = "location"
	before, after := map[string]any{}, map[string]any{}
	if e.Record.Original().UnmarshalJSONField("metadata", &before) != nil || before[location] == nil {
		return e.Next()
	}
	if e.Record.UnmarshalJSONField("metadata", &after) != nil {
		return e.Next()
	}
	if after == nil {
		after = map[string]any{}
	}
	field := addressFields[e.Record.Collection().Name]
	moved := e.Record.GetString(field) != e.Record.Original().GetString(field)
	given, ok := after[location]
	switch {
	case !ok && !moved:
		after[location] = before[location]
	case ok && moved && sameLocation(given, before[location]):
		delete(after, location)
	default:
		return e.Next()
	}
	e.Record.Set("metadata", after)
	return e.Next()
}

func sameLocation(a, b any) bool {
	left, _ := a.(map[string]any)
	right, _ := b.(map[string]any)
	return left != nil && right != nil && left["latitude"] == right["latitude"] && left["longitude"] == right["longitude"]
}
