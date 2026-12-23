package handlers_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// bearerHandler sends every request with an API token rather than a
// session.
type bearerHandler struct {
	handler http.Handler
	token   string
}

func (b bearerHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	r.Header.Set("Authorization", "Bearer "+b.token)
	b.handler.ServeHTTP(w, r)
}

// createAPIToken creates a token through a signed-in browser and returns it.
func createAPIToken(t *testing.T, browser http.Handler, name string, readOnly bool) (models.APIToken, string) {
	t.Helper()

	rec := request(t, browser, http.MethodPost, "/api/tokens", map[string]any{"name": name, "read_only": readOnly, "password": testPassword})
	expectStatus(t, rec, http.StatusCreated, "creating an API token")
	var created struct {
		models.APIToken
		Token string `json:"token"`
	}
	decode(t, rec, &created)
	if !strings.HasPrefix(created.Token, auth.APITokenPrefix) {
		t.Fatalf("token = %q, want it to start with %q", created.Token, auth.APITokenPrefix)
	}
	return created.APIToken, created.Token
}

func TestAnAPITokenActsAsItsAccount(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	browser := signedIn(t, bare, db, "player", false)

	expectStatus(t, request(t, browser, http.MethodPost, "/api/games", map[string]any{
		"title": "Celeste", "status": models.StatusPlayed, "position": 1,
	}), http.StatusCreated, "creating a game in the browser")

	full, fullToken := createAPIToken(t, browser, " Shortcut ", false)
	if full.Name != "Shortcut" || full.ReadOnly || full.LastUsedAt != nil {
		t.Errorf("created token = %+v, want a full one named Shortcut, never used", full)
	}
	_, readToken := createAPIToken(t, browser, "Read only", true)
	asFull := bearerHandler{handler: bare, token: fullToken}
	asReader := bearerHandler{handler: bare, token: readToken}

	// Both read the account's library, and only the full one writes to it.
	for name, client := range map[string]http.Handler{"full": asFull, "read-only": asReader} {
		rec := request(t, client, http.MethodGet, "/api/games", nil)
		expectStatus(t, rec, http.StatusOK, "listing games with the "+name+" token")
		var games []models.Game
		decode(t, rec, &games)
		if len(games) != 1 {
			t.Errorf("the %s token sees %d games, want the account's 1", name, len(games))
		}
	}
	newGame := map[string]any{"title": "Celeste 64", "status": models.StatusPlayed, "position": 2}
	expectStatus(t, request(t, asReader, http.MethodPost, "/api/games", newGame),
		http.StatusForbidden, "writing with a read-only token")
	expectStatus(t, request(t, asFull, http.MethodPost, "/api/games", newGame),
		http.StatusCreated, "writing with a full token")

	// What could take the account over needs the browser.
	for _, op := range []struct{ method, path string }{
		{http.MethodGet, "/api/tokens"},
		{http.MethodPost, "/api/tokens"},
		{http.MethodDelete, "/api/tokens/" + itoa(full.ID)},
		{http.MethodPut, "/api/auth/password"},
		{http.MethodPost, "/api/backup"},
	} {
		expectStatus(t, request(t, asFull, op.method, op.path, map[string]any{}),
			http.StatusForbidden, op.method+" "+op.path+" with a token")
	}

	// The list says which have been used, never what they are.
	rec := request(t, browser, http.MethodGet, "/api/tokens", nil)
	expectStatus(t, rec, http.StatusOK, "listing the tokens")
	if strings.Contains(rec.Body.String(), auth.APITokenPrefix) {
		t.Error("the list of tokens gives the tokens away")
	}
	var list []models.APIToken
	decode(t, rec, &list)
	if len(list) != 2 || list[0].Name != "Read only" || list[1].LastUsedAt == nil {
		t.Errorf("tokens = %+v, want both, newest first, the full one used", list)
	}

	// A revoked token, or one never made, is no session at all.
	expectStatus(t, request(t, browser, http.MethodDelete, "/api/tokens/"+itoa(full.ID), nil),
		http.StatusNoContent, "revoking the full token")
	expectStatus(t, request(t, asFull, http.MethodGet, "/api/games", nil),
		http.StatusUnauthorized, "using a revoked token")
	expectStatus(t, request(t, bearerHandler{handler: bare, token: auth.APITokenPrefix + "made-up"}, http.MethodGet, "/api/games", nil),
		http.StatusUnauthorized, "using a token never made")
	expectStatus(t, request(t, browser, http.MethodDelete, "/api/tokens/"+itoa(full.ID), nil),
		http.StatusNotFound, "revoking a token twice")
}

func TestOnlyTheirOwnerSeesAndRevokesTokens(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	player := signedIn(t, bare, db, "player", false)
	other := signedIn(t, bare, db, "other", false)
	admin := signedIn(t, bare, db, auth.AdminUsername, true)

	token, _ := createAPIToken(t, player, "Mine", false)

	var list []models.APIToken
	decode(t, request(t, other, http.MethodGet, "/api/tokens", nil), &list)
	if len(list) != 0 {
		t.Errorf("another account sees %d tokens, want none", len(list))
	}
	expectStatus(t, request(t, other, http.MethodDelete, "/api/tokens/"+itoa(token.ID), nil),
		http.StatusNotFound, "revoking another account's token")
	expectStatus(t, request(t, admin, http.MethodPost, "/api/tokens", map[string]any{"name": "Admin", "password": testPassword}),
		http.StatusForbidden, "the admin creating a token")
}
