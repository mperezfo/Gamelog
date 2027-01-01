package main

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/repository"
)

// The maintenance runs, which do one task and leave without listening.

// resetAdminPassword is the way back into a deployment whose admin password
// was lost. It needs shell access to the deployment, which is exactly the
// authorisation that ought to be required to take one over.
//
// The password is read from stdin rather than taken as an argument, so that it
// does not end up in the shell history or in the process list. It is echoed
// while being typed. The menu, which is for typing it by hand, hides it.
func resetAdminPassword(ctx context.Context, authentication *auth.Service) error {
	fmt.Fprintf(os.Stderr, "New password for %q (it will be visible as you type): ", auth.AdminUsername)

	line, err := bufio.NewReader(os.Stdin).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return fmt.Errorf("reading the new password: %w", err)
	}
	if err := setAdminPassword(ctx, authentication, strings.TrimRight(line, "\r\n")); err != nil {
		return err
	}
	slog.Info("admin password reset", "sessions", "all the sessions and API tokens of the account have been revoked")
	return nil
}

func setAdminPassword(ctx context.Context, authentication *auth.Service, password string) error {
	user, err := authentication.Users().FindByUsername(ctx, auth.AdminUsername)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return fmt.Errorf(
				"there is no %q account yet: start the server and choose the admin password in the application",
				auth.AdminUsername)
		}
		return fmt.Errorf("looking up the admin account: %w", err)
	}

	if err := authentication.ResetPassword(ctx, user.ID, password); err != nil {
		return fmt.Errorf("setting the admin password: %w", err)
	}
	return nil
}

// normalizeImages brings every stored image to what an upload is stored as
// today (see imagefile.Normalize). Images stored before (or restored from a
// backup made before) can be AVIF files under a .png name, which get no
// thumbnails, or far larger than any view shows, which weighs on every
// backup and, past what thumbnails were made of, on every phone that shows
// them.
func normalizeImages(ctx context.Context, db *gorm.DB, dir string, maxSide int, dryRun bool) error {
	names, err := imagefile.StoredNames(dir)
	if err != nil {
		return err
	}

	report, err := imagefile.NormalizeStored(ctx, db, nil, dir, names, maxSide, dryRun)
	if err != nil {
		return err
	}

	verb := "converted"
	if dryRun {
		verb = "would convert"
	}
	var saved int64
	for _, conversion := range report.Converted {
		found := string(conversion.Found)
		if found == "" {
			found = "unknown"
		}
		saved += conversion.FromSize - conversion.ToSize
		slog.Info(verb, "from", conversion.From, "to", conversion.To, "found", found,
			"from_kib", conversion.FromSize/1024, "to_kib", conversion.ToSize/1024,
			"games", conversion.Games, "accounts", conversion.Users)
	}
	for _, failure := range report.Failed {
		slog.Warn("could not read an image", "image", failure.Name, "error", failure.Err)
	}
	slog.Info("images checked", "checked", report.Checked, "converted", len(report.Converted),
		"unreadable", len(report.Failed), "saved_mib", fmt.Sprintf("%.1f", float64(saved)/(1<<20)),
		"dry_run", dryRun)
	return nil
}

// pruneImages deletes the stored images nothing uses (see
// imagefile.PruneStored), or with dryRun lists them, and logs what it did.
func pruneImages(ctx context.Context, db *gorm.DB, dir string, dryRun bool) error {
	report, err := imagefile.PruneStored(ctx, db, dir, time.Now(), dryRun)
	if err != nil {
		return err
	}

	verb := "deleted"
	if dryRun {
		verb = "would delete"
	}
	for _, image := range report.Pruned {
		slog.Info(verb, "image", image.Name, "thumbnails", image.Thumbnails, "bytes", image.Size)
	}
	if report.StrayThumbnails > 0 {
		slog.Info(verb+" thumbnails of images already gone", "thumbnails", report.StrayThumbnails,
			"bytes", report.StraySize)
	}
	slog.Info("images checked", "checked", report.Checked, "unused", len(report.Pruned),
		"kept_recent", report.Recent, "freed_mib", fmt.Sprintf("%.1f", float64(report.Freed())/(1<<20)),
		"dry_run", dryRun)
	return nil
}
