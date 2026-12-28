package flightaware

import (
	"backend/flights"
	"backend/useragent"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const maxAnswer = 4 << 20

// get makes a request to AeroAPI. All of them go through here, so that none is
// made without being counted. Errors carry neither the key nor the answer.
func (fa FlightAware) get(address string, price flights.Price, config *flights.FlightInfoProviderConfig, result any) error {
	request, err := http.NewRequest(http.MethodGet, address, nil)
	if err != nil {
		return errors.New("failed to create the request to FlightAware")
	}
	request.Header.Set("x-apikey", config.ApiKey)
	useragent.Apply(request)

	if config.Meter != nil {
		if strings.TrimSpace(config.ApiKey) == "" {
			return flights.ErrNoKey
		}
		if err := config.Meter.Spend(config, price, config.Time()); err != nil {
			return err
		}
	}
	response, err := flights.Client(fa.Client).Do(request)
	if err != nil {
		var failed *url.Error
		if errors.As(err, &failed) {
			err = failed.Err
		}
		return fmt.Errorf("failed to connect to FlightAware: %w", err)
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode == http.StatusTooManyRequests {
		if config.Meter != nil {
			wait, _ := strconv.Atoi(strings.TrimSpace(response.Header.Get("Retry-After")))
			config.Meter.Refused(time.Duration(min(max(wait, 0), 24*60*60))*time.Second, config.Time())
		}
		return flights.ErrTooManyRequests
	}
	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("FlightAware answered with status code %d", response.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswer)).Decode(result); err != nil {
		return errors.New("failed to read the answer of FlightAware")
	}
	return nil
}
