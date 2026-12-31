// Package handlers contains the HTTP controllers for the API.
//
// Operations are registered with Huma, which derives the OpenAPI 3.1 document
// from the Go types in this package: the parameters, schemas and status codes
// in the published documentation are the ones the code actually validates and
// returns, so documentation and behaviour cannot drift apart. There is no
// generated file to keep in sync and no build step: the spec is built from
// the same types at startup.
package handlers

import (
	"context"
	"crypto/rand"
	"errors"
	"log/slog"
	"net/http"
	"reflect"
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

// Register wires every operation of the API onto api.
//
// Paths are written in full, including the /api prefix: the backend serves
// nothing outside it, so the prefix belongs to the operation rather than to a
// mounted sub-router, and the OpenAPI document then describes the same paths
// the frontend and the reverse proxy use.
//
// Deps says what the operations work with.
func Register(api huma.API, deps Deps) {
	db, authentication := deps.DB, deps.Auth
	deleted := Deleted{Days: deps.DeletedDays, Now: deps.Now}

	// Schema aliases have to be registered before the first operation, since
	// Huma builds each schema as the operation using it is registered.
	api.OpenAPI().Components.Schemas.RegisterTypeAlias(
		reflect.TypeFor[models.Status](),
		reflect.TypeFor[statusSchema](),
	)

	// Before the first operation too: huma.Register wraps each handler in the
	// middlewares the API holds at that moment, so one added afterwards would
	// silently not run for anything already registered.
	//
	// An operation that declares no access level gets auth.AccessUser, so a
	// route added here without a thought about authentication is protected
	// rather than open.
	api.UseMiddleware(auth.Middleware(api, authentication))

	registerHealth(api, db, deps.Version)
	registerAuth(api, authentication, deps.Images.Dir)
	registerInvites(api, authentication)
	registerRecovery(api, authentication)
	registerUsers(api, authentication, deps.ScheduledBackups.Dir)
	registerAPITokens(api, authentication)
	registerGames(api, db, deleted, deps.Images.Dir)
	registerLookups(api, db, deleted)
	registerDeleted(api, db, deleted)
	// One for every image the server decodes, whatever for.
	budget := imagefile.NewBudget()
	registerPortability(api, db, deps.Images, budget, deps.BackupMaxSize, deps.ScheduledBackups.Dir)
	registerScheduledBackups(api, deps.ScheduledBackups, deps.BackupMaxSize, deps.Now)
	registerImages(api, deps.Images, budget, deps.Sources.ImageClient)
	registerMetadata(api, db, deps.Sources)
	registerImageSearch(api, imageSearchSources(deps.Sources))
}

// Deps is what the API is built from.
type Deps struct {
	DB   *gorm.DB
	Auth *auth.Service
	// Version is the build's, which the health check reports.
	Version string
	Images  Images
	Sources Sources
	// ScheduledBackups is how the server takes backups on its own.
	ScheduledBackups ScheduledBackups
	// BackupMaxSize is the largest backup a restore takes, in bytes, 0 for
	// any size.
	BackupMaxSize int64
	// DeletedDays is how many days a deleted game or record is kept to be
	// restored, 0 for until it is deleted by hand.
	DeletedDays int
	// Now is the clock.
	Now func() time.Time
}

// Images is where the API keeps the images it stores, and how large.
type Images struct {
	Dir string
	// MaxSide is how long the longer side of a stored image is at most, 0
	// for no limit (see imagefile.Normalize).
	MaxSide int
	// MaxSize is the largest upload taken, in bytes.
	MaxSize int64
}

// Sources are the outside services the API looks games and their images up
// on. A service is nil when the deployment is not configured for it, and the
// operations that need it say so rather than fail.
type Sources struct {
	// IGDB is behind the game form's Identify button, and is one of the
	// places cover images are searched for.
	IGDB IGDB
	// SteamGridDB is the other place cover images are searched for.
	SteamGridDB SteamGridDB
	// ImageClient downloads the image picked in a search, which only ever
	// comes from one of the hosts in importHosts. Nil uses a client of its
	// own; tests pass one that answers for those hosts.
	ImageClient *http.Client
}

// statusSchema documents models.Status as an enum whose values come from
// models.Statuses(), so requests, responses and documentation all follow the
// single source of truth in the models package.
//
// It lives here, registered as a schema alias, rather than as a method on
// models.Status, to keep the models package free of any dependency on the API
// framework.
type statusSchema string

// Schema implements huma.SchemaProvider.
func (statusSchema) Schema(huma.Registry) *huma.Schema {
	statuses := models.Statuses()
	values := make([]any, 0, len(statuses))
	for _, status := range statuses {
		values = append(values, string(status))
	}

	return &huma.Schema{
		Type:        huma.TypeString,
		Title:       "Status",
		Description: "Lifecycle stage of a game, in Kanban column order.",
		Enum:        values,
	}
}

// ServerError is what a response says about a failure of the server: what
// went wrong is for the log.
const ServerError = "something went wrong on the server"

// ServerFailure logs what made the server fail, and returns the answer to
// the request: ServerError, with a code in its `instance` that the line of
// the log has too. The code is random, so it says nothing to whoever cannot
// read the log.
func ServerFailure(cause error) huma.StatusError {
	code := strings.ToLower(rand.Text()[:6])
	slog.Error("unexpected error while serving a request", "error", cause, "code", code)
	return &huma.ErrorModel{
		Title:    http.StatusText(http.StatusInternalServerError),
		Status:   http.StatusInternalServerError,
		Detail:   ServerError,
		Instance: code,
	}
}

// Huma answers an error that is not one of its own with the error's text,
// which is written for the log. Any 500 is answered with ServerFailure
// instead. Set once, before any request is served.
func init() {
	newError := huma.NewErrorWithContext
	huma.NewErrorWithContext = func(ctx huma.Context, status int, msg string, errs ...error) huma.StatusError {
		if status != http.StatusInternalServerError {
			return newError(ctx, status, msg, errs...)
		}
		if len(errs) == 0 {
			return ServerFailure(errors.New(msg))
		}
		return ServerFailure(errors.Join(errs...))
	}
}

// statusClientClosedRequest is the status nginx gives a request whose client
// left before the answer, which has no standard one.
const statusClientClosedRequest = 499

// apiError maps the repository's, the services' and authentication's errors
// onto HTTP responses. notFound is what to say when the row asked for does
// not exist, or empty where none is asked for.
//
// It is the single place that decides which failures are the client's fault:
// anything unrecognised is logged and reported as a 500 with no detail, so
// driver and SQL messages never reach the response body.
func apiError(err error, notFound string) error {
	switch {
	case errors.Is(err, repository.ErrNotFound) && notFound != "":
		return huma.Error404NotFound(notFound)
	case errors.Is(err, repository.ErrDuplicate):
		return huma.Error409Conflict("another item already uses that name")
	case errors.Is(err, repository.ErrInUse):
		return huma.Error409Conflict("a game still uses it, so it cannot be deleted")
	case errors.Is(err, repository.ErrInvalidReference):
		// The driver's message names tables and constraints, so it is logged
		// rather than returned.
		slog.Info("rejected a write pointing at a missing row", "error", err)
		return huma.Error422UnprocessableEntity("a platform, genre, developer or publisher id does not exist")
	case errors.Is(err, repository.ErrInvalidSort):
		return huma.Error422UnprocessableEntity(err.Error())
	case errors.As(err, new(*service.RestoreConflictError)):
		return huma.Error409Conflict(err.Error())
	case errors.Is(err, auth.ErrAlreadySetUp):
		return huma.Error409Conflict("this deployment already has accounts")
	case errors.Is(err, auth.ErrUnknownInvite):
		return huma.Error404NotFound(err.Error())
	case errors.Is(err, auth.ErrExpiredInvite):
		return huma.Error410Gone(err.Error())
	case errors.Is(err, auth.ErrHasPassword):
		return huma.Error409Conflict(err.Error())
	case errors.Is(err, auth.ErrWeakPassword):
		return huma.Error422UnprocessableEntity(err.Error())
	case errors.Is(err, context.Canceled):
		// The browser left before the answer: nothing failed, and nobody is
		// there to read this.
		return huma.NewError(statusClientClosedRequest, "the request was cancelled")
	default:
		return ServerFailure(err)
	}
}
