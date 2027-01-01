package models

import (
	"fmt"
	"slices"
	"strings"
)

// Preferences are the display settings that travel with an account rather
// than staying in one browser: they follow it across devices, and are part
// of its backup. Embedded in User, so that they read as fields of the
// account in every response.
//
// Each one is a column of its own, whose CHECK keeps bad values out of the
// database, and is described once below, in preferences: what it takes and
// what it starts as. Adding one is a migration, a field here and its entry
// there.
type Preferences struct {
	Theme      string `gorm:"column:theme" json:"theme" doc:"Which theme the application renders in."`
	DateFormat string `gorm:"column:date_format" json:"date_format" doc:"How a date is written out: 'long' (Dec 31, 2023), 'ymd' (2023/12/31), 'dmy' (31/12/2023) or 'mdy' (12/31/2023)."`
	// GamesView is which layout the Games page opens in when its URL carries
	// no `view` of its own.
	GamesView string `gorm:"column:games_view" json:"games_view" doc:"Which layout the Games page opens in when its URL carries no view of its own."`
	// GamesViewPhone is the same on a screen as narrow as a phone's, which
	// has no room for the table.
	GamesViewPhone string `gorm:"column:games_view_phone" json:"games_view_phone" doc:"Which layout the Games page opens in on a phone, which has no room for the table."`
	// GamesSort and GamesSortDir are the order the Games page opens in when
	// its URL carries no `sort` of its own: a field, and which way.
	GamesSort    string `gorm:"column:games_sort" json:"games_sort" doc:"Which field the Games page is sorted by when its URL carries no sort of its own."`
	GamesSortDir string `gorm:"column:games_sort_dir" json:"games_sort_dir" doc:"Which way the Games page is sorted when its URL carries no sort of its own: ascending or descending."`
	// CalendarView is which dates the dashboard calendar opens on.
	CalendarView string `gorm:"column:calendar_view" json:"calendar_view" doc:"Which dates the dashboard calendar opens on: release dates or logged dates."`
	// SearchHidden is the kinds of record the global search leaves out: the
	// ones left out rather than the ones shown, so that a kind it learns
	// later is searched for everyone. Never all of them, so that the search
	// box always searches something.
	SearchHidden []string `gorm:"column:search_hidden;serializer:json" json:"search_hidden" doc:"Which kinds of record the global search leaves out. At least one kind stays in."`
	// KeyboardShortcuts is whether the single-key shortcuts work: N, F, /
	// and the rest, pressed outside a text field.
	KeyboardShortcuts string `gorm:"column:keyboard_shortcuts" json:"keyboard_shortcuts" doc:"Whether the single-key keyboard shortcuts work: on or off."`
	// VimKeys is whether keys borrowed from Vim, such as H, J, K and L, work
	// next to the arrow keys. They are single-key shortcuts too, so they do
	// nothing while those are off.
	VimKeys string `gorm:"column:vim_keys" json:"vim_keys" doc:"Whether keys borrowed from Vim (H, J, K, L) work as the arrow keys do: on or off. They need keyboard_shortcuts on."`
}

// Preference describes one field of Preferences: one that holds a single
// value, or a list of them.
type Preference struct {
	// Key is its JSON name, the same as its column's.
	Key string
	// Values are the ones it takes. A list holds any of them, each at most
	// once.
	Values []string
	// Default is what an account starts with, and what a backup made before
	// the preference existed restores it to. A list starts empty.
	Default string
	// List is whether it holds a list.
	List bool
	// MaxItems is how many values a list holds at most.
	MaxItems int

	field func(*Preferences) *string
	list  func(*Preferences) *[]string
}

