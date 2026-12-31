package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/namematch"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// IGDB is what the tools need from IGDB. *igdb.Client is the one in use.
type IGDB interface {
	Search(ctx context.Context, title string) ([]igdb.Game, error)
	Game(ctx context.Context, id uint64) (*igdb.Game, error)
	Images(ctx context.Context, gameID uint64) ([]igdb.Image, error)
}

// sourceTimeout bounds one question to IGDB or SteamGridDB, renewing the token
// included.
const sourceTimeout = 8 * time.Second

// askIGDB makes one call to IGDB. A failure is logged, and told to the
// assistant in words it can pass on. igdb.ErrNotFound is returned as it is.
func askIGDB[T any](ctx context.Context, l library, call func(context.Context) (T, error)) (T, error) {
	var none T
	if l.IGDB == nil {
		return none, errors.New("this server cannot look games up on IGDB: leave igdb_id out")
	}
	ctx, cancel := context.WithTimeout(ctx, sourceTimeout)
	defer cancel()
	out, err := call(ctx)
	if err != nil && !errors.Is(err, igdb.ErrNotFound) {
		slog.Warn("the MCP server could not ask IGDB", "error", err)
		return none, errors.New("IGDB did not answer, and nothing was changed: try again later, or go on without igdb_id if the owner agrees")
	}
	return out, err
}

// --- search_igdb ---

type searchIGDBInput struct {
	Title string `json:"title" jsonschema:"The game's title, as complete as it is known."`
}

type searchIGDBOutput struct {
	Results []igdbResult `json:"results" jsonschema:"The games it may be, the most likely first."`
}

type igdbResult struct {
	IGDBID      uint64   `json:"igdb_id" jsonschema:"What add_game and edit_game take to fill a game in from this one."`
	Name        string   `json:"name"`
	ReleaseDate string   `json:"release_date,omitempty" jsonschema:"YYYY-MM-DD, or only the year when IGDB does not know the day."`
	Platforms   []string `json:"platforms,omitempty"`
	Developers  []string `json:"developers,omitempty"`
	Publishers  []string `json:"publishers,omitempty"`
	InLibrary   string   `json:"in_library,omitempty" jsonschema:"The slug of the game of the library that is linked to this one."`
}

func (l library) searchIGDB(ctx context.Context, _ *mcp.CallToolRequest, in searchIGDBInput) (*mcp.CallToolResult, searchIGDBOutput, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, searchIGDBOutput{}, errors.New("say which game: its title")
	}
	found, err := askIGDB(ctx, l, func(ctx context.Context) ([]igdb.Game, error) { return l.IGDB.Search(ctx, title) })
	if err != nil {
		return nil, searchIGDBOutput{}, err
	}

	ids := make([]uint64, len(found))
	for i, game := range found {
		ids[i] = game.ID
	}
	linked, err := l.games().FindByIGDB(ctx, ids...)
	if err != nil {
		return nil, searchIGDBOutput{}, unreadable(err)
	}
	slugs := make(map[uint64]string, len(linked))
	for _, game := range linked {
		slugs[*game.IGDBID] = game.Slug
	}

	out := searchIGDBOutput{Results: make([]igdbResult, 0, len(found))}
	for _, game := range found {
		result := igdbResult{
			IGDBID:     game.ID,
			Name:       game.Name,
			Developers: companyNames(game.Developers),
			Publishers: companyNames(game.Publishers),
			InLibrary:  slugs[game.ID],
		}
		if game.ReleaseDate != nil {
			layout := time.DateOnly
			if !game.ReleaseDateExact {
				layout = "2006"
			}
			result.ReleaseDate = game.ReleaseDate.Format(layout)
		}
		for _, platform := range game.Platforms {
			result.Platforms = append(result.Platforms, platform.Name)
		}
		out.Results = append(out.Results, result)
	}
	return nil, out, nil
}

func companyNames(companies []igdb.Company) []string {
	var names []string
	for _, company := range companies {
		names = append(names, company.Name)
	}
	return names
}

// --- filling a game in, for add_game and edit_game ---

// filledIn is what a game got from IGDB.
type filledIn struct {
	Name   string   `json:"name" jsonschema:"The IGDB game the game is linked to now."`
	Fields []string `json:"fields" jsonschema:"The fields that were empty and now have IGDB's value."`
}

// igdbGame is the IGDB game with that id, or nil for 0, which is none.
//
// It is asked for before the transaction that saves the game, which would
// otherwise stay open for as long as IGDB takes.
func (l library) igdbGame(ctx context.Context, id uint64) (*igdb.Game, error) {
	if id == 0 {
		return nil, nil
	}
	game, err := askIGDB(ctx, l, func(ctx context.Context) (*igdb.Game, error) { return l.IGDB.Game(ctx, id) })
	if errors.Is(err, igdb.ErrNotFound) {
		return nil, fmt.Errorf("IGDB has no game with the id %d: search_igdb gives them", id)
	}
	if err != nil {
		return nil, err
	}
	// For the library to know what IGDB calls what it is about to link to.
	service.RememberIGDBGames(ctx, l.db, []igdb.Game{*game})
	return game, nil
}

