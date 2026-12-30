package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/country"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// ImportMode decides what an import does with the library it finds.
type ImportMode string

const (
	// ImportModeMerge writes what the document carries over what is there and
	// leaves the rest alone. It is the mode that makes importing the same file
	// twice harmless.
	ImportModeMerge ImportMode = "merge"
	// ImportModeReplace empties the library before loading the document, so
	// that what comes out is exactly what went in. It is how a backup is
	// restored.
	ImportModeReplace ImportMode = "replace"
)

// Modes returns every accepted import mode, for validation and documentation.
func Modes() []ImportMode {
	return []ImportMode{ImportModeMerge, ImportModeReplace}
}

// ImportOptions are the choices the caller makes about one import.
type ImportOptions struct {
	// Mode defaults to ImportModeMerge.
	Mode ImportMode
	// DryRun runs the whole import and rolls it back, so that the report can
	// be read before anything is written.
	DryRun bool
	// ReplaceRecords has the replace mode empty the platforms, genres,
	// developers and publishers too, not only the games. A backup restore
	// does, since a backup carries every record with all of it. A document
	// made by hand or by another app may carry only games: replacing the
	// records with it would lose every icon, colour and country.
	ReplaceRecords bool
	// ImagesDir is where the images are stored. When set, a game in the
	// library keeps its cover if the document's is a stored image that is no
	// longer there: a document exported before the images were shrunk names
	// each one by its old name.
	ImagesDir string
	// Then, when set, runs inside the import's transaction once the document
	// is written, so that what it writes is kept or rolled back with the
	// library. A backup restore writes the account's profile with it.
	Then func(tx *gorm.DB) error
}

// Counts is one number per section of the document.
type Counts struct {
	Platforms  int `json:"platforms"`
	Genres     int `json:"genres"`
	Developers int `json:"developers"`
	Publishers int `json:"publishers"`
	Games      int `json:"games"`
}

// Note is something the import had to decide on its own, tied to the entry
// that caused it. It is what makes a permissive import honest: everything it
// interpreted or left out is named here rather than silently applied.
type Note struct {
	Section string `json:"section" doc:"Section of the document the entry came from." example:"games"`
	Index   int    `json:"index" doc:"Position of the entry inside its section, counting from zero. -1 when the note is about the import as a whole." example:"3"`
	Entry   string `json:"entry" doc:"Name or title of the entry, when it has one." example:"Hollow Knight"`
	Message string `json:"message" doc:"What happened."`
}

// ImportReport is the answer to an import: what was written, and everything
// the importer had to interpret or leave out along the way.
type ImportReport struct {
	Mode   string `json:"mode" doc:"Mode the import ran in." example:"merge"`
	DryRun bool   `json:"dry_run" doc:"Whether the import was rolled back instead of committed."`

	Created Counts `json:"created" doc:"Records created."`
	Updated Counts `json:"updated" doc:"Records written over."`
	Deleted Counts `json:"deleted" doc:"Records removed before loading the document. Only the replace mode deletes anything, and only games, except in a backup restore, which replaces the platforms, genres, developers and publishers too."`

	Skipped  []Note `json:"skipped" doc:"Entries that could not be imported. Everything else in the document still was."`
	Warnings []Note `json:"warnings" doc:"Entries that were imported after the importer had to interpret something."`
}

// noteLimit caps each list of notes, so that a bad file cannot answer with a
// line per row. What is left over is counted in a final note.
const noteLimit = 200

// textLimit is the longest value a column takes (see the migrations): in
// characters, or in bytes for a TEXT column. A longer one is left out, with a
// note, where the database would otherwise refuse the row and with it the
// whole import.
type textLimit struct {
	max   int
	bytes bool
}

var (
	titleLimit = textLimit{max: 255}
	// notesLimit is the API's (see handlers.gameBody), shorter than the
	// column: an import does not store notes the app could not save.
	notesLimit = textLimit{max: 10000}
	urlLimit   = textLimit{max: 2048}
	// nameLimit is the API's own limit for the four simple entities (see
	// handlers.lookupBody), the shortest of their columns.
	nameLimit = textLimit{max: 100}
	iconLimit = textLimit{max: 100}
)

