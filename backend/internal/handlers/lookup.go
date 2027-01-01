package handlers

import (
	"context"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/country"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// lookupBody is the writable half of the four simple entities, which share
// the same shape and therefore the same operations.
//
// The name is capped at 100 characters, the shortest of the four columns
// (genres and platforms; developers and publishers allow 150). One shared
// limit keeps a single schema in the documentation and makes it impossible for
// a request to reach the database and fail there on length.
type lookupBody struct {
	Name string  `json:"name" minLength:"1" maxLength:"100" pattern:"\\S" patternDescription:"more than blank space" doc:"Name. Unique, and compared ignoring case and accents." example:"Metroidvania"`
	Icon *string `json:"icon,omitempty" maxLength:"100" doc:"Shown next to the name: an emoji, or \"tabler:<name>\", \"lucide:<name>\" or \"uix:<name>\" for one of the Tabler, Lucide or UIX icons the app draws (\"tabler:swords\"). Genres only. Blank space at the start and end is removed. Sending only blank space clears the icon." example:"🗺️"`
	// Icon has a column on genres only (migrations 00019 and 00022). The other
	// three accept it and ignore it.
	//
	// Country has a column on developers and publishers only (migration 00019),
	// in place of the icon. Genres and platforms accept it and ignore it.
	Country *string `json:"country,omitempty" pattern:"^[A-Z]{2}$" doc:"Where the developer or publisher is from, as an ISO 3166-1 two-letter code. Developers and publishers only." example:"JP"`
	// Color only has a column on platforms and genres (migrations 00003 and
	// 00023): developers and publishers accept it in the same shared body but
	// silently ignore it, the same trade-off made for icon and country: one
	// schema in the documentation rather than a near-duplicate endpoint per
	// entity.
	Color *string `json:"color,omitempty" pattern:"^#[0-9a-fA-F]{6}$" doc:"Hex colour of a platform, or of a genre's icon when it is one of the app's own icons rather than an emoji. Platforms and genres only." example:"#3b82f6"`
}

// RecordID is the path of the operations on one genre, developer, publisher
// or platform. Exported, as GameRef is, so that Huma reads it where it is
// embedded.
type RecordID struct {
	ID uint64 `path:"id" doc:"Id of the record." example:"1"`
}

type createLookupInput struct {
	Body lookupBody
}

type updateLookupInput struct {
	RecordID
	Body lookupBody
}

type lookupOutput[T repository.Lookup] struct {
	Body *T
}

type lookupListOutput[T repository.Lookup] struct {
	Body []T
}

// lookupMeta is the wording of one entity: everything that differs between
// /api/genres, /api/developers, /api/publishers and /api/platforms.
type lookupMeta struct {
	// singular names the entity in operation ids and error messages ("genre").
	singular string
	// plural is the path segment, and names the entity in the id and the summary
	// of the list operation ("genres").
	plural string
	// tag is the group the operations appear under in the documentation.
	tag string
	// igdb names what the entity links to on IGDB ("IGDB company"), or is
	// empty for an entity that links to nothing there.
	igdb string
}

type unlinkIGDBInput struct {
	RecordID
	IGDBID uint64 `path:"igdb_id" doc:"IGDB's id for the company or platform to unlink the record from." example:"9346"`
}

// registerLookups registers the CRUD of the four simple entities.
//
// Listing the games of one of them is not a route of its own: it is the
// genre_id, developer_id, publisher_id or platform_id filter of GET
// /api/games, which already has to support the same joins.
func registerLookups(api huma.API, db *gorm.DB, deleted Deleted) {
	registerLookup(api, db, deleted,
		lookupMeta{singular: "genre", plural: "genres", tag: "Genres"},
		func(id uint64, body lookupBody) models.Genre {
			return models.Genre{Record: models.Record{ID: id, Name: body.name()}, Icon: body.icon(), Color: body.Color}
		})

	registerLookup(api, db, deleted,
		lookupMeta{singular: "developer", plural: "developers", tag: "Developers", igdb: "IGDB company"},
		func(id uint64, body lookupBody) models.Developer {
			return models.Developer{Record: models.Record{ID: id, Name: body.name()}, Country: body.Country}
		})

	registerLookup(api, db, deleted,
		lookupMeta{singular: "publisher", plural: "publishers", tag: "Publishers", igdb: "IGDB company"},
		func(id uint64, body lookupBody) models.Publisher {
			return models.Publisher{Record: models.Record{ID: id, Name: body.name()}, Country: body.Country}
		})

	registerLookup(api, db, deleted,
		lookupMeta{singular: "platform", plural: "platforms", tag: "Platforms", igdb: "IGDB platform"},
		func(id uint64, body lookupBody) models.Platform {
			return models.Platform{Record: models.Record{ID: id, Name: body.name()}, Color: body.Color}
		})
}

// lookupRepo returns the repository for one entity, scoped to the account
// making the request, built per request, like library(), because a lookup
// repository is now scoped to an owner the same way a game repository is
// (see migration 00013).
func lookupRepo[T repository.Lookup](ctx context.Context, db *gorm.DB) (*repository.LookupRepository[T], error) {
	user, err := currentUser(ctx)
	if err != nil {
		return nil, err
	}
	return repository.NewLookupRepository[T](db, user.ID), nil
}

// name is the stored form of the submitted name.
func (b lookupBody) name() string { return strings.TrimSpace(b.Name) }

// icon is the stored form of the submitted icon.
func (b lookupBody) icon() *string { return service.CleanOptional(b.Icon) }

// Resolve implements huma.ResolverWithPath. It checks that the country, if the
// body has one, is a real one.
func (b *lookupBody) Resolve(_ huma.Context, prefix *huma.PathBuffer) []error {
	return validCountry(b.Country, prefix.With("country"))
}

// validCountry checks an optional country of a request body, which the
// schema only knows as two capital letters.
func validCountry(code *string, location string) []error {
	if code == nil || country.Valid(*code) {
		return nil
	}
	return []error{&huma.ErrorDetail{
		Location: location,
		Message:  "expected a country, as an ISO 3166-1 two-letter code",
		Value:    *code,
	}}
}

// registerLookup registers the five operations of one simple entity, and a
// sixth one to unlink it from IGDB if it can be linked there.
//
// build turns a request body into the entity, which is the only part that
// cannot be generic: Go has no way to set a field on a type parameter. The
// repository is built inside each handler rather than once here, since it is
// now scoped to the account making the request (see lookupRepo).
func registerLookup[T repository.Lookup](
	api huma.API,
	db *gorm.DB,
	deleted Deleted,
	meta lookupMeta,
	build func(id uint64, body lookupBody) T,
) {
	var (
		collection = "/api/" + meta.plural
		item       = collection + "/{id}"
		notFound   = "no " + meta.singular + " with that id"
		tags       = []string{meta.tag}
	)

	huma.Register(api, huma.Operation{
		OperationID: "list-" + meta.plural,
		Method:      http.MethodGet,
		Path:        collection,
		Summary:     "List " + meta.plural,
		Description: "Returns every " + meta.singular + " in your library, ordered by name.",
		Tags:        tags,
		Errors:      []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*lookupListOutput[T], error) {
		repo, err := lookupRepo[T](ctx, db)
		if err != nil {
			return nil, err
		}
		entities, err := repo.List(ctx)
		if err != nil {
			return nil, apiError(err, notFound)
		}
		return &lookupListOutput[T]{Body: entities}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-" + meta.singular,
		Method:      http.MethodGet,
		Path:        item,
		Summary:     "Get a " + meta.singular,
		Tags:        tags,
		Errors:      []int{http.StatusUnauthorized, http.StatusNotFound},
	}, func(ctx context.Context, input *RecordID) (*lookupOutput[T], error) {
		repo, err := lookupRepo[T](ctx, db)
		if err != nil {
			return nil, err
		}
		entity, err := repo.Get(ctx, input.ID)
		if err != nil {
			return nil, apiError(err, notFound)
		}
		return &lookupOutput[T]{Body: entity}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "create-" + meta.singular,
		Method:        http.MethodPost,
		Path:          collection,
		Summary:       "Create a " + meta.singular,
		Tags:          tags,
		DefaultStatus: http.StatusCreated,
		Errors:        []int{http.StatusUnauthorized, http.StatusConflict},
	}, func(ctx context.Context, input *createLookupInput) (*lookupOutput[T], error) {
		repo, err := lookupRepo[T](ctx, db)
		if err != nil {
			return nil, err
		}
		entity := build(0, input.Body)
		if err := repo.Create(ctx, &entity); err != nil {
			return nil, apiError(err, notFound)
		}
		return &lookupOutput[T]{Body: &entity}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-" + meta.singular,
		Method:      http.MethodPut,
		Path:        item,
		Summary:     "Replace a " + meta.singular,
		Description: "Overwrites every field: an icon or a country left out of the body is cleared.",
		Tags:        tags,
		Errors:      []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusConflict},
	}, func(ctx context.Context, input *updateLookupInput) (*lookupOutput[T], error) {
		repo, err := lookupRepo[T](ctx, db)
		if err != nil {
			return nil, err
		}
		entity := build(input.ID, input.Body)
		if err := repo.Update(ctx, &entity); err != nil {
			return nil, apiError(err, notFound)
		}
		return &lookupOutput[T]{Body: &entity}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-" + meta.singular,
		Method:      http.MethodDelete,
		Path:        item,
		Summary:     "Delete a " + meta.singular,
		Description: "Refused with 409 while any game still has the " + meta.singular + ", so that no game loses " +
			"it as a side effect. Remove the " + meta.singular + " from those games first.\n\n" +
			"The " + meta.singular + " is moved to Deleted (see GET /api/deleted). The response gives the id " +
			"of the deleted item. To undo the deletion, use that id with POST /api/deleted/{id}/restore.",
		Tags:   tags,
		Errors: []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusConflict},
	}, func(ctx context.Context, input *RecordID) (*deleteOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		kept, err := service.DeleteLookup[T](ctx, db, user.ID, input.ID)
		if err != nil {
			return nil, apiError(err, notFound)
		}
		deleted.purge(ctx, db)
		return newDeleteOutput(kept), nil
	})

	if meta.igdb == "" {
		return
	}
	huma.Register(api, huma.Operation{
		OperationID: "unlink-" + meta.singular + "-from-igdb",
		Method:      http.MethodDelete,
		Path:        item + "/igdb/{igdb_id}",
		Summary:     "Unlink a " + meta.singular + " from an " + meta.igdb,
		Description: "Removes the link between the " + meta.singular + " and that " + meta.igdb + ". While the link " +
			"exists, identifying a game on IGDB suggests the " + meta.singular + " for that " + meta.igdb + ". " +
			"Neither the " + meta.singular + " nor its games change.",
		Tags:          tags,
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized, http.StatusNotFound},
	}, func(ctx context.Context, input *unlinkIGDBInput) (*struct{}, error) {
		repo, err := lookupRepo[T](ctx, db)
		if err != nil {
			return nil, err
		}
		if err := repo.UnlinkIGDB(ctx, input.ID, input.IGDBID); err != nil {
			return nil, apiError(err, "no "+meta.singular+" with that id is linked to that "+meta.igdb)
		}
		return nil, nil
	})
}
