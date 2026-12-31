package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// gameBody is the writable half of a game.
//
// It is a separate type from models.Game on purpose: id, created_at and
// updated_at belong to the server, and the N:M relations are written as ids so
// that saving a game can never create or rename a genre. The one exception is
// explicit: new_genres, new_developers, new_publishers and new_platform,
// created along with the game.
type gameBody struct {
	Title  string        `json:"title" minLength:"1" maxLength:"255" pattern:"\\S" patternDescription:"more than blank space" doc:"Title of the game. Leading and trailing spaces are dropped." example:"Hollow Knight"`
	Status models.Status `json:"status" doc:"Lifecycle stage of the game."`

	// Required rather than omitempty: leaving it out of a PUT would silently
	// reset it to zero (PUT replaces the whole game), which is the one field where
	// that would visibly reshuffle the dashboard's board. A client that does
	// not care about manual order can always echo back what it last read.
	Position float64 `json:"position" doc:"Manual order within its status column, for drag-and-drop; lower sorts first among games logged on the same date (or with none)."`

	// Scores are stored as DECIMAL(3,1): anything beyond one decimal is
	// rounded by the database.
	Score *float64 `json:"score,omitempty" minimum:"0" maximum:"10" doc:"Personal score from 0 to 10, with one decimal. Null while the game is unplayed." example:"9.2"`
	// The column is a TEXT, 64 KiB: 10,000 characters fit whatever they are.
	Notes *string `json:"notes,omitempty" maxLength:"10000" doc:"Free-form notes, up to 10,000 characters. Blank space at the start and end is removed. Sending only blank space clears the notes."`

	// uri-reference rather than uri: a cover almost always points at this
	// deployment's own /api/images/{name} (see the Images tag), which has no
	// scheme of its own to be absolute with. A plain external URL still
	// validates too, for a library imported before uploads existed.
	CoverImageURL *string `json:"cover_image_url,omitempty" format:"uri-reference" maxLength:"2048" doc:"URL or path of the cover image."`

	// Where a portrait crop of the cover should be centred, as a fraction of
	// the image's width/height. Null means centre.
	CoverFocalX *float64 `json:"cover_focal_x,omitempty" minimum:"0" maximum:"1" doc:"Horizontal centre of the portrait crop, from 0 (left) to 1 (right). Null centres it."`
	CoverFocalY *float64 `json:"cover_focal_y,omitempty" minimum:"0" maximum:"1" doc:"Vertical centre of the portrait crop, from 0 (top) to 1 (bottom). Null centres it."`
	CoverZoom   *float64 `json:"cover_zoom,omitempty" minimum:"1" maximum:"3" doc:"How far to zoom in on the portrait crop, anchored at the focal point. Null or 1 means no zoom."`

	// RFC 3339 in the request and the response alike (e.g. "2024-05-17T00:00:00Z")
	// even though only the date part is stored: time.Time only (un)marshals
	// JSON that way, and a second date format just for these two fields would
	// be one more thing for a client to get wrong.
	ReleaseDate *time.Time `json:"release_date,omitempty" doc:"Release date of the game, RFC 3339. Only the date part is stored." example:"2024-05-17T00:00:00Z"`
	LoggedDate  *time.Time `json:"logged_date,omitempty" doc:"Usually the day the game was finished, RFC 3339. Only the date part is stored." example:"2024-05-17T00:00:00Z"`
	// A release date given along with it wins, rather than the request being
	// refused: the two only disagree for a client that forgot one of them.
	ReleaseDateTBD bool `json:"release_date_tbd,omitempty" doc:"Whether the game's release date is still to be determined (TBD), as opposed to a date that has just not been entered. Ignored when there is a release_date."`

	PlatformID *uint64 `json:"platform_id,omitempty" doc:"Platform the game was played on. Must exist."`

	IGDBID *uint64 `json:"igdb_id,omitempty" doc:"IGDB game this game was identified as (see GET /api/metadata/games). If omitted or null, the game is not linked to any IGDB game." example:"26192"`

	GenreIDs     []uint64 `json:"genre_ids,omitempty" doc:"Genres of the game, in order: the first is its main one. Every id must exist. Repeated ids are ignored."`
	DeveloperIDs []uint64 `json:"developer_ids,omitempty" doc:"Developers of the game, in order. Every id must exist. Repeated ids are ignored."`
	PublisherIDs []uint64 `json:"publisher_ids,omitempty" doc:"Publishers of the game, in order. Every id must exist. Repeated ids are ignored."`

	// Created in the same transaction as the game rather than beforehand
	// through POST /api/developers, so that a form abandoned, or a write that
	// fails, leaves no record behind that no game carries.
	NewGenres     []newGenreBody  `json:"new_genres,omitempty" doc:"Genres to attach by name, created if the library does not have them yet. A name already in the library, ignoring case and accents, is attached rather than created again."`
	NewDevelopers []newLookupBody `json:"new_developers,omitempty" doc:"Developers to attach by name, created if the library does not have them yet. A name already in the library, ignoring case and accents, is attached rather than created again."`
	NewPublishers []newLookupBody `json:"new_publishers,omitempty" doc:"Publishers to attach by name, created if the library does not have them yet. A name already in the library, ignoring case and accents, is attached rather than created again."`

	DeveloperLinks []companyLinkBody `json:"developer_links,omitempty" doc:"Links existing developers to the IGDB companies they stand for, and is saved together with the game. If an IGDB company is already linked to another developer, the link moves to the developer given here."`
	PublisherLinks []companyLinkBody `json:"publisher_links,omitempty" doc:"Links existing publishers to the IGDB companies they stand for, and is saved together with the game. If an IGDB company is already linked to another publisher, the link moves to the publisher given here."`

	NewPlatform  *newPlatformBody  `json:"new_platform,omitempty" doc:"Platform to play the game on, by name: created if the library does not have it yet, and attached in place of platform_id. A name already in the library, ignoring case and accents, is attached rather than created again."`
	PlatformLink *platformLinkBody `json:"platform_link,omitempty" doc:"Link from an existing platform to an IGDB platform it stands for, saved together with the game. Unlike an IGDB company, an IGDB platform can be linked to several platforms in the library, so its other links are kept."`

	// sent is the JSON of the request, which only gamePatch keeps.
	sent []byte
}