// fits reports whether text is within the limit.
func (l textLimit) fits(text string) bool {
	if l.bytes {
		return len(text) <= l.max
	}
	return utf8.RuneCountInString(text) <= l.max
}

func (l textLimit) String() string {
	if l.bytes {
		return fmt.Sprintf("%d bytes", l.max)
	}
	return fmt.Sprintf("%d characters", l.max)
}

// hexColor is a platform's or a genre's colour as the API takes it.
var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// errDryRun rolls the transaction back after a dry run. It never leaves
// Import.
var errDryRun = errors.New("dry run")

// Importer writes a document into one user's library.
type Importer struct {
	db *gorm.DB
	// userID is the library being written into: games land in it, and so do
	// the platforms, genres, developers and publishers a game names, created
	// in this same account as they come up.
	userID uint64
}

// NewImporter builds the importer for one user's library.
func NewImporter(db *gorm.DB, userID uint64) *Importer {
	return &Importer{db: db, userID: userID}
}

// Import writes the document and reports what it did.
//
// The whole import is one transaction: a document either lands completely or
// not at all, so a file that fails halfway cannot leave the library holding
// half of it. Entries the importer cannot make sense of are not failures:
// they are skipped and named in the report, which is what lets a file of a
// thousand games load despite three broken rows.
func (i *Importer) Import(ctx context.Context, document ImportDocument, options ImportOptions) (*ImportReport, error) {
	if options.Mode == "" {
		options.Mode = ImportModeMerge
	}

	report := &ImportReport{
		Mode:     string(options.Mode),
		DryRun:   options.DryRun,
		Skipped:  []Note{},
		Warnings: []Note{},
	}

	err := i.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := newImportRun(tx, i.userID, options.ImagesDir, report).apply(ctx, document, options); err != nil {
			return err
		}
		if options.Then != nil {
			if err := options.Then(tx); err != nil {
				return err
			}
		}
		if options.DryRun {
			return errDryRun
		}
		return nil
	}, repository.GameWrites)
	if err != nil && !errors.Is(err, errDryRun) {
		return nil, err
	}

	return report, nil
}

// importRun is one import in progress: the repositories bound to its
// transaction, and the report being filled in.
type importRun struct {
	games     *repository.GameRepository
	imagesDir string
	report    *ImportReport

	platforms  lookupPort
	genres     lookupPort
	developers lookupPort
	publishers lookupPort

	// skipped and warned count every note, including the ones past noteLimit.
	skipped int
	warned  int
}

// newImportRun binds an import to a transaction and to one user's library.
func newImportRun(tx *gorm.DB, userID uint64, imagesDir string, report *ImportReport) *importRun {
	return &importRun{
		games:     repository.NewGameRepository(tx, userID),
		imagesDir: imagesDir,
		report:    report,

		// Each entity keeps only the attributes it has a column for (see
		// lookupAttributes) and ignores the rest: one generic importer for
		// all four is worth fields some of them do nothing with.
		platforms: newLookupImporter(tx, userID,
			func(id uint64, name string, a lookupAttributes) models.Platform {
				return models.Platform{Record: models.Record{ID: id, Name: name}, Color: a.Color}
			},
			func(p *models.Platform) (uint64, lookupAttributes) {
				return p.ID, lookupAttributes{Color: p.Color}
			}),

		genres: newLookupImporter(tx, userID,
			func(id uint64, name string, a lookupAttributes) models.Genre {
				return models.Genre{Record: models.Record{ID: id, Name: name}, Icon: a.Icon, Color: a.Color}
			},
			func(g *models.Genre) (uint64, lookupAttributes) {
				return g.ID, lookupAttributes{Icon: g.Icon, Color: g.Color}
			}),

		developers: newLookupImporter(tx, userID,
			func(id uint64, name string, a lookupAttributes) models.Developer {
				return models.Developer{Record: models.Record{ID: id, Name: name}, Country: a.Country}
			},
			func(d *models.Developer) (uint64, lookupAttributes) {
				return d.ID, lookupAttributes{Country: d.Country}
			}),

		publishers: newLookupImporter(tx, userID,
			func(id uint64, name string, a lookupAttributes) models.Publisher {
				return models.Publisher{Record: models.Record{ID: id, Name: name}, Country: a.Country}
			},
			func(p *models.Publisher) (uint64, lookupAttributes) {
				return p.ID, lookupAttributes{Country: p.Country}
			}),
	}
}

