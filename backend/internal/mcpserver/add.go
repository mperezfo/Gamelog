package mcpserver

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/models"
)

// --- add_game ---

// addGameInput: a field left out, or blank, is one the game does not have.
type addGameInput struct {
	Title         string   `json:"title" jsonschema:"The game's own title, in full."`
	Status        string   `json:"status" jsonschema:"wishlist, pending, playing or played. Ask the owner if it is not clear."`
	Score         *float64 `json:"score,omitempty" jsonschema:"From 0 to 10, with one decimal."`
	Notes         string   `json:"notes,omitempty"`
	Platform      string   `json:"platform,omitempty" jsonschema:"The name of the platform the owner plays the game on."`
	Genres        []string `json:"genres,omitempty" jsonschema:"By name, the main one first."`
	Developers    []string `json:"developers,omitempty" jsonschema:"By name."`
	Publishers    []string `json:"publishers,omitempty" jsonschema:"By name."`
	ReleaseDate   string   `json:"release_date,omitempty" jsonschema:"YYYY-MM-DD, or TBD for a game announced but not dated yet."`
	LoggedDate    string   `json:"logged_date,omitempty" jsonschema:"YYYY-MM-DD: usually the day it was finished."`
	IGDBID        uint64   `json:"igdb_id,omitempty" jsonschema:"From search_igdb: links the game to that one, and takes from it the release date, the developers and the publishers that are left out."`
	CoverURL      string   `json:"cover_url,omitempty" jsonschema:"The cover: an address search_covers gave, copied whole."`
	CoverFocus    *float64 `json:"cover_focus,omitempty" jsonschema:"Goes with every cover_url: where the main subject of that image is, which the lists show a portrait crop of: from 0 (left) to 1 (right), or from 0 (top) to 1 (bottom) in an image narrower than 3:4."`
	CreateMissing bool     `json:"create_missing,omitempty" jsonschema:"Add the platform, genres, developers and publishers the library does not have yet. Only when the owner wants new ones: without it, a name the library does not have is refused."`
}

type addGameOutput struct {
	gameRow
	Created []string  `json:"created,omitempty" jsonschema:"What else was added to the library for it, such as genre: Roguelike."`
	IGDB    *filledIn `json:"igdb,omitempty" jsonschema:"What it got from IGDB."`
}

func (l library) addGame(ctx context.Context, _ *mcp.CallToolRequest, in addGameInput) (*mcp.CallToolResult, addGameOutput, error) {
	if strings.TrimSpace(in.Title) == "" {
		return nil, addGameOutput{}, errors.New("say which game: its title")
	}
	from, err := l.igdbGame(ctx, in.IGDBID)
	if err != nil {
		return nil, addGameOutput{}, err
	}
	cover, err := l.storeCover(ctx, in.CoverURL, in.CoverFocus)
	if err != nil {
		return nil, addGameOutput{}, err
	}
	out, err := write(ctx, l, func(l library) (addGameOutput, error) { return l.add(ctx, in, from, cover) })
	return nil, out, err
}

// add is addGame inside its transaction, with the IGDB game and the cover it
// names, if any.
func (l library) add(ctx context.Context, in addGameInput, from *igdb.Game, cover *newCover) (addGameOutput, error) {
	// After the ones there are, as the app's form places a new game.
	game := &models.Game{Position: float64(time.Now().UnixMilli())}

	// A new game is an edit of an empty one: the same fields and rules.
	fields := editGameInput{
		Title:         &in.Title,
		Status:        &in.Status,
		Score:         in.Score,
		Notes:         filled(in.Notes),
		Platform:      filled(in.Platform),
		Genres:        allFilled(in.Genres),
		Developers:    allFilled(in.Developers),
		Publishers:    allFilled(in.Publishers),
		ReleaseDate:   filled(in.ReleaseDate),
		LoggedDate:    filled(in.LoggedDate),
		CreateMissing: in.CreateMissing,
	}
	relations, created, err := l.apply(ctx, game, fields)
	if err != nil {
		return addGameOutput{}, err
	}
	var filled *filledIn
	if from != nil {
		var missing []string
		if filled, missing, err = l.fill(ctx, game, &relations, from, fields.said()); err != nil {
			return addGameOutput{}, err
		}
		created = append(created, missing...)
	}
	if err := cover.dress(game); err != nil {
		return addGameOutput{}, err
	}
	games := l.games()
	if err := games.Create(ctx, game, relations); err != nil {
		return addGameOutput{}, unwritable(err)
	}
	if game, err = games.Get(ctx, game.ID); err != nil {
		return addGameOutput{}, unreadable(err)
	}
	return addGameOutput{gameRow: rowOf(game), Created: created, IGDB: filled}, nil
}

// filled is the text, or nil when it is blank.
func filled(text string) *string {
	if strings.TrimSpace(text) == "" {
		return nil
	}
	return &text
}

// allFilled is the names that are not blank, or nil when none is left.
func allFilled(names []string) []string {
	var out []string
	for _, name := range names {
		if filled(name) != nil {
			out = append(out, name)
		}
	}
	return out
}