// gamePatch is gameBody as PATCH takes it: every field is optional, since only
// the ones sent change.
type gamePatch gameBody

// TransformSchema implements huma.SchemaTransformer.
func (gamePatch) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	s.Required = nil
	return s
}

// UnmarshalJSON keeps the raw JSON as well as the decoded values, because the
// values alone do not show whether a field was left out or null.
func (p *gamePatch) UnmarshalJSON(data []byte) error {
	p.sent = bytes.Clone(data)
	return json.Unmarshal(data, (*gameBody)(p))
}

// applyTo overwrites the fields of body with the ones that were sent.
func (p gamePatch) applyTo(body *gameBody) error {
	// A release date takes priority over TBD (see ReleaseDateTBD), so when only
	// TBD is sent, the date the game has must be removed.
	if p.ReleaseDateTBD && p.ReleaseDate == nil {
		body.ReleaseDate = nil
	}
	return json.Unmarshal(p.sent, body)
}

// newLookupBody is a developer or publisher a game write names rather than
// numbers. The name has the same limits as POST /api/developers.
type newLookupBody struct {
	Name          string  `json:"name" minLength:"1" maxLength:"100" pattern:"\\S" patternDescription:"more than blank space" doc:"Name of the developer or publisher." example:"Team Cherry"`
	Position      *int    `json:"position,omitempty" minimum:"0" doc:"Position among the game's developers or publishers, counting from 0. If omitted, it goes after the others."`
	IGDBCompanyID *uint64 `json:"igdb_company_id,omitempty" doc:"IGDB company to link the developer or publisher to. See GET /api/metadata/games." example:"9346"`
	Country       *string `json:"country,omitempty" pattern:"^[A-Z]{2}$" doc:"Where IGDB says the company is from, as an ISO 3166-1 two-letter code (see GET /api/metadata/games): given to the record when it has no country yet." example:"AU"`
}

// Resolve implements huma.ResolverWithPath.
func (b *newLookupBody) Resolve(_ huma.Context, prefix *huma.PathBuffer) []error {
	return validCountry(b.Country, prefix.With("country"))
}

