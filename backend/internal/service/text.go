package service

import "strings"

// CleanOptional is optional text as it is stored: without the blank space
// around it, and none at all when that was all there was. Imported icons and
// colours go through it, as do the optional text fields of the API.
func CleanOptional(value *string) *string {
	if value == nil {
		return nil
	}
	if trimmed := strings.TrimSpace(*value); trimmed != "" {
		return &trimmed
	}
	return nil
}
