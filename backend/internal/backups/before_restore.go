package backups

import (
	"context"
	"os"
	"path/filepath"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
)

// beforeRestoreName is the copy of an account taken just before a restore
// replaces it, in case the backup was not the one meant. There is only ever
// one: each restore writes over the last. It is not named like a scheduled
// backup, so that pruning them never touches it, and it is taken whether or
// not scheduled backups are on.
const beforeRestoreName = "gamelog-before-restore.zip"

// SaveBeforeRestore keeps a copy of the account as it is now, under dir
// with its scheduled backups.
func SaveBeforeRestore(ctx context.Context, db *gorm.DB, user *models.User, imagesDir, dir string) error {
	accountPath := filepath.Join(dir, accountDir(user))
	if err := os.MkdirAll(accountPath, 0o755); err != nil {
		return err
	}
	return write(ctx, db, user, imagesDir, accountPath, filepath.Join(accountPath, beforeRestoreName))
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
