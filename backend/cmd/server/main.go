// Command server starts the Gamelog HTTP API.
package main

import (
	"bufio"
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/backups"
	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/database"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/router"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/steamgriddb"
)

// version identifies the running build: a git tag, or a short commit hash
// when the build has none. Set at build time with
// -ldflags "-X main.version=...", which is what the Dockerfile does; left at
// its default for `go run` and `air`, so a local dev server reports "dev"
// rather than pretending to be a real release.
var version = "dev"

func main() {
	var tasks maintenance
	flag.BoolVar(&tasks.resetAdmin, "reset-admin-password", false,
		"Read a new password for the admin account from stdin, set it, and exit. "+
			"The way back into a deployment whose admin password was lost.")
	flag.BoolVar(&tasks.normalizeImages, "normalize-images", false,
		"Convert the stored images to the format and size of a new upload, and exit. An image "+
			"in a format that the backend cannot process directly (typically AVIF) becomes a JPEG "+
			"or a PNG. One larger than GAMELOG_IMAGE_MAX_SIDE is scaled down to that size, and a "+
			"PNG over 1 MiB with no visible transparency becomes a JPEG, in both cases only if "+
			"the file gets smaller. The games and accounts that use an image are updated to use "+
			"its new file.")
	flag.BoolVar(&tasks.pruneImages, "prune-images", false,
		"Delete every stored image that no game cover or account picture uses, along with its "+
			"thumbnails, and exit. Images from the last hour are kept, as they may be about to be "+
			"used.")
	flag.BoolVar(&tasks.dryRun, "dry-run", false,
		"With -normalize-images or -prune-images: list what would change, and change nothing.")
	flag.BoolVar(&tasks.menu, "menu", false,
		"Open a menu with the tasks above, which asks before changing anything. In the Docker "+
			"image, the command manage opens it.")
	flag.Parse()

	level := slog.LevelInfo
	if tasks.menu {
		// What the server logs as it starts would come out above the menu.
		level = slog.LevelError
	}
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level})))

	if err := run(tasks); err != nil {
		slog.Error("server exited with an error", "error", err)
		os.Exit(1)
	}
}

// maintenance is the one-off tasks the flags ask for instead of serving.
type maintenance struct {
	resetAdmin      bool
	normalizeImages bool
	pruneImages     bool
	dryRun          bool
	menu            bool
}

func run(tasks maintenance) error {
	picked := 0
	for _, task := range []bool{tasks.resetAdmin, tasks.normalizeImages, tasks.pruneImages, tasks.menu} {
		if task {
			picked++
		}
	}
	if picked > 1 {
		return errors.New("-reset-admin-password, -normalize-images, -prune-images and -menu cannot be used " +
			"together: pick one")
	}
	if tasks.dryRun && !tasks.normalizeImages && !tasks.pruneImages {
		return errors.New("-dry-run only applies to -normalize-images and -prune-images")
	}

	cfg, err := config.Load(config.DotEnvFile)
	if err != nil {
		return fmt.Errorf("loading configuration: %w", err)
	}

	if err := os.MkdirAll(cfg.ImagesDir, 0o755); err != nil {
		return fmt.Errorf("creating the images directory %q: %w", cfg.ImagesDir, err)
	}

	// Stop signal: Ctrl-C locally, SIGTERM when Docker stops the container.
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	db, err := database.Open(ctx, cfg)
	if err != nil {
		return err
	}
	defer func() {
		if err := database.Close(db); err != nil {
			slog.Error("closing the database", "error", err)
		}
	}()
	slog.Info("database connected", "host", cfg.DBHost, "port", cfg.DBPort, "name", cfg.DBName)

	if cfg.RunMigrations {
		sqlDB, err := db.DB()
		if err != nil {
			return fmt.Errorf("obtaining the underlying connection pool: %w", err)
		}
		if err := database.Migrate(ctx, sqlDB); err != nil {
			return err
		}
	} else {
		slog.Warn("migrations skipped", "reason", "GAMELOG_MIGRATE=false")
	}

	// Deleted games and records kept past their time, while the server was
	// down or since anything was last deleted, go now. A dry run deletes
	// nothing.
	if !tasks.dryRun {
		if purged, err := service.PurgeDeleted(ctx, db, cfg.DeletedDays, time.Now()); err != nil {
			slog.Error("could not delete expired items from Deleted", "error", err)
		} else if purged > 0 {
			slog.Info("deleted expired items from Deleted", "count", purged, "kept_days", cfg.DeletedDays)
		}
	}

	authentication := auth.NewService(db, auth.Options{
		Lifetime:     cfg.SessionLifetime,
		SecureCookie: cfg.SecureCookie,
		Limiter:      auth.NewLoginLimiter(time.Now),
		// Every way a password is set goes through it, the admin's from
		// GAMELOG_ADMIN_PASSWORD and -reset-admin-password included.
		MinPasswordLength: cfg.PasswordMinLength,
	})

	// A maintenance run: do the task and leave without listening.
	if tasks.resetAdmin {
		return resetAdminPassword(ctx, authentication)
	}
	if tasks.normalizeImages {
		return normalizeImages(ctx, db, cfg.ImagesDir, cfg.ImageMaxSide, tasks.dryRun)
	}
	if tasks.pruneImages {
		return pruneImages(ctx, db, cfg.ImagesDir, tasks.dryRun)
	}
	if tasks.menu {
		m := menu{db: db, cfg: cfg, authentication: authentication, stdin: bufio.NewReader(os.Stdin)}
		return m.run(ctx)
	}

	if err := bootstrapAdmin(ctx, authentication, cfg.AdminPassword); err != nil {
		return err
	}
	announceSetup(ctx, authentication)
	sweepSessions(ctx, authentication)
	if err := backfillSlugs(ctx, authentication, db); err != nil {
		return err
	}
	// The outside services, each built once and only when the deployment
	// has credentials for it: a source left nil is one the API says it lacks.
	var sources handlers.Sources
	if cfg.IGDBEnabled() {
		client := igdb.New(cfg.IGDBClientID, cfg.IGDBClientSecret, cfg.IGDBSearchLimit)
		sources.IGDB = client
		go func() {
			backfillCompanyCountries(ctx, db, client)
			fillIGDBNames(ctx, db, client)
		}()
	}
	if cfg.SteamGridDBEnabled() {
		sources.SteamGridDB = steamgriddb.New(cfg.SteamGridDBAPIKey)
	}
	if retention := cfg.BackupRetention; retention.Enabled() {
		// Stops with the server, through ctx. A backup it cuts short is left
		// under a temporary name, which the next run clears.
		slog.Info("scheduled backups enabled", "dir", cfg.BackupDir,
			"daily", retention.Daily, "weekly", retention.Weekly, "monthly", retention.Monthly)
		go backups.New(db, cfg.ImagesDir, cfg.BackupDir, retention, time.Now).Run(ctx)
	}

	srv := &http.Server{
		Addr:              net.JoinHostPort("", strconv.Itoa(cfg.Port)),
		Handler:           router.New(cfg, db, authentication, sources, version),
		ReadHeaderTimeout: 10 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		slog.Info("server listening", "addr", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	select {
	case err := <-errCh:
		return fmt.Errorf("listening on %s: %w", srv.Addr, err)
	case <-ctx.Done():
		slog.Info("shutdown requested, closing connections")
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("shutting down the server: %w", err)
	}

	slog.Info("server stopped cleanly")
	return nil
}
