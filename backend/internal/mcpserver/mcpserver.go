// Package mcpserver lets an AI assistant read a library through the Model
// Context Protocol, at /api/mcp.
//
// It only ever reads: its tools answer questions about the games of the
// account a personal API token belongs to, and there is no tool that changes
// anything. Any token is accepted for that reason, a read-only one or a full
// one.
package mcpserver

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/models"
)

// Path is where the server answers.
const Path = "/api/mcp"

// instructions are what an assistant is told about the server when it
// connects, before it calls anything.
const instructions = `Gamelog is a personal game library: the games one person wants, has in the backlog, is playing or has played.

Every game has one status: "wishlist" (wanted), "pending" (in the backlog, not started), "playing" or "played" (finished). A score goes from 0 to 10, with one decimal, and only played games have one. The logged date is when the game was started, logged or finished. A release date of "TBD" means the game is announced but not dated yet.

Start with library_overview: it gives the counts, and the exact names of the platforms, genres, developers and publishers that list_games filters by.`

// Handler serves the MCP server, for the account of the API token each
// request carries.
//
// It is stateless: every request is answered on its own, with plain JSON, so
// nothing is kept in memory between requests and nothing streams through the
// proxy in front.
func Handler(db *gorm.DB, authentication *auth.Service, version string) http.Handler {
	// The tools' input and output schemas, derived once rather than for the
	// server each request builds.
	schemas := mcp.NewSchemaCache()

	server := mcp.NewStreamableHTTPHandler(func(r *http.Request) *mcp.Server {
		user, ok := r.Context().Value(userKey{}).(*models.User)
		if !ok {
			return nil
		}
		return newServer(library{db: db, userID: user.ID}, version, schemas)
	}, &mcp.StreamableHTTPOptions{
		Stateless:    true,
		JSONResponse: true,
		// The SDK refuses a request that reaches it on a loopback address
		// with another host name, against DNS rebinding. Behind the image's
		// Caddy every request does, so that would refuse them all. What
		// guards this endpoint is the token each request carries, not where
		// it comes from: no cookie is ever read here, so a page a browser
		// visits has nothing it could borrow.
		DisableLocalhostProtection: true,
	})

	return requireToken(authentication, server)
}

// userKey is where requireToken leaves the token's account.
type userKey struct{}

// requireToken lets through only a request with a valid API token, and
// answers any other exactly as the API answers a missing session.
func requireToken(authentication *auth.Service, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		scheme, token, _ := strings.Cut(r.Header.Get("Authorization"), " ")
		if !strings.EqualFold(scheme, "Bearer") || token == "" {
			unauthorised(w)
			return
		}
		user, _, err := authentication.ResolveAPIToken(r.Context(), strings.TrimSpace(token))
		if err != nil {
			if errors.Is(err, auth.ErrNoSession) {
				unauthorised(w)
				return
			}
			http.Error(w, "could not check the token", http.StatusInternalServerError)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userKey{}, user)))
	})
}

func unauthorised(w http.ResponseWriter) {
	w.Header().Set("WWW-Authenticate", "Bearer")
	http.Error(w, "an API token is required: create one on the Account page", http.StatusUnauthorized)
}

// newServer is the server for one account, with its three tools.
func newServer(lib library, version string, schemas *mcp.SchemaCache) *mcp.Server {
	server := mcp.NewServer(
		&mcp.Implementation{Name: "gamelog", Title: "Gamelog", Version: version},
		&mcp.ServerOptions{Instructions: instructions, SchemaCache: schemas},
	)

	readOnly := &mcp.ToolAnnotations{ReadOnlyHint: true}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "library_overview",
		Title:       "Library overview",
		Description: "How many games there are in each status, the average score of the played ones, the first and last logged dates, and every platform, genre, developer and publisher with how many games it has.",
		Annotations: readOnly,
	}, lib.overview)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_games",
		Title:       "List games",
		Description: "The games, filtered and sorted, as a tab-separated table with a header line. Every filter is optional and they all apply together. Names are matched ignoring case and accents. Each game comes without its notes: get_game has them.",
		Annotations: readOnly,
	}, lib.listGames)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_game",
		Title:       "Get a game",
		Description: "One game in full, notes included, by its slug or its exact title.",
		Annotations: readOnly,
	}, lib.getGame)

	return server
}
