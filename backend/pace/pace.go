// Package pace keeps to the rules of public services that allow one request a
// second from an application, however many people use it.
package pace

import (
	"context"
	"errors"
	"sync"
	"time"
)

// ErrBusy means that too many requests are waiting for their turn already.
var ErrBusy = errors.New("too many requests are waiting")

// Pace spaces out the requests to one service.
type Pace struct {
	Every   time.Duration
	Longest time.Duration // the longest a request waits for its turn

	mu   sync.Mutex
	next time.Time
}

// Wait returns when the caller may send its request.
func (p *Pace) Wait(ctx context.Context) error {
	p.mu.Lock()
	now := time.Now()
	turn := p.next
	if turn.Before(now) {
		turn = now
	}
	if turn.Sub(now) > p.Longest {
		p.mu.Unlock()
		return ErrBusy
	}
	p.next = turn.Add(p.Every)
	p.mu.Unlock()

	timer := time.NewTimer(turn.Sub(now))
	defer timer.Stop()
	select {
	case <-timer.C:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