// newGenreBody is a genre a game write names rather than numbers. The name
// has the same limits as POST /api/genres; its icon and colour are set from
// the genre's own page.
type newGenreBody struct {
	Name     string `json:"name" minLength:"1" maxLength:"100" pattern:"\\S" patternDescription:"more than blank space" doc:"Name of the genre." example:"Metroidvania"`
	Position *int   `json:"position,omitempty" minimum:"0" doc:"Position among the game's genres, counting from 0. Position 0 makes it the main one. If omitted, it goes after the others."`
}

func newGenres(bodies []newGenreBody) []repository.NewLookup {
	out := make([]repository.NewLookup, 0, len(bodies))
	for _, body := range bodies {
		out = append(out, repository.NewLookup{Name: strings.TrimSpace(body.Name), Position: body.Position})
	}
	return out
}

// companyLinkBody ties an existing developer or publisher to an IGDB company.
type companyLinkBody struct {
	ID            uint64  `json:"id" doc:"Id of the developer or publisher. Must exist." example:"3"`
	IGDBCompanyID uint64  `json:"igdb_company_id" doc:"IGDB company it stands for." example:"9346"`
	Country       *string `json:"country,omitempty" pattern:"^[A-Z]{2}$" doc:"Where IGDB says the company is from, as an ISO 3166-1 two-letter code (see GET /api/metadata/games): given to the record when it has no country yet, never in place of one it has." example:"AU"`
}

// Resolve implements huma.ResolverWithPath.
func (b *companyLinkBody) Resolve(_ huma.Context, prefix *huma.PathBuffer) []error {
	return validCountry(b.Country, prefix.With("country"))
}

// newPlatformBody is the platform a game write names rather than numbers.
type newPlatformBody struct {
	Name           string  `json:"name" minLength:"1" maxLength:"100" pattern:"\\S" patternDescription:"more than blank space" doc:"Name of the platform." example:"PS5"`
	IGDBPlatformID *uint64 `json:"igdb_platform_id,omitempty" doc:"IGDB platform to link the platform to. See GET /api/metadata/games." example:"167"`
}

// platformLinkBody ties an existing platform to an IGDB platform.
type platformLinkBody struct {
	ID             uint64 `json:"id" doc:"Id of the platform. Must exist." example:"2"`
	IGDBPlatformID uint64 `json:"igdb_platform_id" doc:"IGDB platform it stands for." example:"167"`
}

func newLookups(bodies []newLookupBody) []repository.NewLookup {
	out := make([]repository.NewLookup, 0, len(bodies))
	for _, body := range bodies {
		out = append(out, repository.NewLookup{
			Name:     strings.TrimSpace(body.Name),
			Position: body.Position,
			IGDBID:   body.IGDBCompanyID,
			Country:  valueOf(body.Country),
		})
	}
	return out
}

func companyLinks(bodies []companyLinkBody) []repository.IGDBLink {
	out := make([]repository.IGDBLink, 0, len(bodies))
	for _, body := range bodies {
		out = append(out, repository.IGDBLink{ID: body.ID, IGDBID: body.IGDBCompanyID, Country: valueOf(body.Country)})
	}
	return out
}

// valueOf is optional text as a plain string, empty for none.
func valueOf(text *string) string {
	if text == nil {
		return ""
	}
	return *text
}

func (b gameBody) newPlatform() *repository.NewLookup {
	if b.NewPlatform == nil {
		return nil
	}
	return &repository.NewLookup{Name: strings.TrimSpace(b.NewPlatform.Name), IGDBID: b.NewPlatform.IGDBPlatformID}
}

func (b gameBody) platformLinks() []repository.IGDBLink {
	if b.PlatformLink == nil {
		return nil
	}
	return []repository.IGDBLink{{ID: b.PlatformLink.ID, IGDBID: b.PlatformLink.IGDBPlatformID}}
}

// dateOnly keeps the date a time is written with, at midnight UTC: the date
// part of "2024-05-17T00:00:00+02:00" is the 17th, though in UTC it is still
// the 16th.
func dateOnly(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	date := service.NewDate(*t).Time
	return &date
}

