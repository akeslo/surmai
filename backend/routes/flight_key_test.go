package routes_test

import (
	"backend/settings"
	"backend/testutil"
	"net/http"
	"strings"
	"testing"
)

func TestTheFlightProvidersKeyStaysOnTheServer(t *testing.T) {
	app := testutil.NewApp(t)
	testutil.SetSetting(t, app, "flight_info_provider", map[string]any{"enabled": true, "provider": "flightaware", "apiKey": "very-secret"})
	admin := testutil.Superuser(t, app)
	client := testutil.NewClient(t, app)
	const list = "/api/collections/surmai_settings/records"
	const one = list + "/flight_info_provider"

	send := func(method, url, body string) string {
		t.Helper()
		recorder := client.Request(method, url, body, admin)
		answer := testutil.Body(t, recorder)
		if recorder.Code != http.StatusOK {
			t.Fatalf("%s %s: %d %s", method, url, recorder.Code, answer)
		}
		if strings.Contains(answer, "secret") {
			t.Errorf("%s %s sent the key: %s", method, url, answer)
		}
		return answer
	}
	key := func() string {
		t.Helper()
		config, _, err := settings.FetchFlightInfoProvider(app)
		if err != nil {
			t.Fatal(err)
		}
		return config.ApiKey
	}

	if answer := send(http.MethodGet, one, ""); !strings.Contains(answer, `"apiKeySet":true`) {
		t.Errorf("the page cannot tell that there is a key: %s", answer)
	}
	send(http.MethodGet, list+"?perPage=100", "")

	// Saved the way the page has it, without the key, and with another provider
	for _, value := range []string{
		`{"enabled":true,"provider":"adsb","apiKeySet":true}`,
		`{"enabled":false,"provider":"flightaware","apiKey":""}`,
	} {
		send(http.MethodPatch, one, `{"value":`+value+`}`)
		if got := key(); got != "very-secret" {
			t.Errorf("after saving %s the key is %q", value, got)
		}
	}
	send(http.MethodPatch, one, `{"value":{"provider":"flightaware","apiKey":"another-secret"}}`)
	if got := key(); got != "another-secret" {
		t.Errorf("a new key was not saved: %q", got)
	}
	if answer := send(http.MethodPatch, one, `{"value":{"provider":"flightaware","apiKey":null}}`); key() != "" || !strings.Contains(answer, `"apiKeySet":false`) {
		t.Errorf("the key was not removed: %s", answer)
	}
}
