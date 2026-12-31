package handlers_test

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/router"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// uploadBackup issues a multipart POST /api/backup carrying content under the
// "file" field, mimicking what a browser's <input type="file"> would send.
func uploadBackup(t *testing.T, handler http.Handler, content []byte) *httptest.ResponseRecorder {
	t.Helper()

	var body bytes.Buffer
	writer := multipart.NewWriter(&body)

	part, err := writer.CreatePart(map[string][]string{
		"Content-Disposition": {`form-data; name="file"; filename="backup.zip"`},
		"Content-Type":        {"application/zip"},
	})
	if err != nil {
		t.Fatalf("creating the multipart field: %v", err)
	}
	if _, err := part.Write(content); err != nil {
		t.Fatalf("writing the multipart field: %v", err)
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("closing the multipart body: %v", err)
	}

	req := httptest.NewRequest(http.MethodPost, "/api/backup", &body)
	req.Header.Set("Content-Type", writer.FormDataContentType())

	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

// readZipEntry reads one file out of a .zip held in memory.
func readZipEntry(t *testing.T, archive []byte, name string) []byte {
	t.Helper()

	reader, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		t.Fatalf("the export is not a valid .zip: %v", err)
	}
	file, err := reader.Open(name)
	if err != nil {
		t.Fatalf("the archive has no %s: %v", name, err)
	}
	defer file.Close()

	content, err := io.ReadAll(file)
	if err != nil {
		t.Fatalf("reading %s: %v", name, err)
	}
	return content
}

// zipEntryNames lists every file inside a .zip held in memory.
func zipEntryNames(t *testing.T, archive []byte) []string {
	t.Helper()

	reader, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		t.Fatalf("the export is not a valid .zip: %v", err)
	}
	names := make([]string, 0, len(reader.File))
	for _, file := range reader.File {
		names = append(names, file.Name)
	}
	return names
}