// model turns the request body into the pair the repository expects.
func (b gameBody) model(id uint64) (*models.Game, repository.GameRelations) {
	return &models.Game{
			ID:             id,
			Title:          strings.TrimSpace(b.Title),
			Status:         b.Status,
			Position:       b.Position,
			Score:          b.Score,
			Notes:          service.CleanOptional(b.Notes),
			CoverImageURL:  b.CoverImageURL,
			CoverFocalX:    b.CoverFocalX,
			CoverFocalY:    b.CoverFocalY,
			CoverZoom:      b.CoverZoom,
			ReleaseDate:    dateOnly(b.ReleaseDate),
			ReleaseDateTBD: b.ReleaseDateTBD && b.ReleaseDate == nil,
			LoggedDate:     dateOnly(b.LoggedDate),
			PlatformID:     b.PlatformID,
			IGDBID:         b.IGDBID,
		}, repository.GameRelations{
			GenreIDs:       b.GenreIDs,
			DeveloperIDs:   b.DeveloperIDs,
			PublisherIDs:   b.PublisherIDs,
			NewGenres:      newGenres(b.NewGenres),
			NewDevelopers:  newLookups(b.NewDevelopers),
			NewPublishers:  newLookups(b.NewPublishers),
			DeveloperLinks: companyLinks(b.DeveloperLinks),
			PublisherLinks: companyLinks(b.PublisherLinks),
			NewPlatform:    b.newPlatform(),
			PlatformLinks:  b.platformLinks(),
		}
}

// bodyOf is the body of a PUT that leaves the game as it is.
func bodyOf(game *models.Game) gameBody {
	relations := repository.RelationsOf(game)
	return gameBody{
		Title:          game.Title,
		Status:         game.Status,
		Position:       game.Position,
		Score:          game.Score,
		Notes:          game.Notes,
		CoverImageURL:  game.CoverImageURL,
		CoverFocalX:    game.CoverFocalX,
		CoverFocalY:    game.CoverFocalY,
		CoverZoom:      game.CoverZoom,
		ReleaseDate:    game.ReleaseDate,
		ReleaseDateTBD: game.ReleaseDateTBD,
		LoggedDate:     game.LoggedDate,
		PlatformID:     game.PlatformID,
		IGDBID:         game.IGDBID,
		GenreIDs:       relations.GenreIDs,
		DeveloperIDs:   relations.DeveloperIDs,
		PublisherIDs:   relations.PublisherIDs,
	}
}

// GameRef is the path of the single-game operations.
//
// Ref is a string rather than a uint64 because it accepts either the game's
// numeric id or its slug (see internal/slug): resolveGame turns it into an
// id before anything touches the repository's id-keyed methods. Exported
// because Huma only reads the parameters of an embedded struct whose type is.
type GameRef struct {
	Ref string `path:"id" doc:"Id or slug of the game." example:"hollow-knight"`
}

type createGameInput struct {
	Body gameBody
}

type updateGameInput struct {
	GameRef
	Body gameBody
}

type patchGameInput struct {
	GameRef
	Body gamePatch
}

// resolveGame turns a GameRef's Ref, an id or a slug, into the numeric id
// the repository's Get/Update/Delete expect.
func resolveGame(ctx context.Context, repo *repository.GameRepository, ref string) (uint64, error) {
	id, err := repo.Resolve(ctx, ref)
	if err != nil {
		return 0, apiError(err, "no game with that id or slug")
	}
	return id, nil
}

type gameOutput struct {
	Body *models.Game
}

type gameListOutput struct {
	Body []models.Game
}

type gameStatsOutput struct {
	Body repository.GameStats
}

// listGamesInput: the same filters the table, the board
// and the calendar views need.
//
// Filters are plain values rather than pointers, which Huma does not support
// for parameters: an omitted filter arrives as the zero value, and zero is not
// a valid id or status, so it unambiguously means "no filter".
type listGamesInput struct {
	GameFilters

	// The sort values must stay in sync with repository.SortFields(), which a
	// test in this package checks.
	Sort  string `query:"sort" enum:"title,status,score,release_date,logged_date,created_at,updated_at" default:"title" doc:"Field to sort by."`
	Order string `query:"order" enum:"asc,desc" default:"asc" doc:"Sort direction."`
}

// statsGamesInput takes the same filters as the listing, so the aggregates
// always describe exactly the rows on screen.
type statsGamesInput struct {
	GameFilters
}

