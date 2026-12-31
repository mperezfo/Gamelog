// Package service holds the logic that does not belong to a single
// repository: for now, the JSON import and export of the whole library.
//
// Two rules shape the interchange format described in this file:
//
//   - Relations are written by name, never by id. An id is an implementation
//     detail of one database, while a name is what the user typed and what
//     another copy of Gamelog, a spreadsheet or a file written by hand can
//     carry. It also makes the format mergeable: importing the same file twice
//     updates the same records instead of duplicating them.
//   - Writing is canonical, reading is permissive. An export always emits the
//     shape below; an import also accepts the shapes a file converted from
//     Notion, from a spreadsheet or from another tracker arrives in, and says
//     in its answer everything it had to interpret.
package service

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/danielgtaylor/huma/v2"
)

// FormatVersion is the version of the interchange format. Every export writes
// it; an import reads a document without it just as happily, since it is
// permissive enough not to need it. It exists so that a future incompatible
// change has something to key off.
const FormatVersion = 1

// Document is a whole library written in the interchange format: the body of
// an export, and the shape an import understands best.
//
// Every section is always present, empty when there is nothing in it, so that
// a file is predictable to read both for a program and for a person editing it
// by hand.
type Document struct {
	Version    int       `json:"version" doc:"Version of the interchange format." example:"1"`
	ExportedAt time.Time `json:"exported_at" doc:"When the export was produced."`

	Platforms  []LookupEntry `json:"platforms" doc:"Every platform in the library."`
	Genres     []LookupEntry `json:"genres" doc:"Every genre in the library."`
	Developers []LookupEntry `json:"developers" doc:"Every developer in the library."`
	Publishers []LookupEntry `json:"publishers" doc:"Every publisher in the library."`
	Games      []GameEntry   `json:"games" doc:"Every game in the library, with its relations written by name."`
}

// LookupEntry is a genre, developer, publisher or platform: the four entities
// that are little more than a name, with an icon and a colour for a genre, a
// colour for a platform and a country for a developer or a publisher.
type LookupEntry struct {
	Name  string  `json:"name" doc:"Name of the record. Unique, compared ignoring case and accents." example:"Metroidvania"`
	Icon  *string `json:"icon" doc:"Shown next to the name: an emoji, or \"tabler:<name>\", \"lucide:<name>\" or \"uix:<name>\" for one of the Tabler, Lucide or UIX icons the app draws (\"tabler:swords\"). Only a genre has one; always null for the other three." example:"🗺️"`
	Color *string `json:"color,omitempty" doc:"Hex colour (\"#3b82f6\"): a platform's, or that of a genre's icon when it is one of the app's own icons rather than an emoji. Only a platform or a genre has one." example:"#3b82f6"`
	// Country is migration 00019's.
	Country *string `json:"country,omitempty" doc:"Where the record is from, as an ISO 3166-1 two-letter code. Only a developer or a publisher has one." example:"ES"`
	// IGDBCompanyIDs carries the links of migration 00016, so that a backup
	// restores them too.
	IGDBCompanyIDs []uint64 `json:"igdb_company_ids,omitempty" doc:"IGDB companies the record stands for. Only a developer or a publisher has any." example:"[9346]"`
	// IGDBPlatformIDs does the same for the links of migration 00018.
	IGDBPlatformIDs []uint64 `json:"igdb_platform_ids,omitempty" doc:"IGDB platforms the record stands for. Only a platform has any." example:"[167]"`
}