// A full backup round trip: exporting bundles the account and its images
// alongside the library, and restoring it recreates all three. The password
// is not part of it: restoring keeps the account's own, and its sessions.
func TestBackupExportAndImportRoundTrip(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	handler := signedIn(t, bare, db, "player", false)

	cover := uploadFile(t, handler, onePixelPNG, "cover.png", "image/png")
	expectStatus(t, cover, http.StatusCreated, "uploading a cover")
	var coverBody struct {
		URL string `json:"url"`
	}
	decode(t, cover, &coverBody)

	avatar := uploadFile(t, handler, onePixelPNG, "avatar.png", "image/png")
	expectStatus(t, avatar, http.StatusCreated, "uploading an avatar")
	var avatarBody struct {
		URL string `json:"url"`
	}
	decode(t, avatar, &avatarBody)

	profile := request(t, handler, http.MethodPut, "/api/auth/profile", map[string]any{
		"name":       "Player One",
		"avatar_url": avatarBody.URL,
	})
	expectStatus(t, profile, http.StatusOK, "setting an avatar")

	preferences := request(t, handler, http.MethodPut, "/api/auth/preferences", map[string]any{
		"theme":              "dark",
		"date_format":        "ymd",
		"games_view":         "grid",
		"games_view_phone":   "sections",
		"games_sort":         "release_date",
		"games_sort_dir":     "desc",
		"calendar_view":      "logged",
		"search_hidden":      []string{"genres"},
		"keyboard_shortcuts": "off",
		"vim_keys":           "on",
	})
	expectStatus(t, preferences, http.StatusOK, "setting preferences")

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":           "Hollow Knight",
		"status":          "played",
		"position":        1,
		"cover_image_url": coverBody.URL,
	})
	expectStatus(t, created, http.StatusCreated, "creating a game with a cover")

	exported := request(t, handler, http.MethodGet, "/api/backup", nil)
	expectStatus(t, exported, http.StatusOK, "exporting a backup")
	if ct := exported.Header().Get("Content-Type"); ct != "application/zip" {
		t.Errorf("Content-Type = %q, want application/zip", ct)
	}
	if exported.Header().Get("Content-Disposition") == "" {
		t.Error("the backup carries no Content-Disposition header")
	}

	archive := exported.Body.Bytes()
	// What a browser shows the download's progress against.
	if length := exported.Header().Get("Content-Length"); length != strconv.Itoa(len(archive)) {
		t.Errorf("Content-Length = %q, want %d", length, len(archive))
	}
	names := zipEntryNames(t, archive)
	if !containsString(names, "gamelog.json") {
		t.Fatalf("the archive holds %v, want gamelog.json", names)
	}

	coverName := strings.TrimPrefix(coverBody.URL, "/api/images/")
	avatarName := strings.TrimPrefix(avatarBody.URL, "/api/images/")
	for _, want := range []string{"images/" + coverName, "images/" + avatarName} {
		if !containsString(names, want) {
			t.Errorf("the archive holds %v, want %q", names, want)
		}
	}

	var document struct {
		Games []struct {
			Title string `json:"title"`
		} `json:"games"`
		Account struct {
			Name         string   `json:"name"`
			AvatarURL    string   `json:"avatar_url"`
			Theme        string   `json:"theme"`
			DateFormat   string   `json:"date_format"`
			GamesView    string   `json:"games_view"`
			PhoneView    string   `json:"games_view_phone"`
			GamesSort    string   `json:"games_sort"`
			GamesSortDir string   `json:"games_sort_dir"`
			CalendarView string   `json:"calendar_view"`
			SearchHidden []string `json:"search_hidden"`
			Shortcuts    string   `json:"keyboard_shortcuts"`
			VimKeys      string   `json:"vim_keys"`
		} `json:"account"`
	}
	documentJSON := readZipEntry(t, archive, "gamelog.json")
	if containsAny(string(documentJSON), "password_hash", "$2a$", "$2b$") {
		t.Error("the backup carries password material")
	}
	if err := json.Unmarshal(documentJSON, &document); err != nil {
		t.Fatalf("gamelog.json is not valid JSON: %v", err)
	}
	if len(document.Games) != 1 || document.Games[0].Title != "Hollow Knight" {
		t.Errorf("games = %+v, want the one game", document.Games)
	}
	if document.Account.Name != "Player One" {
		t.Errorf("account.name = %q, want %q", document.Account.Name, "Player One")
	}
	if document.Account.Theme != "dark" || document.Account.DateFormat != "ymd" || document.Account.GamesView != "grid" ||
		document.Account.PhoneView != "sections" ||
		document.Account.GamesSort != "release_date" || document.Account.GamesSortDir != "desc" ||
		document.Account.CalendarView != "logged" || !reflect.DeepEqual(document.Account.SearchHidden, []string{"genres"}) ||
		document.Account.Shortcuts != "off" || document.Account.VimKeys != "on" {
		t.Errorf("account preferences = %+v, want theme=dark date_format=ymd games_view=grid "+
			"games_view_phone=sections games_sort=release_date games_sort_dir=desc calendar_view=logged keyboard_shortcuts=off vim_keys=on", document.Account)
	}

	otherSession := login(t, bare, "player", testPassword)

	imported := uploadBackup(t, handler, archive)
	expectStatus(t, imported, http.StatusOK, "restoring the backup")

	var report struct {
		Created struct {
			Games int `json:"games"`
		} `json:"created"`
	}
	decode(t, imported, &report)
	// A replace empties the games first, so every game in the backup is
	// created again.
	if report.Created.Games != 1 {
		t.Errorf("created.games = %d, want the one game the backup carries", report.Created.Games)
	}

	// No session ends, and none is held back: the password is the same.
	if cookies := imported.Result().Cookies(); len(cookies) != 0 {
		t.Errorf("restoring a backup set cookies %v, want none", cookies)
	}
	expectStatus(t, requestAs(t, bare, otherSession, http.MethodGet, "/api/games", nil),
		http.StatusOK, "reading games on another session after restoring a backup")

	me := requestAs(t, bare, otherSession, http.MethodGet, "/api/auth/me", nil)
	expectStatus(t, me, http.StatusOK, "reading the account after restoring a backup")
	var account struct {
		Name         string   `json:"name"`
		AvatarURL    string   `json:"avatar_url"`
		Theme        string   `json:"theme"`
		DateFormat   string   `json:"date_format"`
		GamesView    string   `json:"games_view"`
		PhoneView    string   `json:"games_view_phone"`
		GamesSort    string   `json:"games_sort"`
		GamesSortDir string   `json:"games_sort_dir"`
		CalendarView string   `json:"calendar_view"`
		SearchHidden []string `json:"search_hidden"`
		Shortcuts    string   `json:"keyboard_shortcuts"`
		VimKeys      string   `json:"vim_keys"`
	}
	decode(t, me, &account)
	if account.Name != "Player One" || account.AvatarURL != avatarBody.URL {
		t.Errorf("account = %+v, want the profile the backup carried", account)
	}
	if account.Theme != "dark" || account.DateFormat != "ymd" || account.GamesView != "grid" || account.CalendarView != "logged" ||
		account.PhoneView != "sections" || account.GamesSort != "release_date" || account.GamesSortDir != "desc" ||
		!reflect.DeepEqual(account.SearchHidden, []string{"genres"}) || account.Shortcuts != "off" || account.VimKeys != "on" {
		t.Errorf("restored preferences = %+v, want theme=dark date_format=ymd games_view=grid "+
			"games_view_phone=sections games_sort=release_date games_sort_dir=desc calendar_view=logged keyboard_shortcuts=off vim_keys=on", account)
	}

	login(t, bare, "player", testPassword)
}

