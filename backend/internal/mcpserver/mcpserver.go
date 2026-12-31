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

// Some clients give the model the descriptions of the tools, but not the
// instructions of the server. So each description says everything needed to use
// its tool well, even when the instructions say it too.

// statuses says what each status means, as the app's guide does.
const statuses = `Every game has one status. "wishlist" is wanted, not owned yet. "pending" is owned, not started yet. "playing" is in progress. "played" is finished, or abandoned. The owner has every game that is not in the wishlist.`

// wishlistDates says which wishlist games can already be bought. It is the same
// rule as isUnreleased in the frontend.
const wishlistDates = `A wishlist game with a release date still to come, or TBD, is not out yet: it cannot be bought or played. Any other wishlist game is out, and the owner has not bought it yet.`

// dateAndPlatform says what the logged date and the platform of a game mean.
const dateAndPlatform = `The logged date is usually the day the game was finished. The platform is the one the owner plays the game on, not every one it came out on.`

// instructions are what an assistant is told about the server when it
// connects, before it calls anything.
const instructions = `Gamelog is a personal game library: the games one person wants, owns or has played.

` + statuses + ` ` + wishlistDates + `

A score goes from 0 to 10, with one decimal. ` + dateAndPlatform + ` A release date of "TBD" means the game is announced but not dated yet.

Start with library_overview: it gives the number of games in each status, and the exact names of the platforms, genres, developers and publishers that list_games filters by.`

// changing is added to the instructions when the token allows any change.
const changing = `

This connection can change the library. Change only what the owner asks for, one game at a time, and never fill in anything else on your own. When it is not clear which game they mean, ask them first. After a change, tell them what was done.`

// fillingIn is added to the description of add_game when the server can look
// games up on IGDB.
const fillingIn = `

Look the game up with search_igdb before adding it, and give its igdb_id too: the release date, the developers and the publishers are then filled in. If several results could be the game the owner means, such as a remake and its original, ask them which. If no result is the game, add it without an igdb_id and say so.`

// dressing is added to the description of add_game when the server can look for
// covers.
const dressing = `

Choose a cover for the game too, with search_covers. It shows images of the game next to covers from the library: look at them, and take the image closest to those covers in shape and style. If no image fits, add the game without a cover and tell the owner why: no cover is better than one that does not fit.`

// completing is added to the description of edit_game when the server can look
// for covers.
const completing = `

When the owner wants missing details filled in for many games, such as a cover for every game without one, find the games with list_games and its "missing" filter. Do 10 games at most, then stop: tell the owner what was done and how many games are left, and ask whether to go on.`

// cropping is added to the description of edit_game.
const cropping = `

To correct the part of a cover that the lists show, look at the cover first: call view_covers with show_crop. Then send cover_crop without cover_url, and look at it again. At zoom 1, the crop of a wide cover can only move sideways, and the crop of a narrow one only up and down. To undo a change of crop, send the previous values. Only the owner can replace the cover itself, in the app.`

// instructionsFor returns the instructions for a token with these permissions.
func instructionsFor(allowed models.TokenPermissions) string {
	text := instructions
	if allowed.CanAdd || allowed.CanEdit || allowed.CanDelete {
		text += changing
	}
	return text + notAllowed(allowed)
}