// GameEntry is one game, with its platform and its genres, developers and
// publishers named rather than numbered.
type GameEntry struct {
	Title          string   `json:"title" doc:"Title of the game." example:"Hollow Knight"`
	Status         string   `json:"status" doc:"Lifecycle stage: wishlist, pending, playing or played." example:"played"`
	Position       float64  `json:"position" doc:"Manual order within its status column on the dashboard board, among the games logged on the same date (or with none): lower comes first." example:"3"`
	Score          *float64 `json:"score" doc:"Personal score from 0 to 10, with one decimal. Null while the game is unplayed." example:"9.2"`
	Notes          *string  `json:"notes" doc:"Free-form notes."`
	CoverImageURL  *string  `json:"cover_image_url" doc:"URL of the cover image."`
	CoverFocalX    *float64 `json:"cover_focal_x" doc:"Horizontal focal point of the cover, from 0 to 1, used to crop it in portrait. Null centres it."`
	CoverFocalY    *float64 `json:"cover_focal_y" doc:"Vertical focal point of the cover, from 0 to 1, used to crop it in portrait. Null centres it."`
	CoverZoom      *float64 `json:"cover_zoom" doc:"Zoom applied to the cover in portrait, from 1 to 3. Null is no zoom."`
	ReleaseDate    *Date    `json:"release_date" doc:"Release date of the game."`
	ReleaseDateTBD bool     `json:"release_date_tbd,omitempty" doc:"The game's release has not been dated yet. Left out when false."`
	LoggedDate     *Date    `json:"logged_date" doc:"Usually the day the game was finished."`
	IGDBID         *uint64  `json:"igdb_id" doc:"IGDB game the game was identified as. Null when it was not." example:"26192"`

	Platform   *string  `json:"platform" doc:"Name of the platform the game was played on." example:"Nintendo Switch"`
	Genres     []string `json:"genres" doc:"Names of the genres of the game, the main one first."`
	Developers []string `json:"developers" doc:"Names of the developers of the game, in order."`
	Publishers []string `json:"publishers" doc:"Names of the publishers of the game, in order."`
}

// Date is a calendar date with no time and no zone, which is what the
// release_date and logged_date columns hold.
//
// It is written as YYYY-MM-DD rather than as an RFC 3339 instant on purpose: a
// release date has no hour, and an instant would drag a time zone into a file
// that is meant to be read and edited by a person.
type Date struct {
	// Time is the date at midnight UTC.
	Time time.Time
	// Blank reports that the document carried the field with an empty value.
	// On an import that clears the date, where an absent field leaves it
	// alone.
	Blank bool
}

// NewDate builds a Date from an instant, keeping only its calendar date.
func NewDate(t time.Time) Date {
	year, month, day := t.Date()
	return Date{Time: time.Date(year, month, day, 0, 0, 0, 0, time.UTC)}
}

// dateLayouts are the formats an import accepts, tried in this order.
//
// The slash-separated ones are read day first, as they are written in Spain
// and in most of Europe: 02/03/2024 is the second of March. A file written the
// other way round has to use the unambiguous YYYY-MM-DD.
var dateLayouts = []string{
	time.DateOnly, // 2006-01-02
	time.RFC3339,  // 2006-01-02T15:04:05Z07:00
	"2006-01-02T15:04:05",
	"2006-01-02 15:04:05",
	"02/01/2006",
	"2/1/2006",
	"02-01-2006",
	"January 2, 2006",
	"2 January 2006",
	"Jan 2, 2006",
}

// MarshalJSON writes the date as YYYY-MM-DD, or as null when there is none.
func (d Date) MarshalJSON() ([]byte, error) {
	if d.Blank || d.Time.IsZero() {
		return []byte("null"), nil
	}
	return json.Marshal(d.Time.Format(time.DateOnly))
}

// UnmarshalJSON reads any of the formats in dateLayouts, and treats an empty
// string as a date the document is deliberately clearing.
func (d *Date) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}

	switch value := raw.(type) {
	case nil:
		*d = Date{Blank: true}
		return nil
	case string:
		text := strings.TrimSpace(value)
		if text == "" {
			*d = Date{Blank: true}
			return nil
		}
		for _, layout := range dateLayouts {
			parsed, err := time.Parse(layout, text)
			if err != nil {
				continue
			}
			*d = NewDate(parsed)
			return nil
		}
		return fmt.Errorf("%q is not a date this import understands; write it as YYYY-MM-DD", text)
	default:
		return fmt.Errorf("a date has to be written as a string, not as %T", raw)
	}
}