// GameFilters is the filters shared by the listing and the aggregates.
// Exported, as GameRef is, so that Huma reads it where it is embedded.
type GameFilters struct {
	Status      models.Status `query:"status" doc:"Keep only games in this status."`
	PlatformID  uint64        `query:"platform_id" doc:"Keep only games played on this platform." example:"1"`
	GenreID     uint64        `query:"genre_id" doc:"Keep only games with this genre." example:"1"`
	DeveloperID uint64        `query:"developer_id" doc:"Keep only games by this developer." example:"1"`
	PublisherID uint64        `query:"publisher_id" doc:"Keep only games from this publisher." example:"1"`
}

// filter builds the repository filter. A zero id or an empty status means
// the filter is not applied.
func (in GameFilters) filter() repository.GameFilter {
	filter := repository.GameFilter{}

	if in.Status != "" {
		filter.Status = &in.Status
	}
	if in.PlatformID != 0 {
		filter.PlatformID = &in.PlatformID
	}
	if in.GenreID != 0 {
		filter.GenreID = &in.GenreID
	}
	if in.DeveloperID != 0 {
		filter.DeveloperID = &in.DeveloperID
	}
	if in.PublisherID != 0 {
		filter.PublisherID = &in.PublisherID
	}

	return filter
}

// library returns the game repository for the account making the request.
//
// It is built per request rather than once at registration because a game
// repository is scoped to an owner: there is no such thing as "the" library,
// only somebody's.
func library(ctx context.Context, db *gorm.DB) (*repository.GameRepository, error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	return repository.NewGameRepository(db, user.ID), nil
}

