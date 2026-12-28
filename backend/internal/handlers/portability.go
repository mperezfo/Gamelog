package handlers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/backups"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/service"
)

// maxImportDocumentSize caps the document POST /api/import reads, in place
// of the 1 MiB every other body is held to: the export of a large library,
// notes included, is past that, and has to be importable back.
const maxImportDocumentSize = 64 << 20 // 64 MiB

// portabilityTag groups the two operations that move the whole library in and
// out of the application.
const portabilityTag = "Import and export"

// exportOutput carries the document plus the header that makes a browser save
// it as a file instead of painting it on screen. Fetching it from code is
// unaffected: the header only matters to a browser following a link.
type exportOutput struct {
	ContentDisposition string `header:"Content-Disposition"`
	Body               *service.Document
}

// importInput is the document plus the two decisions the caller makes about
// it.
//
// The mode values must stay in sync with service.Modes(), which a test in this
// package checks.
type importInput struct {
	Mode   string `query:"mode" enum:"merge,replace" default:"merge" doc:"How to treat the library that is already there. merge writes the document over it and leaves the rest alone; replace empties it first, which is how a backup is restored."`
	DryRun bool   `query:"dry_run" doc:"Run the import and roll it back, answering with the report it would have produced. The way to see what a file does before it does it."`

	Body service.ImportDocument
}

type importOutput struct {
	Body *service.ImportReport
}

// importBackupInput is a backup .zip, uploaded as a form file the same way a
// cover image is.
type importBackupInput struct {
	RawBody huma.MultipartFormFiles[struct {
		File huma.FormFile `form:"file" required:"true"`
	}]
}

type importBackupOutput struct {
	Body *service.ImportReport
}