// Schema documents the type for both directions at once.
//
// It deliberately does not use the "date" format of OpenAPI: Huma validates
// that format strictly, which would reject the very spellings the import goes
// out of its way to accept.
func (Date) Schema(huma.Registry) *huma.Schema {
	return &huma.Schema{
		Type:     huma.TypeString,
		Nullable: true,
		Title:    "Date",
		Description: "A calendar date, in the format YYYY-MM-DD. An import also accepts DD/MM/YYYY, " +
			"DD-MM-YYYY, a date with the name of the month in English (\"2 January 2006\" or " +
			"\"January 2, 2006\") and a full RFC 3339 timestamp. An empty string clears the date.",
		Examples: []any{"2017-02-24"},
	}
}

// Number is a number read from either a JSON number or a string, which is how
// every value arrives in a file converted from a spreadsheet or from CSV.
type Number struct {
	// Value is the parsed number, meaningful only when Blank is false.
	Value float64
	// Blank reports that the document carried the field with an empty value,
	// which clears it rather than leaving it alone.
	Blank bool
}

// MarshalJSON writes the number, or null when the value is a blank.
func (n Number) MarshalJSON() ([]byte, error) {
	if n.Blank {
		return []byte("null"), nil
	}
	return json.Marshal(n.Value)
}

// UnmarshalJSON accepts a number, or a string holding one. A comma is read as
// a decimal separator, since that is how the number was typed in Spanish.
func (n *Number) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}

	switch value := raw.(type) {
	case nil:
		*n = Number{Blank: true}
		return nil
	case float64:
		*n = Number{Value: value}
		return nil
	case string:
		text := strings.TrimSpace(value)
		if text == "" {
			*n = Number{Blank: true}
			return nil
		}
		parsed, err := strconv.ParseFloat(strings.Replace(text, ",", ".", 1), 64)
		// ParseFloat also reads "NaN" and "Inf", which no column can hold.
		if err != nil || math.IsNaN(parsed) || math.IsInf(parsed, 0) {
			return fmt.Errorf("%q is not a number", text)
		}
		*n = Number{Value: parsed}
		return nil
	default:
		return fmt.Errorf("a number has to be written as a number or as a string, not as %T", raw)
	}
}

// Schema documents both accepted spellings.
func (Number) Schema(huma.Registry) *huma.Schema {
	schema := &huma.Schema{
		Title:    "Number",
		Nullable: true,
		Description: "A number, written either as a JSON number or as a string, where a " +
			"comma counts as the decimal separator (\"9,2\"). An empty string clears the value.",
		OneOf: []*huma.Schema{
			{Type: huma.TypeNumber},
			{Type: huma.TypeString},
		},
		Examples: []any{9.2},
	}
	schema.PrecomputeMessages()
	return schema
}

// Names is a list of related records, written by name.
//
// An export always writes an array of strings. An import also takes a single
// string, a comma-separated one, and objects carrying a name: the three
// shapes a multi-value column turns into when it leaves another tool.
type Names []string

// UnmarshalJSON reads every accepted spelling of a list of names.
func (n *Names) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}

	switch value := raw.(type) {
	case nil:
		*n = nil
		return nil
	case string:
		*n = splitNames(value)
		return nil
	case []any:
		names := make(Names, 0, len(value))
		for _, item := range value {
			name, err := itemName(item)
			if err != nil {
				return err
			}
			if name = strings.TrimSpace(name); name != "" {
				names = append(names, name)
			}
		}
		*n = names
		return nil
	default:
		return fmt.Errorf("a list of names has to be written as an array or as a string, not as %T", raw)
	}
}