// preferences is every field of Preferences, in the order they are listed.
var preferences = []Preference{
	{
		Key:     "theme",
		Values:  []string{"light", "dark", "system"},
		Default: "system",
		field:   func(p *Preferences) *string { return &p.Theme },
	},
	{
		Key:     "date_format",
		Values:  []string{"long", "ymd", "dmy", "mdy"},
		Default: "long",
		field:   func(p *Preferences) *string { return &p.DateFormat },
	},
	{
		Key:     "games_view",
		Values:  []string{"table", "grid", "sections"},
		Default: "table",
		field:   func(p *Preferences) *string { return &p.GamesView },
	},
	{
		Key:     "games_view_phone",
		Values:  []string{"grid", "sections"},
		Default: "grid",
		field:   func(p *Preferences) *string { return &p.GamesViewPhone },
	},
	{
		Key: "games_sort",
		Values: []string{
			"title", "status", "score", "platform", "genres", "developers", "publishers", "release_date", "logged_date",
		},
		Default: "title",
		field:   func(p *Preferences) *string { return &p.GamesSort },
	},
	{
		Key:     "games_sort_dir",
		Values:  []string{"asc", "desc"},
		Default: "asc",
		field:   func(p *Preferences) *string { return &p.GamesSortDir },
	},
	{
		Key:     "calendar_view",
		Values:  []string{"release", "logged"},
		Default: "release",
		field:   func(p *Preferences) *string { return &p.CalendarView },
	},
	{
		Key:    "search_hidden",
		Values: []string{"games", "developers", "publishers", "platforms", "genres"},
		List:   true,
		// One kind stays searched.
		MaxItems: 4,
		list:     func(p *Preferences) *[]string { return &p.SearchHidden },
	},
	{
		Key:     "keyboard_shortcuts",
		Values:  []string{"on", "off"},
		Default: "on",
		field:   func(p *Preferences) *string { return &p.KeyboardShortcuts },
	},
	{
		Key:     "vim_keys",
		Values:  []string{"on", "off"},
		Default: "off",
		field:   func(p *Preferences) *string { return &p.VimKeys },
	},
}

// PreferenceDefinitions describes every preference, for the API to document
// and validate them without the models package depending on it.
func PreferenceDefinitions() []Preference {
	return slices.Clone(preferences)
}

// Normalise fills in a default for every preference left empty, or holding
// a value this build does not know: what a brand-new account starts with,
// and what restoring a backup made before a preference existed, or after
// one lost a value, needs.
//
// A list keeps the values it knows, once each, unless that leaves more than
// it may hold: then it starts over empty.
func (p Preferences) Normalise() Preferences {
	for _, preference := range preferences {
		if preference.List {
			list := preference.list(&p)
			kept := []string{}
			for _, value := range *list {
				if slices.Contains(preference.Values, value) && !slices.Contains(kept, value) {
					kept = append(kept, value)
				}
			}
			if len(kept) > preference.MaxItems {
				kept = []string{}
			}
			*list = kept
			continue
		}
		value := preference.field(&p)
		if !slices.Contains(preference.Values, *value) {
			*value = preference.Default
		}
	}
	return p
}

// Validate reports the first preference set to a value it does not take,
// or a list holding one twice or more than it may. One left empty (a nil
// list) is not set at all: an update changes only the ones it carries.
func (p Preferences) Validate() error {
	for _, preference := range preferences {
		name := strings.ReplaceAll(preference.Key, "_", " ")
		if preference.List {
			list := *preference.list(&p)
			for i, value := range list {
				if !slices.Contains(preference.Values, value) {
					return fmt.Errorf("the %s cannot hold %q", name, value)
				}
				if slices.Contains(list[:i], value) {
					return fmt.Errorf("the %s holds %q twice", name, value)
				}
			}
			if len(list) > preference.MaxItems {
				return fmt.Errorf("the %s holds at most %d values", name, preference.MaxItems)
			}
			continue
		}
		value := *preference.field(&p)
		if value != "" && !slices.Contains(preference.Values, value) {
			return fmt.Errorf("the %s cannot be %q", name, value)
		}
	}
	return nil
}
