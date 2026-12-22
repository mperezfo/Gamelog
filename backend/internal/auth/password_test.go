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

func TestHashPasswordRefusesCommonPasswords(t *testing.T) {
	for _, password := range []string{"password123", "qwertyuiop", "PassWord123", "iloveyou"} {
		_, err := HashPassword(password, MinPasswordLength)
		if !errors.Is(err, ErrWeakPassword) {
			t.Errorf("%q: err = %v, want a weak password", password, err)
			continue
		}
		if err.Error() != "this password is too common" {
			t.Errorf("%q: the refusal says %q", password, err)
		}
	}

	if _, err := HashPassword("a good enough password", MinPasswordLength); err != nil {
		t.Errorf("an uncommon password is refused: %v", err)
	}
}

func TestHashPasswordChecksLengthFirst(t *testing.T) {
	// "password" is common, but too short is what to say about it here.
	_, err := HashPassword("password", 12)
	if !errors.Is(err, ErrWeakPassword) || err.Error() != "a password must be at least 12 characters" {
		t.Errorf("err = %v, want the length rule", err)
	}
}
