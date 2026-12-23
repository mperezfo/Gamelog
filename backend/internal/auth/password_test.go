package auth

import (
	"errors"
	"strings"
	"testing"
)

// The minimum counts characters, the maximum bytes: bcrypt reads no further
// than 72 bytes, however many characters they are.
func TestHashPasswordCountsCharactersAndBytes(t *testing.T) {
	if _, err := HashPassword(strings.Repeat("é", 8), MinPasswordLength); err != nil {
		t.Errorf("eight accented letters are refused: %v", err)
	}
	_, err := HashPassword(strings.Repeat("é", 40), MinPasswordLength)
	if !errors.Is(err, ErrWeakPassword) || !strings.Contains(err.Error(), "at most 72 bytes") {
		t.Errorf("forty accented letters (80 bytes): err = %v, want the byte limit", err)
	}
}
