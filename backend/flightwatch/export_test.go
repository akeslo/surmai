package flightwatch

import (
	"backend/cache"
	"time"
)

// SetBetween shortens the wait between two lookups.
func SetBetween(wait time.Duration) { between = wait }

// ForgetAnswers drops the answers in memory, as a restart does.
func ForgetAnswers() { cache.InitCache() }
