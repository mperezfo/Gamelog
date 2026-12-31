package handlers_test

import (
	"net/http"
	"net/http/httptest"
	"slices"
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

func TestAnAssistantsTokenOnlyWorksWithTheMCPServer(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	player := signedIn(t, bare, db, "player", false)
	other := signedIn(t, bare, db, "other", false)

	create := func(body map[string]any) *httptest.ResponseRecorder {
		body["name"], body["password"] = "Claude", testPassword
		return request(t, player, http.MethodPost, "/api/tokens", body)
	}
	rec := create(map[string]any{"assistant": true})
	expectStatus(t, rec, http.StatusCreated, "creating an assistant's token")
	var token struct {
		models.APIToken
		Token string `json:"token"`
	}
	decode(t, rec, &token)
	if !token.Assistant || !token.ReadOnly || token.TokenPermissions != (models.TokenPermissions{}) {
		t.Errorf("created token = %+v, want an assistant's that only reads", token.APIToken)
	}

	// The API refuses it, reads included: what it may do is for the MCP
	// server's tools alone to say.
	assistant := bearerHandler{handler: bare, token: token.Token}
	for _, op := range []struct{ method, path string }{
		{http.MethodGet, "/api/games"},
		{http.MethodPost, "/api/games"},
		{http.MethodGet, "/api/auth/me"},
		{http.MethodGet, "/api/export"},
		{http.MethodPut, "/api/tokens/" + itoa(token.ID)},
	} {
		expectStatus(t, request(t, assistant, op.method, op.path, map[string]any{}),
			http.StatusForbidden, op.method+" "+op.path+" with an assistant's token")
	}

	// Any change of its permissions needs the password.
	change := func(browser http.Handler, body map[string]any) *httptest.ResponseRecorder {
		return request(t, browser, http.MethodPut, "/api/tokens/"+itoa(token.ID), body)
	}
	permissions := func(add, edit, remove bool, password string) map[string]any {
		return map[string]any{"read_only": false, "can_add": add, "can_edit": edit, "can_delete": remove, "password": password}
	}
	stored := func() models.TokenPermissions {
		t.Helper()
		var list []models.APIToken
		decode(t, request(t, player, http.MethodGet, "/api/tokens", nil), &list)
		if !list[0].ReadOnly {
			t.Error("an assistant's token has full access")
		}
		return list[0].TokenPermissions
	}
	expectStatus(t, change(player, permissions(true, true, true, testPassword)), http.StatusOK, "giving every permission")
	if got, want := stored(), (models.TokenPermissions{CanAdd: true, CanEdit: true, CanDelete: true}); got != want {
		t.Errorf("stored permissions = %+v, want %+v", got, want)
	}
	expectStatus(t, change(player, permissions(true, false, false, testPassword)), http.StatusOK, "taking two away")

	expectStatus(t, change(player, permissions(false, true, false, "")),
		http.StatusUnprocessableEntity, "changing them without the password")
	expectStatus(t, change(player, permissions(false, false, false, "not the password")),
		http.StatusUnauthorized, "changing them with a wrong password")
	expectStatus(t, change(other, permissions(false, true, false, testPassword)),
		http.StatusNotFound, "changing those of another account's token")
	if got, want := stored(), (models.TokenPermissions{CanAdd: true}); got != want {
		t.Errorf("stored permissions after the refused changes = %+v, want %+v", got, want)
	}
}

func TestAScriptOnlyWritesWhatItsTokenAllows(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	browser := signedIn(t, bare, db, "player", false)

	token, secret := createAPIToken(t, browser, "Script", true)
	script := bearerHandler{handler: bare, token: secret}
	allow := func(readOnly bool, permissions ...string) {
		t.Helper()
		body := map[string]any{"read_only": readOnly, "can_add": false, "can_edit": false, "can_delete": false, "password": testPassword}
		for _, permission := range permissions {
			body[permission] = true
		}
		expectStatus(t, request(t, browser, http.MethodPut, "/api/tokens/"+itoa(token.ID), body), http.StatusOK, "changing what the token can do")
	}

	// Every operation that writes, from the document, so that one added
	// later is refused until it says which permission it takes.
	allowed := map[string][]string{
		"POST /api/games":                {"can_add"},
		"PUT /api/games/{id}":            {"can_edit"},
		"PATCH /api/games/{id}":          {"can_edit"},
		"DELETE /api/games/{id}":         {"can_delete"},
		"POST /api/deleted/{id}/restore": {"can_delete"},
		"POST /api/images":               {"can_add", "can_edit"},
		"POST /api/images/import":        {"can_add", "can_edit"},
	}
	var writes []string
	paths, _ := openAPI(t)["paths"].(map[string]any)
	for path, operations := range paths {
		for method := range operations.(map[string]any) {
			write := strings.ToUpper(method) + " " + path
			if method == "get" || send(t, bare, write).Code != http.StatusUnauthorized {
				continue // It reads, or needs no account.
			}
			writes = append(writes, write)
		}
	}
	for write := range allowed {
		if !slices.Contains(writes, write) {
			t.Errorf("%s is not in the document", write)
		}
	}
	for _, permissions := range [][]string{{}, {"can_add"}, {"can_edit"}, {"can_delete"}} {
		allow(true, permissions...)
		for _, write := range writes {
			refused := send(t, script, write).Code == http.StatusForbidden
			want := !slices.ContainsFunc(permissions, func(p string) bool { return slices.Contains(allowed[write], p) })
			if refused != want {
				t.Errorf("%s with the permissions %q: refused = %t, want %t", write, permissions, refused, want)
			}
		}
	}

	// A game comes with what the library does not have yet, as in the app.
	allow(true, "can_add")
	expectStatus(t, request(t, script, http.MethodPost, "/api/games", map[string]any{
		"title": "Hades", "status": models.StatusPlayed, "position": 1, "new_genres": []any{map[string]any{"name": "Roguelike"}},
	}), http.StatusCreated, "adding a game with a new genre")
	expectStatus(t, request(t, script, http.MethodPost, "/api/genres", map[string]any{"name": "Puzzle"}),
		http.StatusForbidden, "adding a genre on its own")

	// Deleting games is also restoring them, and nothing else.
	allow(true, "can_delete")
	remove := func(client http.Handler, path string) string {
		t.Helper()
		rec := request(t, client, http.MethodDelete, path, nil)
		expectStatus(t, rec, http.StatusOK, "deleting "+path)
		var kept struct {
			ID uint64 `json:"deleted_id"`
		}
		decode(t, rec, &kept)
		return "/api/deleted/" + itoa(kept.ID) + "/restore"
	}
	expectStatus(t, request(t, script, http.MethodPost, remove(script, "/api/games/hades"), nil),
		http.StatusNoContent, "restoring a game")
	rec := request(t, browser, http.MethodPost, "/api/genres", map[string]any{"name": "Puzzle"})
	var genre models.Genre
	decode(t, rec, &genre)
	restore := remove(browser, "/api/genres/"+itoa(genre.ID))
	expectStatus(t, request(t, script, http.MethodPost, restore, nil), http.StatusForbidden, "restoring a genre")

	allow(false)
	expectStatus(t, request(t, script, http.MethodPost, restore, nil), http.StatusNoContent, "restoring a genre with full access")
}

// send makes a request for an operation of the document, with nothing in it
// and ids that do not exist.
func send(t *testing.T, client http.Handler, operation string) *httptest.ResponseRecorder {
	t.Helper()
	method, path, _ := strings.Cut(operation, " ")
	path = strings.NewReplacer("{id}", "999999", "{igdb_id}", "999999").Replace(path)
	return request(t, client, method, path, map[string]any{})
}
