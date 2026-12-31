package mcpserver

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/models"
)

// --- add_game ---

// addGameInput: a field left out, or blank, is one the game does not have.
type addGameInput struct {
	Title         string   `json:"title" jsonschema:"The game's own title, in full."`
	Status        string   `json:"status" jsonschema:"wishlist, pending, playing or played. Ask the owner if it is not clear."`
	Score         *float64 `json:"score,omitempty" jsonschema:"From 0 to 10, with one decimal, for a played game."`
	Notes         string   `json:"notes,omitempty"`
	Platform      string   `json:"platform,omitempty" jsonschema:"By name."`
	Genres        []string `json:"genres,omitempty" jsonschema:"By name, the main one first."`
	Developers    []string `json:"developers,omitempty" jsonschema:"By name."`
	Publishers    []string `json:"publishers,omitempty" jsonschema:"By name."`
	ReleaseDate   string   `json:"release_date,omitempty" jsonschema:"YYYY-MM-DD, or TBD for a game announced but not dated yet."`
	LoggedDate    string   `json:"logged_date,omitempty" jsonschema:"YYYY-MM-DD: when it was started, logged or finished."`
	CreateMissing bool     `json:"create_missing,omitempty" jsonschema:"Add the platform, genres, developers and publishers the library does not have yet. Only when the owner wants new ones: without it, a name the library does not have is refused."`
}

type addGameOutput struct {
	gameRow
	Created []string `json:"created,omitempty" jsonschema:"What else was added to the library for it, such as genre: Roguelike."`
}

func (l library) addGame(ctx context.Context, _ *mcp.CallToolRequest, in addGameInput) (*mcp.CallToolResult, addGameOutput, error) {
	if strings.TrimSpace(in.Title) == "" {
		return nil, addGameOutput{}, errors.New("say which game: its title")
	}
	out, err := write(ctx, l, func(l library) (addGameOutput, error) { return l.add(ctx, in) })
	return nil, out, err
}

// add is addGame inside its transaction.
func (l library) add(ctx context.Context, in addGameInput) (addGameOutput, error) {
	// After the ones there are, as the app's form places a new game.
	game := &models.Game{Position: float64(time.Now().UnixMilli())}

	// A new game is an edit of an empty one: the same fields and rules.
	relations, created, err := l.apply(ctx, game, editGameInput{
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
	})
	if err != nil {
		return addGameOutput{}, err
	}
	games := l.games()
	if err := games.Create(ctx, game, relations); err != nil {
		return addGameOutput{}, unwritable(err)
	}
	if game, err = games.Get(ctx, game.ID); err != nil {
		return addGameOutput{}, unreadable(err)
	}
	return addGameOutput{gameRow: rowOf(game), Created: created}, nil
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