// section pairs one of the simple entities with its place in the document and
// in the report, so that the four of them are driven by the same code.
type section struct {
	name    string
	port    lookupPort
	entries []ImportLookup
	created *int
	updated *int
	deleted *int
	// links is the field of an entry that links the entity to IGDB:
	// igdb_company_ids for developers and publishers (see migration 00016),
	// igdb_platform_ids for platforms (00018), and none for genres.
	links string
}

// sections lists the four simple entities in the order they have to be
// written: a game names them, so they exist before the games section runs.
func (r *importRun) sections(document ImportDocument) []section {
	return []section{
		{"platforms", r.platforms, document.Platforms, &r.report.Created.Platforms, &r.report.Updated.Platforms, &r.report.Deleted.Platforms, "igdb_platform_ids"},
		{"genres", r.genres, document.Genres, &r.report.Created.Genres, &r.report.Updated.Genres, &r.report.Deleted.Genres, ""},
		{"developers", r.developers, document.Developers, &r.report.Created.Developers, &r.report.Updated.Developers, &r.report.Deleted.Developers, "igdb_company_ids"},
		{"publishers", r.publishers, document.Publishers, &r.report.Created.Publishers, &r.report.Updated.Publishers, &r.report.Deleted.Publishers, "igdb_company_ids"},
	}
}

// apply writes the whole document.
func (r *importRun) apply(ctx context.Context, document ImportDocument, options ImportOptions) error {
	sections := r.sections(document)

	if options.Mode == ImportModeReplace {
		if err := r.wipe(ctx, sections, options.ReplaceRecords); err != nil {
			return err
		}
	}

	for _, section := range sections {
		if err := r.importLookups(ctx, section); err != nil {
			return err
		}
	}
	if err := r.importGames(ctx, document.Games, options.Mode); err != nil {
		return err
	}

	r.summarise()
	return nil
}

// wipe empties the caller's library. The join-table rows go with the games (ON
// DELETE CASCADE), so nothing is left pointing at a record that is gone.
//
// The platforms, genres, developers and publishers go too only when records
// says so (see ImportOptions.ReplaceRecords). None of it goes to Deleted.
func (r *importRun) wipe(ctx context.Context, sections []section, records bool) error {
	deleted, err := r.games.DeleteAll(ctx)
	if err != nil {
		return err
	}
	r.report.Deleted.Games = int(deleted)
	if !records {
		return nil
	}
	for _, section := range sections {
		deleted, err := section.port.deleteAll(ctx)
		if err != nil {
			return err
		}
		*section.deleted = int(deleted)
	}
	return nil
}

// importLookups writes one section of simple entities.
func (r *importRun) importLookups(ctx context.Context, section section) error {
	for index, entry := range section.entries {
		name := ""
		if entry.Name != nil {
			name = strings.TrimSpace(*entry.Name)
		}
		if name == "" {
			r.skip(section.name, index, "", "an entry with no name cannot be imported")
			continue
		}
		if !nameLimit.fits(name) {
			r.skip(section.name, index, name, fmt.Sprintf("a name can be at most %s long", nameLimit))
			continue
		}

		// Only a genre has an icon: on the other three it is ignored, without
		// a word, like a colour on anything but a platform.
		var icon *string
		if section.name == "genres" {
			icon = entry.Icon
		}
		if icon != nil && !iconLimit.fits(strings.TrimSpace(*icon)) {
			r.warn(section.name, index, name, fmt.Sprintf("its icon was longer than %s, so it was left out", iconLimit))
			icon = nil
		}
		// Only a platform and a genre have a colour: on the other two it is
		// ignored, without a word, like an icon.
		var color *string
		if section.name == "platforms" || section.name == "genres" {
			color = entry.Color
		}
		if color != nil {
			if text := strings.TrimSpace(*color); text != "" && !hexColor.MatchString(text) {
				r.warn(section.name, index, name, fmt.Sprintf(
					"%q is not a colour written as #rrggbb, so it was left out", text))
				color = nil
			}
		}

		// Empty clears it, like an icon; anything else has to be a country.
		var countryCode *string
		if entry.Country != nil && hasCountry(section.name) {
			if code, ok := country.Normalize(*entry.Country); ok || code == "" {
				countryCode = &code
			} else {
				r.warn(section.name, index, name, fmt.Sprintf(
					"%q is not a two-letter country code (ISO 3166-1), so it was left out", code))
			}
		}

		id, created, err := section.port.apply(ctx, name, lookupAttributes{Icon: icon, Color: color, Country: countryCode})
		if err != nil {
			return err
		}
		if created {
			*section.created++
		} else {
			*section.updated++
		}

		if err := r.linkEntry(ctx, section, index, name, id, entry.ImportName); err != nil {
			return err
		}
	}
	return nil
}

