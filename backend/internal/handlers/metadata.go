package handlers

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// IGDB is what the metadata operations need from IGDB. *igdb.Client is the
// one in use; tests pass a fake rather than a whole IGDB.
type IGDB interface {
	Search(ctx context.Context, title string) ([]igdb.Game, error)
	CompanyURL(ctx context.Context, id uint64) (string, error)
	GameURL(ctx context.Context, id uint64) (string, error)
	PlatformURL(ctx context.Context, id uint64) (string, error)
	Companies(ctx context.Context, ids []uint64) ([]igdb.Company, error)
	Platforms(ctx context.Context, ids []uint64) ([]igdb.Platform, error)
	Images(ctx context.Context, gameID uint64) ([]igdb.Image, error)
	ReleaseDates(ctx context.Context, ids []uint64) ([]igdb.ReleaseDate, error)
}

type metadataCapabilitiesOutput struct {
	Body struct {
		Identify bool `json:"identify" doc:"Whether games can be looked up on IGDB, which needs the deployment to be configured with IGDB credentials."`
		// Never null: a client checks its length, not its presence.
		ImageSources []string `json:"image_sources" enum:"steamgriddb,igdb" doc:"Where cover images can be searched for (see search-game-images), in the order to offer them, the first one by default. Empty when the deployment is configured for neither."`
	}
}

type searchGameMetadataInput struct {
	Title string `query:"title" required:"true" minLength:"1" maxLength:"255" doc:"Title to look up." example:"Resident Evil 4"`
}

// gameCandidate is one IGDB game a title may refer to.
type gameCandidate struct {
	IGDBID uint64 `json:"igdb_id" doc:"IGDB's id for the game." example:"26192"`
	Name   string `json:"name" doc:"Title on IGDB." example:"Resident Evil 4"`
	// RFC 3339 at midnight UTC, the same shape as a game's release_date, so
	// that it can be written back as it is.
	ReleaseDate *time.Time `json:"release_date" doc:"First release date across every platform, RFC 3339. Null when IGDB does not know it." example:"2023-03-24T00:00:00Z"`
	// IGDB writes a release known only by its month, quarter or year as a
	// day at the end of it: this tells such a date apart.
	ReleaseDateExact bool                    `json:"release_date_exact" doc:"Whether IGDB knows the release date to the day, rather than only its month, quarter or year, which it gives as a day at the end of it."`
	Platforms        []service.PlatformMatch `json:"platforms" doc:"Platforms it was released on, each with the platform of the library it most likely is."`
	CoverURL         *string                 `json:"cover_url" doc:"Small cover hosted by IGDB, to tell candidates apart. Not meant to be stored: see the Images tag." example:"https://images.igdb.com/igdb/image/upload/t_cover_small/co6bo0.jpg"`
	Developers       []service.CompanyMatch  `json:"developers" doc:"Developers, each with the developer of the library it most likely is."`
	Publishers       []service.CompanyMatch  `json:"publishers" doc:"Publishers, each with the publisher of the library it most likely is."`
}

type listIGDBCompaniesInput struct {
	IDs []uint64 `query:"ids" required:"true" minItems:"1" maxItems:"50" doc:"IGDB's ids for the companies, comma-separated." example:"[70,1234]"`
}

type igdbCompany struct {
	ID   uint64 `json:"id" doc:"IGDB's id for the company." example:"70"`
	Name string `json:"name" doc:"Its name on IGDB." example:"Nintendo"`
}

type listIGDBCompaniesOutput struct {
	Body struct {
		Companies []igdbCompany `json:"companies" doc:"The companies, in the order asked for. An id IGDB does not know is left out."`
	}
}

type listIGDBPlatformsInput struct {
	IDs []uint64 `query:"ids" required:"true" minItems:"1" maxItems:"50" doc:"IGDB's ids for the platforms, comma-separated." example:"[6,167]"`
}

type igdbPlatform struct {
	ID           uint64 `json:"id" doc:"IGDB's id for the platform." example:"167"`
	Name         string `json:"name" doc:"Its name on IGDB." example:"PlayStation 5"`
	Abbreviation string `json:"abbreviation" doc:"Its short name on IGDB. Empty when IGDB has none." example:"PS5"`
}

type listIGDBPlatformsOutput struct {
	Body struct {
		Platforms []igdbPlatform `json:"platforms" doc:"The platforms, in the order asked for. An id IGDB does not know is left out."`
	}
}

type listIGDBReleaseDatesInput struct {
	IDs []uint64 `query:"ids" required:"true" minItems:"1" maxItems:"50" doc:"IGDB's ids for the games, comma-separated." example:"[26192,119171]"`
}

