package handlers

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"

	"github.com/mperezfo/gamelog/internal/backups"
)

// ScheduledBackups is how the server takes backups on its own (see the
// backups package), for the API to show an account its own.
type ScheduledBackups struct {
	// Dir is where they are stored, a directory per account.
	Dir string
	// Retention is how many of each kind are kept. All zero is off.
	Retention backups.Retention
	// Started is when the server started, which the first backup is taken
	// soon after.
	Started time.Time
}

type retentionBody struct {
	Daily   int `json:"daily" doc:"How many daily backups are kept: the newest one of each day, for the most recent days that have any."`
	Weekly  int `json:"weekly" doc:"How many weekly backups are kept: the newest one of each ISO week, for the most recent ISO weeks that have any."`
	Monthly int `json:"monthly" doc:"How many monthly backups are kept: the newest one of each month, for the most recent months that have any."`
}

type storedBackupBody struct {
	Date      string    `json:"date" format:"date" doc:"The day the backup was taken, which also identifies it." example:"2026-12-13"`
	Size      int64     `json:"size" doc:"Its size, in bytes."`
	TakenAt   time.Time `json:"taken_at" doc:"When it was written."`
	Games     *int      `json:"games" nullable:"true" doc:"How many games it holds, or null when the file cannot be read as a backup."`
	KeptFor   string    `json:"kept_for" enum:"day,week,month" doc:"Why the backup is kept: as the backup of one of the last days, or as the newest of one of the last weeks or months. A week or a month only counts once it is over, because until then a newer backup can replace this one."`
	KeptUntil string    `json:"kept_until" format:"date" doc:"The last day it is expected to be kept, if a backup is taken every day from now on." example:"2027-10-31"`
	TooLarge  bool      `json:"too_large" doc:"Whether it is larger than the maximum size this server can restore (GAMELOG_BACKUP_MAX_SIZE)."`
}

// copyBeforeRestoreBody is the copy of the account taken before its last
// restore.
type copyBeforeRestoreBody struct {
	Size     int64     `json:"size" doc:"Its size in bytes."`
	TakenAt  time.Time `json:"taken_at" doc:"When it was taken, just before the restore."`
	Games    *int      `json:"games" nullable:"true" doc:"How many games it holds, or null when the file cannot be read as a backup."`
	TooLarge bool      `json:"too_large" doc:"Whether it is larger than the maximum size this server can restore (GAMELOG_BACKUP_MAX_SIZE)."`
}

// adminBackupBody is a backup of the account the admin made by hand.
type adminBackupBody struct {
	ID       string    `json:"id" doc:"Id of the backup, for GET /api/backup/by-admin/{id}. It is the time the backup was made, in the server's time zone." example:"2026-12-28_10-15-07"`
	Size     int64     `json:"size" doc:"Its size in bytes."`
	TakenAt  time.Time `json:"taken_at" doc:"When it was written."`
	Games    *int      `json:"games" nullable:"true" doc:"How many games it holds, or null when the file cannot be read as a backup."`
	TooLarge bool      `json:"too_large" doc:"Whether it is larger than the maximum size this server can restore (GAMELOG_BACKUP_MAX_SIZE)."`
}

type scheduledBackupsOutput struct {
	Body struct {
		BeforeRestore *copyBeforeRestoreBody `json:"before_restore,omitempty" doc:"The account as it was just before its last restore, which GET /api/backup/before-restore downloads. Kept whether or not this server takes backups on its own. Left out when the account has never been restored."`
		ByAdmin       []adminBackupBody      `json:"by_admin,omitempty" doc:"The backups of your account that the admin made by hand, newest first. Listed whether or not this server takes backups on its own, and left out when there are none."`

		Enabled   bool               `json:"enabled" doc:"Whether this server takes backups on its own. When it does not, the retention and the backups are empty."`
		Retention retentionBody      `json:"retention" doc:"How many backups of each kind are kept."`
		Overdue   bool               `json:"overdue" doc:"Whether the newest backup is older than the schedule allows, which means backups are failing or the server was down."`
		Backups   []storedBackupBody `json:"backups" doc:"Every backup kept for your account, newest first."`
	}
}