// linkEntry ties one record to the IGDB records its entry names, under the
// field its entity links through; the other field is left out, with a
// warning.
func (r *importRun) linkEntry(ctx context.Context, section section, index int, name string, id uint64, entry ImportName) error {
	fields := []struct {
		name  string
		ids   *IDList
		which string
	}{
		{"igdb_company_ids", entry.IGDBCompanyIDs, "only a developer or a publisher can be linked to IGDB companies"},
		{"igdb_platform_ids", entry.IGDBPlatformIDs, "only a platform can be linked to IGDB platforms"},
	}
	for _, field := range fields {
		ids := field.ids
		if ids == nil || (len(ids.Values) == 0 && ids.Dropped == 0) {
			continue
		}
		if field.name != section.links {
			r.warn(section.name, index, name, field.which+", so its "+field.name+" were left out")
			continue
		}
		if ids.Dropped > 0 {
			r.warn(section.name, index, name, fmt.Sprintf(
				"%d of its %s were not IGDB ids, so they were left out", ids.Dropped, field.name))
		}
		if err := section.port.link(ctx, id, ids.Values); err != nil {
			return err
		}
	}
	return nil
}

// importGames writes the games section, creating along the way whatever
// platform, genre, developer or publisher a game names and the library does
// not have yet. That is what makes a document holding nothing but games a
// complete import.
//
// A merge matches each entry to a game by title. It looks for every match
// before writing anything, so that an entry never matches a game this same
// import created: two entries with the same title ("Doom" and "DOOM", since
// case and accents do not count) are two new games. When the library already
// has one game with that title, nothing says which of the two entries is that
// game, and both are skipped.
//
// An entry identical to an earlier one in every field is the same game written
// twice, so a merge skips it.
//
// A replace has just emptied the library, so every entry is a new game.
func (r *importRun) importGames(ctx context.Context, entries []ImportGame, mode ImportMode) error {
	// The games in the library with each entry's title, by the entry's index.
	found := make([][]models.Game, len(entries))
	// How many entries match each game in the library, by the game's id.
	claims := map[uint64]int{}
	// The entries identical to an earlier one, by index.
	repeated := map[int]bool{}
	if mode != ImportModeReplace {
		sameTitle := map[string][]ImportGame{}
		for index, entry := range entries {
			title, problem := gameTitle(entry)
			if problem != "" {
				continue
			}
			if slices.ContainsFunc(sameTitle[title], func(earlier ImportGame) bool {
				return reflect.DeepEqual(earlier, entry)
			}) {
				repeated[index] = true
				continue
			}
			sameTitle[title] = append(sameTitle[title], entry)

			matches, err := r.games.FindByTitle(ctx, title)
			if err != nil {
				return err
			}
			found[index] = matches
			for _, match := range matches {
				claims[match.ID]++
			}
		}
	}

	for index, entry := range entries {
		title, problem := gameTitle(entry)
		if problem != "" {
			r.skip("games", index, title, problem)
			continue
		}
		if repeated[index] {
			r.skip("games", index, title, "the document already has this same game, with exactly the same data")
			continue
		}

		matches := found[index]
		if len(matches) > 1 {
			r.skip("games", index, title, fmt.Sprintf(
				"the library already holds %d games with this title, so there is no telling which one this entry means",
				len(matches)))
			continue
		}
		if len(matches) == 1 && claims[matches[0].ID] > 1 {
			r.skip("games", index, title, fmt.Sprintf(
				"the library already holds a game with this title and the document has %d, so there is no telling which one is that game",
				claims[matches[0].ID]))
			continue
		}

		var current *models.Game
		if len(matches) == 1 {
			current = &matches[0]
		}

		game, relations, err := r.buildGame(ctx, index, title, entry, current)
		if err != nil {
			return err
		}

		if current == nil {
			if err := r.games.Create(ctx, game, relations); err != nil {
				return err
			}
			r.report.Created.Games++
			continue
		}

		if err := r.games.Update(ctx, game, relations); err != nil {
			return err
		}
		r.report.Updated.Games++
	}

	return nil
}

