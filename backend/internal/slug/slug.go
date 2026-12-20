// Package slug turns a game's title into the URL-friendly form its detail
// page is reached by.
package slug

import (
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"
)

// nonSlugRun matches any run of characters that do not belong in a slug, so
// it can be collapsed to a single hyphen in one pass.
var nonSlugRun = regexp.MustCompile(`[^a-z0-9]+`)

// Make turns a title into a slug: lowercase, ASCII, hyphen-separated, with
// diacritics folded rather than dropped ("Pokémon" -> "pokemon").
//
// It is not guaranteed unique on its own: two titles can fold to the same
// slug, and the same title can appear twice in a library. The repository is
// what makes the stored value unique, by appending "-2", "-3", ... the way a
// filesystem avoids overwriting a file of the same name.
func Make(title string) string {
	if s := Fold(title); s != "" {
		return s
	}
	return "game"
}

// Fold is Make without the fallback: empty when nothing of s survives
// ("---", or a name written only in a script other than Latin).
func Fold(s string) string {
	return strings.Trim(nonSlugRun.ReplaceAllString(strings.ToLower(StripAccents(s)), "-"), "-")
}

// StripAccents takes the accents off the letters of s ("é" to "e") rather
// than dropping them: s decomposed to NFD, its combining marks removed. A
// letter that is not a plain one with a mark (æ, ø, ß) stays as it is.
func StripAccents(s string) string {
	// Built for each call: a chain keeps state, and s may be stripped on
	// several requests at once.
	stripped, _, err := transform.String(transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC), s)
	if err != nil {
		return s
	}
	return stripped
}

// Reserved reports whether a slug, unique or not, must not be stored as it
// is, because something else already answers at that address:
//
//   - all digits: a game is reached by its id or its slug alike (see
//     GameRepository.Resolve), and a number is read as the id, so a game
//     titled "1942" would open the game with id 1942.
//   - "new": the frontend's ?modal=new is the form for a new game, not the
//     game titled "New".
//
// The repository gives a reserved slug a suffix, the same as a taken one.
func Reserved(s string) bool {
	if s == "new" {
		return true
	}
	return s != "" && strings.Trim(s, "0123456789") == ""
}
