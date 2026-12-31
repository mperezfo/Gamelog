// Package router defines the application's HTTP route tree.
package router

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/mcpserver"
)

// Version is the version of the API reported in the OpenAPI document. It is
// the contract's version, not the build's: bump it when the API changes.
const Version = "0.4.0"

// Title names the API in the OpenAPI document and on the page that reads it.
const Title = "Gamelog API"

// Paths of the API documentation. They live under /api like everything else
// the backend serves, so the Vite dev proxy and whatever
// serves the static frontend in production route them to the backend with no
// extra rule.
const (
	// OpenAPIPath is served with both a .json and a .yaml extension.
	OpenAPIPath = "/api/openapi"
	// DocsPath is the documentation page: Stoplight Elements reading the
	// document next door, with a console that issues real requests. It is
	// served by docs.go rather than by Huma, which renders the same component
	// but gives no say over how.
	DocsPath = "/api/docs"
	// SchemasPath serves each schema on its own, for editors and validators.
	SchemasPath = "/api/schemas"
)

// New builds the API router, around the outside services the deployment is
// configured for (see handlers.Sources).
//
// The backend serves /api/* only: the frontend is an independent static build,
// so nothing here serves files or templates.
func New(cfg config.Config, db *gorm.DB, authentication *auth.Service, sources handlers.Sources, version string) http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	// The client's address, which the request log shows and failed logins
	// are counted against. Behind the image's own Caddy every request comes
	// from loopback, and Caddy passes the client's address in X-Real-IP,
	// which it sets itself whatever the client sent (see Caddyfile): trusted
	// from there, and from there only. Anything else reaching the backend
	// directly is taken at its word, never at its headers.
	r.Use(clientAddress)
	r.Use(middleware.Logger)
	r.Use(recoverPanics)
	// SameSite=Lax keeps the session cookie from other sites, but another
	// app on the same host under another port is the same site. Refuses any
	// write a browser says comes from another origin (Sec-Fetch-Site, or
	// Origin against Host). Scripts, API tokens and the MCP server send
	// neither header, and go through.
	r.Use(http.NewCrossOriginProtection().Handler)
	r.Use(requestTimeout(RequestTimeout))

	// Huma owns the routes below this point: every operation is registered
	// against the OpenAPI description of the API, which is generated from the
	// same Go types that validate the requests (see the handlers package).
	api := humachi.New(r, openAPIConfig())
	images := imagefile.Storage{
		Dir:     cfg.ImagesDir,
		MaxSide: cfg.ImageMaxSide,
		MaxSize: cfg.ImageMaxSize,
		// One for every image the server decodes, whatever for.
		Budget: imagefile.NewBudget(),
	}
	handlers.Register(api, handlers.Deps{
		DB:      db,
		Auth:    authentication,
		Version: version,
		Images:  images,
		Sources: sources,
		ScheduledBackups: handlers.ScheduledBackups{
			Dir:       cfg.BackupDir,
			Retention: cfg.BackupRetention,
			Started:   time.Now(),
		},
		BackupMaxSize: cfg.BackupMaxSize,
		DeletedDays:   cfg.DeletedDays,
		Now:           time.Now,
	})

	// Outside Huma, since the page is ours. Left out, the route simply does
	// not exist: the documentation is what grants a stranger a console onto
	// the API, while the document next door only describes it.
	if cfg.DocsEnabled {
		r.Get(DocsPath, docsHandler())
	}

	// Outside Huma too: the MCP server speaks JSON-RPC, not REST, and has
	// its own way of describing itself to an assistant.
	r.Handle(mcpserver.Path, mcpserver.Handler(db, authentication, mcpserver.Options{
		Version:     version,
		DeletedDays: cfg.DeletedDays,
		IGDB:        sources.IGDB,
		SteamGridDB: sources.SteamGridDB,
		Images:      images,
	}))

	return r
}