// A backup made before the password was left out still carries a
// password_hash. It restores, and the hash is ignored: the account keeps its
// own password.
func TestImportBackupIgnoresAnOldPasswordHash(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	handler := signedIn(t, bare, db, "player", false)

	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	entry, err := writer.Create("gamelog.json")
	if err != nil {
		t.Fatal(err)
	}
	// The hash of "an old password", as an older Gamelog wrote it.
	entry.Write([]byte(`{"version": 1, "games": [], "account": {"name": "Old Name",
		"password_hash": "$2a$10$Ql8ZQ6m1mUbYc0g7bDqk1eKj6l2fYV9w2c0pM2Q5eQ3d5n5W8yq2e"}}`))
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	restored := uploadBackup(t, handler, archive.Bytes())
	expectStatus(t, restored, http.StatusOK, "restoring a backup that carries a password hash")

	login(t, bare, "player", testPassword)
	expectStatus(t, request(t, handler, http.MethodGet, "/api/games", nil),
		http.StatusOK, "reading games after restoring an older backup")
}

// A crafted or truncated upload must not panic the importer or write
// anything.
// TestImportBackupRefusesOneOverTheLimit: a backup larger than the server
// restores (GAMELOG_BACKUP_MAX_SIZE) is refused whole, with a 413, and leaves
// the library as it was.
func TestImportBackupRefusesOneOverTheLimit(t *testing.T) {
	db := testsupport.NewDatabase(t)
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir(),
		ImageMaxSize: config.DefaultImageMaxSizeMiB << 20, BackupMaxSize: 256}
	handler := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "player", false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title": "Hollow Knight", "status": "played", "position": 1,
		"notes": strings.Repeat("A long note, so that the backup is over the limit. ", 40),
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")

	exported := request(t, handler, http.MethodGet, "/api/backup", nil)
	expectStatus(t, exported, http.StatusOK, "exporting a backup")
	archive := exported.Body.Bytes()
	if len(archive) <= 256 {
		t.Fatalf("the backup is %d bytes, want it over the 256 a restore takes", len(archive))
	}

	restored := uploadBackup(t, handler, archive)
	expectStatus(t, restored, http.StatusRequestEntityTooLarge, "restoring a backup over the limit")
	if games := listGames(t, handler); len(games) != 1 || games[0].Title != "Hollow Knight" {
		t.Errorf("the library holds %+v after a refused restore, want it as it was", games)
	}
}