// gameTitle returns the title of an entry, and why the entry cannot be
// imported when the title is missing or too long.
func gameTitle(entry ImportGame) (title, problem string) {
	if entry.Title != nil {
		title = strings.TrimSpace(*entry.Title)
	}
	if title == "" {
		return "", "an entry with no title cannot be imported"
	}
	if !titleLimit.fits(title) {
		return title, fmt.Sprintf("a title can be at most %s long", titleLimit)
	}
	return title, ""
}

// buildGame turns one entry into the record to write.
//
// It starts from the game already in the library, when there is one, and
// overwrites only the fields the entry carries: an import of three columns
// updates three columns and leaves the rest of the game as it was.
func (r *importRun) buildGame(
	ctx context.Context,
	index int,
	title string,
	entry ImportGame,
	current *models.Game,
) (*models.Game, repository.GameRelations, error) {
	game := &models.Game{Title: title, Status: models.StatusPending}
	relations := repository.GameRelations{}

	if current != nil {
		game.ID = current.ID
		game.Status = current.Status
		game.Position = current.Position
		game.Score = current.Score
		game.Notes = current.Notes
		game.CoverImageURL = current.CoverImageURL
		game.CoverFocalX = current.CoverFocalX
		game.CoverFocalY = current.CoverFocalY
		game.CoverZoom = current.CoverZoom
		game.ReleaseDate = current.ReleaseDate
		game.ReleaseDateTBD = current.ReleaseDateTBD
		game.LoggedDate = current.LoggedDate
		game.PlatformID = current.PlatformID
		game.IGDBID = current.IGDBID
		relations = currentRelations(current)
	}

	if entry.Status != nil {
		raw := strings.TrimSpace(*entry.Status)
		status, known := parseStatus(raw)
		switch {
		case raw == "":
			// An empty status is not a status: the game keeps the one it has,
			// or is filed as pending when it is new.
		case known:
			game.Status = status
		default:
			r.warn("games", index, title, fmt.Sprintf(
				"%q is not a status this import knows, so the game was filed as %q instead", raw, game.Status))
		}
	}

	if entry.Position != nil && !entry.Position.Blank {
		if math.IsNaN(entry.Position.Value) || math.IsInf(entry.Position.Value, 0) {
			r.warn("games", index, title, fmt.Sprintf(
				"a position has to be a finite number, so %v was left out", entry.Position.Value))
		} else {
			game.Position = entry.Position.Value
		}
	}

	if entry.Score != nil {
		switch {
		case entry.Score.Blank:
			game.Score = nil
		case entry.Score.Value < 0 || entry.Score.Value > 10:
			r.warn("games", index, title, fmt.Sprintf(
				"a score has to be between 0 and 10, so %v was left out", entry.Score.Value))
		default:
			// Scores are stored with one decimal.
			score := math.Round(entry.Score.Value*10) / 10
			game.Score = &score
		}
	}

	game.Notes = r.applyText(index, title, "notes", notesLimit, foldTagline(entry.Tagline, entry.Notes, game.Notes), game.Notes)
	game.CoverImageURL = r.applyText(index, title, "cover_image_url", urlLimit, entry.CoverImageURL, game.CoverImageURL)
	if current != nil && r.imagesDir != "" && imagefile.Missing(r.imagesDir, game.CoverImageURL) {
		r.warn("games", index, title, "its cover_image_url is a stored image that no longer exists, so the game kept the cover it has")
		game.CoverImageURL = current.CoverImageURL
	}

	game.CoverFocalX = r.applyUnitFraction(index, title, "cover_focal_x", entry.CoverFocalX, game.CoverFocalX)
	game.CoverFocalY = r.applyUnitFraction(index, title, "cover_focal_y", entry.CoverFocalY, game.CoverFocalY)
	if entry.CoverZoom != nil {
		switch {
		case entry.CoverZoom.Blank:
			game.CoverZoom = nil
		case entry.CoverZoom.Value < 1 || entry.CoverZoom.Value > 3:
			r.warn("games", index, title, fmt.Sprintf(
				"a cover zoom has to be between 1 and 3, so %v was left out", entry.CoverZoom.Value))
		default:
			zoom := entry.CoverZoom.Value
			game.CoverZoom = &zoom
		}
	}

	game.ReleaseDate = applyDate(entry.ReleaseDate, game.ReleaseDate)
	if entry.ReleaseDateTBD != nil {
		game.ReleaseDateTBD = *entry.ReleaseDateTBD
		if game.ReleaseDateTBD && entry.ReleaseDate == nil {
			game.ReleaseDate = nil
		}
	}
	// A release date, old or new, means the game has been dated.
	if game.ReleaseDate != nil {
		game.ReleaseDateTBD = false
	}
	game.LoggedDate = applyDate(entry.LoggedDate, game.LoggedDate)

	if ids := entry.IGDBID; ids != nil {
		switch {
		case len(ids.Values) == 1 && ids.Dropped == 0:
			id := ids.Values[0]
			game.IGDBID = &id
		case len(ids.Values) == 0 && ids.Dropped == 0:
			game.IGDBID = nil
		default:
			r.warn("games", index, title,
				"a game is linked to one IGDB game, and its igdb_id was not a single IGDB id, so it was left out")
		}
	}

	if entry.Platform != nil {
		name := strings.TrimSpace(*entry.Platform)
		switch {
		case name == "":
			game.PlatformID = nil
		case !nameLimit.fits(name):
			r.warn("games", index, title, fmt.Sprintf(
				"its platform's name was longer than %s, so the platform was left out", nameLimit))
		default:
			id, err := r.resolve(ctx, r.platforms, name, &r.report.Created.Platforms)
			if err != nil {
				return nil, relations, err
			}
			game.PlatformID = &id
		}
	}

	for _, related := range []struct {
		field   string
		names   Names
		port    lookupPort
		created *int
		into    *[]uint64
	}{
		{"genres", entry.Genres, r.genres, &r.report.Created.Genres, &relations.GenreIDs},
		{"developers", entry.Developers, r.developers, &r.report.Created.Developers, &relations.DeveloperIDs},
		{"publishers", entry.Publishers, r.publishers, &r.report.Created.Publishers, &relations.PublisherIDs},
	} {
		// A relation the entry does not carry is left as it is; an empty one
		// clears it.
		if related.names == nil {
			continue
		}

		ids := make([]uint64, 0, len(related.names))
		for _, name := range related.names {
			if !nameLimit.fits(strings.TrimSpace(name)) {
				r.warn("games", index, title, fmt.Sprintf(
					"one of its %s had a name longer than %s, so it was left out", related.field, nameLimit))
				continue
			}
			id, err := r.resolve(ctx, related.port, name, related.created)
			if err != nil {
				return nil, relations, err
			}
			ids = append(ids, id)
		}
		*related.into = ids
	}

	return game, relations, nil
}

