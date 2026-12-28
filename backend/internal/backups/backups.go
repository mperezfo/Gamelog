// Package backups takes a full backup of every account on a schedule, and
// keeps a daily, weekly and monthly history of them without filling the
// disk.
package backups

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/slug"
)

// Retention is how many backups to keep of each kind, as configured.
type Retention = config.Retention

// Every is how often the scheduler looks for a backup to take: often enough
// that a day is never missed, and a failed one is tried again soon.
const Every = time.Hour

// Scheduler takes the backups. It keeps no state of its own: what is due and
// what to prune both follow from the files already there.
type Scheduler struct {
	db        *gorm.DB
	imagesDir string
	dir       string
	retention Retention
	now       func() time.Time
}

// New builds a scheduler storing backups under dir, a directory per account.
// now is the clock, which a test can turn forward.
func New(db *gorm.DB, imagesDir, dir string, retention Retention, now func() time.Time) *Scheduler {
	return &Scheduler{db: db, imagesDir: imagesDir, dir: dir, retention: retention, now: now}
}

// Run takes the backups due now, then looks again every hour, until ctx is
// done. A failure is logged and tried again on the next run: it never stops
// the server.
func (s *Scheduler) Run(ctx context.Context) {
	ticker := time.NewTicker(Every)
	defer ticker.Stop()
	for {
		if err := s.RunOnce(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("scheduled backups failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// RunOnce takes today's backup of every account that has none yet, and
// prunes the ones no longer kept. One account failing does not stop the
// others: their errors are returned together.
func (s *Scheduler) RunOnce(ctx context.Context) error {
	users, err := repository.NewUserRepository(s.db).List(ctx)
	if err != nil {
		return fmt.Errorf("listing the accounts: %w", err)
	}

	var errs []error
	for _, user := range users {
		// The admin owns no library: there is nothing to back up.
		if user.IsAdmin {
			continue
		}
		if err := s.backUp(ctx, &user); err != nil {
			errs = append(errs, fmt.Errorf("account %q: %w", user.Username, err))
		}
	}
	return errors.Join(errs...)
}

// backUp takes one account's backup for today, unless it is there already,
// then prunes its history.
func (s *Scheduler) backUp(ctx context.Context, user *models.User) error {
	dir := filepath.Join(s.dir, accountDir(user))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}

	name := service.BackupFilename(s.now())
	target := filepath.Join(dir, name)
	if _, err := os.Stat(target); errors.Is(err, os.ErrNotExist) {
		if err := write(ctx, s.db, user, s.imagesDir, dir, target); err != nil {
			return err
		}
		slog.Info("backup taken", "account", user.Username, "file", target)
	} else if err != nil {
		return err
	}

	return s.prune(dir)
}

// write stores the backup under a temporary name first, so that a backup
// cut short is never mistaken for a whole one.
func write(ctx context.Context, db *gorm.DB, user *models.User, imagesDir, dir, target string) error {
	file, err := os.CreateTemp(dir, tempPattern)
	if err != nil {
		return err
	}
	if _, err := service.ExportBackup(ctx, db, user, imagesDir, file); err != nil {
		_ = file.Close()
		_ = os.Remove(file.Name())
		return err
	}
	// On disk before it is renamed: after a power cut, a renamed file
	// whose bytes never made it would be an empty backup, and the day would
	// count as backed up.
	if err := file.Sync(); err != nil {
		_ = file.Close()
		_ = os.Remove(file.Name())
		return err
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(file.Name())
		return err
	}
	if err := os.Rename(file.Name(), target); err != nil {
		_ = os.Remove(file.Name())
		return err
	}
	return nil
}

// tempPattern names a backup being written; one left behind by a crash is
// cleared on the next prune.
const tempPattern = ".gamelog-backup-*.tmp"

// leftoverAge is how old a file being written has to be to count as left
// behind by a crash: one younger may still be on its way.
const leftoverAge = time.Hour

// clearLeftovers deletes what a crash left behind in an account's folder:
// a backup or a copy cut short while it was being written.
func clearLeftovers(dir string, now time.Time) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		temp, _ := filepath.Match(tempPattern, entry.Name())
		pending, _ := filepath.Match(pendingPattern, entry.Name())
		if !temp && !pending {
			continue
		}
		if info, err := entry.Info(); err == nil && now.Sub(info.ModTime()) > leftoverAge {
			_ = os.Remove(filepath.Join(dir, entry.Name()))
		}
	}
}

// prune deletes the backups of an account that Keep does not keep, the
// scheduled ones and the admin's each on their own. Only files named like a
// backup are ever touched.
func (s *Scheduler) prune(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	clearLeftovers(dir, s.now())
	var scheduled, byAdmin []Backup
	for _, entry := range entries {
		if !entry.Type().IsRegular() {
			continue
		}
		if backup, ok := parseName(entry.Name()); ok {
			scheduled = append(scheduled, backup)
		} else if backup, ok := parseByAdminName(entry.Name()); ok {
			byAdmin = append(byAdmin, backup)
		}
	}

	kept := Keep(scheduled, s.retention)
	maps.Copy(kept, Keep(byAdmin, s.retention))
	var errs []error
	for _, backup := range append(scheduled, byAdmin...) {
		if kept[backup.Name] {
			continue
		}
		if err := os.Remove(filepath.Join(dir, backup.Name)); err != nil {
			errs = append(errs, err)
			continue
		}
		slog.Info("backup pruned", "file", filepath.Join(dir, backup.Name))
	}
	return errors.Join(errs...)
}

// Backup is one backup file, and the day it was taken on.
type Backup struct {
	Name string
	Day  time.Time
}

var namePattern = regexp.MustCompile(`^gamelog-backup-(\d{4}-\d{2}-\d{2})\.zip$`)

// parseName reads the day out of a backup's name (see
// service.BackupFilename).
func parseName(name string) (Backup, bool) {
	match := namePattern.FindStringSubmatch(name)
	if match == nil {
		return Backup{}, false
	}
	day, err := time.Parse(time.DateOnly, match[1])
	if err != nil {
		return Backup{}, false
	}
	return Backup{Name: name, Day: day}, true
}

// Keep says which backups to keep, by name: the newest of each of the last
// Daily days, Weekly ISO weeks and Monthly months that have a backup. A
// backup kept for any reason is kept.
func Keep(backups []Backup, retention Retention) map[string]bool {
	kept := map[string]bool{}
	for name := range keptFor(backups, retention) {
		kept[name] = true
	}
	return kept
}

// Reasons are what a backup is kept as: the newest of one of the last days,
// weeks or months, or several of them at once.
type Reasons struct {
	Day, Week, Month bool
}

// keptFor says why Keep keeps each backup it keeps, by name.
func keptFor(backups []Backup, retention Retention) map[string]*Reasons {
	newestFirst := slices.Clone(backups)
	slices.SortFunc(newestFirst, func(a, b Backup) int { return b.Day.Compare(a.Day) })

	kept := map[string]*Reasons{}
	keepNewestOf := func(count int, period func(time.Time) string, mark func(*Reasons)) {
		seen := map[string]bool{}
		for _, backup := range newestFirst {
			if len(seen) == count {
				return
			}
			key := period(backup.Day)
			if seen[key] {
				continue
			}
			seen[key] = true
			if kept[backup.Name] == nil {
				kept[backup.Name] = &Reasons{}
			}
			mark(kept[backup.Name])
		}
	}
	keepNewestOf(retention.Daily, dayOf, func(r *Reasons) { r.Day = true })
	keepNewestOf(retention.Weekly, weekOf, func(r *Reasons) { r.Week = true })
	keepNewestOf(retention.Monthly, monthOf, func(r *Reasons) { r.Month = true })
	return kept
}

func dayOf(day time.Time) string { return day.Format(time.DateOnly) }

func weekOf(day time.Time) string {
	year, week := day.ISOWeek()
	return strconv.Itoa(year) + "-W" + strconv.Itoa(week)
}

func monthOf(day time.Time) string { return day.Format("2006-01") }

// accountDir is the directory an account's backups go in: its id, which
// keeps two accounts apart whatever their names, then its username folded
// into a safe file name so the directory is easy to tell ("7-martin" for
// "Martín"), or the id alone when nothing of the username survives.
func accountDir(user *models.User) string {
	id := strconv.FormatUint(user.ID, 10)
	if name := slug.Fold(user.Username); name != "" {
		return id + "-" + name
	}
	return id
}