// registerPortability registers the JSON import and export, and the full
// account backup.
//
// backupMaxSize is the largest backup a restore takes, in bytes, 0 for any.
func registerPortability(
	api huma.API, db *gorm.DB, stored Images, budget *imagefile.Budget, backupMaxSize int64, backupDir string,
) {
	imagesDir := stored.Dir
	huma.Register(api, huma.Operation{
		OperationID: "export-library",
		Method:      http.MethodGet,
		Path:        "/api/export",
		Summary:     "Export the library",
		Description: "Returns your games, plus every genre, developer, publisher and platform of " +
			"yours, as a single JSON document.\n\n" +
			"Everything in it is yours alone; a name none of your games uses is still written, " +
			"costing nothing in a file whose point is to be importable elsewhere.\n\n" +
			"Relations are written by name rather than by id, so the file survives being " +
			"imported into another copy of Gamelog, edited by hand, or kept as a backup of a " +
			"database that no longer exists. It is the same shape POST /api/import reads.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*exportOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		document, err := service.NewExporter(db, user.ID).Export(ctx)
		if err != nil {
			return nil, apiError(err, "nothing to export")
		}

		return &exportOutput{
			ContentDisposition: fmt.Sprintf("attachment; filename=%q", exportFilename(document.ExportedAt)),
			Body:               document,
		}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "import-library",
		Method:      http.MethodPost,
		Path:        "/api/import",
		Summary:     "Import a library",
		Description: "Loads a JSON document into your library.\n\n" +
			"The reader is deliberately forgiving, because the files worth importing come from " +
			"somewhere else. A document may carry every section or just one; the games section " +
			"alone is enough, since the platforms, genres, developers and publishers a game " +
			"names are created as they come up. The body may even be nothing but an array of " +
			"games.\n\n" +
			"Field names are matched ignoring case, spaces and punctuation, and common " +
			"alternatives are understood: `name` for `title`, `rating` for `score`, " +
			"`cover` or `image` for `cover_image_url`, `tags` for `genres`, and their Spanish " +
			"equivalents. Fields the format knows nothing about are ignored rather than " +
			"rejected. Statuses are read the same way: `backlog`, `in progress`, `finished` " +
			"and the like land on one of the four the application has.\n\n" +
			"Records are matched by name (by title, for a game), ignoring case and accents, so " +
			"importing the same file twice updates the same records instead of duplicating " +
			"them. With `merge`, an entry is skipped when nothing says which game it means: the " +
			"library has several games with its title, or it has one and the document has " +
			"several. When the library has none, every entry with that title is a new game, " +
			"except one identical to an earlier entry in every field, which is skipped. " +
			"Within a game, a field the document leaves out keeps the value the library " +
			"holds, while a field sent empty clears it.\n\n" +
			"Entries that cannot be imported do not fail the import: they are skipped and " +
			"listed in the report, together with everything the importer had to interpret. A " +
			"value longer than the application takes (a title over 255 characters, a name over " +
			"100) is left out the same way. " +
			"Nothing is written unless the whole document is applied, and `dry_run=true` " +
			"answers with the report without writing at all. The document can be up to 64 MiB.\n\n" +
			"`replace` empties your games and nobody else's. The platforms, genres, developers " +
			"and publishers stay: a document made by hand or by another app may carry only " +
			"games, and replacing the records with it would lose their icons, colours and " +
			"countries. Restoring a backup (POST /api/backup) replaces them too.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized, http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity},
		// Time enough to send that much over a slow connection.
		MaxBodyBytes:    maxImportDocumentSize,
		BodyReadTimeout: 5 * time.Minute,
	}, func(ctx context.Context, input *importInput) (*importOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		report, err := service.NewImporter(db, user.ID).Import(ctx, input.Body, service.ImportOptions{
			Mode:      service.ImportMode(input.Mode),
			DryRun:    input.DryRun,
			ImagesDir: imagesDir,
		})
		if err != nil {
			return nil, apiError(err, "nothing to import")
		}

		return &importOutput{Body: report}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "export-backup",
		Method:      http.MethodGet,
		Path:        "/api/backup",
		Summary:     "Export a full backup",
		Description: "Returns your whole account as a .zip. It holds the same library as " +
			"GET /api/export, plus your profile (name and picture), your preferences and every " +
			"cover and picture the library uses. The file needs nothing else to be " +
			"restored elsewhere.\n\n" +
			"It holds no password. Restoring it (POST /api/backup) keeps the account's " +
			"current password.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized},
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

		// Built in a temporary file rather than in memory, since a backup
		// carries every image, and sent from there with its length, so that
		// a browser can show how much of the download is left.
		archive, err := os.CreateTemp("", "gamelog-backup-*.zip")
		if err != nil {
			return nil, apiError(fmt.Errorf("creating the backup file: %w", err), "")
		}
		discard := func() {
			_ = archive.Close()
			_ = os.Remove(archive.Name())
		}
		exportedAt, err := service.ExportBackup(ctx, db, user, imagesDir, archive)
		if err != nil {
			discard()
			return nil, apiError(err, "nothing to export")
		}

		return &huma.StreamResponse{Body: func(ctx huma.Context) {
			defer discard()
			r, w := humachi.Unwrap(ctx)
			name := service.BackupFilename(exportedAt)
			w.Header().Set("Content-Type", "application/zip")
			w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", name))
			http.ServeContent(w, r, name, exportedAt, archive)
		}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "import-backup",
		Method:      http.MethodPost,
		Path:        "/api/backup",
		Summary:     "Restore a full backup",
		Description: "Loads a .zip produced by GET /api/backup: replaces your games, platforms, " +
			"genres, developers and publishers with the backup's, and your name, picture and " +
			"preferences, and restores every image the archive carries. Nothing that is replaced " +
			"goes to Deleted, and what is already in Deleted stays. The password, the recovery " +
			"codes and the API tokens stay as they are: a backup carries none.\n\n" +
			"First, the account as it is is kept as a backup of its own, which GET " +
			"/api/backup/before-restore downloads, in case the file was not the one meant. Only " +
			"the last one is kept.\n\n" +
			"Not with an API token, since it replaces the whole library: only a signed-in browser " +
			"can restore a backup.",
		Tags:     []string{portabilityTag},
		Metadata: auth.RequireSession(auth.AccessUser),
		Errors: []int{
			http.StatusUnauthorized, http.StatusForbidden,
			http.StatusRequestEntityTooLarge, http.StatusUnprocessableEntity,
		},
		Middlewares: huma.Middlewares{limitUpload(api, backupMaxSize, backupTooLarge(backupMaxSize))},
	}, func(ctx context.Context, input *importBackupInput) (*importBackupOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		// Read where the upload already is, in a temporary file, rather than
		// into memory: a backup carries every image of the library.
		file := input.RawBody.Data().File
		defer file.Close()
		if backupMaxSize > 0 && file.Size > backupMaxSize {
			return nil, huma.Error413RequestEntityTooLarge(backupTooLarge(backupMaxSize))
		}

		backup, err := service.ReadBackup(file, file.Size, backupMaxSize)
		if err != nil {
			return nil, huma.Error422UnprocessableEntity(err.Error())
		}

		// Every image is read, and its checksum checked, before anything
		// else: a damaged one is found while the account is still as it was.
		// Stored by the hash of their content, the images are never another
		// picture's, so storing them early changes nothing anyone sees.
		if err := backup.StoreImages(imagesDir); err != nil {
			var broken service.BackupError
			if errors.As(err, &broken) {
				return nil, huma.Error422UnprocessableEntity(broken.Error())
			}
			return nil, apiError(err, "")
		}

		// The copy replaces the one of the last restore only once this one
		// has gone through: a restore that fails leaves it as it was.
		copied, err := backups.SaveBeforeRestore(ctx, db, user, imagesDir, backupDir)
		if err != nil {
			return nil, apiError(fmt.Errorf("keeping a copy of the account before a restore: %w", err), "")
		}
		report, err := service.RestoreBackup(ctx, db, user.ID, backup)
		if err != nil {
			copied.Discard()
			return nil, apiError(err, "no such account")
		}
		if err := copied.Keep(); err != nil {
			// The restore went through, and saying it failed would be wrong.
			slog.Error("keeping the copy taken before a restore", "account", user.Username, "error", err)
		}

		// A backup made before uploads were normalised can carry images the
		// backend cannot read (AVIF under a .png name), or larger than they
		// are stored at now. Converted only now, once the games and the
		// account point at them, so that converting moves those references
		// along.
		normalized, err := imagefile.NormalizeStored(ctx, db, budget, imagesDir, backup.ImageNames(), stored.MaxSide, false)
		if err != nil {
			// As above: the restore went through, with the images as they were.
			slog.Error("converting the restored images", "account", user.Username, "error", err)
		}
		for _, failure := range normalized.Failed {
			slog.Warn("a restored image could not be read", "image", failure.Name, "error", failure.Err)
		}

		return &importBackupOutput{Body: report}, nil
	})
}

// exportFilename is what a browser saves the export as.
func exportFilename(at time.Time) string {
	return "gamelog-" + at.Format(time.DateOnly) + ".json"
}

// backupTooLarge is the error for a backup over maxSize bytes.
func backupTooLarge(maxSize int64) string {
	return fmt.Sprintf("this server restores backups of up to %d MiB (GAMELOG_BACKUP_MAX_SIZE)", maxSize>>20)
}
