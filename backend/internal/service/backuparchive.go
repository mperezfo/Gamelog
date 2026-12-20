package service

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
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
		Name:         user.Name,
		AvatarURL:    user.AvatarURL,
		PasswordHash: user.PasswordHash,
		Preferences:  user.Preferences,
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

// MaxBackupSize caps a backup upload before it is read into memory: a
// library's own covers add up, but nothing legitimate needs more than this.
const MaxBackupSize = 128 << 20 // 128 MiB

// maxBackupEntry caps one file of a backup once decompressed, and
// maxBackupContents all of them together, so that a small archive cannot
// decompress into more than the server can hold. An image is at most what an
// upload or an import stores, and the images, already compressed, take about
// as much room in the archive as out of it.
const (
	maxBackupEntry    = 64 << 20 // 64 MiB
	maxBackupContents = 4 * MaxBackupSize
)

// errBackupTooLarge is a backup whose files decompress past those caps.
var errBackupTooLarge = errors.New("the backup decompresses into more than a backup can hold")

// Backup is what a backup .zip holds.
type Backup struct {
	// Library is the games and records, to import in replace mode.
	Library ImportDocument
	Account AccountEntry
	// Images are keyed by the content-addressed name they are restored
	// under, already checked to be one.
	Images map[string][]byte
}

// ReadBackup splits a backup .zip into the library, the account section and
// the images it carries.
func ReadBackup(data []byte) (Backup, error) {
	var empty Backup

	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return empty, fmt.Errorf("not a valid .zip file: %w", err)
	}

	body, err := readZipFile(archive, BackupDocumentName)
	if errors.Is(err, errBackupTooLarge) {
		return empty, err
	}
	if err != nil {
		return empty, fmt.Errorf("the archive has no %s: %w", BackupDocumentName, err)
	}
	total := len(body)

	var library ImportDocument
	if err := json.Unmarshal(body, &library); err != nil {
		return empty, fmt.Errorf("reading the library: %w", err)
	}

	var wrapper struct {
		Account AccountEntry `json:"account"`
	}
	if err := json.Unmarshal(body, &wrapper); err != nil {
		return empty, fmt.Errorf("reading the account: %w", err)
	}
	if err := wrapper.Account.Validate(); err != nil {
		return empty, err
	}

	images := map[string][]byte{}
	for _, file := range archive.File {
		// Only a stored image's own kind of name: a hash and an extension,
		// which leaves no way to reach outside the images directory. The
		// check for ".." says so outright, for whoever reads this.
		name, ok := strings.CutPrefix(file.Name, "images/")
		if !ok || name == "" || strings.Contains(name, "..") || !imagefile.ValidName(name) {
			continue
		}

		content, err := readZipEntry(file)
		if errors.Is(err, errBackupTooLarge) {
			return empty, err
		}
		if err != nil {
			return empty, fmt.Errorf("reading %s: %w", file.Name, err)
		}
		if total += len(content); total > maxBackupContents {
			return empty, errBackupTooLarge
		}
		images[name] = content
	}

	return Backup{Library: library, Account: wrapper.Account, Images: images}, nil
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
