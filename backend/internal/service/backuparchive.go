package service

import (
	"archive/zip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// BackupDocumentName is the library and account document inside a backup
// .zip. Everything else in the archive is an image, under images/.
const BackupDocumentName = "gamelog.json"

// BackupFilename is what a full backup made at a moment is called: what a
// browser saves one as, and what a scheduled one is stored as.
func BackupFilename(at time.Time) string {
	return "gamelog-backup-" + at.Format(time.DateOnly) + ".zip"
}

// AccountEntryOf is the account section of a backup of user.
func AccountEntryOf(user *models.User) AccountEntry {
	return AccountEntry{
		Name:        user.Name,
		AvatarURL:   user.AvatarURL,
		Preferences: user.Preferences,
	}
}

// ExportBackup writes the full backup of an account to w: its library, its
// profile and every image they use, as a .zip. It returns when the backup
// was made. The same file whether it is downloaded or taken on a schedule,
// so that either restores the same way.
//
// The archive is streamed, so a scheduled backup goes straight to its file
// and only one image at a time is held in memory.
func ExportBackup(ctx context.Context, db *gorm.DB, user *models.User, imagesDir string, w io.Writer) (time.Time, error) {
	document, err := NewExporter(db, user.ID).Export(ctx)
	if err != nil {
		return time.Time{}, err
	}
	if err := writeBackupArchive(w, document, AccountEntryOf(user), imagesDir); err != nil {
		return time.Time{}, fmt.Errorf("building the backup: %w", err)
	}
	return document.ExportedAt, nil
}

// writeBackupArchive writes a Document and its account as gamelog.json, plus
// every cover and avatar either of them names, into a .zip.
//
// An image the database still names but whose file is gone from disk is left
// out rather than failing the whole export: a missing cover is something to
// notice in the application, not a reason a backup of everything else cannot
// be made.
func writeBackupArchive(w io.Writer, document *Document, account AccountEntry, imagesDir string) error {
	body, err := json.Marshal(BackupDocument{Document: document, Account: account})
	if err != nil {
		return fmt.Errorf("encoding the backup document: %w", err)
	}

	archive := zip.NewWriter(w)

	entry, err := archive.Create(BackupDocumentName)
	if err != nil {
		return err
	}
	if _, err := entry.Write(body); err != nil {
		return err
	}

	for _, name := range referencedImages(document, account.AvatarURL) {
		if err := addImageToZip(archive, imagesDir, name); err != nil {
			return err
		}
	}

	if err := archive.Close(); err != nil {
		return fmt.Errorf("closing the backup archive: %w", err)
	}
	return nil
}

func addImageToZip(archive *zip.Writer, imagesDir, name string) error {
	file, err := os.Open(filepath.Join(imagesDir, name))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("reading %s: %w", name, err)
	}
	defer file.Close()

	// Stored as they are: covers and avatars are already compressed, so
	// deflating them again saves a percent or two and takes most of the
	// time the whole backup takes to build.
	entry, err := archive.CreateHeader(&zip.FileHeader{
		Name:   path.Join("images", name),
		Method: zip.Store,
	})
	if err != nil {
		return err
	}
	if _, err := io.Copy(entry, file); err != nil {
		return fmt.Errorf("reading %s: %w", name, err)
	}
	return nil
}

// referencedImages is the de-duplicated, content-addressed filenames a
// document's covers and an account's avatar point at.
func referencedImages(document *Document, avatarURL *string) []string {
	seen := map[string]struct{}{}
	var names []string

	add := func(url *string) {
		if url == nil {
			return
		}
		name, ok := strings.CutPrefix(*url, "/api/images/")
		if !ok || !imagefile.ValidName(name) {
			return
		}
		if _, ok := seen[name]; ok {
			return
		}
		seen[name] = struct{}{}
		names = append(names, name)
	}

	add(avatarURL)
	for _, game := range document.Games {
		add(game.CoverImageURL)
	}
	return names
}

// maxBackupEntry caps one file of a backup once decompressed, so that a
// small archive cannot decompress into more than the server can hold. An
// image is at most what an upload or an import stores, so no real backup
// comes near it.
const maxBackupEntry = 64 << 20 // 64 MiB

// contentsPerArchive is how many times its own size a backup may decompress
// into, all its files together. The images, already compressed, take about as
// much room in the archive as out of it.
const contentsPerArchive = 4

// errBackupTooLarge is a backup whose files decompress past those caps.
var errBackupTooLarge = errors.New("the backup decompresses into more than a backup can hold")

// Backup is what a backup .zip holds.
type Backup struct {
	// Library is the games and records, to import in replace mode.
	Library ImportDocument
	Account AccountEntry
	// Images are the images the archive carries. Each is read only as it is
	// stored (see StoreImages), so that a backup is never held in memory.
	Images []BackupImage
}

// BackupImage is one image of a backup.
type BackupImage struct {
	// Name is the content-addressed name it is restored under, already
	// checked to be one.
	Name string
	file *zip.File
}

