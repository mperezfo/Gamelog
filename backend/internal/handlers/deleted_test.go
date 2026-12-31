package handlers_test

import (
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/router"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// deletedList is the body of GET /api/deleted.
type deletedList struct {
	KeepDays int                    `json:"keep_days"`
	Items    []service.DeletedEntry `json:"items"`
}

// readDeleted reads Deleted.
func readDeleted(t *testing.T, handler http.Handler) deletedList {
	t.Helper()
	rec := request(t, handler, http.MethodGet, "/api/deleted", nil)
	expectStatus(t, rec, http.StatusOK, "listing deleted items")
	var list deletedList
	decode(t, rec, &list)
	return list
}

// listDeleted reads the items in Deleted.
func listDeleted(t *testing.T, handler http.Handler) []service.DeletedEntry {
	t.Helper()
	return readDeleted(t, handler).Items
}

// TestDeletedGameIsRestoredAsItWas deletes a game with everything a game
// can carry, and its genre once no game uses it, and restores the game.
func TestDeletedGameIsRestoredAsItWas(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	platformID := createLookup(t, handler, "/api/platforms", "Nintendo Switch")
	developerID := createLookup(t, handler, "/api/developers", "Team Cherry")
	// After the other one in the game, and before it by name.
	secondDeveloperID := createLookup(t, handler, "/api/developers", "Aspyr")
	created := request(t, handler, http.MethodPost, "/api/genres", map[string]any{"name": "Metroidvania", "icon": "🗺️"})
	expectStatus(t, created, http.StatusCreated, "creating a genre")
	var genre models.Genre
	decode(t, created, &genre)
	// Still in the library when the game comes back, and before the other one
	// by name.
	secondID := createLookup(t, handler, "/api/genres", "Action")

	cover := "/api/images/" + strings.Repeat("a", 64) + ".jpg"
	created = request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":           "Hollow Knight",
		"status":          models.StatusPlayed,
		"position":        2,
		"score":           9.2,
		"notes":           "Lonely bug, big map",
		"cover_image_url": cover,
		"cover_focal_x":   0.25,
		"cover_zoom":      1.5,
		"logged_date":     "2026-01-15T00:00:00Z",
		"platform_id":     platformID,
		"genre_ids":       []uint64{genre.ID, secondID},
		"developer_ids":   []uint64{developerID, secondDeveloperID},
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")
	var game models.Game
	decode(t, created, &game)

	expectStatus(t, request(t, handler, http.MethodDelete, itemPath("/api/games", game.ID), nil),
		http.StatusOK, "deleting the game")
	expectStatus(t, request(t, handler, http.MethodDelete, itemPath("/api/genres", genre.ID), nil),
		http.StatusOK, "deleting its genre, now unused")

	entries := listDeleted(t, handler)
	if len(entries) != 2 || entries[0].Kind != models.DeletedGenre || entries[1].Kind != models.DeletedGame {
		t.Fatalf("deleted = %+v, want the genre, then the game", entries)
	}
	if entries[1].ExpiresAt != nil {
		t.Errorf("expires_at = %v, want none while items are kept until deleted by hand", entries[1].ExpiresAt)
	}
	kept := entries[1]
	if kept.Name != "Hollow Knight" || kept.Game == nil || kept.Game.CoverImageURL == nil || *kept.Game.CoverImageURL != cover {
		t.Errorf("deleted game = %+v, want it listed with its cover", kept)
	}
	if entries[0].Record == nil || entries[0].Record.Icon == nil || *entries[0].Record.Icon != "🗺️" {
		t.Errorf("deleted genre = %+v, want it listed with its icon", entries[0])
	}

	expectStatus(t, request(t, handler, http.MethodPost, "/api/deleted/"+itoa(kept.ID)+"/restore", nil),
		http.StatusNoContent, "restoring the game")

	games := request(t, handler, http.MethodGet, "/api/games", nil)
	var restored []models.Game
	decode(t, games, &restored)
	if len(restored) != 1 {
		t.Fatalf("library holds %d games, want the restored one", len(restored))
	}
	back := restored[0]
	if back.Title != "Hollow Knight" || back.Status != models.StatusPlayed || back.Position != 2 ||
		back.Score == nil || *back.Score != 9.2 || back.Notes == nil || back.LoggedDate == nil {
		t.Errorf("restored game = %+v, want its fields back", back)
	}
	if back.CoverImageURL == nil || *back.CoverImageURL != cover ||
		back.CoverFocalX == nil || *back.CoverFocalX != 0.25 || back.CoverZoom == nil || *back.CoverZoom != 1.5 {
		t.Errorf("restored cover = %v %v %v, want it back with its crop", back.CoverImageURL, back.CoverFocalX, back.CoverZoom)
	}
	if back.Platform == nil || back.Platform.ID != platformID ||
		len(back.Developers) != 2 || back.Developers[0].ID != developerID || back.Developers[1].ID != secondDeveloperID {
		t.Errorf("restored relations = %+v %+v, want the records still in the library linked, in their order", back.Platform, back.Developers)
	}
	// The genre deleted after the game came back with it, icon and all, and
	// is still its main one.
	if len(back.Genres) != 2 || back.Genres[1].ID != secondID || back.Genres[0].Name != "Metroidvania" || back.Genres[0].Icon == nil || *back.Genres[0].Icon != "🗺️" {
		t.Errorf("restored genres = %+v, want Metroidvania back with its icon, then Action", back.Genres)
	}

	if left := listDeleted(t, handler); len(left) != 0 {
		t.Errorf("deleted = %+v, want nothing left once both came back", left)
	}
}

// TestRestoreNeverWritesOver keeps an item in Deleted while its title or
// name is taken.
func TestRestoreNeverWritesOver(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	gameID := createGame(t, handler, "Celeste")
	expectStatus(t, request(t, handler, http.MethodDelete, itemPath("/api/games", gameID), nil),
		http.StatusOK, "deleting the game")
	createGame(t, handler, "Celeste")

	genreID := createLookup(t, handler, "/api/genres", "Platformer")
	expectStatus(t, request(t, handler, http.MethodDelete, itemPath("/api/genres", genreID), nil),
		http.StatusOK, "deleting the genre")
	createLookup(t, handler, "/api/genres", "platformer")

	for _, entry := range listDeleted(t, handler) {
		rec := request(t, handler, http.MethodPost, "/api/deleted/"+itoa(entry.ID)+"/restore", nil)
		expectStatus(t, rec, http.StatusConflict, "restoring "+entry.Name+" while it is taken")
		if !strings.Contains(rec.Body.String(), "in the library already") {
			t.Errorf("conflict = %s, want it to say why", rec.Body.String())
		}
	}
	if left := listDeleted(t, handler); len(left) != 2 {
		t.Errorf("deleted = %+v, want both still there", left)
	}
}

// TestDeletingARecordInUseKeepsNothing: a refused delete leaves no copy.
func TestDeletingARecordInUseKeepsNothing(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	genreID := createLookup(t, handler, "/api/genres", "Puzzle")
	expectStatus(t, request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title": "Baba Is You", "status": models.StatusPlayed, "position": 1, "genre_ids": []uint64{genreID},
	}), http.StatusCreated, "creating a game")

	expectStatus(t, request(t, handler, http.MethodDelete, itemPath("/api/genres", genreID), nil),
		http.StatusConflict, "deleting a genre in use")
	if left := listDeleted(t, handler); len(left) != 0 {
		t.Errorf("deleted = %+v, want nothing kept of a refused delete", left)
	}
}