// applyUnitFraction reads one of the two cover focal point coordinates, which
// share the same 0 to 1 range and the same blank-clears, out-of-range-warns
// behaviour as a score.
func (r *importRun) applyUnitFraction(index int, title, field string, entry *Number, current *float64) *float64 {
	if entry == nil {
		return current
	}
	switch {
	case entry.Blank:
		return nil
	case entry.Value < 0 || entry.Value > 1:
		r.warn("games", index, title, fmt.Sprintf(
			"a %s has to be between 0 and 1, so %v was left out", field, entry.Value))
		return current
	default:
		value := entry.Value
		return &value
	}
}

// resolve turns the name of a related record into its id, counting it when it
// had to be created.
func (r *importRun) resolve(ctx context.Context, port lookupPort, name string, created *int) (uint64, error) {
	id, isNew, err := port.resolve(ctx, strings.TrimSpace(name))
	if err != nil {
		return 0, err
	}
	if isNew {
		*created++
	}
	return id, nil
}

// currentRelations reads back the relations a game already has, so that an
// entry which says nothing about them does not clear them.
func currentRelations(game *models.Game) repository.GameRelations {
	relations := repository.GameRelations{}

	for _, genre := range game.Genres {
		relations.GenreIDs = append(relations.GenreIDs, genre.ID)
	}
	for _, developer := range game.Developers {
		relations.DeveloperIDs = append(relations.DeveloperIDs, developer.ID)
	}
	for _, publisher := range game.Publishers {
		relations.PublisherIDs = append(relations.PublisherIDs, publisher.ID)
	}

	return relations
}

