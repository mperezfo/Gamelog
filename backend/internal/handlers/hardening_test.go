package handlers_test

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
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

// limitedRouter is a router whose failed password checks are held back, at
// a time the test does not move.
func limitedRouter(t *testing.T) (http.Handler, http.Handler) {
	t.Helper()
	db := testsupport.NewDatabase(t)
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	service := auth.NewService(db, auth.Options{
		Lifetime: testSessionLifetime,
		Limiter:  auth.NewLoginLimiter(func() time.Time { return now }),
	})
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir()}
	handler := router.New(cfg, db, service, handlers.Sources{}, "test")
	return handler, signedIn(t, handler, db, "player", false)
}

// TestAnAdminResetRevokesTheTokens: the owner changing the password keeps
// the API tokens working; the admin resetting it revokes them.
func TestAnAdminResetRevokesTheTokens(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	player := signedIn(t, bare, db, "player", false)
	admin := signedIn(t, bare, db, auth.AdminUsername, true)
	_, secret := createAPIToken(t, player, "Script", false)
	asToken := bearerHandler{handler: bare, token: secret}

	expectStatus(t, request(t, player, http.MethodPut, "/api/auth/password", map[string]string{
		"current_password": testPassword, "new_password": "another good password",
	}), http.StatusOK, "changing the own password")
	expectStatus(t, request(t, asToken, http.MethodGet, "/api/games", nil),
		http.StatusOK, "using a token after a password change")

	var account models.User
	if err := db.Where("username = ?", "player").First(&account).Error; err != nil {
		t.Fatal(err)
	}
	expectStatus(t, request(t, admin, http.MethodPut, "/api/users/"+itoa(account.ID)+"/password", map[string]string{
		"password": "a password from the admin",
	}), http.StatusNoContent, "the admin resetting the password")
	expectStatus(t, request(t, asToken, http.MethodGet, "/api/games", nil),
		http.StatusUnauthorized, "using a token after an admin reset")
}

// TestCreatingATokenNeedsThePassword: a session alone does not make a token,
// and wrong passwords are held back as failed logins are.
func TestCreatingATokenNeedsThePassword(t *testing.T) {
	_, player := limitedRouter(t)

	expectStatus(t, request(t, player, http.MethodPost, "/api/tokens", map[string]any{"name": "Script"}),
		http.StatusUnprocessableEntity, "creating a token without the password")
	for range 5 {
		expectStatus(t, request(t, player, http.MethodPost, "/api/tokens", map[string]any{
			"name": "Script", "password": "not the password",
		}), http.StatusUnauthorized, "creating a token with a wrong password")
	}
	expectStatus(t, request(t, player, http.MethodPost, "/api/tokens", map[string]any{
		"name": "Script", "password": testPassword,
	}), http.StatusTooManyRequests, "creating a token after too many wrong passwords")
}

// TestChangingThePasswordIsHeldBack: a stolen session cannot guess the
// current password without limit.
func TestChangingThePasswordIsHeldBack(t *testing.T) {
	_, player := limitedRouter(t)

	wrong := map[string]string{"current_password": "not the password", "new_password": "another good password"}
	for range 5 {
		expectStatus(t, request(t, player, http.MethodPut, "/api/auth/password", wrong),
			http.StatusUnauthorized, "changing the password with a wrong current one")
	}
	expectStatus(t, request(t, player, http.MethodPut, "/api/auth/password", map[string]string{
		"current_password": testPassword, "new_password": "another good password",
	}), http.StatusTooManyRequests, "changing the password after too many wrong ones")
}

// TestAWiderSpellingSharesTheCount: the database finds "player" under
// "ｐｌａｙｅｒ" too, so failures under either count against one account.
func TestAWiderSpellingSharesTheCount(t *testing.T) {
	handler, _ := limitedRouter(t)

	wrong := map[string]string{"username": "ｐｌａｙｅｒ", "password": "not the password"}
	for range 5 {
		expectStatus(t, request(t, handler, http.MethodPost, "/api/auth/login", wrong),
			http.StatusUnauthorized, "logging in with a wrong password")
	}
	expectStatus(t, request(t, handler, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "player", "password": testPassword,
	}), http.StatusTooManyRequests, "logging in under the plain spelling")
}

// TestCrossOriginWritesAreRefused: a browser on another origin, another port
// of the same host included, cannot write; scripts, which send no Origin,
// can.
func TestCrossOriginWritesAreRefused(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	create := func(header, value string) int {
		body, _ := json.Marshal(map[string]any{"title": "Celeste", "status": "played", "position": 1})
		req := httptest.NewRequest(http.MethodPost, "http://gamelog.lan:9999/api/games", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if header != "" {
			req.Header.Set(header, value)
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec.Code
	}

	for _, tc := range []struct {
		header, value string
		want          int
	}{
		{"Sec-Fetch-Site", "cross-site", http.StatusForbidden},
		{"Sec-Fetch-Site", "same-site", http.StatusForbidden},
		{"Origin", "http://gamelog.lan:3000", http.StatusForbidden},
		{"Sec-Fetch-Site", "same-origin", http.StatusCreated},
		{"Origin", "http://gamelog.lan:9999", http.StatusCreated},
		{"", "", http.StatusCreated},
	} {
		if got := create(tc.header, tc.value); got != tc.want {
			t.Errorf("%s: %q: status %d, want %d", tc.header, tc.value, got, tc.want)
		}
	}
}

// TestRestoreLeavesOutMisnamedImages: an image whose name is not the hash
// of its bytes is not stored, so it cannot stand in for another picture.
func TestRestoreLeavesOutMisnamedImages(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	sum := sha256.Sum256([]byte("the bytes of some other picture " + t.Name()))
	name := hex.EncodeToString(sum[:]) + ".png"

	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	document, err := json.Marshal(map[string]any{
		"version": 1,
		"games":   []map[string]any{{"title": "Hades", "status": "played", "cover_url": "/api/images/" + name}},
		"account": map[string]any{"name": "Player"},
	})
	if err != nil {
		t.Fatal(err)
	}
	for entry, content := range map[string][]byte{"gamelog.json": document, "images/" + name: onePixelPNG} {
		w, err := writer.Create(entry)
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

	expectStatus(t, uploadBackup(t, handler, archive.Bytes()), http.StatusOK, "restoring a backup with a misnamed image")
	if _, err := os.Stat(filepath.Join(os.TempDir(), name)); !os.IsNotExist(err) {
		t.Errorf("the misnamed image was stored (stat: %v)", err)
	}
}
