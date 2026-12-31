package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/namematch"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// --- edit_game ---

// editGameInput: a field left out stays as it is, which is what a nil one
// means. Emptying one takes naming it in Clear, rather than a null or an
// empty value: an assistant may send those without meaning anything by it.
type editGameInput struct {
	Game          string     `json:"game" jsonschema:"The game's slug, as list_games gives it, or its exact title."`
	Title         *string    `json:"title,omitempty" jsonschema:"A new title. The slug changes with it."`
	Status        *string    `json:"status,omitempty" jsonschema:"wishlist, pending, playing or played."`
	Score         *float64   `json:"score,omitempty" jsonschema:"From 0 to 10, with one decimal."`
	Notes         *string    `json:"notes,omitempty" jsonschema:"They take the place of all the notes there are. To add to them, read them first with get_game and send them whole."`
	Platform      *string    `json:"platform,omitempty" jsonschema:"The name of the platform the owner plays the game on."`
	Genres        []string   `json:"genres,omitempty" jsonschema:"By name, every one the game is to have, the main one first: they take the place of the ones it has."`
	Developers    []string   `json:"developers,omitempty" jsonschema:"By name, every one the game is to have."`
	Publishers    []string   `json:"publishers,omitempty" jsonschema:"By name, every one the game is to have."`
	ReleaseDate   *string    `json:"release_date,omitempty" jsonschema:"YYYY-MM-DD, or TBD for a game announced but not dated yet."`
	LoggedDate    *string    `json:"logged_date,omitempty" jsonschema:"YYYY-MM-DD: usually the day it was finished."`
	Clear         []string   `json:"clear,omitempty" jsonschema:"The fields to leave empty: score, notes, platform, genres, developers, publishers, release_date or logged_date."`
	IGDBID        uint64     `json:"igdb_id,omitempty" jsonschema:"From search_igdb: links the game to that one, and takes from it the release date, the developers and the publishers the game does not have. What it has stays."`
	CoverURL      string     `json:"cover_url,omitempty" jsonschema:"A cover for a game that has none: an address search_covers gave, copied whole."`
	CoverCrop     *cropInput `json:"cover_crop,omitempty" jsonschema:"The part of the cover that the lists show. For a new cover, x and y are required. To correct the crop of the cover that the game already has, send cover_crop without cover_url: if x, y or zoom is not given, it keeps its current value."`
	CreateMissing bool       `json:"create_missing,omitempty" jsonschema:"Add the platform, genres, developers and publishers the library does not have yet. Only when the owner wants new ones: without it, a name the library does not have is refused."`
}

type editGameOutput struct {
	Title   string    `json:"title"`
	Slug    string    `json:"slug"`
	Changes []change  `json:"changes" jsonschema:"What changed. Empty when the game already was as asked."`
	Created []string  `json:"created,omitempty" jsonschema:"What was added to the library for it, such as genre: Roguelike."`
	IGDB    *filledIn `json:"igdb,omitempty" jsonschema:"What it got from IGDB."`
}

type change struct {
	Field  string `json:"field"`
	Before string `json:"before" jsonschema:"Empty for none."`
	After  string `json:"after" jsonschema:"Empty for none."`
}

func (l library) editGame(ctx context.Context, _ *mcp.CallToolRequest, in editGameInput) (*mcp.CallToolResult, editGameOutput, error) {
	found, err := l.findGame(ctx, in.Game)
	if err != nil {
		return nil, editGameOutput{}, err
	}
	from, err := l.igdbGame(ctx, in.IGDBID)
	if err != nil {
		return nil, editGameOutput{}, err
	}
	cover, err := l.storeCover(ctx, in.CoverURL, in.CoverCrop)
	if err != nil {
		return nil, editGameOutput{}, err
	}
	out, err := write(ctx, l, func(l library) (editGameOutput, error) { return l.edit(ctx, found.ID, in, from, cover) })
	return nil, out, err
}