// foldTagline returns the notes an entry sets once its tagline, which has no
// field of its own any more (see migration 00026), is added to them: as the
// first line, with a blank line before the rest, the same as the migration
// did. Without a tagline, the entry's notes are returned as they are.
//
// With no notes in the entry, the tagline goes in front of the stored ones.
// Notes that start with the tagline already, as a line or lines of their own,
// are left as they are, so that importing the same document twice, or an
// export from before the tagline was folded in, does not add it again.
func foldTagline(tagline, notes, current *string) *string {
	if tagline == nil || strings.TrimSpace(*tagline) == "" {
		return notes
	}
	line := strings.TrimSpace(*tagline)

	base := ""
	switch {
	case notes != nil:
		base = strings.TrimSpace(*notes)
	case current != nil:
		base = strings.TrimSpace(*current)
	}
	if base == "" {
		return &line
	}

	if base == line || strings.HasPrefix(base, line+"\n") {
		return &base
	}
	folded := line + "\n\n" + base
	return &folded
}

// applyText writes a text field: absent keeps what is stored, empty clears it,
// and one past its limit is left out, with a warning, keeping what is stored.
func (r *importRun) applyText(index int, title, field string, limit textLimit, entry, current *string) *string {
	if entry == nil {
		return current
	}
	text := strings.TrimSpace(*entry)
	if text == "" {
		return nil
	}
	if !limit.fits(text) {
		r.warn("games", index, title, fmt.Sprintf("its %s field was longer than %s, so it was left out", field, limit))
		return current
	}
	return &text
}

// applyDate writes a date field: absent keeps what is stored, empty clears it.
func applyDate(entry *Date, current *time.Time) *time.Time {
	if entry == nil {
		return current
	}
	if entry.Blank {
		return nil
	}
	value := entry.Time
	return &value
}

// skip records an entry that could not be imported.
func (r *importRun) skip(sectionName string, index int, entry, message string) {
	r.skipped++
	if len(r.report.Skipped) < noteLimit {
		r.report.Skipped = append(r.report.Skipped, Note{
			Section: sectionName, Index: index, Entry: entry, Message: message,
		})
	}
}

// warn records something the importer had to decide for an entry it did
// import.
func (r *importRun) warn(sectionName string, index int, entry, message string) {
	r.warned++
	if len(r.report.Warnings) < noteLimit {
		r.report.Warnings = append(r.report.Warnings, Note{
			Section: sectionName, Index: index, Entry: entry, Message: message,
		})
	}
}

// summarise closes off the lists of notes that had to be cut short.
func (r *importRun) summarise() {
	if left := r.skipped - len(r.report.Skipped); left > 0 {
		r.report.Skipped = append(r.report.Skipped, Note{
			Index:   -1,
			Message: fmt.Sprintf("%d more entries were skipped and are not listed here", left),
		})
	}
	if left := r.warned - len(r.report.Warnings); left > 0 {
		r.report.Warnings = append(r.report.Warnings, Note{
			Index:   -1,
			Message: fmt.Sprintf("%d more warnings are not listed here", left),
		})
	}
}
