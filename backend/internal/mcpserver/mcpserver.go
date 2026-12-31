// Package mcpserver lets an AI assistant use a library through the Model
// Context Protocol, at /api/mcp.
//
// Its tools answer questions about the games of the account a personal API
// token belongs to, which any token can do. A tool that changes something, or
// helps to, is only there for the token of an assistant with that permission:
// any other token only reads here, whatever it can do in the rest of the API.
package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
)

// Path is where the server answers.
const Path = "/api/mcp"

// instructions are what an assistant is told about the server when it
// connects, before it calls anything.
const instructions = `Gamelog is a personal game library: the games one person wants, has in the backlog, is playing or has played.

Every game has one status: "wishlist" (wanted), "pending" (in the backlog, not started), "playing" or "played" (finished). A score goes from 0 to 10, with one decimal, and only played games have one. The logged date is when the game was started, logged or finished. A release date of "TBD" means the game is announced but not dated yet.

Start with library_overview: it gives the counts, and the exact names of the platforms, genres, developers and publishers that list_games filters by.`

// changing is what the instructions go on with when the token allows any
// change.
const changing = `

This connection can change the library. Change only what the owner asks for, one game at a time, and never fill in anything else on your own. When it is not clear which game they mean, ask them first. Afterwards, tell them what was done.`

// fillingIn is what the instructions go on with when the token can add games,
// and the server can look them up.
const fillingIn = `

When you add a game, look it up with search_igdb first and give add_game its igdb_id: the release date, the developers and the publishers are then filled in. If several results could be the game the owner means, such as a remake and its original, ask them which. If none is, add the game without it and say so.`

// dressing is what they go on with when the server can also look for covers.
const dressing = `

Choose a cover for the game you add too, with search_covers. It shows images of the game next to covers of the library: look at them, take the one closest to those covers in shape and style, and give it to add_game. A game without a cover is better than one with a cover that does not fit: then add it without one, and tell the owner why.`

// completing is what they go on with when the token can edit games, and there
// is anywhere to look for what they lack.
const completing = `

When the owner wants many games completed, such as a cover for every game without one, find them with list_games and its missing filter. Do 10 games at most, then stop: tell the owner what was done and how many games are left, and ask whether to go on.`

// instructionsFor are the instructions for what a token allows. What it does
// not allow is said too: an assistant asked for it can then say where to
// allow it, rather than look for a way around.
func (l library) instructionsFor(allowed models.TokenPermissions) string {
	var can strings.Builder
	var cannot []string
	for _, permission := range []struct {
		has             bool
		verb, explained string
	}{
		{allowed.CanAdd, "add", "add_game adds a game. Look for it with list_games first: it may be there already under a slightly different title."},
		{allowed.CanEdit, "edit", "edit_game changes a game. An edit cannot be undone, so tell the owner the old values it answers with."},
		{allowed.CanDelete, "delete", "delete_game deletes a game. Use it only when the owner asks for that game to be deleted, never to correct something. restore_game brings it back."},
	} {
		if permission.has {
			can.WriteString("\n\n" + permission.explained)
		} else {
			cannot = append(cannot, permission.verb)
		}
	}

	text := instructions
	if can.Len() > 0 {
		text += changing + can.String()
	}
	if allowed.CanAdd && l.IGDB != nil {
		text += fillingIn
	}
	if allowed.CanAdd && l.hasCovers() {
		text += dressing
	}
	if allowed.CanEdit && l.hasCovers() {
		text += completing
	}
	if len(cannot) > 0 {
		text += fmt.Sprintf("\n\nThis connection cannot %s games. If the owner asks for that, tell them that they can allow it for the token of an AI assistant, in Account > API tokens.", strings.Join(cannot, " or "))
	}
	return text
}

// Options is what the server is built from, besides the libraries and their
// accounts.
type Options struct {
	Version string
	// DeletedDays is how many days a deleted game is kept, as one deleted in
	// the app, 0 for until it is deleted by hand.
	DeletedDays int
	// IGDB and SteamGridDB are where games and their covers are looked up,
	// nil for one the server has no credentials for.
	IGDB        IGDB
	SteamGridDB SteamGridDB
	// Images is where covers are stored.
	Images imagefile.Storage
}

// hasCovers reports whether there is anywhere to look for a cover.
func (o Options) hasCovers() bool { return o.IGDB != nil || o.SteamGridDB != nil }

