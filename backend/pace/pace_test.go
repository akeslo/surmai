package pace

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestRequestsAreSpacedOut(t *testing.T) {
	p := &Pace{Every: 20 * time.Millisecond, Longest: time.Second}
	start := time.Now()
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			if err := p.Wait(context.Background()); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if took := time.Since(start); took < 60*time.Millisecond {
		t.Errorf("four requests went out within %s", took)
	}
}

func TestALongQueueIsRefused(t *testing.T) {
	p := &Pace{Every: time.Hour, Longest: time.Second}
	if err := p.Wait(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := p.Wait(context.Background()); !errors.Is(err, ErrBusy) {
		t.Errorf("got %v, want ErrBusy", err)
	}
}

func TestWaitingEndsWithTheRequest(t *testing.T) {
	p := &Pace{Every: time.Minute, Longest: time.Hour}
	_ = p.Wait(context.Background())
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := p.Wait(ctx); !errors.Is(err, context.Canceled) {
		t.Errorf("got %v", err)
	}
}
