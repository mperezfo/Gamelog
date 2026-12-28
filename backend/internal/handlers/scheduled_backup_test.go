package handlers_test

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/mperezfo/gamelog/internal/backups"
	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/router"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

type scheduledBackupsBody struct {
	BeforeRestore *struct {
		Games *int `json:"games"`
	} `json:"before_restore"`
	ByAdmin []struct {
		ID    string `json:"id"`
		Games *int   `json:"games"`
	} `json:"by_admin"`
	Enabled   bool `json:"enabled"`
	Retention struct {
		Daily   int `json:"daily"`
		Weekly  int `json:"weekly"`
		Monthly int `json:"monthly"`
	} `json:"retention"`
	Overdue bool `json:"overdue"`
	Backups []struct {
		Date     string `json:"date"`
		Size     int64  `json:"size"`
		Games    *int   `json:"games"`
		TooLarge bool   `json:"too_large"`
	} `json:"backups"`
}

// The scheduled backups of the account signed in, as the scheduler leaves
// them on disk: listed newest first, a half-written one and anything not
// named like a backup left out, and each one downloadable as it is.
func TestScheduledBackupsListAndDownload(t *testing.T) {
	db := testsupport.NewDatabase(t)
	dir := t.TempDir()
	// Restores take 100 bytes at most: the real backup below is larger.
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir(), BackupDir: dir,
		BackupRetention: config.Retention{Daily: 7, Monthly: 12}, BackupMaxSize: 100}
	handler := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "Plåyer", false)

	var me models.User
	decode(t, request(t, handler, http.MethodGet, "/api/auth/me", nil), &me)

	empty := request(t, handler, http.MethodGet, "/api/backup/scheduled", nil)
	expectStatus(t, empty, http.StatusOK, "listing the scheduled backups of an account with none yet")
	var none scheduledBackupsBody
	decode(t, empty, &none)
	if !none.Enabled || none.Backups == nil || len(none.Backups) != 0 {
		t.Errorf("before any backup = %+v, want on with an empty list", none)
	}

	account := filepath.Join(dir, itoa(me.ID)+"-player")
	if err := os.MkdirAll(account, 0o755); err != nil {
		t.Fatal(err)
	}
	// The newest a real backup, as far as counting its games goes.
	var newest bytes.Buffer
	writer := zip.NewWriter(&newest)
	document, err := writer.Create("gamelog.json")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := document.Write([]byte(`{"version": 1, "games": [{"title": "Celeste"}, {"title": "Hades"}]}`)); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	for name, content := range map[string]string{
		"gamelog-backup-2026-12-11.zip":      "older",
		"gamelog-backup-2026-12-13.zip":      newest.String(),
		".gamelog-backup-123.tmp":            "half written",
		"notes.txt":                          "not a backup",
		"gamelog-backup-2026-12-12.zip.part": "not a backup either",
	} {
		if err := os.WriteFile(filepath.Join(account, name), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	listed := request(t, handler, http.MethodGet, "/api/backup/scheduled", nil)
	expectStatus(t, listed, http.StatusOK, "listing the scheduled backups")
	var body scheduledBackupsBody
	decode(t, listed, &body)
	if !body.Enabled || body.Retention.Daily != 7 || body.Retention.Weekly != 0 || body.Retention.Monthly != 12 {
		t.Errorf("status = %+v, want on, keeping 7 daily and 12 monthly", body)
	}
	if body.Overdue {
		t.Error("a server started a moment ago says its backups are overdue")
	}
	if len(body.Backups) != 2 || body.Backups[0].Date != "2026-12-13" || body.Backups[0].Size != int64(newest.Len()) ||
		body.Backups[1].Date != "2026-12-11" {
		t.Fatalf("backups = %+v, want 2026-12-13 then 2026-12-11", body.Backups)
	}
	if games := body.Backups[0].Games; games == nil || *games != 2 {
		t.Errorf("games in the newest = %v, want 2", games)
	}
	if games := body.Backups[1].Games; games != nil {
		t.Errorf("games in a file that is not a backup = %d, want none", *games)
	}
	if !body.Backups[0].TooLarge || body.Backups[1].TooLarge {
		t.Errorf("too large = %v and %v, want only the newest, over the 100 bytes a restore takes",
			body.Backups[0].TooLarge, body.Backups[1].TooLarge)
	}

	downloaded := request(t, handler, http.MethodGet, "/api/backup/scheduled/2026-12-13", nil)
	expectStatus(t, downloaded, http.StatusOK, "downloading a scheduled backup")
	if got := downloaded.Body.String(); got != newest.String() {
		t.Errorf("downloaded %q, want the file as it is", got)
	}
	if got := downloaded.Header().Get("Content-Disposition"); got != `attachment; filename="gamelog-backup-2026-12-13.zip"` {
		t.Errorf("Content-Disposition = %q", got)
	}
	if got := downloaded.Header().Get("Content-Type"); got != "application/zip" {
		t.Errorf("Content-Type = %q, want application/zip", got)
	}

	expectStatus(t, request(t, handler, http.MethodGet, "/api/backup/scheduled/2026-12-12", nil),
		http.StatusNotFound, "downloading the backup of a day without one")
	expectStatus(t, request(t, handler, http.MethodGet, "/api/backup/scheduled/2026-13-01", nil),
		http.StatusUnprocessableEntity, "downloading the backup of a day that does not exist")

	// Another account sees none of them.
	other := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "other", false)
	var theirs scheduledBackupsBody
	decode(t, request(t, other, http.MethodGet, "/api/backup/scheduled", nil), &theirs)
	if len(theirs.Backups) != 0 {
		t.Errorf("another account lists %+v, want none", theirs.Backups)
	}
	expectStatus(t, request(t, other, http.MethodGet, "/api/backup/scheduled/2026-12-13", nil),
		http.StatusNotFound, "downloading another account's backup")
}

