package backups

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
)

// The backups the admin makes by hand, from the server menu. They go with
// the account's scheduled ones under a name of their own, with the time in
// it, so that neither kind ever takes the place of the other.
const (
	byAdminPrefix = "gamelog-admin-backup-"
	// ByAdminTime is how the name of one writes when it was made, in the
	// server's time.
	ByAdminTime = "2006-01-02_15-04-05"
)

// SaveByAdmin backs up an account now, whether or not scheduled backups are
// on.
func SaveByAdmin(ctx context.Context, db *gorm.DB, user *models.User, imagesDir, dir string) (Stored, error) {
	accountPath := filepath.Join(dir, accountDir(user))
	if err := os.MkdirAll(accountPath, 0o755); err != nil {
		return Stored{}, err
	}
	now := time.Now()
	// Scheduled backups, which also clear these, may be off.
	clearLeftovers(accountPath, now)
	path := filepath.Join(accountPath, byAdminName(now))
	if err := write(ctx, db, user, imagesDir, accountPath, path); err != nil {
		return Stored{}, err
	}
	stored, err := storedAt(path)
	if err != nil {
		return Stored{}, err
	}
	stored.Games = countGames(path)
	return stored, nil
}

// ListByAdmin returns the backups the admin made of an account, newest
// first.
func ListByAdmin(dir string, user *models.User) ([]Stored, error) {
	return list(dir, user, parseByAdminName)
}

// FindByAdmin returns the backup the admin made of an account at a time, or
// os.ErrNotExist.
func FindByAdmin(dir string, user *models.User, at time.Time) (Stored, error) {
	return storedAt(filepath.Join(dir, accountDir(user), byAdminName(at)))
}

func byAdminName(at time.Time) string {
	return byAdminPrefix + at.Format(ByAdminTime) + ".zip"
}

func parseByAdminName(name string) (Backup, bool) {
	text := strings.TrimSuffix(strings.TrimPrefix(name, byAdminPrefix), ".zip")
	at, err := time.Parse(ByAdminTime, text)
	if err != nil || byAdminName(at) != name {
		return Backup{}, false
	}
	return Backup{Name: name, Day: at}, true
}
