package backups

import (
	"context"
	"os"
	"path/filepath"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
)

// beforeRestoreName is the copy of an account taken just before a restore
// replaces it, in case the backup was not the one meant. There is only ever
// one: each restore writes over the last. It is not named like a scheduled
// backup, so that pruning them never touches it, and it is taken whether or
// not scheduled backups are on.
const beforeRestoreName = "gamelog-before-restore.zip"

// pendingPattern names the copy taken for a restore still under way. It
// only takes the place of the last one once the restore has gone through,
// so that a restore that fails leaves that one as it was.
const pendingPattern = ".gamelog-before-restore-*.pending"

// PendingCopy is a copy of an account taken for a restore under way.
type PendingCopy struct {
	path   string
	target string
}

// SaveBeforeRestore takes a copy of the account as it is now, under dir
// with its scheduled backups. Keep makes it the copy of the last restore
// once the restore has gone through, and Discard drops it otherwise.
func SaveBeforeRestore(ctx context.Context, db *gorm.DB, user *models.User, imagesDir, dir string) (*PendingCopy, error) {
	accountPath := filepath.Join(dir, accountDir(user))
	if err := os.MkdirAll(accountPath, 0o755); err != nil {
		return nil, err
	}
	// Scheduled backups, which also clear these, may be off.
	clearLeftovers(accountPath, time.Now())
	// A name of its own, so that two restores at once do not share it.
	reserved, err := os.CreateTemp(accountPath, pendingPattern)
	if err != nil {
		return nil, err
	}
	_ = reserved.Close()
	if err := write(ctx, db, user, imagesDir, accountPath, reserved.Name()); err != nil {
		_ = os.Remove(reserved.Name())
		return nil, err
	}
	return &PendingCopy{path: reserved.Name(), target: filepath.Join(accountPath, beforeRestoreName)}, nil
}

// Keep makes the copy the one GET /api/backup/before-restore downloads, in
// place of the last one.
func (c *PendingCopy) Keep() error {
	return os.Rename(c.path, c.target)
}

// Discard drops the copy of a restore that did not go through.
func (c *PendingCopy) Discard() {
	_ = os.Remove(c.path)
}

// BeforeRestore returns the copy taken before the account's last restore,
// or os.ErrNotExist when there has been none.
func BeforeRestore(dir string, user *models.User) (Stored, error) {
	path := filepath.Join(dir, accountDir(user), beforeRestoreName)
	info, err := os.Stat(path)
	if err != nil {
		return Stored{}, err
	}
	if !info.Mode().IsRegular() {
		return Stored{}, os.ErrNotExist
	}
	return Stored{Size: info.Size(), TakenAt: info.ModTime(), Path: path, Games: countGames(path)}, nil
}
