package mcpserver

import (
	"context"
	"errors"
	"log/slog"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/repository"
)

// unwritable is unreadable for a write.
func unwritable(err error) error {
	slog.Error("the MCP server could not change a library", "error", err)
	return errors.New("the change could not be saved, and nothing was changed: try again later")
}

// write runs a change to the library in one transaction. The errors of do
// are already in words for the assistant, and any of them undoes it all.
func write[T any](ctx context.Context, l library, do func(library) (T, error)) (T, error) {
	var out, none T
	// Told apart from an error of the transaction itself.
	var refused error
	err := l.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		l.db = tx
		out, refused = do(l)
		return refused
	}, repository.GameWrites)
	if refused != nil {
		return none, refused
	}
	if err != nil {
		return none, unwritable(err)
	}
	return out, nil
}