type igdbReleaseDate struct {
	IGDBID uint64 `json:"igdb_id" doc:"IGDB's id for the game." example:"26192"`
	// RFC 3339 at midnight UTC, the same shape as a game's release_date, so
	// that it can be written back as it is.
	ReleaseDate *time.Time `json:"release_date" doc:"First release date across every platform, RFC 3339. Null when IGDB does not know it to the day: only a month, a quarter, a year, or nothing." example:"2027-03-12T00:00:00Z"`
}

type listIGDBReleaseDatesOutput struct {
	Body struct {
		Games []igdbReleaseDate `json:"games" doc:"The games, in the order asked for. An id IGDB does not know is left out."`
	}
}

type igdbPageInput struct {
	ID uint64 `path:"id" doc:"IGDB's id for the record." example:"37"`
}

type igdbPageOutput struct {
	Status   int
	Location string `header:"Location" doc:"The record's page on igdb.com."`
}

// igdbPage is one kind of IGDB record whose page the API redirects to.
type igdbPage struct {
	operationID string
	path        string
	// noun names the record in the summary and the errors.
	noun        string
	description string
	url         func(source IGDB, ctx context.Context, id uint64) (string, error)
}

// igdbPages are the IGDB records a library refers to by id, and so has to
// be able to open the page of.
var igdbPages = []igdbPage{
	{
		operationID: "open-igdb-company",
		path:        "/api/metadata/companies/{id}/page",
		noun:        "company",
		description: "Redirects to the page of an IGDB company, such as the one a developer or publisher " +
			"is linked to (see its igdb_company_ids).",
		url: IGDB.CompanyURL,
	},
	{
		operationID: "open-igdb-platform",
		path:        "/api/metadata/platforms/{id}/page",
		noun:        "platform",
		description: "Redirects to the page of an IGDB platform, such as one a platform is linked to " +
			"(see its igdb_platform_ids).",
		url: IGDB.PlatformURL,
	},
	{
		operationID: "open-igdb-game",
		path:        "/api/metadata/games/{id}/page",
		noun:        "game",
		description: "Redirects to the page of an IGDB game, such as the one a game was identified as " +
			"(see its igdb_id).",
		url: IGDB.GameURL,
	},
}

type searchGameMetadataOutput struct {
	Body struct {
		Candidates []gameCandidate `json:"candidates" doc:"Games the title may refer to, most relevant first."`
	}
}

// searchTimeout bounds a whole search, renewing the token included. It stays
// under the frontend's own wait for an answer (see its api/client.ts), past
// which the app takes the server itself for unreachable.
const searchTimeout = 8 * time.Second