// A server that takes no backups says so, and serves none, whatever is on
// disk.
func TestScheduledBackupsOff(t *testing.T) {
	db := testsupport.NewDatabase(t)
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir(), BackupDir: t.TempDir()}
	handler := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "player", false)

	listed := request(t, handler, http.MethodGet, "/api/backup/scheduled", nil)
	expectStatus(t, listed, http.StatusOK, "listing the scheduled backups with them off")
	var body scheduledBackupsBody
	decode(t, listed, &body)
	if body.Enabled || body.Overdue || len(body.Backups) != 0 {
		t.Errorf("status = %+v, want off and empty", body)
	}
	expectStatus(t, request(t, handler, http.MethodGet, "/api/backup/scheduled/2026-12-13", nil),
		http.StatusNotFound, "downloading a scheduled backup with them off")
}

// The backups the admin made show with scheduled ones off, to their account
// alone.
func TestAdminBackupsListAndDownload(t *testing.T) {
	db := testsupport.NewDatabase(t)
	dir, imagesDir := t.TempDir(), t.TempDir()
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: imagesDir, BackupDir: dir}
	handler := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "player", false)
	var me models.User
	decode(t, request(t, handler, http.MethodGet, "/api/auth/me", nil), &me)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{"title": "Celeste", "status": "played", "position": 1})
	expectStatus(t, created, http.StatusCreated, "creating a game")
	made, err := backups.SaveByAdmin(context.Background(), db, &me, imagesDir, dir)
	if err != nil {
		t.Fatalf("SaveByAdmin: %v", err)
	}

	listed := request(t, handler, http.MethodGet, "/api/backup/scheduled", nil)
	expectStatus(t, listed, http.StatusOK, "listing the backups")
	var body scheduledBackupsBody
	decode(t, listed, &body)
	if body.Enabled || len(body.Backups) != 0 || len(body.ByAdmin) != 1 ||
		body.ByAdmin[0].Games == nil || *body.ByAdmin[0].Games != 1 {
		t.Fatalf("backups = %+v, want only the admin's, with a game", body)
	}
	path := "/api/backup/by-admin/" + body.ByAdmin[0].ID

	downloaded := request(t, handler, http.MethodGet, path, nil)
	expectStatus(t, downloaded, http.StatusOK, "downloading a backup the admin made")
	want, err := os.ReadFile(made.Path)
	if err != nil || !bytes.Equal(downloaded.Body.Bytes(), want) {
		t.Errorf("downloaded %d bytes, want the %d of the file (%v)", downloaded.Body.Len(), len(want), err)
	}
	expectStatus(t, uploadBackup(t, handler, downloaded.Body.Bytes()), http.StatusOK, "restoring it")

	for _, id := range []string{"2026-01-01_00-00-00", "..%2F..%2Fetc", "nothing"} {
		expectStatus(t, request(t, handler, http.MethodGet, "/api/backup/by-admin/"+id, nil),
			http.StatusNotFound, "downloading a backup that is not there")
	}
	other := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "other", false)
	expectStatus(t, request(t, other, http.MethodGet, path, nil),
		http.StatusNotFound, "downloading another account's backup")
}