// edit is editGame inside its transaction, with the IGDB game and the cover it
// names, if any.
func (l library) edit(ctx context.Context, id uint64, in editGameInput, from *igdb.Game, cover *newCover) (editGameOutput, error) {
	games := l.games()
	game, err := games.GetForUpdate(ctx, id)
	if err != nil {
		return editGameOutput{}, unreadable(err)
	}
	before, cropBefore := fieldsOf(game), ""
	if in.CoverCrop != nil {
		cropBefore = l.cropped(game)
	}

	relations, created, err := l.apply(ctx, game, in)
	if err != nil {
		return editGameOutput{}, err
	}
	var filled *filledIn
	if from != nil {
		var missing []string
		if filled, missing, err = l.fill(ctx, game, &relations, from, in.said()); err != nil {
			return editGameOutput{}, err
		}
		created = append(created, missing...)
	}
	if err := l.dress(game, cover, in.CoverCrop); err != nil {
		return editGameOutput{}, err
	}
	if err := games.Update(ctx, game, relations); err != nil {
		return editGameOutput{}, unwritable(err)
	}

	// Read back rather than taken from the input, to answer with what was
	// saved.
	if game, err = games.Get(ctx, id); err != nil {
		return editGameOutput{}, unreadable(err)
	}
	out := editGameOutput{Title: game.Title, Slug: game.Slug, Changes: []change{}, Created: created, IGDB: filled}
	for i, after := range fieldsOf(game) {
		if after != before[i] {
			out.Changes = append(out.Changes, change{Field: after.name, Before: before[i].value, After: after.value})
		}
	}
	if in.CoverCrop != nil {
		if after := l.cropped(game); after != cropBefore {
			out.Changes = append(out.Changes, change{Field: "cover_crop", Before: cropBefore, After: after})
		}
	}
	return out, nil
}

// field is one of a game's fields, as text.
type field struct{ name, value string }

// fieldsOf is a game's fields, always the same ones and in the same order:
// the columns of list_games, the notes and the cover.
func fieldsOf(game *models.Game) []field {
	cells := rowOf(game).cells()
	fields := make([]field, 0, len(cells)+2)
	for i, cell := range cells {
		fields = append(fields, field{listColumns[i], cell})
	}
	notes, cover := "", ""
	if game.Notes != nil {
		notes = *game.Notes
	}
	if game.CoverImageURL != nil {
		cover = *game.CoverImageURL
	}
	return append(fields, field{"notes", notes}, field{"cover", cover})
}

// clearable is how each field that can be empty is emptied.
var clearable = map[string]func(*models.Game, *repository.GameRelations){
	"score":      func(game *models.Game, _ *repository.GameRelations) { game.Score = nil },
	"notes":      func(game *models.Game, _ *repository.GameRelations) { game.Notes = nil },
	"platform":   func(game *models.Game, _ *repository.GameRelations) { game.PlatformID = nil },
	"genres":     func(_ *models.Game, relations *repository.GameRelations) { relations.GenreIDs = nil },
	"developers": func(_ *models.Game, relations *repository.GameRelations) { relations.DeveloperIDs = nil },
	"publishers": func(_ *models.Game, relations *repository.GameRelations) { relations.PublisherIDs = nil },
	"release_date": func(game *models.Game, _ *repository.GameRelations) {
		game.ReleaseDate, game.ReleaseDateTBD = nil, false
	},
	"logged_date": func(game *models.Game, _ *repository.GameRelations) { game.LoggedDate = nil },
}

// given are the fields an edit sets, by name.
func (in editGameInput) given() []string {
	var names []string
	for _, field := range []struct {
		name  string
		given bool
	}{
		{"title", in.Title != nil},
		{"status", in.Status != nil},
		{"score", in.Score != nil},
		{"notes", in.Notes != nil},
		{"platform", in.Platform != nil},
		{"genres", in.Genres != nil},
		{"developers", in.Developers != nil},
		{"publishers", in.Publishers != nil},
		{"release_date", in.ReleaseDate != nil},
		{"logged_date", in.LoggedDate != nil},
	} {
		if field.given {
			names = append(names, field.name)
		}
	}
	return names
}

// said are the fields an edit sets or clears.
func (in editGameInput) said() []string {
	return slices.Concat(in.given(), in.Clear)
}