// registerMetadata registers the lookups of game metadata on IGDB, behind the
// game form's Identify button, and what this deployment can look up and
// where (see registerImageSearch for the images). A source is nil when the deployment has no credentials
// for it, in which case the capabilities say so and its operations answer 501.
//
// Neither failure answers 502 or 503, the statuses a gateway would use: the
// frontend reads those, from any endpoint, as the server being unreachable
// and switches to its offline mode, when only IGDB is.
func registerMetadata(api huma.API, db *gorm.DB, sources Sources) {
	source := sources.IGDB
	images := imageSearchSources(sources)

	huma.Register(api, huma.Operation{
		OperationID: "get-metadata-capabilities",
		Method:      http.MethodGet,
		Path:        "/api/metadata/capabilities",
		Summary:     "Which metadata lookups are available",
		Description: "Tells a client which of the metadata features this deployment is configured for, " +
			"so that it only offers the ones that work.",
		Tags:   []string{"Metadata"},
		Errors: []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*metadataCapabilitiesOutput, error) {
		out := &metadataCapabilitiesOutput{}
		out.Body.Identify = source != nil
		out.Body.ImageSources = make([]string, 0, len(images))
		for _, image := range images {
			out.Body.ImageSources = append(out.Body.ImageSources, image.id)
		}
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "search-game-metadata",
		Method:      http.MethodGet,
		Path:        "/api/metadata/games",
		Summary:     "Look a game up on IGDB",
		Description: "Searches IGDB for the games a title may refer to, with their release date, " +
			"platforms, developers and publishers. Each platform, developer and publisher comes with " +
			"the record of the caller's library it most likely is, to write back with a game's " +
			"developer_ids, new_developers and developer_links (and their publisher equivalents), " +
			"or platform_id, new_platform and platform_link.",
		Tags:   []string{"Metadata"},
		Errors: []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusFailedDependency, http.StatusNotImplemented},
	}, func(ctx context.Context, input *searchGameMetadataInput) (*searchGameMetadataOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		results, err := callIGDB(ctx, source, "searching IGDB", func(ctx context.Context) ([]igdb.Game, error) {
			return source.Search(ctx, strings.TrimSpace(input.Title))
		})
		if err != nil {
			return nil, err
		}

		developers, err := service.NewCompanyMatcher[models.Developer](ctx, db, user.ID)
		if err != nil {
			return nil, apiError(err, "")
		}
		publishers, err := service.NewCompanyMatcher[models.Publisher](ctx, db, user.ID)
		if err != nil {
			return nil, apiError(err, "")
		}
		platforms, err := service.NewPlatformMatcher(ctx, db, user.ID)
		if err != nil {
			return nil, apiError(err, "")
		}

		rememberSearchNames(ctx, db, results)

		out := &searchGameMetadataOutput{}
		out.Body.Candidates = make([]gameCandidate, 0, len(results))
		for _, result := range results {
			out.Body.Candidates = append(out.Body.Candidates, gameCandidate{
				IGDBID:           result.ID,
				Name:             result.Name,
				ReleaseDate:      result.ReleaseDate,
				ReleaseDateExact: result.ReleaseDateExact,
				Platforms:        platforms.MatchAll(result.Platforms),
				CoverURL:         result.CoverURL,
				Developers:       developers.MatchAll(result.Developers),
				Publishers:       publishers.MatchAll(result.Publishers),
			})
		}
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-igdb-companies",
		Method:      http.MethodGet,
		Path:        "/api/metadata/companies",
		Summary:     "Name IGDB companies",
		Description: "Returns the names of IGDB companies by id, as IGDB has them now, such as those a " +
			"developer or publisher is linked to (see its igdb_company_ids). The names its igdb_names " +
			"carries are the server's copy, and this brings them up to date.",
		Tags: []string{"Metadata"},
		Errors: []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusFailedDependency,
			http.StatusNotImplemented},
	}, func(ctx context.Context, input *listIGDBCompaniesInput) (*listIGDBCompaniesOutput, error) {
		companies, err := callIGDB(ctx, source, "naming IGDB companies", func(ctx context.Context) ([]igdb.Company, error) {
			return source.Companies(ctx, input.IDs)
		})
		if err != nil {
			return nil, err
		}

		out := &listIGDBCompaniesOutput{}
		out.Body.Companies = make([]igdbCompany, 0, len(companies))
		names := make([]models.IGDBName, 0, len(companies))
		for _, company := range companies {
			out.Body.Companies = append(out.Body.Companies, igdbCompany{ID: company.ID, Name: company.Name})
			names = append(names, models.IGDBName{ID: company.ID, Name: company.Name})
		}
		rememberIGDBNames(ctx, db, repository.IGDBCompany, names)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-igdb-release-dates",
		Method:      http.MethodGet,
		Path:        "/api/metadata/release-dates",
		Summary:     "Read release dates from IGDB",
		Description: "Returns the release dates IGDB has now for games, by IGDB id, such as those of " +
			"unreleased games of the library (see a game's igdb_id), whose dates move until they are out. " +
			"Nothing of the library is written: comparing them with its own dates, and applying one, is up to " +
			"the client. The server's copy of the games' names (see a game's igdb_name) is brought up to date.",
		Tags: []string{"Metadata"},
		Errors: []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusFailedDependency,
			http.StatusNotImplemented},
	}, func(ctx context.Context, input *listIGDBReleaseDatesInput) (*listIGDBReleaseDatesOutput, error) {
		dates, err := callIGDB(ctx, source, "reading IGDB release dates", func(ctx context.Context) ([]igdb.ReleaseDate, error) {
			return source.ReleaseDates(ctx, input.IDs)
		})
		if err != nil {
			return nil, err
		}

		out := &listIGDBReleaseDatesOutput{}
		out.Body.Games = make([]igdbReleaseDate, 0, len(dates))
		names := make([]models.IGDBName, 0, len(dates))
		for _, date := range dates {
			out.Body.Games = append(out.Body.Games, igdbReleaseDate{IGDBID: date.GameID, ReleaseDate: date.Date})
			names = append(names, models.IGDBName{ID: date.GameID, Name: date.Name})
		}
		// A game that is not out yet is the one whose name may still change
		// (a working title), so its name is brought up to date along with
		// its date.
		rememberIGDBNames(ctx, db, repository.IGDBGame, names)
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-igdb-platforms",
		Method:      http.MethodGet,
		Path:        "/api/metadata/platforms",
		Summary:     "Name IGDB platforms",
		Description: "Returns the names of IGDB platforms by id, as IGDB has them now, such as those a " +
			"platform is linked to (see its igdb_platform_ids). The names its igdb_names carries are the " +
			"server's copy, and this brings them up to date.",
		Tags: []string{"Metadata"},
		Errors: []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusFailedDependency,
			http.StatusNotImplemented},
	}, func(ctx context.Context, input *listIGDBPlatformsInput) (*listIGDBPlatformsOutput, error) {
		platforms, err := callIGDB(ctx, source, "naming IGDB platforms", func(ctx context.Context) ([]igdb.Platform, error) {
			return source.Platforms(ctx, input.IDs)
		})
		if err != nil {
			return nil, err
		}

		out := &listIGDBPlatformsOutput{}
		out.Body.Platforms = make([]igdbPlatform, 0, len(platforms))
		names := make([]models.IGDBName, 0, len(platforms))
		for _, platform := range platforms {
			out.Body.Platforms = append(out.Body.Platforms,
				igdbPlatform{ID: platform.ID, Name: platform.Name, Abbreviation: platform.Abbreviation})
			names = append(names, models.IGDBName{ID: platform.ID, Name: platform.Name})
		}
		rememberIGDBNames(ctx, db, repository.IGDBPlatform, names)
		return out, nil
	})

	for _, page := range igdbPages {
		huma.Register(api, huma.Operation{
			OperationID: page.operationID,
			Method:      http.MethodGet,
			Path:        page.path,
			Summary:     "Open a " + page.noun + "'s page on IGDB",
			Description: page.description + " IGDB addresses its pages by name rather than by id, " +
				"so this is the way to reach one from an id alone.",
			Tags:          []string{"Metadata"},
			DefaultStatus: http.StatusFound,
			Errors: []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusFailedDependency,
				http.StatusNotImplemented},
		}, func(ctx context.Context, input *igdbPageInput) (*igdbPageOutput, error) {
			url, err := callIGDB(ctx, source, "looking an IGDB "+page.noun+" up", func(ctx context.Context) (string, error) {
				return page.url(source, ctx, input.ID)
			})
			if errors.Is(err, igdb.ErrNotFound) {
				return nil, huma.Error404NotFound("IGDB has no " + page.noun + " with that id")
			}
			if err != nil {
				return nil, err
			}
			return &igdbPageOutput{Status: http.StatusFound, Location: url}, nil
		})
	}
}