// Handler serves the MCP server, for the account of the API token each
// request carries.
//
// It is stateless: every request is answered on its own, with plain JSON, so
// nothing is kept in memory between requests and nothing streams through the
// proxy in front. It is also what makes a permission apply at once: each
// request gets the tools its token allows at that moment.
func Handler(db *gorm.DB, authentication *auth.Service, options Options) http.Handler {
	// The tools' input and output schemas, derived once rather than for the
	// server each request builds.
	schemas := mcp.NewSchemaCache()

	server := mcp.NewStreamableHTTPHandler(func(r *http.Request) *mcp.Server {
		token, ok := r.Context().Value(tokenKey{}).(*models.APIToken)
		if !ok {
			return nil
		}
		var allowed models.TokenPermissions
		if token.Assistant {
			allowed = token.TokenPermissions
		}
		return newServer(library{db: db, userID: token.UserID, Options: options}, allowed, schemas)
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

// tokenKey is the context key requireToken stores the request's token under.
type tokenKey struct{}

// requireToken lets through only a request with a valid API token, and
// answers any other exactly as the API answers a missing session.
func requireToken(authentication *auth.Service, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		scheme, secret, _ := strings.Cut(r.Header.Get("Authorization"), " ")
		if !strings.EqualFold(scheme, "Bearer") || secret == "" {
			unauthorised(w)
			return
		}
		_, token, err := authentication.ResolveAPIToken(r.Context(), strings.TrimSpace(secret))
		if err != nil {
			if errors.Is(err, auth.ErrNoSession) {
				unauthorised(w)
				return
			}
			slog.Error("the MCP server could not check an API token", "error", err)
			http.Error(w, "could not check the token", http.StatusInternalServerError)
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), tokenKey{}, token)))
	})
}

func unauthorised(w http.ResponseWriter) {
	w.Header().Set("WWW-Authenticate", "Bearer")
	http.Error(w, "an API token is required: create one on the Account page", http.StatusUnauthorized)
}

// newServer is the server for one account, with the tools that read and the
// ones it is allowed.
func newServer(lib library, allowed models.TokenPermissions, schemas *mcp.SchemaCache) *mcp.Server {
	server := mcp.NewServer(
		&mcp.Implementation{Name: "gamelog", Title: "Gamelog", Version: lib.Version},
		&mcp.ServerOptions{Instructions: lib.instructionsFor(allowed), SchemaCache: schemas},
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

	// Hints for the assistant's app, which may ask its owner before it runs
	// one. Nothing makes it, so none of this stands in for the permissions.
	yes, no := true, false
	if lib.IGDB != nil && (allowed.CanAdd || allowed.CanEdit) {
		mcp.AddTool(server, &mcp.Tool{
			Name:        "search_igdb",
			Title:       "Search IGDB",
			Description: "Looks a game up by its title on IGDB, a database of games, and changes nothing. Give the igdb_id of the right result to add_game or edit_game to fill the game in.",
			Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, OpenWorldHint: &yes},
		}, lib.searchIGDB)
	}
	if lib.hasCovers() && (allowed.CanAdd || allowed.CanEdit) {
		mcp.AddTool(server, &mcp.Tool{
			Name:        "search_covers",
			Title:       "Search covers",
			Description: "Shows images that could be the cover of a game without one, next to covers the library has, and changes nothing. It is for an assistant that can see images: give the address of the best one to add_game or edit_game.",
			Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, OpenWorldHint: &yes},
		}, lib.searchCovers)
	}
	if allowed.CanAdd {
		mcp.AddTool(server, &mcp.Tool{
			Name:        "add_game",
			Title:       "Add a game",
			Description: "Adds one game to the library. A title that is already there is refused. Give only what the owner said, or asked to be filled in.",
			Annotations: &mcp.ToolAnnotations{DestructiveHint: &no, OpenWorldHint: &no},
		}, lib.addGame)
	}
	if allowed.CanEdit {
		mcp.AddTool(server, &mcp.Tool{
			Name:        "edit_game",
			Title:       "Edit a game",
			Description: "Changes one game that is already in the library, by its slug or its exact title. Only the fields given change, and the rest stay as they are. To leave a field empty, name it in clear. It answers with what changed, before and after.",
			// Destructive, since a new value takes the place of the old one.
			Annotations: &mcp.ToolAnnotations{DestructiveHint: &yes, IdempotentHint: true, OpenWorldHint: &no},
		}, lib.editGame)
	}
	if allowed.CanDelete {
		mcp.AddTool(server, &mcp.Tool{
			Name:        "delete_game",
			Title:       "Delete a game",
			Description: "Deletes one game from the library, by its slug or its exact title. It is kept for a while: the answer says until when restore_game can bring it back.",
			Annotations: &mcp.ToolAnnotations{DestructiveHint: &yes, OpenWorldHint: &no},
		}, lib.deleteGame)
		mcp.AddTool(server, &mcp.Tool{
			Name:        "restore_game",
			Title:       "Restore a deleted game",
			Description: "Puts a deleted game back in the library as it was, by its exact title. If several were deleted with that title, the last one. A title that is in the library again is refused.",
			Annotations: &mcp.ToolAnnotations{DestructiveHint: &no, OpenWorldHint: &no},
		}, lib.restoreGame)
	}

	return server
}