func TestImportBackupRejectsAnInvalidArchive(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	rejected := uploadBackup(t, handler, []byte("not a zip file"))
	expectStatus(t, rejected, http.StatusUnprocessableEntity, "restoring a file that is not a .zip")
}

// TestImportBackupRejectsAnArchiveThatDecompressesTooFar: a small archive can
// hold a file that decompresses into far more than the server should hold.
func TestImportBackupRejectsAnArchiveThatDecompressesTooFar(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	entry, err := writer.Create("gamelog.json")
	if err != nil {
		t.Fatal(err)
	}
	// Valid JSON, all of it blank space, which compresses to almost nothing.
	padding := bytes.Repeat([]byte(" "), 1<<20)
	entry.Write([]byte("{"))
	for range 65 {
		entry.Write(padding)
	}
	entry.Write([]byte("}"))
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	rejected := uploadBackup(t, handler, archive.Bytes())
	expectStatus(t, rejected, http.StatusUnprocessableEntity, "restoring a backup that decompresses past its cap")
}

// TestImportBackupWithAnUnusableAccountChangesNothing: a backup whose account
// section cannot be restored (a name longer than the profile form takes) is
// refused before anything is written, and the library stays as it was.
func TestImportBackupWithAnUnusableAccountChangesNothing(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title": "Celeste", "status": "played", "position": 1,
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")

	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	entry, err := writer.Create("gamelog.json")
	if err != nil {
		t.Fatal(err)
	}
	document, err := json.Marshal(map[string]any{
		"version": 1,
		"games":   []map[string]any{{"title": "Hades", "status": "played"}},
		"account": map[string]any{"name": strings.Repeat("n", 101)},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write(document); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	rejected := uploadBackup(t, handler, archive.Bytes())
	expectStatus(t, rejected, http.StatusUnprocessableEntity, "restoring a backup whose name is too long")
	if games := listGames(t, handler); len(games) != 1 || games[0].Title != "Celeste" {
		t.Errorf("the library holds %+v after a refused restore, want it as it was", games)
	}
}

// A restore leaves the records as the backup has them: one the account made
// since is gone, and one the backup holds is back with its icon. A replace
// import keeps them.
func TestImportBackupReplacesTheRecords(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	createLookup(t, handler, "/api/genres", "Metroidvania")
	createLookup(t, handler, "/api/platforms", "Nintendo Switch")

	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	entry, err := writer.Create("gamelog.json")
	if err != nil {
		t.Fatal(err)
	}
	document, err := json.Marshal(map[string]any{
		"version": 1,
		"genres":  []map[string]any{{"name": "Roguelike", "icon": "🎲"}},
		"games":   []map[string]any{{"title": "Hades", "status": "played", "genres": []string{"Roguelike"}}},
		"account": map[string]any{"name": "Player"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write(document); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}

	restored := uploadBackup(t, handler, archive.Bytes())
	expectStatus(t, restored, http.StatusOK, "restoring a backup")
	var report struct {
		Deleted struct {
			Genres    int `json:"genres"`
			Platforms int `json:"platforms"`
		} `json:"deleted"`
	}
	decode(t, restored, &report)
	if report.Deleted.Genres != 1 || report.Deleted.Platforms != 1 {
		t.Errorf("the report deleted %+v, want the genre and the platform made before", report.Deleted)
	}

	var genres []struct {
		Name string  `json:"name"`
		Icon *string `json:"icon"`
	}
	decode(t, request(t, handler, http.MethodGet, "/api/genres", nil), &genres)
	if len(genres) != 1 || genres[0].Name != "Roguelike" || genres[0].Icon == nil || *genres[0].Icon != "🎲" {
		t.Errorf("the genres are %+v after the restore, want only the backup's", genres)
	}
	var platforms []struct{}
	decode(t, request(t, handler, http.MethodGet, "/api/platforms", nil), &platforms)
	if len(platforms) != 0 {
		t.Errorf("%d platforms are left after the restore, want none", len(platforms))
	}

	createLookup(t, handler, "/api/platforms", "Nintendo Switch")
	replaced := request(t, handler, http.MethodPost, "/api/import?mode=replace", map[string]any{
		"version": 1, "games": []map[string]any{{"title": "Celeste", "status": "played"}},
	})
	expectStatus(t, replaced, http.StatusOK, "a replace import")
	decode(t, request(t, handler, http.MethodGet, "/api/platforms", nil), &platforms)
	if len(platforms) != 1 {
		t.Errorf("%d platforms are left after a replace import, want the one there was", len(platforms))
	}
}

func containsString(items []string, want string) bool {
	for _, item := range items {
		if item == want {
			return true
		}
	}
	return false
}

// A backup made before some preference existed restores it to its default,
// rather than failing or leaving the value the account had before.
func TestImportBackupFillsInPreferencesItPredates(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	handler := signedIn(t, bare, db, "player", false)

	exported := request(t, handler, http.MethodGet, "/api/backup", nil)
	expectStatus(t, exported, http.StatusOK, "exporting a backup")

	// The same backup with no preferences in its account section, the way
	// one made before them reads.
	var document map[string]any
	if err := json.Unmarshal(readZipEntry(t, exported.Body.Bytes(), "gamelog.json"), &document); err != nil {
		t.Fatalf("gamelog.json is not valid JSON: %v", err)
	}
	account, ok := document["account"].(map[string]any)
	if !ok {
		t.Fatal("the backup has no account section")
	}
	for _, key := range []string{"theme", "date_format", "games_view", "games_view_phone", "games_sort", "games_sort_dir", "calendar_view", "search_hidden"} {
		if _, ok := account[key]; !ok {
			t.Errorf("the backup's account section has no %q to leave out", key)
		}
		delete(account, key)
	}
	content, err := json.Marshal(document)
	if err != nil {
		t.Fatalf("encoding the edited backup: %v", err)
	}
	var archive bytes.Buffer
	writer := zip.NewWriter(&archive)
	file, err := writer.Create("gamelog.json")
	if err != nil {
		t.Fatalf("creating gamelog.json: %v", err)
	}
	if _, err := file.Write(content); err != nil {
		t.Fatalf("writing gamelog.json: %v", err)
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("closing the archive: %v", err)
	}

	// Changed after the backup, so that a restore that kept them would show.
	expectStatus(t, request(t, handler, http.MethodPut, "/api/auth/preferences", map[string]any{
		"theme":            "dark",
		"date_format":      "ymd",
		"games_view":       "grid",
		"games_view_phone": "sections",
		"games_sort":       "score",
		"games_sort_dir":   "desc",
		"calendar_view":    "logged",
		"search_hidden":    []string{"games"},
	}), http.StatusOK, "changing the preferences")

	imported := uploadBackup(t, handler, archive.Bytes())
	expectStatus(t, imported, http.StatusOK, "restoring a backup without preferences")
	me := request(t, handler, http.MethodGet, "/api/auth/me", nil)
	expectStatus(t, me, http.StatusOK, "reading the restored account")
	var restored models.User
	decode(t, me, &restored)
	if !reflect.DeepEqual(restored.Preferences, models.Preferences{}.Normalise()) {
		t.Errorf("restored preferences = %+v, want the defaults", restored.Preferences)
	}
}