// recoverPanics logs a panic with its stack, as chi's Recoverer does, and
// answers as any other failure of the server, where chi's answer is empty.
func recoverPanics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			failure := recover()
			if failure == nil {
				return
			}
			// Not a failure: how a handler cuts the connection on purpose.
			if failure == http.ErrAbortHandler {
				panic(failure)
			}
			answer := handlers.ServerFailure(fmt.Errorf("panic: %v", failure))
			middleware.PrintPrettyStack(failure)
			w.Header().Set("Content-Type", "application/problem+json")
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(answer)
		}()
		next.ServeHTTP(w, r)
	})
}

// RequestTimeout is how long a request may take before its context is
// cancelled and it is answered 504, except for the ones requestTimeout lets
// run.
const RequestTimeout = 30 * time.Second

// untimed are the requests that load a whole library, which requestTimeout
// leaves without a deadline: a backup carries every game and every image, an
// import every game, and both are written in one transaction that a large
// library cannot be expected to finish in the time any other request gets.
//
// Downloading a backup is left without one too, whether made on the spot or
// a scheduled one (see handlers.IsBackupDownload): it is one large file, to
// whatever connection, and making it reads every image.
var untimed = map[string]bool{
	http.MethodGet + " /api/backup":  true,
	http.MethodPost + " /api/backup": true,
	http.MethodPost + " /api/import": true,
}

// requestTimeout bounds every request to timeout, but those in untimed.
func requestTimeout(timeout time.Duration) func(http.Handler) http.Handler {
	bounded := middleware.Timeout(timeout)
	return func(next http.Handler) http.Handler {
		limited := bounded(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if untimed[r.Method+" "+r.URL.Path] || handlers.IsBackupDownload(r) {
				next.ServeHTTP(w, r)
				return
			}
			limited.ServeHTTP(w, r)
		})
	}
}

// openAPIConfig describes the API document itself.
func openAPIConfig() huma.Config {
	cfg := huma.DefaultConfig(Title, Version)

	cfg.OpenAPIPath = OpenAPIPath
	cfg.SchemasPath = SchemasPath

	// Without the hook that adds a $schema field to every response, a link to
	// its schema: nothing uses it, and Huma cannot add it to a type that embeds
	// one with methods, which it warned of on every start.
	cfg.CreateHooks = nil

	// An empty path keeps Huma from registering a documentation page of its
	// own: this application serves one it can steer, from docs.go.
	cfg.DocsPath = ""

	cfg.Info.Description = "REST API of Gamelog, a self-hosted game tracker.\n\n" +
		"Every path is relative to the origin serving this document, so the requests issued " +
		"from this page go to the same deployment you are reading it on.\n\n" +
		"Most requests need a session. The exceptions are logging in and out, the first-run " +
		"setup, using an invite link, getting back in with a recovery code, and the health " +
		"check. A session is an `HttpOnly` cookie that `POST /api/auth/login` sets. Once you " +
		"have logged in, the browser sends the cookie on its own, including with the requests " +
		"issued from this page.\n\n" +
		"A script or another service sends a personal API token instead, as `Authorization: " +
		"Bearer <token>` (see the API tokens tag). There is also an MCP server at `/api/mcp`, " +
		"for an AI assistant with a token of its own.\n\n" +
		"Each account sees only its own games, and only the genres, developers, publishers " +
		"and platforms it created."

	// No `servers` list on purpose: with none, a client resolves the paths
	// against the origin the document was served from. That is what makes the
	// same document correct in development, in a test deployment and in
	// production without a per-environment base URL.

	return cfg
}

// clientAddress stores the client's address for middleware.GetClientIP:
// X-Real-IP from loopback, where the image's Caddy runs, and the peer itself
// from anywhere else. A variable so that the test checks the very same one.
var clientAddress = middleware.ClientIPFromHeader("X-Real-IP", "127.0.0.0/8", "::1/128")