// The admin owns no library and has no backups to see.
func TestScheduledBackupsRefuseTheAdmin(t *testing.T) {
	db := testsupport.NewDatabase(t)
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir(), BackupDir: t.TempDir(), BackupRetention: config.Retention{Daily: 7}}
	handler := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "admin", true)

	expectStatus(t, request(t, handler, http.MethodGet, "/api/backup/scheduled", nil),
		http.StatusForbidden, "listing scheduled backups as the admin")
}

// A restore first keeps the account as it was, even with scheduled backups
// off, and a file that is not a backup leaves that copy alone.
func TestRestoreKeepsACopyOfTheAccount(t *testing.T) {
	db := testsupport.NewDatabase(t)
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir(), BackupDir: t.TempDir()}
	handler := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "player", false)

	expectStatus(t, request(t, handler, http.MethodGet, "/api/backup/before-restore", nil),
		http.StatusNotFound, "downloading the copy before any restore")

	createGame := func(title string) {
		created := request(t, handler, http.MethodPost, "/api/games", map[string]any{"title": title, "status": "played", "position": 1})
		expectStatus(t, created, http.StatusCreated, "creating "+title)
	}
	createGame("Celeste")
	exported := request(t, handler, http.MethodGet, "/api/backup", nil)
	expectStatus(t, exported, http.StatusOK, "exporting a backup")
	createGame("Hades")

	expectStatus(t, uploadBackup(t, handler, exported.Body.Bytes()), http.StatusOK, "restoring the backup")
	copyHolds(t, handler, 2)

	expectStatus(t, uploadBackup(t, handler, []byte("not a zip")),
		http.StatusUnprocessableEntity, "restoring a file that is not a backup")
	copyHolds(t, handler, 2)

	// A backup whose image is damaged is only found out once the image is
	// read: still before the copy, which keeps the account as it was before
	// the last restore that went through.
	expectStatus(t, uploadBackup(t, handler, damagedBackup(t)),
		http.StatusUnprocessableEntity, "restoring a backup with a damaged image")
	copyHolds(t, handler, 2)
}

// damagedBackup is a backup whose one image fails its checksum.
func damagedBackup(t *testing.T) []byte {
	t.Helper()
	sum := sha256.Sum256(onePixelPNG)
	name := hex.EncodeToString(sum[:]) + ".png"
	document, err := json.Marshal(map[string]any{
		"version": 1,
		"games":   []map[string]any{{"title": "Hades", "status": "played", "cover_url": "/api/images/" + name}},
		"account": map[string]any{"name": "Player"},
	})
	if err != nil {
		t.Fatal(err)
	}

	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	for entry, content := range map[string][]byte{"gamelog.json": document, "images/" + name: onePixelPNG} {
		// Stored as they are, so that the image's bytes are in the archive
		// to be changed.
		w, err := writer.CreateHeader(&zip.FileHeader{Name: entry, Method: zip.Store})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write(content); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	damaged := archive.Bytes()
	at := bytes.Index(damaged, onePixelPNG)
	if at < 0 {
		t.Fatal("the image is not in the archive as it is")
	}
	damaged[at+len(onePixelPNG)/2] ^= 0xff
	return damaged
}

// copyHolds checks that the copy taken before the last restore is listed,
// and downloads, with that many games.
func copyHolds(t *testing.T, handler http.Handler, games int) {
	t.Helper()
	var body scheduledBackupsBody
	decode(t, request(t, handler, http.MethodGet, "/api/backup/scheduled", nil), &body)
	if body.BeforeRestore == nil || body.BeforeRestore.Games == nil || *body.BeforeRestore.Games != games {
		t.Fatalf("the copy before the restore is listed as %+v, want %d games", body.BeforeRestore, games)
	}

	downloaded := request(t, handler, http.MethodGet, "/api/backup/before-restore", nil)
	expectStatus(t, downloaded, http.StatusOK, "downloading the copy before the restore")
	var document struct {
		Games []struct{} `json:"games"`
	}
	if err := json.Unmarshal(readZipEntry(t, downloaded.Body.Bytes(), "gamelog.json"), &document); err != nil {
		t.Fatalf("its gamelog.json is not valid JSON: %v", err)
	}
	if len(document.Games) != games {
		t.Errorf("the copy holds %d games, want %d", len(document.Games), games)
	}
}
