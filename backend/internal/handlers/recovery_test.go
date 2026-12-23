package handlers_test

import (
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/router"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

func TestARecoveryCodeGetsAnAccountBackIn(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	player := signedIn(t, bare, db, "player", false)

	expectStatus(t, request(t, player, http.MethodPost, "/api/auth/recovery-codes", map[string]string{
		"password": "not the password",
	}), http.StatusUnauthorized, "making codes with a wrong password")

	rec := request(t, player, http.MethodPost, "/api/auth/recovery-codes", map[string]string{"password": testPassword})
	expectStatus(t, rec, http.StatusOK, "making codes")
	var made struct {
		Codes []string `json:"codes"`
	}
	decode(t, rec, &made)
	if len(made.Codes) != 10 {
		t.Fatalf("got %d codes, want 10", len(made.Codes))
	}

	const newPassword = "a brand new password"
	recoverWith := func(code string) int {
		return request(t, bare, http.MethodPost, "/api/auth/recover", map[string]string{
			"username": "player", "code": code, "password": newPassword,
		}).Code
	}

	if status := recoverWith("2222-2222-2222"); status != http.StatusUnauthorized {
		t.Fatalf("a wrong code: status %d, want 401", status)
	}
	// Typed sloppily, it still works.
	sloppy := strings.ToUpper(strings.ReplaceAll(made.Codes[0], "-", " "))
	if status := recoverWith(sloppy); status != http.StatusOK {
		t.Fatalf("a right code: status %d, want 200", status)
	}
	login(t, bare, "player", newPassword)

	// Spent: it works once.
	if status := recoverWith(made.Codes[0]); status != http.StatusUnauthorized {
		t.Fatalf("a spent code: status %d, want 401", status)
	}
	// And the session that was open before is over.
	expectStatus(t, request(t, player, http.MethodGet, "/api/auth/me", nil),
		http.StatusUnauthorized, "a session from before the recovery")

	again := sessionHandler{handler: bare, cookie: login(t, bare, "player", newPassword)}
	var left struct {
		Left int `json:"left"`
	}
	decode(t, request(t, again, http.MethodGet, "/api/auth/recovery-codes", nil), &left)
	if left.Left != 9 {
		t.Fatalf("%d codes left, want 9", left.Left)
	}

	// New codes replace the old ones.
	rec = request(t, again, http.MethodPost, "/api/auth/recovery-codes", map[string]string{"password": newPassword})
	expectStatus(t, rec, http.StatusOK, "making new codes")
	if status := recoverWith(made.Codes[1]); status != http.StatusUnauthorized {
		t.Fatalf("a replaced code: status %d, want 401", status)
	}

	// Deleted, none works and none is left.
	var fresh struct {
		Codes []string `json:"codes"`
	}
	decode(t, rec, &fresh)
	expectStatus(t, request(t, again, http.MethodDelete, "/api/auth/recovery-codes", nil),
		http.StatusBadRequest, "deleting the codes without the password")
	expectStatus(t, request(t, again, http.MethodDelete, "/api/auth/recovery-codes", map[string]string{
		"password": "not the password",
	}), http.StatusUnauthorized, "deleting the codes with a wrong password")
	expectStatus(t, request(t, again, http.MethodDelete, "/api/auth/recovery-codes", map[string]string{
		"password": newPassword,
	}), http.StatusNoContent, "deleting the codes")
	if status := recoverWith(fresh.Codes[0]); status != http.StatusUnauthorized {
		t.Fatalf("a deleted code: status %d, want 401", status)
	}
	left.Left = -1
	decode(t, request(t, again, http.MethodGet, "/api/auth/recovery-codes", nil), &left)
	if left.Left != 0 {
		t.Fatalf("%d codes left after deleting them, want 0", left.Left)
	}
}

func TestRecoveryCodesCountAsFailedLogins(t *testing.T) {
	db := testsupport.NewDatabase(t)
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	service := auth.NewService(db, auth.Options{
		Lifetime: testSessionLifetime,
		Limiter:  auth.NewLoginLimiter(func() time.Time { return now }),
	})
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir()}
	bare := router.New(cfg, db, service, handlers.Sources{}, "test")
	signedIn(t, bare, db, "player", false)

	last := 0
	for range 6 {
		last = request(t, bare, http.MethodPost, "/api/auth/recover", map[string]string{
			"username": "player", "code": "2222-2222-2222", "password": "a brand new password",
		}).Code
	}
	if last != http.StatusTooManyRequests {
		t.Fatalf("after six wrong codes: status %d, want 429", last)
	}
	expectStatus(t, request(t, bare, http.MethodPost, "/api/auth/login", map[string]string{
		"username": "player", "password": testPassword,
	}), http.StatusTooManyRequests, "a login after six wrong codes")
}

func TestARefusedNewPasswordIsNotAFailedRecovery(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	player := signedIn(t, bare, db, "player", false)
	rec := request(t, player, http.MethodPost, "/api/auth/recovery-codes", map[string]string{"password": testPassword})
	expectStatus(t, rec, http.StatusOK, "making codes")
	var made struct {
		Codes []string `json:"codes"`
	}
	decode(t, rec, &made)

	for range 6 {
		expectStatus(t, request(t, bare, http.MethodPost, "/api/auth/recover", map[string]string{
			"username": "player", "code": made.Codes[0], "password": "password123",
		}), http.StatusUnprocessableEntity, "a common new password")
	}
	expectStatus(t, request(t, bare, http.MethodPost, "/api/auth/recover", map[string]string{
		"username": "player", "code": made.Codes[0], "password": "a brand new password",
	}), http.StatusOK, "a good new password after six refused ones")
}
