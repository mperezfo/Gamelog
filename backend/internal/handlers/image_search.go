package handlers

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/steamgriddb"
)

// SteamGridDB is what the image search needs from SteamGridDB.
// *steamgriddb.Client is the one in use; tests pass a fake.
type SteamGridDB interface {
	Search(ctx context.Context, title string) ([]steamgriddb.Game, error)
	Images(ctx context.Context, gameID uint64) ([]steamgriddb.Image, error)
}

type searchGameImagesInput struct {
	Source string `query:"source" required:"true" enum:"igdb,steamgriddb" doc:"Where to search: one of the image_sources in the response of GET /api/metadata/capabilities." example:"igdb"`
	Title  string `query:"title" maxLength:"255" doc:"Title to look the game up by. The response lists all the matches, so that a client can offer them, and has the images of the first one unless game_id is given. Required without game_id." example:"Resident Evil 4"`
	GameID uint64 `query:"game_id" doc:"The source's id for the game whose images to return, such as a game's igdb_id or the id of a match from an earlier search. If omitted, the first match for the title is used." example:"26192"`
}

type imageSearchGame struct {
	ID          uint64     `json:"id" doc:"The source's id for the game. Send it as game_id to search again for this game's images." example:"26192"`
	Name        string     `json:"name" doc:"Its title on the source." example:"Resident Evil 4"`
	ReleaseDate *time.Time `json:"release_date" doc:"Its release date on the source, RFC 3339 at midnight UTC, to tell remakes apart. Null when the source does not know it." example:"2023-03-24T00:00:00Z"`
}

type gameImage struct {
	URL      string `json:"url" doc:"URL of the full-size image, hosted by the source. The URL is not meant to be stored: import-image copies the image into the library." example:"https://images.igdb.com/igdb/image/upload/t_original/co6bo0.jpg"`
	ThumbURL string `json:"thumb_url" doc:"A smaller copy of the image, hosted by the source, to show in a list to choose from." example:"https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co6bo0.jpg"`
	Width    int    `json:"width" doc:"Width of the full-size image in pixels, 0 when the source does not say." example:"1200"`
	Height   int    `json:"height" doc:"Its height in pixels, 0 when the source does not say." example:"1600"`
	Kind     string `json:"kind" enum:"cover,artwork,grid,hero" doc:"What the image is. From IGDB: cover (box art) or artwork (other official art). From SteamGridDB: grid (library art, either portrait or landscape) or hero (page banner)." example:"cover"`
}

type searchGameImagesOutput struct {
	Body struct {
		Games  []imageSearchGame `json:"games" doc:"Games the title may refer to, most relevant first. Empty without a title."`
		GameID *uint64           `json:"game_id" doc:"The game the images are of. Null when the title matched nothing." example:"26192"`
		Images []gameImage       `json:"images" doc:"Its images, grouped by kind: IGDB's cover before its artworks, SteamGridDB's heroes before its grids, and among the grids the portrait ones first."`
	}
}

// imageSearchSource is one place cover images are searched for, behind the
// same two calls whatever its own API looks like.
type imageSearchSource struct {
	// id is how the API names it, in a request and in the capabilities.
	id string
	// name is how an error names it.
	name   string
	search func(ctx context.Context, title string) ([]imageSearchGame, error)
	images func(ctx context.Context, gameID uint64) ([]gameImage, error)
}

// imageSearchSources lists the sources the deployment is configured for, in
// the order a client offers them: SteamGridDB first, as it has many more
// images of a game to choose from than IGDB's one cover and few artworks.
func imageSearchSources(sources Sources) []imageSearchSource {
	var out []imageSearchSource
	if source := sources.SteamGridDB; source != nil {
		out = append(out, newImageSearchSource("steamgriddb", "SteamGridDB", source.Search, source.Images,
			func(game steamgriddb.Game) imageSearchGame {
				return imageSearchGame{ID: game.ID, Name: game.Name, ReleaseDate: game.ReleaseDate}
			}))
	}
	if source := sources.IGDB; source != nil {
		out = append(out, newImageSearchSource("igdb", "IGDB", source.Search, source.Images,
			func(game igdb.Game) imageSearchGame {
				return imageSearchGame{ID: game.ID, Name: game.Name, ReleaseDate: game.ReleaseDate}
			}))
	}
	return out
}

