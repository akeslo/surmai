# This fork and its upstream

This is a fork of [rohitkumbhar/surmai](https://github.com/rohitkumbhar/surmai) (MIT). It stays close to upstream: each
feature is a branch of its own on top of an upstream release, and `kes` is all of them together. Images are built from
`kes`.

It is based on **v0.7.1**.

## Branches

| Branch                      | What it adds                                                                                          | Built on             | Migration    |
| --------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------- | ------------ |
| `feat/parked-car`           | A parked car shows on the days it is dropped off and picked up                                        | the release          |              |
| `feat/untimed-bookings`     | Bookings with a day and no time                                                                       | the release          | `1798800000` |
| `feat/booking-status`       | Pending or confirmed on every booking                                                                 | untimed-bookings     | `1798900000` |
| `feat/day-notes`            | Notes about a day in the itinerary                                                                    | the release          | `1799000000` |
| `feat/live-flight-position` | A flight provider that needs no key: position, taken off, landed, estimated delay                     | the release          |              |
| `feat/calendar-feed`        | A secret address for calendar apps that keeps itself up to date                                       | the release          | `1799100000` |
| `feat/mcp-full-write`       | MCP tools that enter, change and delete what is on a trip                                             | all of the above     |              |
| `fix/untimed-order`         | Bookings without a time stand beside their flight or after the day's plans                            | untimed-bookings     |              |
| `feat/restaurants`          | Restaurant as a kind of activity, with a party size                                                   | booking-status       | `1799200000` |
| `feat/list-details`         | Priorities for to-dos, categories for to-dos and packing                                              | the release          | `1799300000` |
| `feat/place-search`         | Find a place on a Nominatim server and add it to a day                                                | `kes` with all above | `1799400000` |
| `feat/day-routes`           | The way and travel time between the stops of a day, from an OSRM server                               | place-search         | `1799500000` |
| `feat/offline-map`          | A map of the trip's area to keep on a device, cut out of a PMTiles archive                            | day-routes           | `1799600000` |
| `feat/mcp-planning`         | The fields of the features above in the MCP tools, and `find_place`                                   | offline-map          |              |
| `feat/flightaware-position` | FlightAware also gives the position, within a monthly budget in dollars                               | mcp-planning         |              |
| `feat/trip-redesign`        | The trip page with four areas, what is next, a strip of nights and one packing row for several people | `kes` with all above |              |

The place search, the routes and the offline maps ask servers on the internet. They are off until an administrator turns
them on under **Site Settings**, **Maps**, where another server can be named. `backend/useragent` names this fork to them.

`feat/parked-car`, `feat/untimed-bookings` and `feat/day-notes` are useful to everybody and stand on their own, so they
can be offered upstream as they are.

`feat/trip-redesign` puts `TripAreasView` in place of the tabs in `ViewTrip.tsx`. The parts of the old tabs that nothing
shows any more (`OrganizationTab`, `ItineraryView`, `TripBand`, `TripActions`, `DayNotes` and the panels) stay in the
source, so that a release that changes them merges without conflicts. The end-to-end tests under `tests/e2e/pages/ViewTrip`
still describe the tabs.

## What to keep to

- New things go into files of their own; changes to upstream's files stay small.
- Database changes only add fields. A migration has a later timestamp than all others, does nothing when the field is
  already there, and is never edited once an image with it has run.
- A fix goes on the branch of its feature first, and then into `kes`.
- No trip data, names, addresses or server names in code, tests, pictures or commit messages.

## Taking the next release

1. `git fetch upstream --tags` and read the release notes. Look at the migrations of the release
   (`git diff --stat v0.7.1..vNEW -- backend/migrations`): when it brings a field or a kind that a feature here adds as
   well, drop that feature and move its data over in a new migration.
2. Rebase each branch onto the new tag, in the order of the table:
   `git rebase --onto vNEW v0.7.1 feat/parked-car`. For `feat/booking-status` rebase onto the new
   `feat/untimed-bookings`. The last six are one stack on top of `kes`: rebase them after step 3 and merge them last.
3. Make `kes` again: `git checkout -B kes vNEW`, then `git merge --no-ff` each branch in the order of the table. With
   `git config rerere.enabled true` git resolves the conflicts it has seen before. The tests in
   `backend/mcpserver/tools_test.go` and `backend/routes/generate_ics_data_test.go` conflict because several branches
   add one at the same place: keep them all.
4. Check that the migrations here still sort after all of upstream's (`ls backend/migrations | tail`). PocketBase runs
   what it has not run yet whatever the order is, so one that sorts earlier still runs, but it has to work after the
   later ones.
5. `pnpm lint && pnpm test`, and `go vet ./... && go test ./...` in `backend`. `TestValid` in `backend/localtime` fails
   on macOS, whose file system ignores case, and passes on Linux.
6. Start the new build on a **copy** of the data and compare the number of records in every collection before and
   after. Only then back up and update.

Upstream's `main` is far ahead of v0.7.1 already: photo albums, all-day entries in a journey, more on the map and a
place search. Look at how much of the features here it covers before moving them.

## Going back

An older image does not know the added fields and leaves them alone, but it refuses nothing either: a to-do list may show
a note about a day. Restore the copy made before the update instead.
