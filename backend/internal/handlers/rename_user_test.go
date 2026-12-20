package handlers_test

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/router"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// Renaming an account: it signs in with the new name only, its sessions
// stay open, its scheduled backups move with it, and a lock carries over.
func TestTheAdminRenamesAnAccount(t *testing.T) {
	db := testsupport.NewDatabase(t)
	now := time.Date(2026, 12, 13, 12, 0, 0, 0, time.UTC)
	service := auth.NewService(db, auth.Options{
		Lifetime: testSessionLifetime,
		Limiter:  auth.NewLoginLimiter(func() time.Time { return now }),
	})
	dir := t.TempDir()
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir(), BackupDir: dir, BackupRetention: config.Retention{Daily: 7}}
	handler := router.New(cfg, db, service, handlers.Sources{}, "test")
	admin := signedIn(t, handler, db, auth.AdminUsername, true)
	player := signedIn(t, handler, db, "player", false)
	signedIn(t, handler, db, "Other", false)

	var me models.User
	decode(t, request(t, player, http.MethodGet, "/api/auth/me", nil), &me)
	id := itoa(me.ID)
	if err := os.MkdirAll(filepath.Join(dir, id+"-player"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, id+"-player", "gamelog-backup-2026-12-13.zip"), []byte("backup"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Locked out under the old name, from one address.
	wrong := map[string]string{"username": "player", "password": "not the password"}
	for range 5 {
		expectStatus(t, request(t, handler, http.MethodPost, "/api/auth/login", wrong),
			http.StatusUnauthorized, "logging in with a wrong password")
	}

	rename := func(target http.Handler, accountID, username string) *http.Response {
		t.Helper()
		return request(t, target, http.MethodPut, "/api/users/"+accountID+"/username",
			map[string]string{"username": username}).Result()
	}

	if status := rename(player, id, "Jugadora").StatusCode; status != http.StatusForbidden {
		t.Errorf("an account renaming itself: status = %d, want 403", status)
	}
	if status := rename(admin, id, "OTHER").StatusCode; status != http.StatusConflict {
		t.Errorf("renaming to another account's name, in other case: status = %d, want 409", status)
	}
	var adminUser models.User
	decode(t, request(t, admin, http.MethodGet, "/api/auth/me", nil), &adminUser)
	if status := rename(admin, itoa(adminUser.ID), "root").StatusCode; status != http.StatusConflict {
		t.Errorf("renaming the admin: status = %d, want 409", status)
	}
	if status := rename(admin, "999999", "nobody").StatusCode; status != http.StatusNotFound {
		t.Errorf("renaming an account that does not exist: status = %d, want 404", status)
	}

	renamed := request(t, admin, http.MethodPut, "/api/users/"+id+"/username", map[string]string{"username": " Jugadora "})
	expectStatus(t, renamed, http.StatusOK, "renaming the account")
	var body models.User
	decode(t, renamed, &body)
	if body.Username != "Jugadora" {
		t.Errorf("username = %q, want it trimmed to %q", body.Username, "Jugadora")
	}

	// The backups moved, and are listed under the new name.
	if _, err := os.Stat(filepath.Join(dir, id+"-player")); !os.IsNotExist(err) {
		t.Errorf("the old backup directory is still there: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, id+"-jugadora", "gamelog-backup-2026-12-13.zip")); err != nil {
		t.Errorf("the backup did not move to the new directory: %v", err)
	}
	var scheduled scheduledBackupsBody
	decode(t, request(t, player, http.MethodGet, "/api/backup/scheduled", nil), &scheduled)
	if len(scheduled.Backups) != 1 {
		t.Errorf("backups listed after the rename = %+v, want the one", scheduled.Backups)
	}

	// The session stayed open; the lock came along.
	expectStatus(t, request(t, player, http.MethodGet, "/api/auth/me", nil), http.StatusOK, "the renamed account's session")
	right := map[string]string{"username": "jugadora", "password": testPassword}
	expectStatus(t, request(t, handler, http.MethodPost, "/api/auth/login", right),
		http.StatusTooManyRequests, "logging in under the new name while the old one is locked")
	now = now.Add(time.Minute)
	login(t, handler, "jugadora", testPassword)
	old := map[string]string{"username": "player", "password": testPassword}
	expectStatus(t, request(t, handler, http.MethodPost, "/api/auth/login", old),
		http.StatusUnauthorized, "logging in under the old name")

	// The same name again changes nothing.
	expectStatus(t, request(t, admin, http.MethodPut, "/api/users/"+id+"/username", map[string]string{"username": "Jugadora"}),
		http.StatusOK, "renaming to the same name")
}
