package main

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
)

// What the server does each time it starts, before it listens.

// bootstrapAdmin creates the admin account from GAMELOG_ADMIN_PASSWORD, for a
// deployment that is installed without anybody watching.
//
// It only ever fires on a deployment with no accounts at all, so leaving the
// variable set does not reset anything on the next restart.
func bootstrapAdmin(ctx context.Context, authentication *auth.Service, password string) error {
	if password == "" {
		return nil
	}

	pending, err := authentication.Pending(ctx)
	if err != nil {
		return fmt.Errorf("checking whether the deployment has accounts: %w", err)
	}
	if !pending {
		slog.Info("GAMELOG_ADMIN_PASSWORD ignored", "reason", "this deployment already has accounts")
		return nil
	}

	if _, err := authentication.Bootstrap(ctx, password); err != nil {
		return fmt.Errorf("creating the admin account from GAMELOG_ADMIN_PASSWORD: %w", err)
	}
	return nil
}

// announceSetup says so when the deployment is still waiting for its first
// run, which is otherwise only visible by opening the application.
func announceSetup(ctx context.Context, authentication *auth.Service) {
	pending, err := authentication.Pending(ctx)
	if err != nil {
		slog.Warn("could not tell whether the deployment has accounts", "error", err)
		return
	}
	if pending {
		slog.Info("no accounts yet: open the application to choose the admin password")
	}
}

// sweepSessions deletes the sessions that have already expired.
//
// Only at startup: nothing depends on those rows being gone, since resolving a
// session ignores expired ones, so a periodic job would be more machinery than
// the problem is worth.
func sweepSessions(ctx context.Context, authentication *auth.Service) {
	swept, err := authentication.Sessions().DeleteExpired(ctx, time.Now().UTC())
	if err != nil {
		slog.Warn("could not sweep expired sessions", "error", err)
		return
	}
	if swept > 0 {
		slog.Info("swept expired sessions", "sessions", swept)
	}
}

// backfillSlugs assigns a slug to any game without one, one account at a
// time: games stored before migration 00005, and any whose slug became
// reserved since (see GameRepository.BackfillSlugs). Every game repository is
// scoped to a single library (see migration 00013), and there is no
// cross-account query worth adding for a startup pass that seldom has
// anything to do.
func backfillSlugs(ctx context.Context, authentication *auth.Service, db *gorm.DB) error {
	users, err := authentication.Users().List(ctx)
	if err != nil {
		return fmt.Errorf("listing accounts to backfill slugs: %w", err)
	}

	games := 0
	for _, user := range users {
		filled, err := repository.NewGameRepository(db, user.ID).BackfillSlugs(ctx)
		if err != nil {
			return fmt.Errorf("backfilling game slugs for %q: %w", user.Username, err)
		}
		games += filled
	}
	if games > 0 {
		slog.Info("backfilled game slugs", "games", games)
	}
	return nil
}

// backfillCompanyCountries gives the developers and publishers linked to
// IGDB before countries existed the country IGDB has for them, once (see
// service.BackfillCompanyCountries). In the background, since it waits on
// IGDB, and nothing depends on it: a failure only means trying again on the
// next start.
func backfillCompanyCountries(ctx context.Context, db *gorm.DB, client *igdb.Client) {
	filled, err := service.BackfillCompanyCountries(ctx, db, client.Companies, time.Now())
	if err != nil {
		slog.Warn("could not fill in the countries of developers and publishers from IGDB", "error", err)
		return
	}
	if filled > 0 {
		slog.Info("filled in countries of developers and publishers from IGDB", "records", filled)
	}
}

// fillIGDBNames names the IGDB companies, platforms and games linked to that the
// server has no name for yet (see service.FillIGDBNames). In the background
// and after the countries, on the same client, for the same reasons.
func fillIGDBNames(ctx context.Context, db *gorm.DB, client *igdb.Client) {
	named, err := service.FillIGDBNames(ctx, db, client.Companies, client.Platforms, client.GameNames)
	if err != nil {
		slog.Warn("could not get the names of the IGDB records the libraries link to", "error", err)
		return
	}
	if named > 0 {
		slog.Info("got the names of the IGDB records the libraries link to", "records", named)
	}
}
