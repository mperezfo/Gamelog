package handlers_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

func TestAnInviteLinkLetsTheOwnerChooseAPassword(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	admin := signedIn(t, bare, db, auth.AdminUsername, true)

	rec := request(t, admin, http.MethodPost, "/api/users", map[string]string{"username": "friend"})
	expectStatus(t, rec, http.StatusCreated, "creating an account without a password")
	var created struct {
		ID     uint64 `json:"id"`
		Invite struct {
			Token string `json:"token"`
		} `json:"invite"`
	}
	decode(t, rec, &created)
	token := created.Invite.Token
	if token == "" {
		t.Fatal("an account created without a password came with no invite link")
	}

	// Nothing signs in to it yet, an empty password least of all.
	for _, password := range []string{"", testPassword} {
		if rec := request(t, bare, http.MethodPost, "/api/auth/login", map[string]string{
			"username": "friend", "password": password,
		}); rec.Code == http.StatusOK {
			t.Fatalf("an invited account signed in with %q before choosing a password", password)
		}
	}

	// The admin sees it waiting.
	var accounts []struct {
		ID              uint64     `json:"id"`
		InviteExpiresAt *time.Time `json:"invite_expires_at"`
	}
	decode(t, request(t, admin, http.MethodGet, "/api/users", nil), &accounts)
	for _, account := range accounts {
		if account.ID == created.ID && account.InviteExpiresAt == nil {
			t.Fatal("the list of accounts does not show the invited one as waiting")
		}
	}

	rec = request(t, bare, http.MethodPost, "/api/invites/read", map[string]string{"token": token})
	expectStatus(t, rec, http.StatusOK, "reading the link")
	var invited struct {
		Username string `json:"username"`
	}
	decode(t, rec, &invited)
	if invited.Username != "friend" {
		t.Fatalf("the link is for %q, want friend", invited.Username)
	}

	rec = request(t, bare, http.MethodPost, "/api/invites/accept", map[string]string{
		"token": token, "password": testPassword,
	})
	expectStatus(t, rec, http.StatusOK, "choosing a password through the link")
	if sessionCookie(rec) == nil {
		t.Fatal("choosing a password left the owner signed out")
	}
	login(t, bare, "friend", testPassword)

	// Used once, the link is gone, and so is the mark on the account.
	expectStatus(t, request(t, bare, http.MethodPost, "/api/invites/accept", map[string]string{
		"token": token, "password": testPassword + "x",
	}), http.StatusNotFound, "using the link a second time")
	accounts = nil
	decode(t, request(t, admin, http.MethodGet, "/api/users", nil), &accounts)
	for _, account := range accounts {
		if account.ID == created.ID && account.InviteExpiresAt != nil {
			t.Fatal("an account with a password still shows as invited")
		}
	}
	expectStatus(t, request(t, admin, http.MethodPost, "/api/users/"+itoa(created.ID)+"/invite", nil),
		http.StatusConflict, "a new link for an account with a password")
}

func TestANewInviteLinkReplacesTheOldOne(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	admin := signedIn(t, bare, db, auth.AdminUsername, true)

	var created struct {
		ID     uint64 `json:"id"`
		Invite struct {
			Token string `json:"token"`
		} `json:"invite"`
	}
	decode(t, request(t, admin, http.MethodPost, "/api/users", map[string]string{"username": "friend"}), &created)

	rec := request(t, admin, http.MethodPost, "/api/users/"+itoa(created.ID)+"/invite", nil)
	expectStatus(t, rec, http.StatusOK, "making a new link")
	var renewed struct {
		Token string `json:"token"`
	}
	decode(t, rec, &renewed)

	expectStatus(t, request(t, bare, http.MethodPost, "/api/invites/read", map[string]string{
		"token": created.Invite.Token,
	}), http.StatusNotFound, "the link a new one replaced")

	// Past its week, the new one says so.
	if err := db.Model(&models.Invite{}).Where("user_id = ?", created.ID).
		Update("expires_at", time.Now().Add(-time.Minute)).Error; err != nil {
		t.Fatal(err)
	}
	expectStatus(t, request(t, bare, http.MethodPost, "/api/invites/accept", map[string]string{
		"token": renewed.Token, "password": testPassword,
	}), http.StatusGone, "an expired link")
}