// registerGames registers the operations of the main entity.
//
// Every one of them acts on the caller's own library and cannot see another
// account's games: an id belonging to somebody else is a 404, exactly like an
// id that never existed.
func registerGames(api huma.API, db *gorm.DB, deleted Deleted, imagesDir string) {
	huma.Register(api, huma.Operation{
		OperationID: "list-games",
		Method:      http.MethodGet,
		Path:        "/api/games",
		Summary:     "List games",
		Description: "Returns your games matching the filters, with their platform, genres, developers and publishers loaded.",
		Tags:        []string{"Games"},
		Errors:      []int{http.StatusUnauthorized, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *listGamesInput) (*gameListOutput, error) {
		repo, err := library(ctx, db)
		if err != nil {
			return nil, err
		}

		filter := input.filter()
		filter.Sort = input.Sort
		filter.Descending = input.Order == "desc"

		games, err := repo.List(ctx, filter)
		if err != nil {
			return nil, apiError(err, "no games found")
		}
		return &gameListOutput{Body: games}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-game-stats",
		Method:      http.MethodGet,
		Path:        "/api/games/stats",
		Summary:     "Get game statistics",
		Description: "Count, average score and logged-date range for your games matching the filters.",
		Tags:        []string{"Games"},
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, input *statsGamesInput) (*gameStatsOutput, error) {
		repo, err := library(ctx, db)
		if err != nil {
			return nil, err
		}

		filter := input.filter()

		stats, err := repo.Stats(ctx, filter)
		if err != nil {
			return nil, apiError(err, "no games found")
		}
		return &gameStatsOutput{Body: stats}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-game",
		Method:      http.MethodGet,
		Path:        "/api/games/{id}",
		Summary:     "Get a game",
		Tags:        []string{"Games"},
		Errors:      []int{http.StatusUnauthorized, http.StatusNotFound},
	}, func(ctx context.Context, input *GameRef) (*gameOutput, error) {
		repo, err := library(ctx, db)
		if err != nil {
			return nil, err
		}

		id, err := resolveGame(ctx, repo, input.Ref)
		if err != nil {
			return nil, err
		}

		game, err := repo.Get(ctx, id)
		if err != nil {
			return nil, apiError(err, "no game with that id")
		}
		return &gameOutput{Body: game}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "create-game",
		Method:        http.MethodPost,
		Path:          "/api/games",
		Summary:       "Create a game",
		Tags:          []string{"Games"},
		Metadata:      auth.AllowTokens(auth.AddGames),
		DefaultStatus: http.StatusCreated,
		Errors:        []int{http.StatusUnauthorized, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *createGameInput) (*gameOutput, error) {
		repo, err := library(ctx, db)
		if err != nil {
			return nil, err
		}

		game, relations := input.Body.model(0)
		if err := repo.Create(ctx, game, relations); err != nil {
			return nil, apiError(err, "no game with that id")
		}
		return reloadGame(ctx, repo, game.ID)
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-game",
		Method:      http.MethodPut,
		Path:        "/api/games/{id}",
		Summary:     "Replace a game",
		Description: "Overwrites every field: anything left out of the body is cleared, and the relations are replaced by the ids sent. " +
			"If cover_image_url names a stored image that no longer exists, the game keeps the cover it has.",
		Tags:     []string{"Games"},
		Metadata: auth.AllowTokens(auth.EditGames),
		Errors:   []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *updateGameInput) (*gameOutput, error) {
		repo, err := library(ctx, db)
		if err != nil {
			return nil, err
		}

		id, err := resolveGame(ctx, repo, input.Ref)
		if err != nil {
			return nil, err
		}

		game, relations := input.Body.model(id)
		if err := keepCover(ctx, repo, imagesDir, game); err != nil {
			return nil, apiError(err, "no game with that id")
		}
		if err := repo.Update(ctx, game, relations); err != nil {
			return nil, apiError(err, "no game with that id")
		}
		return reloadGame(ctx, repo, id)
	})

	huma.Register(api, huma.Operation{
		OperationID: "patch-game",
		Method:      http.MethodPatch,
		Path:        "/api/games/{id}",
		Summary:     "Change some fields of a game",
		Description: "Changes only the fields in the body. The other fields stay as they are, even if they were changed after you read the game. " +
			"A null clears a field that can be empty. " +
			"If cover_image_url names a stored image that no longer exists, the game keeps the cover it has.",
		Tags:     []string{"Games"},
		Metadata: auth.AllowTokens(auth.EditGames),
		Errors:   []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *patchGameInput) (*gameOutput, error) {
		repo, err := library(ctx, db)
		if err != nil {
			return nil, err
		}
		id, err := resolveGame(ctx, repo, input.Ref)
		if err != nil {
			return nil, err
		}

		err = db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			repo, err := library(ctx, tx)
			if err != nil {
				return err
			}
			stored, err := repo.GetForUpdate(ctx, id)
			if err != nil {
				return err
			}
			body := bodyOf(stored)
			if err := input.Body.applyTo(&body); err != nil {
				return err
			}
			game, relations := body.model(id)
			if err := keepCover(ctx, repo, imagesDir, game); err != nil {
				return err
			}
			return repo.Update(ctx, game, relations)
		}, repository.GameWrites)
		if err != nil {
			return nil, apiError(err, "no game with that id")
		}
		return reloadGame(ctx, repo, id)
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-game",
		Method:      http.MethodDelete,
		Path:        "/api/games/{id}",
		Summary:     "Delete a game",
		Description: "The game is moved to Deleted (see GET /api/deleted). The response gives the id of " +
			"the deleted item. To undo the deletion, use that id with POST " +
			"/api/deleted/{id}/restore.",
		Tags:     []string{"Games"},
		Metadata: auth.AllowTokens(auth.DeleteGames),
		Errors:   []int{http.StatusUnauthorized, http.StatusNotFound},
	}, func(ctx context.Context, input *GameRef) (*deleteOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		id, err := resolveGame(ctx, repository.NewGameRepository(db, user.ID), input.Ref)
		if err != nil {
			return nil, err
		}

		kept, err := service.DeleteGame(ctx, db, user.ID, id)
		if err != nil {
			return nil, apiError(err, "no game with that id")
		}
		deleted.purge(ctx, db)
		return newDeleteOutput(kept), nil
	})
}

// keepCover keeps the game's current cover when the one in the request no
// longer exists. Shrinking the stored images renames them, so a tab that was
// opened before that may still send the cover's old name.
func keepCover(ctx context.Context, repo *repository.GameRepository, imagesDir string, game *models.Game) error {
	if !imagefile.Missing(imagesDir, game.CoverImageURL) {
		return nil
	}
	stored, err := repo.Get(ctx, game.ID)
	if err != nil {
		return err
	}
	game.CoverImageURL = stored.CoverImageURL
	return nil
}

// reloadGame reads a game back after a write, so that created and updated
// games come back in exactly the shape a GET would return: with the platform
// and the relations loaded, and with the timestamps the database assigned.
func reloadGame(ctx context.Context, repo *repository.GameRepository, id uint64) (*gameOutput, error) {
	game, err := repo.Get(ctx, id)
	if err != nil {
		return nil, apiError(err, "no game with that id")
	}
	return &gameOutput{Body: game}, nil
}
