// Package namematch guesses which of a library's developers or publishers a
// company name from IGDB stands for.
//
// A match can be wrong. The least certain ones come from a shared prefix:
// "Square Enix" suggests "Square". The game form shows each match as a
// suggestion, so the user can pick another record or create a new one. The MCP
// server uses matches without asking, except those found by a prefix.
package namematch

import (
	"cmp"
	"slices"
	"strings"
	"unicode"

	"github.com/mperezfo/gamelog/internal/slug"
)

// Reason is how a match was found, from the most to the least certain.
type Reason string

const (
	// ReasonName is the same name, ignoring case and accents: what the
	// database itself would consider the same record.
	ReasonName Reason = "name"
	// ReasonNormalized is the same name once company suffixes and generic
	// words are set aside ("Capcom Co., Ltd." and "Capcom"), or once spaces
	// are ("From Software" and "FromSoftware").
	ReasonNormalized Reason = "normalized"
	// ReasonPrefix is one name starting with the other, word for word
	// ("Nintendo EPD" and "Nintendo").
	ReasonPrefix Reason = "prefix"
)

// Candidate is a record a name can match.
type Candidate struct {
	ID   uint64
	Name string
}

// Best returns the candidate name most likely stands for, and how it was
// found. ok is false when nothing is close enough to suggest.
//
// Among candidates matching the same way, the shortest name wins, then the
// first in alphabetical order, so the same library always gives the same
// answer.
func Best(name string, candidates []Candidate) (match Candidate, reason Reason, ok bool) {
	target := analyse(name)
	if target.folded == "" {
		return Candidate{}, "", false
	}

	for _, level := range []Reason{ReasonName, ReasonNormalized, ReasonPrefix} {
		var found []Candidate
		for _, candidate := range candidates {
			if matches(level, target, analyse(candidate.Name)) {
				found = append(found, candidate)
			}
		}
		if len(found) > 0 {
			slices.SortFunc(found, func(a, b Candidate) int {
				return cmp.Or(cmp.Compare(len(a.Name), len(b.Name)), strings.Compare(a.Name, b.Name))
			})
			return found[0], level, true
		}
	}
	return Candidate{}, "", false
}

// Normalize returns the form two names are compared in at the normalized
// level: folded, without punctuation, company suffixes or generic words.
func Normalize(name string) string {
	return strings.Join(analyse(name).core, " ")
}

// analysed is a name broken down into the forms Best compares.
type analysed struct {
	// folded is the whole name in lower case without accents.
	folded string
	// words are its words, without punctuation.
	words []string
	// core is words without company suffixes and generic words. A name with
	// nothing else in it keeps its generic words, and one with not even those
	// keeps every word.
	core []string
}

func analyse(name string) analysed {
	folded := strings.Join(strings.Fields(fold(name)), " ")

	// Dots go without leaving a gap, so "K.K." and "Co." read as the words
	// "kk" and "co"; any other punctuation separates words.
	words := strings.FieldsFunc(strings.ReplaceAll(folded, ".", ""), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r)
	})

	core := without(words, legalForms, genericWords)
	if len(core) == 0 {
		core = without(words, legalForms)
	}
	if len(core) == 0 {
		core = words
	}

	return analysed{folded: folded, words: words, core: core}
}

func matches(level Reason, a, b analysed) bool {
	switch level {
	case ReasonName:
		return a.folded == b.folded
	case ReasonNormalized:
		return len(a.core) > 0 && slices.Equal(a.core, b.core) ||
			len(a.words) > 0 && strings.Join(a.words, "") == strings.Join(b.words, "")
	case ReasonPrefix:
		if len(a.core) == 0 || len(b.core) == 0 {
			return false
		}
		shorter, longer := a.core, b.core
		if len(shorter) > len(longer) {
			shorter, longer = longer, shorter
		}
		return slices.Equal(shorter, longer[:len(shorter)])
	default:
		return false
	}
}

// without returns words minus any found in one of the sets.
func without(words []string, sets ...map[string]bool) []string {
	kept := make([]string, 0, len(words))
	for _, word := range words {
		if !slices.ContainsFunc(sets, func(set map[string]bool) bool { return set[word] }) {
			kept = append(kept, word)
		}
	}
	return kept
}

// legalForms and genericWords say nothing about which company a name is: the
// legal form, the words a games company tends to carry in its name, and the
// regions its branches are named after.
var legalForms = map[string]bool{
	"inc": true, "incorporated": true, "ltd": true, "limited": true, "llc": true, "llp": true,
	"co": true, "corp": true, "corporation": true, "company": true, "plc": true,
	"gmbh": true, "ag": true, "sa": true, "sas": true, "sl": true, "srl": true, "spa": true,
	"bv": true, "nv": true, "ab": true, "oy": true, "pty": true, "pte": true, "kk": true,
}

var genericWords = map[string]bool{
	"entertainment": true, "interactive": true, "studio": true, "studios": true,
	"games": true, "game": true, "software": true, "digital": true,
	"productions": true, "publishing": true, "media": true, "group": true,
	"holdings": true, "international": true, "the": true, "of": true, "and": true,

	// Regions.
	"america": true, "americas": true, "europe": true, "japan": true, "usa": true,
}

// Fold is s as the database compares names: in lower case and without
// accents (see fold).
func Fold(s string) string { return fold(s) }

// fold lower-cases s and strips its accents, including the macrons of
// romanised Japanese ("Kōei"). The database collation does the same for
// names it compares, so a name this treats as equal is one the database
// would have too.
func fold(s string) string {
	return unsplit.Replace(slug.StripAccents(strings.ToLower(s)))
}

// unsplit spells out the letters company names are likely to carry that are
// letters of their own rather than plain ones with an accent, which
// StripAccents leaves as they are.
var unsplit = strings.NewReplacer("æ", "ae", "đ", "d", "ł", "l", "ø", "o", "œ", "oe", "ß", "ss")
