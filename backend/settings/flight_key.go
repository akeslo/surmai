package settings

import (
	"encoding/json"

	"ganigeorgiev.com/pocketbase/pocketbase/core"
)

const (
	flightProviderKey = "flight_info_provider"
	apiKeyField       = "apiKey"
	// apiKeySetField tells the settings page that there is a key, in its place
	apiKeySetField = "apiKeySet"
)

// BindHooks keeps the flight provider's key on the server. It is never sent to
// a browser, not even an administrator's, and saving the settings without one
// keeps the one there is. To remove it, null is saved in its place.
func BindHooks(app core.App) {
	app.OnRecordEnrich("surmai_settings").BindFunc(func(e *core.RecordEnrichEvent) error {
		if e.Record.Id == flightProviderKey {
			value, ok := object(e.Record.GetString("value"))
			if !ok {
				// Whatever it is, it is not shown
				value = map[string]any{}
			}
			key, _ := value[apiKeyField].(string)
			delete(value, apiKeyField)
			value[apiKeySetField] = key != ""
			e.Record.Set("value", value)
		}
		return e.Next()
	})
	app.OnRecordUpdateRequest("surmai_settings").BindFunc(func(e *core.RecordRequestEvent) error {
		if e.Record.Id != flightProviderKey {
			return e.Next()
		}
		value, ok := object(e.Record.GetString("value"))
		if !ok {
			return e.BadRequestError("The settings of the flight provider have to be an object.", nil)
		}
		delete(value, apiKeySetField)
		given, has := value[apiKeyField]
		if text, isText := given.(string); !has || isText && text == "" {
			delete(value, apiKeyField)
			if before, ok := object(e.Record.Original().GetString("value")); ok && before[apiKeyField] != nil {
				value[apiKeyField] = before[apiKeyField]
			}
		} else if given == nil {
			delete(value, apiKeyField)
		}
		e.Record.Set("value", value)
		return e.Next()
	})
}

func object(text string) (map[string]any, bool) {
	value := map[string]any{}
	err := json.Unmarshal([]byte(text), &value)
	return value, err == nil && value != nil
}
