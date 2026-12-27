package offlinemap

import (
	"backend/settings"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	// Folder is where the maps are, in the data directory. They can be made
	// again, so backups leave them out.
	Folder = "offline-maps"
	// Limit is how large the map of one trip may get.
	Limit = 60_000_000

	longestFetch = 15 * time.Minute
)

// Info says how the map of a trip stands.
type Info struct {
	State   string    `json:"state"` // none, working, ready or failed
	Bytes   int64     `json:"bytes,omitempty"`
	Done    int64     `json:"done,omitempty"`
	MaxZoom uint8     `json:"maxZoom,omitempty"`
	MadeAt  time.Time `json:"madeAt,omitzero"`
	Problem string    `json:"problem,omitempty"` // too_big, no_places or unreachable
}

var (
	mu   sync.Mutex
	jobs = map[string]*Info{}
	// one map at a time, to be easy on the server they come from
	oneAtATime sync.Mutex
)

// Path is where the map of a trip is.
func Path(app core.App, tripId string) string {
	return filepath.Join(app.DataDir(), Folder, tripId+".pmtiles")
}

func infoPath(app core.App, tripId string) string {
	return filepath.Join(app.DataDir(), Folder, tripId+".json")
}

func jobKey(app core.App, tripId string) string { return app.DataDir() + "/" + tripId }

// Status returns how the map of a trip stands.
func Status(app core.App, tripId string) Info {
	mu.Lock()
	job := jobs[jobKey(app, tripId)]
	if job != nil {
		defer mu.Unlock()
		return *job
	}
	mu.Unlock()
	info := Info{}
	data, err := os.ReadFile(infoPath(app, tripId))
	if err != nil || json.Unmarshal(data, &info) != nil {
		return Info{State: "none"}
	}
	if _, err := os.Stat(Path(app, tripId)); err != nil {
		return Info{State: "none"}
	}
	return info
}

// Problem names what went wrong, for the app to put in the user's language.
func Problem(err error) string {
	switch {
	case errors.Is(err, ErrTooBig):
		return "too_big"
	case errors.Is(err, ErrNoPlaces):
		return "no_places"
	}
	return "unreachable"
}

// Make starts to put the map of a trip together, unless that is under way.
func Make(app core.App, trip *core.Record) Info {
	key := jobKey(app, trip.Id)
	mu.Lock()
	if job := jobs[key]; job != nil && job.State == "working" {
		defer mu.Unlock()
		return *job
	}
	jobs[key] = &Info{State: "working"}
	mu.Unlock()

	address, spots := settings.FetchOfflineMaps(app).Url, SpotsOf(app, trip)
	go func() {
		oneAtATime.Lock()
		defer oneAtATime.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), longestFetch)
		defer cancel()
		err := makeMap(ctx, app, trip.Id, address, spots, func(change func(*Info)) {
			mu.Lock()
			defer mu.Unlock()
			change(jobs[key])
		})
		mu.Lock()
		defer mu.Unlock()
		if err != nil {
			app.Logger().Error("Could not make an offline map", "trip", trip.Id, "error", err)
			jobs[key] = &Info{State: "failed", Problem: Problem(err)}
			return
		}
		delete(jobs, key)
	}()
	return Info{State: "working"}
}

func makeMap(ctx context.Context, app core.App, tripId, address string, spots []Spot, update func(func(*Info))) error {
	plan, err := Measure(ctx, address, spots, Limit, time.Now())
	if err != nil {
		return err
	}
	update(func(info *Info) { info.Bytes, info.MaxZoom = plan.Bytes, plan.MaxZoom })

	if err := os.MkdirAll(filepath.Join(app.DataDir(), Folder), 0o700); err != nil {
		return err
	}
	// The old map stays in use until the new one is whole
	file, err := os.CreateTemp(filepath.Join(app.DataDir(), Folder), "making-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.Remove(file.Name()) }()
	defer func() { _ = file.Close() }()
	if err := plan.Fetch(ctx, file, func(done int64) { update(func(info *Info) { info.Done = done }) }); err != nil {
		return err
	}
	written, err := file.Stat()
	if err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	if _, err := app.FindRecordById("trips", tripId); err != nil {
		return errors.New("the trip was deleted in the meantime")
	}
	info, err := json.Marshal(Info{State: "ready", Bytes: written.Size(), MaxZoom: plan.MaxZoom, MadeAt: time.Now().UTC()})
	if err != nil {
		return err
	}
	if err := os.Rename(file.Name(), Path(app, tripId)); err != nil {
		return err
	}
	return os.WriteFile(infoPath(app, tripId), info, 0o600)
}

// Forget removes the map of a trip that was deleted.
func Forget(e *core.RecordEvent) error {
	_ = os.Remove(Path(e.App, e.Record.Id))
	_ = os.Remove(infoPath(e.App, e.Record.Id))
	return e.Next()
}

// LeaveOutOfBackup keeps the maps out of backups.
func LeaveOutOfBackup(e *core.BackupEvent) error {
	e.Exclude = append(e.Exclude, Folder)
	return e.Next()
}