// fill links a game to an IGDB game, and gives it IGDB's release date,
// developers and publishers where it has none. What the owner said, and what
// the game has already, stays: said are the fields the assistant has just
// set or cleared. It returns what the library gets for it too.
func (l library) fill(ctx context.Context, game *models.Game, relations *repository.GameRelations, from *igdb.Game, said []string) (*filledIn, []string, error) {
	if game.IGDBID != nil && *game.IGDBID != from.ID {
		return nil, nil, errors.New("the game is linked to another IGDB game: the owner can change that in the app, with Identify")
	}
	linked, err := l.games().FindByIGDB(ctx, from.ID)
	if err != nil {
		return nil, nil, unreadable(err)
	}
	for _, twin := range linked {
		if twin.ID != game.ID {
			return nil, nil, fmt.Errorf("the library already has that IGDB game: %q, with the slug %s", twin.Title, twin.Slug)
		}
	}
	game.IGDBID = &from.ID

	out := &filledIn{Name: from.Name, Fields: []string{}}
	if game.ReleaseDate == nil && !game.ReleaseDateTBD && !slices.Contains(said, "release_date") && from.ReleaseDate != nil {
		game.ReleaseDate, game.ReleaseDateTBD = releaseOf(from, time.Now())
		out.Fields = append(out.Fields, "release_date")
	}
	var created []string
	if len(relations.DeveloperIDs)+len(relations.NewDevelopers) == 0 && !slices.Contains(said, "developers") && len(from.Developers) > 0 {
		companies, err := companiesOf[models.Developer](ctx, l, from.Developers)
		if err != nil {
			return nil, nil, err
		}
		relations.DeveloperIDs, relations.NewDevelopers, relations.DeveloperLinks = companies.ids, companies.missing, companies.links
		created = append(created, companies.created("developer")...)
		out.Fields = append(out.Fields, "developers")
	}
	if len(relations.PublisherIDs)+len(relations.NewPublishers) == 0 && !slices.Contains(said, "publishers") && len(from.Publishers) > 0 {
		companies, err := companiesOf[models.Publisher](ctx, l, from.Publishers)
		if err != nil {
			return nil, nil, err
		}
		relations.PublisherIDs, relations.NewPublishers, relations.PublisherLinks = companies.ids, companies.missing, companies.links
		created = append(created, companies.created("publisher")...)
		out.Fields = append(out.Fields, "publishers")
	}
	return out, created, nil
}

// releaseOf is the release date a game takes from IGDB, or TBD for one still
// to come that IGDB does not know to the day, as Identify does in the app.
func releaseOf(from *igdb.Game, now time.Time) (date *time.Time, tbd bool) {
	if !from.ReleaseDateExact && from.ReleaseDate.After(now) {
		return nil, true
	}
	return from.ReleaseDate, false
}

// companies are a game's developers or publishers from IGDB, as a game write
// takes them.
type companies struct {
	ids     []uint64
	missing []repository.NewLookup
	links   []repository.IGDBLink
}

// created names the ones the library gets, as kind.
func (c companies) created(kind string) []string {
	var out []string
	for _, company := range c.missing {
		out = append(out, kind+": "+company.Name)
	}
	return out
}

// companiesOf pairs IGDB's companies with the records of the library, linking
// them to it, and creates the ones it does not have.
//
// The app's guesses go further, to a name that starts with the other: there
// somebody confirms them, and here nobody does, so "Square Enix" is not taken
// for "Square".
func companiesOf[T models.Developer | models.Publisher](ctx context.Context, l library, from []igdb.Company) (companies, error) {
	matcher, err := service.NewCompanyMatcher[T](ctx, l.db, l.userID)
	if err != nil {
		return companies{}, unreadable(err)
	}
	var out companies
	for _, company := range matcher.MatchAll(from) {
		var origin string
		if company.Country != nil {
			origin = *company.Country
		}
		if match := company.Match; match != nil && match.Reason != service.MatchReason(namematch.ReasonPrefix) {
			if slices.Contains(out.ids, match.ID) {
				continue
			}
			out.ids = append(out.ids, match.ID)
			if match.Reason != service.MatchLinked {
				out.links = append(out.links, repository.IGDBLink{ID: match.ID, IGDBID: company.IGDBCompanyID, Country: origin})
			}
			continue
		}
		// In IGDB's order among the ones the library has.
		position := len(out.ids) + len(out.missing)
		out.missing = append(out.missing, repository.NewLookup{
			Name: cut(company.Name, models.MaxName), Position: &position, IGDBID: &company.IGDBCompanyID, Country: origin,
		})
	}
	return out, nil
}

// cut is a name from IGDB, which sets no limit, in at most limit characters.
func cut(name string, limit int) string {
	runes := []rune(strings.TrimSpace(name))
	return strings.TrimSpace(string(runes[:min(len(runes), limit)]))
}
