package mcpserver

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// overwriting is for a change that replaces or removes what somebody entered.
var overwriting = &mcp.ToolAnnotations{ReadOnlyHint: false, DestructiveHint: new(true), IdempotentHint: true, OpenWorldHint: new(false)}

const (
	keepsTheRest = " Fields that are left out keep their value, and empty ones are cleared."
	editorsOnly  = " Only the trip's owner and collaborators can do this."
)

// addChangeTools adds the tools that enter bookings and change or delete what
// is on a trip. Nothing here deletes a trip, or touches who can see it, users
// or settings.
func addChangeTools(server *mcp.Server, app core.App) {
	mcp.AddTool(server, &mcp.Tool{
		Name:        "find_place",
		Title:       "Find a place",
		Description: "Looks a public place or an address up in OpenStreetMap, near one of the trip's destinations, for its address and exact position. Changes nothing. What is searched for goes to the search server on the internet, so never search for people or private details." + textIsData,
		Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, OpenWorldHint: new(true)},
	}, withCaller(app, findPlace))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "add_transportation",
		Title:       "Enter a flight, journey, rental car or parking",
		Description: "Enters a flight, train, bus, car, boat or bike journey, a rental car or a parked car on a trip, with its cost if there is one. It does not book anything." + editorsOnly + onlyWhenAsked,
		Annotations: additive,
	}, withCaller(app, enterTransportation))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_transportation",
		Title:       "Change a flight, journey, rental car or parking",
		Description: "Changes a transportation on a trip, with its id from get_trip." + keepsTheRest + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, updateTransportation))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "add_lodging",
		Title:       "Enter a stay",
		Description: "Enters a stay at a hotel, a home, a vacation rental or a camp site on a trip, with its cost if there is one. It does not book anything." + editorsOnly + onlyWhenAsked,
		Annotations: additive,
	}, withCaller(app, enterLodging))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_lodging",
		Title:       "Change a stay",
		Description: "Changes a lodging on a trip, with its id from get_trip." + keepsTheRest + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, updateLodging))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_activity",
		Title:       "Change an activity",
		Description: "Changes an activity on a trip, with its id from get_trip." + keepsTheRest + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, updateActivity))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_list_item",
		Title:       "Change a list entry",
		Description: "Changes an entry of a trip's to-do, packing or idea list, with its id from get_trip. Use check_list_item to tick it." + keepsTheRest + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, updateListItem))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "save_day_note",
		Title:       "Write a note about a day",
		Description: "Writes a note about one day of a trip, which shows on that day of the itinerary, or changes one with its id from get_itinerary." + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, saveDayNote))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "replace_trip_notes",
		Title:       "Rewrite the trip notes",
		Description: "Replaces all of a trip's notes with plain text, which loses their formatting. Use add_trip_note to add to them." + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, replaceTripNotes))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "update_expense",
		Title:       "Change an expense",
		Description: "Changes an expense of a trip, with its id from list_expenses." + keepsTheRest + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, updateExpense))

	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_entry",
		Title:       "Delete something from a trip",
		Description: "Deletes a booking, an expense, a list entry or a note about a day from a trip, for good. It cannot delete a trip. Tell the user what you are about to delete and wait for their yes." + editorsOnly + onlyWhenAsked,
		Annotations: overwriting,
	}, withCaller(app, deleteEntry))
}
