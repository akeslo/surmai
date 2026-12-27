// Package calendarfeed is about the secret address at which a calendar app
// finds a user's trips and keeps them up to date. Calendar apps cannot sign in,
// so whoever has the address can read the calendar: it holds 256 random bits,
// can be renewed or turned off at any time, and ends with the user's password.
package calendarfeed

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	// Path is where the feeds are; the token and .ics follow.
	Path = "/api/surmai/calendar/"

	tokenField = "calendarToken"
	keyField   = "calendarTokenKey"
	tokenBytes = 32
)

// ErrNoFeed is returned for an address that is unknown or no longer valid.
var ErrNoFeed = errors.New("no such calendar")

func keyOf(user *core.Record) string {
	sum := sha256.Sum256([]byte("calendar-feed/" + user.TokenKey()))
	return hex.EncodeToString(sum[:])
}

func valid(user *core.Record) bool {
	return user.GetString(tokenField) != "" &&
		subtle.ConstantTimeCompare([]byte(user.GetString(keyField)), []byte(keyOf(user))) == 1
}

// AddressOf returns the path of a user's feed, or "" when they have none.
func AddressOf(user *core.Record) string {
	if !valid(user) {
		return ""
	}
	return Path + user.GetString(tokenField) + ".ics"
}

// Renew gives the user a new address, which ends the one they had.
func Renew(app core.App, user *core.Record) (string, error) {
	secret := make([]byte, tokenBytes)
	if _, err := rand.Read(secret); err != nil {
		return "", err
	}
	user.Set(tokenField, base64.RawURLEncoding.EncodeToString(secret))
	user.Set(keyField, keyOf(user))
	if err := app.Save(user); err != nil {
		return "", err
	}
	return AddressOf(user), nil
}

// TurnOff ends the user's feed.
func TurnOff(app core.App, user *core.Record) error {
	user.Set(tokenField, "")
	user.Set(keyField, "")
	return app.Save(user)
}

// UserFor returns whose feed is at an address, given its last part.
func UserFor(app core.App, file string) (*core.Record, error) {
	token := strings.TrimSuffix(file, ".ics")
	if secret, err := base64.RawURLEncoding.DecodeString(token); err != nil || len(secret) != tokenBytes {
		return nil, ErrNoFeed
	}
	user, err := app.FindFirstRecordByData("users", tokenField, token)
	if err != nil || !valid(user) {
		return nil, ErrNoFeed
	}
	// the same check PocketBase makes before it issues a sign-in token
	allowed, err := app.CanAccessRecord(user, &core.RequestInfo{Context: core.RequestInfoContextDefault}, user.Collection().AuthRule)
	if err != nil || !allowed {
		return nil, ErrNoFeed
	}
	return user, nil
}