// apply writes an edit over the game, and returns the relations to save it
// with and what the library gets for it. The same rules as the app's form:
// what is wrong is refused, and nothing is guessed.
func (l library) apply(ctx context.Context, game *models.Game, in editGameInput) (repository.GameRelations, []string, error) {
	relations := repository.RelationsOf(game)
	// The records themselves are not the edit's to save, only which ones
	// the game has.
	game.Platform, game.Genres, game.Developers, game.Publishers = nil, nil, nil, nil

	given := in.given()
	if len(given) == 0 && len(in.Clear) == 0 && in.IGDBID == 0 && in.CoverURL == "" && in.CoverCrop == nil {
		return relations, nil, errors.New("say what to change: no field was given")
	}
	for _, name := range in.Clear {
		empty, ok := clearable[name]
		if !ok {
			return relations, nil, fmt.Errorf("%q cannot be left empty: clear takes score, notes, platform, genres, developers, publishers, release_date and logged_date", name)
		}
		if slices.Contains(given, name) {
			return relations, nil, fmt.Errorf("%s has a new value and is in clear too: send only one of the two", name)
		}
		empty(game, &relations)
	}

	if in.Title != nil {
		title := strings.TrimSpace(*in.Title)
		if err := checkLength("title", title, models.MaxTitle); err != nil {
			return relations, nil, err
		}
		twins, err := l.games().FindByTitle(ctx, title)
		if err != nil {
			return relations, nil, unreadable(err)
		}
		for _, twin := range twins {
			if twin.ID != game.ID {
				return relations, nil, fmt.Errorf("the library already has a game called %q, with the slug %s", twin.Title, twin.Slug)
			}
		}
		game.Title = title
	}
	if in.Status != nil {
		status, err := statusCalled(*in.Status)
		if err != nil {
			return relations, nil, err
		}
		game.Status = status
	}
	if in.Score != nil {
		if *in.Score < 0 || *in.Score > 10 {
			return relations, nil, fmt.Errorf("a score goes from 0 to 10, not %v", *in.Score)
		}
		// Stored with one decimal.
		score := math.Round(*in.Score*10) / 10
		game.Score = &score
	}
	if in.Notes != nil {
		if err := checkLength("notes", strings.TrimSpace(*in.Notes), models.MaxNotes); err != nil {
			return relations, nil, err
		}
		game.Notes = service.CleanOptional(in.Notes)
	}
	if in.ReleaseDate != nil {
		game.ReleaseDateTBD = strings.EqualFold(strings.TrimSpace(*in.ReleaseDate), tbd)
		game.ReleaseDate = nil
		if !game.ReleaseDateTBD {
			at, err := time.Parse(time.DateOnly, strings.TrimSpace(*in.ReleaseDate))
			if err != nil {
				return relations, nil, fmt.Errorf("release_date is a date as YYYY-MM-DD, or TBD, not %q", *in.ReleaseDate)
			}
			game.ReleaseDate = &at
		}
	}
	if in.LoggedDate != nil {
		at, err := time.Parse(time.DateOnly, strings.TrimSpace(*in.LoggedDate))
		if err != nil {
			return relations, nil, fmt.Errorf("logged_date is a date as YYYY-MM-DD, not %q", *in.LoggedDate)
		}
		game.LoggedDate = &at
	}

	var created []string
	if in.Platform != nil {
		names, missing, err := lookupsCalled[models.Platform](ctx, l, "platform", []string{*in.Platform}, in.CreateMissing)
		if err != nil {
			return relations, nil, err
		}
		relations.NewPlatform = &names[0]
		created = append(created, missing...)
	}
	if in.Genres != nil {
		names, missing, err := lookupsCalled[models.Genre](ctx, l, "genre", in.Genres, in.CreateMissing)
		if err != nil {
			return relations, nil, err
		}
		relations.GenreIDs, relations.NewGenres = nil, names
		created = append(created, missing...)
	}
	if in.Developers != nil {
		names, missing, err := lookupsCalled[models.Developer](ctx, l, "developer", in.Developers, in.CreateMissing)
		if err != nil {
			return relations, nil, err
		}
		relations.DeveloperIDs, relations.NewDevelopers = nil, names
		created = append(created, missing...)
	}
	if in.Publishers != nil {
		names, missing, err := lookupsCalled[models.Publisher](ctx, l, "publisher", in.Publishers, in.CreateMissing)
		if err != nil {
			return relations, nil, err
		}
		relations.PublisherIDs, relations.NewPublishers = nil, names
		created = append(created, missing...)
	}
	return relations, created, nil
}