// Schema documents the canonical array and the shapes accepted on import.
func (Names) Schema(huma.Registry) *huma.Schema {
	name := &huma.Schema{Type: huma.TypeString}

	schema := &huma.Schema{
		Title:    "Names",
		Nullable: true,
		Description: "Names of the related records. Always written as an array of strings. " +
			"On an import a single string is accepted, a comma-separated one (\"Action, RPG\") " +
			"is split, and an object carrying a name is read as that name. An empty array " +
			"clears the relation, while leaving the field out keeps it.",
		OneOf: []*huma.Schema{
			name,
			{
				Type: huma.TypeArray,
				Items: &huma.Schema{
					OneOf: []*huma.Schema{
						name,
						{Type: huma.TypeObject, AdditionalProperties: true},
					},
				},
			},
		},
		Examples: []any{[]string{"Metroidvania"}},
	}
	schema.PrecomputeMessages()
	return schema
}

// splitNames turns "Action, RPG" into its two names. A name holding a comma
// has to be written as an array element of its own.
func splitNames(value string) Names {
	names := make(Names, 0, 1)
	for _, part := range strings.Split(value, ",") {
		if part = strings.TrimSpace(part); part != "" {
			names = append(names, part)
		}
	}
	return names
}

// itemName reads one element of a list of names, which other tools export
// either as a string or as an object with the name inside.
func itemName(item any) (string, error) {
	switch value := item.(type) {
	case string:
		return value, nil
	case map[string]any:
		for _, key := range []string{"name", "title", "nombre"} {
			if name, ok := value[key].(string); ok {
				return name, nil
			}
		}
		return "", fmt.Errorf("an object in a list of names has no name field")
	default:
		return "", fmt.Errorf("a name has to be a string, not a %T", item)
	}
}

// IDList is a list of numeric ids on an import, such as the IGDB companies a
// developer or publisher stands for.
//
// It reads every shape another tool could leave the column in (an array, a
// single number, "37", "37, 1234") and never rejects the document over it:
// whatever is not an id is left out and counted in Dropped, so the import can
// say so and carry on with everything else.
type IDList struct {
	Values []uint64
	// Dropped counts the entries that were not ids.
	Dropped int
}

// UnmarshalJSON reads every accepted shape of a list of ids.
func (l *IDList) UnmarshalJSON(data []byte) error {
	var raw any
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}

	*l = IDList{}
	switch value := raw.(type) {
	case nil:
	case []any:
		for _, item := range value {
			switch item := item.(type) {
			case nil:
				// An empty cell, not a wrong one.
			case string:
				l.addText(item)
			default:
				l.add(item)
			}
		}
	case string:
		l.addText(value)
	default:
		l.add(value)
	}
	return nil
}

// addText reads ids separated by commas, semicolons or spaces.
func (l *IDList) addText(text string) {
	for _, part := range strings.FieldsFunc(text, func(r rune) bool {
		return r == ',' || r == ';' || unicode.IsSpace(r)
	}) {
		l.add(part)
	}
}

// add reads one id out of a number or a string, counting it as dropped when
// it is not a whole, non-negative number.
func (l *IDList) add(value any) {
	var number float64
	switch value := value.(type) {
	case float64:
		number = value
	case string:
		if id, err := strconv.ParseUint(value, 10, 64); err == nil {
			l.Values = append(l.Values, id)
			return
		}
		parsed, err := strconv.ParseFloat(value, 64)
		if err != nil {
			l.Dropped++
			return
		}
		number = parsed
	default:
		l.Dropped++
		return
	}
	if number < 0 || number != math.Trunc(number) || number > math.MaxUint32 {
		l.Dropped++
		return
	}
	l.Values = append(l.Values, uint64(number))
}

// Schema accepts anything, on purpose: what is not an id is reported by the
// import rather than refused by the request's validation, which would turn
// one odd column into a failed import of the whole file.
func (IDList) Schema(huma.Registry) *huma.Schema {
	schema := &huma.Schema{
		Title:    "IDList",
		Nullable: true,
		Description: "Numeric ids, written as an array of integers. On an import a single number, " +
			"a numeric string and a list in one string (\"37, 1234\") are read too. Anything that " +
			"is not an id is left out with a warning, and never fails the import.",
		Examples: []any{[]uint64{9346}},
	}
	schema.PrecomputeMessages()
	return schema
}
