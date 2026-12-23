package auth

import (
	_ "embed"
	"errors"
	"fmt"
	"strings"
	"sync"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
)

const (
	// MinPasswordLength is the shortest a deployment can allow (see
	// Options.MinPasswordLength). Length is the one rule there is. No
	// character classes, no expiry: length is the only requirement that
	// reliably buys anything, and the rest just pushes people towards worse
	// passwords they write down.
	MinPasswordLength = 8
	// MaxPasswordLength is bcrypt's own limit, in bytes, not characters. It
	// ignores everything past 72 bytes, so a longer password is rejected
	// rather than silently truncated into a shorter one the user does not
	// know they have.
	MaxPasswordLength = 72
)

// ErrWeakPassword is what a password that breaks the rules is. The error
// returned wraps it and says which rule, in words fit to show.
var ErrWeakPassword = errors.New("weak password")

// weakPassword is a broken rule: errors.Is matches it to ErrWeakPassword,
// and its message is the rule alone.
type weakPassword struct{ message string }

func (e weakPassword) Error() string        { return e.message }
func (e weakPassword) Is(target error) bool { return target == ErrWeakPassword }

// HashPassword returns the bcrypt hash to store for a password at least
// minLength characters long (MinPasswordLength if smaller), and at most
// MaxPasswordLength bytes.
func HashPassword(password string, minLength int) (string, error) {
	if err := ValidatePassword(password, minLength); err != nil {
		return "", err
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", fmt.Errorf("hashing a password: %w", err)
	}
	return string(hash), nil
}

// ValidatePassword returns why a password is refused, or nil when it may be
// used: the checks of HashPassword, without the hashing.
func ValidatePassword(password string, minLength int) error {
	minLength = max(minLength, MinPasswordLength)
	if utf8.RuneCountInString(password) < minLength {
		return weakPassword{fmt.Sprintf("a password must be at least %d characters", minLength)}
	}
	if len(password) > MaxPasswordLength {
		return weakPassword{fmt.Sprintf(
			"a password must be at most %d bytes: an accented letter takes two", MaxPasswordLength)}
	}
	if isCommon(password) {
		return weakPassword{"this password is too common"}
	}
	return nil
}

// commonPasswordList is the passwords people use most, from the
// Pwdb_top-10000 list of SecLists (https://github.com/danielmiessler/SecLists,
// MIT license, see common-passwords.LICENSE): only those of 8 characters or
// more, since shorter ones are refused by length anyway, in lowercase and
// without repeats, one per line.
//
//go:embed common-passwords.txt
var commonPasswordList string

// commonPasswords is commonPasswordList as a set, built on first use.
var commonPasswords = sync.OnceValue(func() map[string]struct{} {
	set := make(map[string]struct{})
	for _, password := range strings.Split(commonPasswordList, "\n") {
		if password != "" {
			set[password] = struct{}{}
		}
	}
	return set
})

// isCommon reports whether a password is one of the most used ones, whatever
// its case: the first ones anybody tries, long as some of them are.
func isCommon(password string) bool {
	_, common := commonPasswords()[strings.ToLower(password)]
	return common
}

// comparePassword reports whether a password matches a stored hash.
//
// A hash bcrypt cannot parse comes back as a mismatch rather than as an error,
// which is the safe reading: a row with a corrupted hash must not turn into a
// way in, and there is nothing a caller could usefully do about it anyway.
func comparePassword(hash, password string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
}

// decoyHash is a valid bcrypt hash of a password nobody has.
//
// It exists so that logging in with an unknown username costs the same bcrypt
// comparison as logging in with a wrong password, and the two cannot be told
// apart by how long the answer takes. It is computed once, lazily, because
// generating it costs the same as a real hash.
var decoyHash = sync.OnceValue(func() string {
	hash, err := bcrypt.GenerateFromPassword([]byte("a password nobody has"), bcrypt.DefaultCost)
	if err != nil {
		// Unreachable for a fixed, valid input.
		return ""
	}
	return string(hash)
})
