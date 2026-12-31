// Package models holds the application's entities.
//
// The database schema is owned by the migrations in backend/migrations, not by
// these structs: GORM's AutoMigrate is deliberately disabled. The tags below
// therefore only carry what GORM needs at runtime (primary keys, column names
// and relations) and never duplicate the DDL, so there is a single source of
// truth for the schema.
package models

import "time"

// The longest texts a game and a record can have, in characters. The API
// repeats them in its struct tags, which cannot hold a constant (a test checks
// that they agree).
const (
	MaxTitle = 255
	// MaxNotes fits its column, a TEXT of 64 KiB, whatever the characters are.
	MaxNotes = 10000
	// MaxName is for the name of a genre, developer, publisher or platform.
	MaxName = 100
)

// Game is the main entity.
type Game struct {
	ID uint64 `gorm:"column:id;primaryKey" json:"id"`
	// UserID is the owner. It is not part of the JSON because a caller only
	// ever sees their own games: the repository scopes every query to the
	// session's user, so the field would say the same thing on every record.
	// It is a pointer because the column is nullable for games that predate
	// authentication; see migration 00002.
	UserID *uint64 `gorm:"column:user_id" json:"-"`

	Title string `gorm:"column:title" json:"title"`
	// Slug is derived from Title and kept in sync with it: see internal/slug
	// and GameRepository.assignSlug. It is never set directly by a caller.
	Slug   string   `gorm:"column:slug" json:"slug"`
	Status Status   `gorm:"column:status" json:"status"`
	Score  *float64 `gorm:"column:score" json:"score"`

	// Position breaks a tie within a status column on the dashboard's board:
	// the primary order there is logged_date descending (client-side, see the
	// frontend's lib/gameSort.ts), so this only ever matters among games
	// sharing a date or with none. See migration 00004.
	Position float64 `gorm:"column:position" json:"position"`

	Notes *string `gorm:"column:notes" json:"notes"`

	CoverImageURL *string `gorm:"column:cover_image_url" json:"cover_image_url"`
	// CoverFocalX and CoverFocalY are where a portrait crop of the cover
	// should be centred, as a fraction of the image's size. Null means
	// centre, today's default. See migration 00008.
	CoverFocalX *float64 `gorm:"column:cover_focal_x" json:"cover_focal_x"`
	CoverFocalY *float64 `gorm:"column:cover_focal_y" json:"cover_focal_y"`
	// CoverZoom is how far to zoom in on the portrait crop, anchored at
	// CoverFocalX/Y. Null (or 1) means no zoom, today's default. See
	// migration 00009.
	CoverZoom *float64 `gorm:"column:cover_zoom" json:"cover_zoom"`

	ReleaseDate *time.Time `gorm:"column:release_date" json:"release_date"`
	// ReleaseDateTBD marks a game whose release has not been dated yet, as
	// opposed to one whose date was just not entered. Only ever true with no
	// ReleaseDate. See migration 00028.
	ReleaseDateTBD bool `gorm:"column:release_date_tbd" json:"release_date_tbd"`
	// LoggedDate is the equivalent of the "Date" Notion field: when the game
	// was started, logged or finished.
	LoggedDate *time.Time `gorm:"column:logged_date" json:"logged_date"`

	PlatformID *uint64   `gorm:"column:platform_id" json:"platform_id"`
	Platform   *Platform `gorm:"foreignKey:PlatformID" json:"platform,omitempty"`

	// IGDBID is the IGDB game this game was identified as, or nil. See
	// migration 00017.
	IGDBID *uint64 `gorm:"column:igdb_id" json:"igdb_id"`
	// IGDBName is the name IGDB gives that game, when the server has seen
	// it (see migration 00025), or nil. Filled in by GameRepository's reads
	// only, never written through here.
	IGDBName *string `gorm:"-" json:"igdb_name"`

	// In the order they were picked in (see migrations 00037 and 00038). The
	// first genre is the game's main one.
	Genres     []Genre     `gorm:"many2many:game_genres" json:"genres,omitempty"`
	Developers []Developer `gorm:"many2many:game_developers" json:"developers,omitempty"`
	Publishers []Publisher `gorm:"many2many:game_publishers" json:"publishers,omitempty"`

	CreatedAt time.Time `gorm:"column:created_at" json:"created_at"`
	UpdatedAt time.Time `gorm:"column:updated_at" json:"updated_at"`
}