// callIGDB makes one call to IGDB for an operation: 501 when the deployment
// has no IGDB, the call bounded by searchTimeout, and a failure logged and
// answered 424. igdb.ErrNotFound is returned as it is, for the operation to
// answer.
func callIGDB[T any](ctx context.Context, source IGDB, what string, call func(context.Context) (T, error)) (T, error) {
	var zero T
	if source == nil {
		return zero, errSourceNotConfigured("IGDB")
	}
	ctx, cancel := context.WithTimeout(ctx, searchTimeout)
	defer cancel()
	result, err := call(ctx)
	if errors.Is(err, igdb.ErrNotFound) {
		return zero, err
	}
	if err != nil {
		slog.Warn(what+" failed", "error", err)
		return zero, errSourceFailed("IGDB")
	}
	return result, nil
}

// rememberSearchNames keeps the names of the games, companies and
// platforms a search came back with, so that whichever of them a game write
// then links to is named from the start.
func rememberSearchNames(ctx context.Context, db *gorm.DB, results []igdb.Game) {
	var games []models.IGDBName
	var companies []models.IGDBName
	var platforms []models.IGDBName
	for _, result := range results {
		games = append(games, models.IGDBName{ID: result.ID, Name: result.Name})
		for _, company := range slices.Concat(result.Developers, result.Publishers) {
			companies = append(companies, models.IGDBName{ID: company.ID, Name: company.Name})
		}
		for _, platform := range result.Platforms {
			platforms = append(platforms, models.IGDBName{ID: platform.ID, Name: platform.Name})
		}
	}
	rememberIGDBNames(ctx, db, repository.IGDBGame, games)
	rememberIGDBNames(ctx, db, repository.IGDBCompany, companies)
	rememberIGDBNames(ctx, db, repository.IGDBPlatform, platforms)
}

// rememberIGDBNames keeps names IGDB has just given (see migration 00021).
// A failure is only logged: the answer the names came with is still good,
// and the copy is caught up the next time IGDB is asked.
func rememberIGDBNames(ctx context.Context, db *gorm.DB, kind repository.IGDBKind, names []models.IGDBName) {
	if err := repository.SaveIGDBNames(ctx, db, kind, names); err != nil {
		slog.Warn("keeping the names IGDB gave failed", "kind", kind, "error", err)
	}
}

// errSourceNotConfigured and errSourceFailed are the two ways an operation
// that needs an outside service fails through no fault of the request. See
// registerMetadata for why neither is a 502 or a 503.
func errSourceNotConfigured(name string) error {
	return huma.NewError(http.StatusNotImplemented, name+" is not configured on this deployment")
}

func errSourceFailed(name string) error {
	return huma.NewError(http.StatusFailedDependency, name+" could not be reached, or did not answer")
}