// ReadBackup opens a backup .zip of size bytes, read from r, and reads its
// library and account section. The images stay in the archive until
// StoreImages writes them.
//
// maxSize is the largest backup the server takes, 0 for any size. All its
// files together may decompress into at most contentsPerArchive times that.
func ReadBackup(r io.ReaderAt, size, maxSize int64) (Backup, error) {
	var empty Backup

	archive, err := zip.NewReader(r, size)
	if err != nil {
		// The zip reader's own words ("zip: not a valid zip file") only
		// repeat this.
		return empty, errors.New("this file is not a .zip")
	}

	// The sizes the archive declares are checked up front, so that a backup
	// too large to hold fails before anything is written. A file that
	// decompresses into more than it declares fails as it is read, since the
	// zip reader checks each one against its declared size.
	var total uint64
	for _, file := range archive.File {
		if file.UncompressedSize64 > maxBackupEntry {
			return empty, errBackupTooLarge
		}
		total += file.UncompressedSize64
	}
	if maxSize > 0 && total > uint64(contentsPerArchive*maxSize) {
		return empty, errBackupTooLarge
	}

	body, err := readZipFile(archive, BackupDocumentName)
	if errors.Is(err, errBackupTooLarge) {
		return empty, err
	}
	if err != nil {
		return empty, fmt.Errorf("this .zip is not a Gamelog backup: it has no %s", BackupDocumentName)
	}

	var library ImportDocument
	if err := json.Unmarshal(body, &library); err != nil {
		return empty, damagedDocument(err)
	}

	var wrapper struct {
		Account AccountEntry `json:"account"`
	}
	if err := json.Unmarshal(body, &wrapper); err != nil {
		return empty, damagedDocument(err)
	}
	if err := wrapper.Account.Validate(); err != nil {
		return empty, err
	}
	wrapper.Account.Name = strings.TrimSpace(wrapper.Account.Name)

	images := []BackupImage{}
	seen := map[string]bool{}
	for _, file := range archive.File {
		// Only a stored image's own kind of name: a hash and an extension,
		// which leaves no way to reach outside the images directory. The
		// check for ".." says so outright, for whoever reads this.
		name, ok := strings.CutPrefix(file.Name, "images/")
		if !ok || name == "" || strings.Contains(name, "..") || !imagefile.ValidName(name) || seen[name] {
			continue
		}
		seen[name] = true
		images = append(images, BackupImage{Name: name, file: file})
	}

	return Backup{Library: library, Account: wrapper.Account, Images: images}, nil
}

// damagedDocument is what to say of a backup whose gamelog.json is not what
// the app writes. The decoder's own words are only logged.
func damagedDocument(err error) error {
	slog.Warn("a backup's document could not be read", "error", err)
	return fmt.Errorf("the backup is damaged: %s cannot be read", BackupDocumentName)
}

// StoreImages writes the backup's images into dir, one at a time. Each name
// is content-addressed, so a file already on disk under it keeps its bytes,
// which are already right, as with a duplicate upload.
//
// An image whose name is not the hash of its bytes is left out, and logged:
// stored, it would show under the name of another picture to every account
// that later uploads that one. The app never writes one; only an archive put
// together by hand can hold it.
//
// An image that cannot be read gives a BackupError: the file is damaged.
func (b *Backup) StoreImages(dir string) error {
	kept := b.Images[:0]
	for _, image := range b.Images {
		content, err := readZipEntry(image.file)
		if errors.Is(err, errBackupTooLarge) {
			return BackupError{err}
		}
		if err != nil {
			slog.Warn("a backup's image could not be read", "name", image.file.Name, "error", err)
			return BackupError{fmt.Errorf("the backup is damaged: %s cannot be read", image.file.Name)}
		}
		ext := filepath.Ext(image.Name)
		if imagefile.Name(content, ext) != image.Name {
			slog.Warn("left out a restored image whose name is not the hash of its content", "name", image.Name)
			continue
		}
		if err := imagefile.Store(filepath.Join(dir, image.Name), content); err != nil {
			return fmt.Errorf("restoring %s: %w", image.Name, err)
		}
		kept = append(kept, image)
	}
	b.Images = kept
	return nil
}

// BackupError is a backup that cannot be restored as it is, which whoever
// sent it can do something about, unlike a full disk.
type BackupError struct{ err error }

func (e BackupError) Error() string { return e.err.Error() }
func (e BackupError) Unwrap() error { return e.err }

// RestoreBackup replaces an account's games with a backup's, as a replace
// import does, and its name, picture and preferences with the backup's
// account section, in one transaction: either all of it is restored or none
// of it is. The images are stored beforehand (see StoreImages).
func RestoreBackup(ctx context.Context, db *gorm.DB, userID uint64, backup Backup) (*ImportReport, error) {
	account := backup.Account
	return NewImporter(db, userID).Import(ctx, backup.Library, ImportOptions{
		Mode:           ImportModeReplace,
		ReplaceRecords: true,
		Then: func(tx *gorm.DB) error {
			return repository.NewUserRepository(tx).RestoreAccount(
				ctx, userID, account.Name, account.AvatarURL, account.Preferences.Normalise())
		},
	})
}

// ImageNames is the names the backup's images are restored under.
func (b Backup) ImageNames() []string {
	names := make([]string, 0, len(b.Images))
	for _, image := range b.Images {
		names = append(names, image.Name)
	}
	return names
}

func readZipFile(archive *zip.Reader, name string) ([]byte, error) {
	file, err := archive.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	return readCapped(file)
}

func readZipEntry(file *zip.File) ([]byte, error) {
	reader, err := file.Open()
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	return readCapped(reader)
}

// readCapped reads one decompressed file of a backup, up to maxBackupEntry.
// The sizes the archive declares are not trusted: they are whatever whoever
// made it wrote.
func readCapped(reader io.Reader) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(reader, maxBackupEntry+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxBackupEntry {
		return nil, errBackupTooLarge
	}
	return data, nil
}
