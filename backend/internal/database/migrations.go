package database

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"

	"github.com/pressly/goose/v3"

	"github.com/mperezfo/gamelog/migrations"
)

// Migrate brings the schema up to the latest version.
//
// Migrations are the single source of truth for the schema: GORM's AutoMigrate
// is never used. Each migration runs exactly once, in order, tracked by goose
// in its own table.
func Migrate(ctx context.Context, db *sql.DB) error {
	provider, err := goose.NewProvider(goose.DialectMySQL, db, migrations.FS)
	if err != nil {
		return fmt.Errorf("loading migrations: %w", err)
	}

	applied, err := provider.Up(ctx)
	if err != nil {
		return fmt.Errorf("applying migrations: %w", err)
	}

	version, err := provider.GetDBVersion(ctx)
	if err != nil {
		return fmt.Errorf("reading schema version: %w", err)
	}

	if len(applied) == 0 {
		slog.Info("schema already up to date", "version", version)
	} else {
		slog.Info("schema migrated", "applied", len(applied), "version", version)
	}
	return nil
}