type scheduledBackupInput struct {
	Date string `path:"date" format:"date" doc:"The day the backup was taken on." example:"2026-12-13"`
}

type adminBackupInput struct {
	ID string `path:"id" doc:"The backup's id, as the list gives it." example:"2026-12-28_10-15-07"`
}

// backupDownloadPrefix is the path every download of a scheduled backup
// starts with, which runs without the request deadline: a large backup to a
// slow phone takes longer than any other request may.
const backupDownloadPrefix = "/api/backup/scheduled/"

// beforeRestorePath downloads the copy taken before the last restore, which
// runs without the request deadline too.
const beforeRestorePath = "/api/backup/before-restore"

// byAdminPrefix is the path every download of a backup the admin made starts
// with, which runs without the request deadline too.
const byAdminPrefix = "/api/backup/by-admin/"

// IsBackupDownload reports whether a request downloads a scheduled backup,
// one the admin made, or the copy taken before a restore.
func IsBackupDownload(r *http.Request) bool {
	return r.Method == http.MethodGet &&
		(strings.HasPrefix(r.URL.Path, backupDownloadPrefix) || strings.HasPrefix(r.URL.Path, byAdminPrefix) ||
			r.URL.Path == beforeRestorePath)
}

func registerScheduledBackups(api huma.API, scheduled ScheduledBackups, restoreMaxSize int64, now func() time.Time) {
	huma.Register(api, huma.Operation{
		OperationID: "list-scheduled-backups",
		Method:      http.MethodGet,
		Path:        "/api/backup/scheduled",
		Summary:     "List your scheduled backups",
		Description: "Returns whether the server makes scheduled backups, how many it keeps, and the ones " +
			"it has kept for your account. It also returns the backups of your account that the " +
			"admin made by hand, and the copy made before your account was last restored. " +
			"Scheduled backups are turned on in the server's configuration, for every account at " +
			"once.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*scheduledBackupsOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		out := &scheduledBackupsOutput{}
		out.Body.Backups = []storedBackupBody{}

		copied, err := backups.BeforeRestore(scheduled.Dir, user)
		if err == nil {
			out.Body.BeforeRestore = &copyBeforeRestoreBody{
				Size:     copied.Size,
				TakenAt:  copied.TakenAt,
				Games:    copied.Games,
				TooLarge: restoreMaxSize > 0 && copied.Size > restoreMaxSize,
			}
		} else if !errors.Is(err, os.ErrNotExist) {
			return nil, apiError(fmt.Errorf("finding the copy taken before a restore: %w", err), "")
		}

		byAdmin, err := backups.ListByAdmin(scheduled.Dir, user)
		if err != nil {
			return nil, apiError(fmt.Errorf("listing the backups the admin made: %w", err), "")
		}
		for _, backup := range byAdmin {
			out.Body.ByAdmin = append(out.Body.ByAdmin, adminBackupBody{
				ID:       backup.Day.Format(backups.ByAdminTime),
				Size:     backup.Size,
				TakenAt:  backup.TakenAt,
				Games:    backup.Games,
				TooLarge: restoreMaxSize > 0 && backup.Size > restoreMaxSize,
			})
		}

		if !scheduled.Retention.Enabled() {
			return out, nil
		}
		out.Body.Enabled = true
		out.Body.Retention = retentionBody{
			Daily:   scheduled.Retention.Daily,
			Weekly:  scheduled.Retention.Weekly,
			Monthly: scheduled.Retention.Monthly,
		}

		stored, err := backups.List(scheduled.Dir, user)
		if err != nil {
			return nil, apiError(fmt.Errorf("listing the scheduled backups: %w", err), "")
		}
		kept := backups.KeptFor(stored, scheduled.Retention, now())
		for _, backup := range stored {
			out.Body.Backups = append(out.Body.Backups, storedBackupBody{
				Date:      backup.Day.Format(time.DateOnly),
				Size:      backup.Size,
				TakenAt:   backup.TakenAt,
				Games:     backup.Games,
				KeptFor:   kept[backup.Path].For,
				KeptUntil: kept[backup.Path].Until.Format(time.DateOnly),
				TooLarge:  restoreMaxSize > 0 && backup.Size > restoreMaxSize,
			})
		}
		out.Body.Overdue = backups.Overdue(stored, scheduled.Started, now())
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "download-scheduled-backup",
		Method:      http.MethodGet,
		Path:        backupDownloadPrefix + "{date}",
		Summary:     "Download a scheduled backup",
		Description: "Returns one of your scheduled backups: the same .zip GET /api/backup gives, " +
			"as it was on that day. Restore it with POST /api/backup.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusUnprocessableEntity},
		Responses: map[string]*huma.Response{
			"200": {
				Description: "The backup.",
				Content:     map[string]*huma.MediaType{"application/zip": {}},
			},
		},
	}, func(ctx context.Context, input *scheduledBackupInput) (*huma.StreamResponse, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		// Already checked against the date format.
		day, err := time.Parse(time.DateOnly, input.Date)
		if err != nil || !scheduled.Retention.Enabled() {
			return nil, huma.Error404NotFound("no backup from that day")
		}
		backup, err := backups.Find(scheduled.Dir, user, day)
		if errors.Is(err, os.ErrNotExist) {
			return nil, huma.Error404NotFound("no backup from that day")
		}
		if err != nil {
			return nil, apiError(err, "")
		}
		file, err := os.Open(backup.Path)
		if errors.Is(err, os.ErrNotExist) {
			// Pruned since it was found.
			return nil, huma.Error404NotFound("no backup from that day")
		}
		if err != nil {
			return nil, apiError(err, "")
		}

		return streamBackup(file, backup), nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "download-admin-backup",
		Method:      http.MethodGet,
		Path:        byAdminPrefix + "{id}",
		Summary:     "Download a backup the admin made",
		Description: "Returns one of the backups of your account that the admin made by hand: the same " +
			".zip GET /api/backup gives, as it was then. Restore it with POST /api/backup.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized, http.StatusNotFound},
		Responses: map[string]*huma.Response{
			"200": {
				Description: "The backup.",
				Content:     map[string]*huma.MediaType{"application/zip": {}},
			},
		},
	}, func(ctx context.Context, input *adminBackupInput) (*huma.StreamResponse, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		at, err := time.Parse(backups.ByAdminTime, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound("no such backup")
		}
		backup, err := backups.FindByAdmin(scheduled.Dir, user, at)
		if err == nil {
			var file *os.File
			if file, err = os.Open(backup.Path); err == nil {
				return streamBackup(file, backup), nil
			}
		}
		if errors.Is(err, os.ErrNotExist) {
			return nil, huma.Error404NotFound("no such backup")
		}
		return nil, apiError(err, "")
	})

	huma.Register(api, huma.Operation{
		OperationID: "download-copy-before-restore",
		Method:      http.MethodGet,
		Path:        beforeRestorePath,
		Summary:     "Download the copy taken before the last restore",
		Description: "Returns your account as it was just before its last restore, as a .zip in the same " +
			"format as GET /api/backup. Restore it with POST /api/backup to undo that restore.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized, http.StatusNotFound},
		Responses: map[string]*huma.Response{
			"200": {
				Description: "The backup.",
				Content:     map[string]*huma.MediaType{"application/zip": {}},
			},
		},
	}, func(ctx context.Context, _ *struct{}) (*huma.StreamResponse, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		backup, err := backups.BeforeRestore(scheduled.Dir, user)
		if err == nil {
			var file *os.File
			if file, err = os.Open(backup.Path); err == nil {
				return streamBackup(file, backup), nil
			}
		}
		if errors.Is(err, os.ErrNotExist) {
			return nil, huma.Error404NotFound("there is no copy of this account from before a restore")
		}
		return nil, apiError(err, "")
	})
}

// streamBackup sends a stored backup as a download, and closes it.
func streamBackup(file *os.File, backup backups.Stored) *huma.StreamResponse {
	return &huma.StreamResponse{Body: func(ctx huma.Context) {
		defer file.Close()
		r, w := humachi.Unwrap(ctx)
		name := filepath.Base(backup.Path)
		w.Header().Set("Content-Type", "application/zip")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", name))
		// Lengths and ranges, so that a browser shows how far it has got
		// and can resume.
		http.ServeContent(w, r, name, backup.TakenAt, file)
	}}
}