// TestDeletedItemsCanBeDeletedForGood covers the × of a row and Empty, and
// that nobody else's Deleted can be read or touched.
func TestDeletedItemsCanBeDeletedForGood(t *testing.T) {
	db := testsupport.NewDatabase(t)
	handler := newRouter(t, db, false)
	other := signedIn(t, newBareRouter(db, false), db, "other", false)

	for _, title := range []string{"Gris", "Inside", "Limbo"} {
		id := createGame(t, handler, title)
		expectStatus(t, request(t, handler, http.MethodDelete, itemPath("/api/games", id), nil),
			http.StatusOK, "deleting "+title)
	}
	entries := listDeleted(t, handler)
	if len(entries) != 3 {
		t.Fatalf("deleted = %+v, want three games", entries)
	}

	if theirs := listDeleted(t, other); len(theirs) != 0 {
		t.Errorf("another account sees %+v, want nothing", theirs)
	}
	first := itoa(entries[0].ID)
	expectStatus(t, request(t, other, http.MethodPost, "/api/deleted/"+first+"/restore", nil),
		http.StatusNotFound, "restoring another account's item")
	expectStatus(t, request(t, other, http.MethodDelete, "/api/deleted/"+first, nil),
		http.StatusNotFound, "deleting another account's item")
	expectStatus(t, request(t, other, http.MethodDelete, "/api/deleted", nil),
		http.StatusNoContent, "emptying another account's Deleted")

	expectStatus(t, request(t, handler, http.MethodDelete, "/api/deleted/"+first, nil),
		http.StatusNoContent, "deleting one item for good")
	if left := listDeleted(t, handler); len(left) != 2 {
		t.Fatalf("deleted = %+v, want two left", left)
	}
	expectStatus(t, request(t, handler, http.MethodDelete, "/api/deleted", nil),
		http.StatusNoContent, "emptying Deleted")
	if left := listDeleted(t, handler); len(left) != 0 {
		t.Errorf("deleted = %+v, want it empty", left)
	}
}