// newImageSearchSource adapts one service's own search and images, with game
// turning one of its games into the API's.
func newImageSearchSource[G any, I igdb.Image | steamgriddb.Image](
	id, name string,
	search func(context.Context, string) ([]G, error),
	images func(context.Context, uint64) ([]I, error),
	game func(G) imageSearchGame,
) imageSearchSource {
	return imageSearchSource{
		id:   id,
		name: name,
		search: func(ctx context.Context, title string) ([]imageSearchGame, error) {
			results, err := search(ctx, title)
			if err != nil {
				return nil, err
			}
			games := make([]imageSearchGame, 0, len(results))
			for _, result := range results {
				games = append(games, game(result))
			}
			return games, nil
		},
		images: func(ctx context.Context, gameID uint64) ([]gameImage, error) {
			results, err := images(ctx, gameID)
			if err != nil {
				return nil, err
			}
			out := make([]gameImage, 0, len(results))
			for _, result := range results {
				// Both services' images have the fields of the API's.
				out = append(out, gameImage(result))
			}
			return out, nil
		},
	}
}

// registerImageSearch registers the search for cover images, behind the
// cover's Search image button. Picking one goes through import-image, which
// copies it into the library.
func registerImageSearch(api huma.API, sources []imageSearchSource) {
	huma.Register(api, huma.Operation{
		OperationID: "search-game-images",
		Method:      http.MethodGet,
		Path:        "/api/metadata/images",
		Summary:     "Search for images of a game",
		Description: "Looks a game up on IGDB or SteamGridDB and returns its covers and other art. It also " +
			"returns the other games the title may refer to, so that a client can switch to one " +
			"of them. To know which of the two sources this deployment is configured for, see " +
			"`image_sources` in the response of GET /api/metadata/capabilities.",
		Tags: []string{"Metadata"},
		Errors: []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusUnprocessableEntity,
			http.StatusFailedDependency, http.StatusNotImplemented},
	}, func(ctx context.Context, input *searchGameImagesInput) (*searchGameImagesOutput, error) {
		var source *imageSearchSource
		for i := range sources {
			if sources[i].id == input.Source {
				source = &sources[i]
			}
		}
		if source == nil {
			name := map[string]string{"igdb": "IGDB", "steamgriddb": "SteamGridDB"}[input.Source]
			return nil, errSourceNotConfigured(name)
		}

		title := strings.TrimSpace(input.Title)
		if title == "" && input.GameID == 0 {
			return nil, huma.Error422UnprocessableEntity("a title or a game_id is required")
		}

		// One timeout for the whole search, as the frontend waits for the
		// whole of it (see searchTimeout).
		searchCtx, cancel := context.WithTimeout(ctx, searchTimeout)
		defer cancel()

		out := &searchGameImagesOutput{}
		out.Body.Games = []imageSearchGame{}
		out.Body.Images = []gameImage{}
		if title != "" {
			games, err := source.search(searchCtx, title)
			if err != nil {
				slog.Warn("searching "+source.name+" for images failed", "error", err)
				return nil, errSourceFailed(source.name)
			}
			out.Body.Games = games
		}

		gameID := input.GameID
		if gameID == 0 {
			if len(out.Body.Games) == 0 {
				return out, nil
			}
			gameID = out.Body.Games[0].ID
		}

		images, err := source.images(searchCtx, gameID)
		if errors.Is(err, igdb.ErrNotFound) {
			return nil, huma.Error404NotFound(source.name + " has no game with that id")
		}
		if err != nil {
			slog.Warn("reading a game's images on "+source.name+" failed", "id", gameID, "error", err)
			return nil, errSourceFailed(source.name)
		}
		out.Body.GameID = &gameID
		out.Body.Images = images
		return out, nil
	})
}
