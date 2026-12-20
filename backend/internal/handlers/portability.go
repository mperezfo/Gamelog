package handlers

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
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

// exportBackupOutput carries a whole backup .zip and the header that makes a
// browser save it as a file. The archive is built in full before it is sent,
// so its length is known, and spelled out: net/http would otherwise send a
// body this large in chunks, leaving a browser no way to tell how much of the
// download is left.
type exportBackupOutput struct {
	ContentType        string `header:"Content-Type"`
	ContentDisposition string `header:"Content-Disposition"`
	ContentLength      int    `header:"Content-Length"`
	Body               []byte
}

// importBackupInput is a backup .zip, uploaded as a form file the same way a
// cover image is.
type importBackupInput struct {
	RawBody huma.MultipartFormFiles[struct {
		File huma.FormFile `form:"file" required:"true"`
	}]
}

// importBackupOutput carries the import report and the fresh session cookie:
// restoring a backup ends every session the account had, this browser's
// included, so a new one has to replace it for the request that asked to
// stay logged in.
type importBackupOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
	Body      *service.ImportReport
}

// registerPortability registers the JSON import and export, and the full
// account backup.
func registerPortability(api huma.API, db *gorm.DB, authentication *auth.Service, stored Images, budget *imagefile.Budget) {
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
			"them. Within a game, a field the document leaves out keeps the value the library " +
			"holds, while a field sent empty clears it.\n\n" +
			"Entries that cannot be imported do not fail the import: they are skipped and " +
			"listed in the report, together with everything the importer had to interpret. A " +
			"value longer than the application takes (a title over 255 characters, a name over " +
			"100) is left out the same way. " +
			"Nothing is written unless the whole document is applied, and `dry_run=true` " +
			"answers with the report without writing at all. The document can be up to 64 MiB.\n\n" +
			"`replace` empties your games and nobody else's. The platforms, genres, developers " +
			"and publishers survive it too: they are, at worst, unused entries in a dropdown " +
			"afterwards, and deleting one is its own deliberate act.",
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
			Mode:   service.ImportMode(input.Mode),
			DryRun: input.DryRun,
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
		Description: "Returns your whole account as a .zip: the same library GET /api/export " +
			"writes, plus your profile (name, picture and password) and every cover and " +
			"avatar image the library uses, so the file needs nothing else to be restored " +
			"elsewhere.\n\n" +
			"Restoring it (POST /api/backup) forces a password change before anything else " +
			"works, since the file carries your password hash and whoever holds it could " +
			"otherwise sign in as you until it is changed.",
		Tags:   []string{portabilityTag},
		Errors: []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*exportBackupOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		var archive bytes.Buffer
		exportedAt, err := service.ExportBackup(ctx, db, user, imagesDir, &archive)
		if err != nil {
			return nil, apiError(err, "nothing to export")
		}

		return &exportBackupOutput{
			ContentType:        "application/zip",
			ContentDisposition: fmt.Sprintf("attachment; filename=%q", service.BackupFilename(exportedAt)),
			ContentLength:      archive.Len(),
			Body:               archive.Bytes(),
		}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "import-backup",
		Method:      http.MethodPost,
		Path:        "/api/backup",
		Summary:     "Restore a full backup",
		Description: "Loads a .zip produced by GET /api/backup: replaces your games the same " +
			"way POST /api/import does in replace mode (the platforms, genres, developers and " +
			"publishers survive), replaces your name, picture and password, and restores every " +
			"image the archive carries.\n\n" +
			"Because the file carries your password hash as it was at export time, restoring it " +
			"ends every session the account had, this browser's included (a fresh one opens in " +
			"its place), and nothing but changing your password works until you do.\n\n" +
			"Not with an API token, since it replaces the password: only a signed-in browser " +
			"can restore a backup.",
		Tags:     []string{portabilityTag},
		Metadata: auth.RequireSession(auth.AccessUser),
		Errors:   []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *importBackupInput) (*importBackupOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		file := input.RawBody.Data().File
		if file.Size > service.MaxBackupSize {
			return nil, huma.Error422UnprocessableEntity("backups are capped at 128 MiB")
		}

		data, err := io.ReadAll(io.LimitReader(file, service.MaxBackupSize+1))
		if err != nil {
			return nil, fmt.Errorf("reading the uploaded backup: %w", err)
		}

		backup, err := service.ReadBackup(data)
		if err != nil {
			return nil, huma.Error422UnprocessableEntity(err.Error())
		}

		// Each name is content-addressed, so a file already on disk under it
		// keeps its bytes, which are already right, as with a duplicate upload.
		for name, content := range backup.Images {
			if err := imagefile.Store(filepath.Join(imagesDir, name), content); err != nil {
				return nil, fmt.Errorf("restoring %s: %w", name, err)
			}
		}

		report, err := service.NewImporter(db, user.ID).Import(ctx, backup.Library, service.ImportOptions{
			Mode: service.ImportModeReplace,
		})
		if err != nil {
			return nil, apiError(err, "nothing to import")
		}

		account := backup.Account
		if err := authentication.RestoreAccount(ctx, user.ID, account.Name, account.AvatarURL, account.PasswordHash, account.Preferences.Normalise()); err != nil {
			return nil, apiError(err, "no such account")
		}

		// A backup made before uploads were normalised can carry images the
		// backend cannot read (AVIF under a .png name), or larger than they
		// are stored at now. Converted only now,
		// once the games and the account point at them, so that converting
		// moves those references along.
		names := make([]string, 0, len(backup.Images))
		for name := range backup.Images {
			names = append(names, name)
		}
		normalized, err := imagefile.NormalizeStored(ctx, db, budget, imagesDir, names, stored.MaxSide, false)
		if err != nil {
			return nil, err
		}
		for _, failure := range normalized.Failed {
			slog.Warn("a restored image could not be read", "image", failure.Name, "error", failure.Err)
		}

		session, err := authentication.Open(ctx, user.ID)
		if err != nil {
			return nil, fmt.Errorf("opening a fresh session: %w", err)
		}

		return &importBackupOutput{SetCookie: authentication.Cookie(session), Body: report}, nil
	})
}

// exportFilename is what a browser saves the export as.
func exportFilename(at time.Time) string {
	return "gamelog-" + at.Format(time.DateOnly) + ".json"
}