// notAllowed returns a text that says which changes a token does not allow, or
// an empty string when it allows all of them. With that text, an assistant that
// is asked for a change it cannot make can say where to allow it, instead of
// looking for a workaround.
func notAllowed(allowed models.TokenPermissions) string {
	var cannot []string
	for _, permission := range []struct {
		has  bool
		verb string
	}{{allowed.CanAdd, "add"}, {allowed.CanEdit, "edit"}, {allowed.CanDelete, "delete"}} {
		if !permission.has {
			cannot = append(cannot, permission.verb)
		}
	}
	if len(cannot) == 0 {
		return ""
	}
	return fmt.Sprintf("\n\nThis connection cannot %s games. If the owner asks for that, tell them that they can allow it for the token of an AI assistant, in Account > API tokens.", strings.Join(cannot, " or "))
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
		&mcp.ServerOptions{Instructions: instructionsFor(allowed), SchemaCache: schemas},
	)

	readOnly := &mcp.ToolAnnotations{ReadOnlyHint: true}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "library_overview",
		Title:       "Library overview",
		Description: "How many games there are in each status, the average score of the played ones, the first and last logged dates (usually the day a game was finished), and every platform, genre, developer and publisher with how many games it has.\n\n" + statuses + notAllowed(allowed),
		Annotations: readOnly,
	}, lib.overview)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_games",
		Title:       "List games",
		Description: "The games, filtered and sorted, as a tab-separated table with a header line. Every filter is optional and they all apply together. Names are matched ignoring case and accents. Each game comes without its notes: get_game has them. To find what the owner wrote about something, use the \"notes\" filter, which looks in the notes of every game at once.\n\n" + statuses + " " + wishlistDates + "\n\n" + dateAndPlatform,
		Annotations: readOnly,
	}, lib.listGames)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_game",
		Title:       "Get a game",
		Description: "One game in full, notes included, by its slug or its exact title.\n\n" + statuses,
		Annotations: readOnly,
	}, lib.getGame)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "average_scores",
		Title:       "Average scores",
		Description: "The average score of the games of each genre, platform, developer, publisher or year, as a tab-separated table with the highest average first. Use it for questions such as \"which genre do I score highest?\", instead of working out averages from list_games. It only counts played games that have a score and a logged date. Say how many scored games are behind an average: one or two games say little about a genre.",
		Annotations: readOnly,
	}, lib.averageScores)
	mcp.AddTool(server, &mcp.Tool{
		Name:        "view_covers",
		Title:       "View covers",
		Description: "Shows the covers of 1 to 4 games as images, for an assistant that can see them. For more games, call it again.\n\nThe app's lists do not show the whole cover, only a 3:4 portrait crop of it. Each cover comes with its crop: x and y are the centre of the crop in the image, from 0 (left, top) to 1 (right, bottom), and zoom goes from 1 (the largest crop) to 3. To check what the lists cut off, set show_crop.",
		Annotations: readOnly,
	}, lib.viewCovers)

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
		description := "Adds one game to the library. A title that is already there is refused. Look for the game with list_games first: it may be there under a slightly different title. Give only the details that the owner mentioned or asked for.\n\n" + statuses
		if lib.IGDB != nil {
			description += fillingIn
		}
		if lib.hasCovers() {
			description += dressing
		}
		mcp.AddTool(server, &mcp.Tool{
			Name:        "add_game",
			Title:       "Add a game",
			Description: description,
			Annotations: &mcp.ToolAnnotations{DestructiveHint: &no, OpenWorldHint: &no},
		}, lib.addGame)
	}
	if allowed.CanEdit {
		description := "Changes one game that is already in the library, by its slug or its exact title. Change only what the owner asks for: the fields that are not given stay as they are. To empty a field, name it in \"clear\". The tool answers with what changed, before and after. An edit cannot be undone, so tell the owner the old values. If it is not clear which game they mean, ask first.\n\n" + statuses + cropping
		if lib.hasCovers() {
			description += completing
		}
		mcp.AddTool(server, &mcp.Tool{
			Name:        "edit_game",
			Title:       "Edit a game",
			Description: description,
			// Destructive, since a new value takes the place of the old one.
			Annotations: &mcp.ToolAnnotations{DestructiveHint: &yes, IdempotentHint: true, OpenWorldHint: &no},
		}, lib.editGame)
	}
	if allowed.CanDelete {
		mcp.AddTool(server, &mcp.Tool{
			Name:        "delete_game",
			Title:       "Delete a game",
			Description: "Deletes one game from the library, by its slug or its exact title. Use it only when the owner asks for that game to be deleted, never to correct something. If it is not clear which game they mean, ask first. A deleted game is kept for a while: the answer says until when restore_game can bring it back.",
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