// Record is what a genre, developer, publisher and platform have in
// common: one account's own named record, reached by its slug.
type Record struct {
	ID uint64 `gorm:"column:id;primaryKey" json:"id"`
	// UserID is the owner: like a game, a record is one account's own, not
	// shared with anybody else. Not part of the JSON for the same reason as
	// Game.UserID: a caller only ever sees their own. See migration 00013.
	UserID uint64 `gorm:"column:user_id" json:"-"`
	Name   string `gorm:"column:name" json:"name"`
	// Slug is derived from Name and kept in sync with it: see internal/slug
	// and LookupRepository.assignSlug. It is never set directly by a caller,
	// and it is the only one of the two other code should ever put in a URL:
	// the id is purely internal. See migration 00011.
	Slug string `gorm:"column:slug" json:"slug"`
}

// Base is the record itself: how code written for any of the four reaches
// the fields they share.
func (r *Record) Base() *Record { return r }

// Genre is a game genre.
type Genre struct {
	Record
	Icon *string `gorm:"column:icon" json:"icon"`
	// Color is a hex code ("#3b82f6") for the icon, when it is one of the
	// app's icon sets rather than an emoji. See migration 00023.
	Color *string `gorm:"column:color" json:"color"`
}

// Developer is a game developer.
type Developer struct {
	Record
	// Country is where the developer is from, as an ISO 3166-1 two-letter
	// code ("ES"), in place of the icon a genre has.
	// See migration 00019.
	Country *string `gorm:"column:country" json:"country"`
	// IGDBCompanyIDs are the IGDB companies the developer stands for. They
	// live in a table of their own (see migration 00016) and are filled in
	// by LookupRepository's List and Get only, never written through here.
	IGDBCompanyIDs []uint64 `gorm:"-" json:"igdb_company_ids,omitempty"`
	// IGDBNames are the names IGDB gives those companies, for the ones the
	// server has seen (see migration 00021). Filled in alongside them.
	IGDBNames []IGDBName `gorm:"-" json:"igdb_names,omitempty"`
}

// IGDBName is the name IGDB gives one of the companies or platforms a
// record is linked to.
type IGDBName struct {
	ID   uint64 `json:"id" doc:"IGDB's id for the company or platform." example:"37"`
	Name string `json:"name" doc:"Its name on IGDB, as last seen." example:"Capcom"`
}

// Publisher is a game publisher.
type Publisher struct {
	Record
	// Country: see Developer.Country.
	Country *string `gorm:"column:country" json:"country"`
	// IGDBCompanyIDs: see Developer.IGDBCompanyIDs.
	IGDBCompanyIDs []uint64 `gorm:"-" json:"igdb_company_ids,omitempty"`
	// IGDBNames: see Developer.IGDBNames.
	IGDBNames []IGDBName `gorm:"-" json:"igdb_names,omitempty"`
}

// Platform is a system a game was played.
type Platform struct {
	Record
	// Color is a hex code ("#3b82f6") shown wherever a game's platform is.
	// Platform only: see migration 00003.
	Color *string `gorm:"column:color" json:"color"`
	// IGDBPlatformIDs are the IGDB platforms the platform stands for, filled
	// in the same way as Developer.IGDBCompanyIDs. See migration 00018.
	IGDBPlatformIDs []uint64 `gorm:"-" json:"igdb_platform_ids,omitempty"`
	// IGDBNames: see Developer.IGDBNames.
	IGDBNames []IGDBName `gorm:"-" json:"igdb_names,omitempty"`
}

// SetIGDBLinks fills in the IGDB companies the developer stands for, and
// the names IGDB gives them.
func (d *Developer) SetIGDBLinks(ids []uint64, names []IGDBName) {
	d.IGDBCompanyIDs, d.IGDBNames = ids, names
}

// SetIGDBLinks: see Developer.SetIGDBLinks.
func (p *Publisher) SetIGDBLinks(ids []uint64, names []IGDBName) {
	p.IGDBCompanyIDs, p.IGDBNames = ids, names
}

// SetIGDBLinks fills in the IGDB platforms the platform stands for, and the
// names IGDB gives them.
func (p *Platform) SetIGDBLinks(ids []uint64, names []IGDBName) {
	p.IGDBPlatformIDs, p.IGDBNames = ids, names
}