// checkLength refuses a text that is empty or longer than limit characters.
func checkLength(what, text string, limit int) error {
	if text == "" {
		return fmt.Errorf("the %s cannot be blank: to leave a field empty, name it in clear", what)
	}
	if length := utf8.RuneCountInString(text); length > limit {
		return fmt.Errorf("the %s can be at most %d characters long, not %d", what, limit, length)
	}
	return nil
}

// lookupsCalled is the records an assistant names, for a game write to attach
// by name, and the ones among them the library does not have. Those are
// refused unless create is set: an assistant that writes "PlayStation 5"
// means the library's "PS5", not a second platform.
func lookupsCalled[T repository.Lookup](ctx context.Context, l library, kind string, names []string, create bool) (found []repository.NewLookup, missing []string, err error) {
	if len(names) == 0 {
		return nil, nil, fmt.Errorf("no %s was named: to leave a field empty, name it in clear", kind)
	}
	repo := repository.NewLookupRepository[T](l.db, l.userID)
	for _, name := range names {
		name = strings.TrimSpace(name)
		if err := checkLength(kind, name, models.MaxName); err != nil {
			return nil, nil, err
		}
		found = append(found, repository.NewLookup{Name: name})

		_, err := repo.FindByName(ctx, name)
		if err == nil {
			continue
		}
		if !errors.Is(err, repository.ErrNotFound) {
			return nil, nil, unreadable(err)
		}
		if !create {
			hint, err := closest(ctx, repo, name)
			if err != nil {
				return nil, nil, unreadable(err)
			}
			return nil, nil, fmt.Errorf("no %s is called %q. %s Only if the owner wants a new one, send create_missing", kind, name, hint)
		}
		// Named twice, it is still created once.
		if !slices.ContainsFunc(missing, func(earlier string) bool { return namematch.Fold(earlier) == namematch.Fold(kind+": "+name) }) {
			missing = append(missing, kind+": "+name)
		}
	}
	return found, missing, nil
}

// maxListed is how many names closest lists at most.
const maxListed = 40

// closest says which of the library's records name may stand for: the most
// alike, by its own name or by the one IGDB gives it, or else all of them
// when they are few.
func closest[T repository.Lookup](ctx context.Context, repo *repository.LookupRepository[T], name string) (string, error) {
	records, err := repo.List(ctx)
	if err != nil {
		return "", err
	}
	own := make(map[uint64]string, len(records))
	var candidates []namematch.Candidate
	for i := range records {
		record := repository.RecordOf(&records[i])
		own[record.ID] = record.Name
		candidates = append(candidates, namematch.Candidate{ID: record.ID, Name: record.Name})
		for _, igdb := range igdbNames(records[i]) {
			candidates = append(candidates, namematch.Candidate{ID: record.ID, Name: igdb.Name})
		}
	}
	if match, _, ok := namematch.Best(name, candidates); ok {
		return fmt.Sprintf("The closest one is %q.", own[match.ID]), nil
	}
	if len(records) == 0 || len(records) > maxListed {
		return "library_overview lists them all.", nil
	}
	return fmt.Sprintf("There are: %s.", strings.Join(namesOf(records), ", ")), nil
}

// igdbNames are the names IGDB gives a record. A genre has none.
func igdbNames[T repository.Lookup](record T) []models.IGDBName {
	switch r := any(record).(type) {
	case models.Developer:
		return r.IGDBNames
	case models.Publisher:
		return r.IGDBNames
	case models.Platform:
		return r.IGDBNames
	default:
		return nil
	}
}
