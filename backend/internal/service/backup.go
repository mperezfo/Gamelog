package service

import (
	"errors"
	"strings"

	"github.com/mperezfo/gamelog/internal/models"
)

// AccountEntry is the account section of a backup: the fields of models.User
// a full export carries alongside the library, so that restoring one
// recreates the account as it was, not just its games.
//
// It has no business in the plain JSON format GET /api/export writes and
// POST /api/import reads: that format is meant to be read by hand, by a
// spreadsheet, or by another tracker, and a password hash is none of those
// things' concern. AccountEntry only ever travels inside a backup .zip; see
// handlers.registerPortability.
type AccountEntry struct {
	Name      string  `json:"name" doc:"Name shown in the application."`
	AvatarURL *string `json:"avatar_url" doc:"URL of the profile picture."`
	// Preferences are restored normalised (see models.Preferences.Normalise),
	// so that a backup made before one of them existed, or after one lost a
	// value, restores with its default rather than failing over a display
	// setting.
	models.Preferences
}

// BackupDocument is a Document plus its account section, written to
// gamelog.json inside a backup .zip.
type BackupDocument struct {
	*Document
	Account AccountEntry `json:"account"`
}

// Validate reports whether an account section is well-formed enough to
// restore: it needs a name to show. Backups made before the password was
// left out carry a password_hash, which is read past and ignored.
func (a AccountEntry) Validate() error {
	if strings.TrimSpace(a.Name) == "" {
		return errors.New("the backup's account section has no name")
	}
	return nil
}
