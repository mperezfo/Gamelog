package mcpserver

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// --- delete_game ---

type deleteGameInput struct {
	Game string `json:"game" jsonschema:"The game's slug, as list_games gives it, or its exact title."`
}

type deleteGameOutput struct {
	Title     string `json:"title" jsonschema:"What restore_game takes to bring it back."`
	KeptUntil string `json:"kept_until,omitempty" jsonschema:"YYYY-MM-DD: when it is deleted for good. Left out when it is kept until the owner deletes it for good."`
}

func (l library) deleteGame(ctx context.Context, _ *mcp.CallToolRequest, in deleteGameInput) (*mcp.CallToolResult, deleteGameOutput, error) {
	game, err := l.findGame(ctx, in.Game)
	if err != nil {
		return nil, deleteGameOutput{}, err
	}
	if _, err := service.DeleteGame(ctx, l.db, l.userID, game.ID); err != nil {
		return nil, deleteGameOutput{}, unwritable(err)
	}
	l.purgeDeleted(ctx)

	out := deleteGameOutput{Title: game.Title}
	if l.DeletedDays > 0 {
		out.KeptUntil = time.Now().UTC().AddDate(0, 0, l.DeletedDays).Format(time.DateOnly)
	}
	return nil, out, nil
}

// purgeDeleted deletes for good what has been kept long enough, as the API
// does whenever Deleted is read or added to.
func (l library) purgeDeleted(ctx context.Context) {
	if _, err := service.PurgeDeleted(ctx, l.db, l.DeletedDays, time.Now()); err != nil {
		slog.Error("deleting expired deleted items", "error", err)
	}
}

// --- restore_game ---

type restoreGameInput struct {
	Title string `json:"title" jsonschema:"The deleted game's exact title."`
}

func (l library) restoreGame(ctx context.Context, _ *mcp.CallToolRequest, in restoreGameInput) (*mcp.CallToolResult, gameRow, error) {
	l.purgeDeleted(ctx)

	deleted := repository.NewDeletedRepository(l.db, l.userID)
	item, err := deleted.Latest(ctx, models.DeletedGame, strings.TrimSpace(in.Title))
	if errors.Is(err, repository.ErrNotFound) {
		return nil, gameRow{}, l.notDeleted(ctx, in.Title)
	}
	if err != nil {
		return nil, gameRow{}, unreadable(err)
	}

	var conflict *service.RestoreConflictError
	err = service.RestoreDeleted(ctx, l.db, l.userID, item.ID)
	if errors.As(err, &conflict) {
		return nil, gameRow{}, conflict
	}
	if err != nil {
		return nil, gameRow{}, unwritable(err)
	}
	// The only one with that title, or it would have been a conflict.
	restored, err := l.games().FindByTitle(ctx, item.Name)
	if err != nil || len(restored) == 0 {
		return nil, gameRow{}, unreadable(err)
	}
	return nil, rowOf(&restored[0]), nil
}

// maxDeletedListed is how many deleted games notDeleted lists at most.
const maxDeletedListed = 20

// notDeleted says that no deleted game has that title, and which ones there
// are, the last deleted first.
func (l library) notDeleted(ctx context.Context, title string) error {
	items, err := repository.NewDeletedRepository(l.db, l.userID).List(ctx)
	if err != nil {
		return unreadable(err)
	}
	var titles []string
	for _, item := range items {
		if item.Kind == models.DeletedGame && len(titles) < maxDeletedListed {
			titles = append(titles, fmt.Sprintf("%q", item.Name))
		}
	}
	if len(titles) == 0 {
		return fmt.Errorf("no deleted game is called %q: there are no deleted games", title)
	}
	return fmt.Errorf("no deleted game is called %q. The last ones deleted: %s", title, strings.Join(titles, ", "))
}