// TestDeletedItemsExpire keeps each item the days the server is set to, and
// no longer.
func TestDeletedItemsExpire(t *testing.T) {
	db := testsupport.NewDatabase(t)
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: os.TempDir(), DeletedDays: 30}
	handler := signedIn(t, router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test"), db, "player", false)

	for _, title := range []string{"Old", "Recent"} {
		id := createGame(t, handler, title)
		expectStatus(t, request(t, handler, http.MethodDelete, itemPath("/api/games", id), nil),
			http.StatusOK, "deleting "+title)
	}
	// One kept past its time, one with a day left.
	now := time.Now().UTC()
	age := map[string]time.Time{"Old": now.AddDate(0, 0, -31), "Recent": now.AddDate(0, 0, -29)}
	for name, at := range age {
		if err := db.Model(&models.DeletedItem{}).Where("name = ?", name).Update("deleted_at", at).Error; err != nil {
			t.Fatalf("ageing %s: %v", name, err)
		}
	}

	list := readDeleted(t, handler)
	if list.KeepDays != 30 {
		t.Errorf("keep_days = %d, want 30", list.KeepDays)
	}
	if len(list.Items) != 1 || list.Items[0].Name != "Recent" {
		t.Fatalf("deleted = %+v, want only the recent one left", list.Items)
	}
	expires := list.Items[0].ExpiresAt
	if expires == nil || expires.Sub(now) < 23*time.Hour || expires.Sub(now) > 25*time.Hour {
		t.Errorf("expires_at = %v, want about a day from now", expires)
	}
}

// TestDeletingAGameNamesItsCopy: the answer to a delete is what undoes it.
func TestDeletingAGameNamesItsCopy(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	id := createGame(t, handler, "Tunic")
	rec := request(t, handler, http.MethodDelete, itemPath("/api/games", id), nil)
	expectStatus(t, rec, http.StatusOK, "deleting the game")
	var answer struct {
		DeletedID uint64 `json:"deleted_id"`
	}
	decode(t, rec, &answer)
	if entries := listDeleted(t, handler); len(entries) != 1 || entries[0].ID != answer.DeletedID {
		t.Fatalf("deleted_id = %d, deleted = %+v, want the id of its copy", answer.DeletedID, entries)
	}

	expectStatus(t, request(t, handler, http.MethodPost, "/api/deleted/"+itoa(answer.DeletedID)+"/restore", nil),
		http.StatusNoContent, "undoing the delete")
	var games []models.Game
	decode(t, request(t, handler, http.MethodGet, "/api/games", nil), &games)
	if len(games) != 1 || games[0].Title != "Tunic" {
		t.Errorf("games = %+v, want Tunic back", games)
	}
}

// createGame creates a game with nothing but a title, and returns its id.
func createGame(t *testing.T, handler http.Handler, title string) uint64 {
	t.Helper()
	rec := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title": title, "status": models.StatusWishlist, "position": 1,
	})
	expectStatus(t, rec, http.StatusCreated, "creating "+title)
	var game models.Game
	decode(t, rec, &game)
	return game.ID
}
