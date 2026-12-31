package handlers_test

import (
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// itemPath builds the path of a single record.
func itemPath(collection string, id uint64) string {
	return collection + "/" + strconv.FormatUint(id, 10)
}

// createLookup creates one of the simple entities and returns its id.
func createLookup(t *testing.T, handler http.Handler, collection, name string) uint64 {
	t.Helper()

	rec := request(t, handler, http.MethodPost, collection, map[string]any{"name": name})
	expectStatus(t, rec, http.StatusCreated, "creating "+name)

	var created struct {
		ID uint64 `json:"id"`
	}
	decode(t, rec, &created)
	return created.ID
}

func TestGameCRUD(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	platformID := createLookup(t, handler, "/api/platforms", "Nintendo Switch")
	genreID := createLookup(t, handler, "/api/genres", "Metroidvania")
	developerID := createLookup(t, handler, "/api/developers", "Team Cherry")

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":         "Hollow Knight",
		"status":        models.StatusPlaying,
		"position":      1,
		"score":         9.2,
		"notes":         "Lonely bug, big map",
		"logged_date":   "2026-01-15T00:00:00Z",
		"platform_id":   platformID,
		"genre_ids":     []uint64{genreID},
		"developer_ids": []uint64{developerID},
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")

	var game models.Game
	decode(t, created, &game)
	if game.ID == 0 {
		t.Fatal("the created game came back without an id")
	}
	// A write answers with the same shape a read does: relations loaded.
	if game.Platform == nil || game.Platform.Name != "Nintendo Switch" {
		t.Errorf("platform = %+v, want it loaded", game.Platform)
	}
	if len(game.Genres) != 1 || len(game.Developers) != 1 {
		t.Errorf("relations = %d genres and %d developers, want 1 and 1", len(game.Genres), len(game.Developers))
	}
	if game.Score == nil || *game.Score != 9.2 {
		t.Errorf("score = %v, want 9.2", game.Score)
	}

	read := request(t, handler, http.MethodGet, itemPath("/api/games", game.ID), nil)
	expectStatus(t, read, http.StatusOK, "reading a game")

	// No filters: every game, which is also the case that would break if an
	// omitted enum parameter were validated as if it had been sent.
	listed := request(t, handler, http.MethodGet, "/api/games", nil)
	expectStatus(t, listed, http.StatusOK, "listing games")

	var games []models.Game
	decode(t, listed, &games)
	if len(games) != 1 {
		t.Fatalf("listed %d games, want 1", len(games))
	}

	filtered := request(t, handler, http.MethodGet, "/api/games?status=played&sort=score&order=desc", nil)
	expectStatus(t, filtered, http.StatusOK, "listing played games")

	var played []models.Game
	decode(t, filtered, &played)
	if len(played) != 0 {
		t.Errorf("listed %d played games, want 0", len(played))
	}

	byGenre := request(t, handler, http.MethodGet, "/api/games?genre_id="+strconv.FormatUint(genreID, 10), nil)
	expectStatus(t, byGenre, http.StatusOK, "listing games of a genre")

	var withGenre []models.Game
	decode(t, byGenre, &withGenre)
	if len(withGenre) != 1 {
		t.Errorf("listed %d games of the genre, want 1", len(withGenre))
	}

	// Replacing clears what the body leaves out: the notes here.
	replaced := request(t, handler, http.MethodPut, itemPath("/api/games", game.ID), map[string]any{
		"title":     "Hollow Knight",
		"status":    models.StatusPlayed,
		"position":  1,
		"score":     9.5,
		"genre_ids": []uint64{genreID},
	})
	expectStatus(t, replaced, http.StatusOK, "replacing a game")

	var updated models.Game
	decode(t, replaced, &updated)
	if updated.Status != models.StatusPlayed {
		t.Errorf("status = %q, want %q", updated.Status, models.StatusPlayed)
	}
	if updated.Notes != nil {
		t.Errorf("notes = %q, want them cleared", *updated.Notes)
	}
	if updated.Platform != nil {
		t.Errorf("platform = %+v, want it cleared", updated.Platform)
	}
	if len(updated.Developers) != 0 {
		t.Errorf("developers = %d, want the relation replaced by the ids sent", len(updated.Developers))
	}

	stats := request(t, handler, http.MethodGet, "/api/games/stats", nil)
	expectStatus(t, stats, http.StatusOK, "aggregating games")

	var aggregates repository.GameStats
	decode(t, stats, &aggregates)
	if aggregates.Count != 1 {
		t.Errorf("count = %d, want 1", aggregates.Count)
	}
	if aggregates.AverageScore == nil || *aggregates.AverageScore != 9.5 {
		t.Errorf("average score = %v, want 9.5", aggregates.AverageScore)
	}

	deleted := request(t, handler, http.MethodDelete, itemPath("/api/games", game.ID), nil)
	expectStatus(t, deleted, http.StatusOK, "deleting a game")

	gone := request(t, handler, http.MethodGet, itemPath("/api/games", game.ID), nil)
	expectStatus(t, gone, http.StatusNotFound, "reading a deleted game")
}

// TestGameAcceptsARelativeCoverImageURL guards against the schema requiring
// an absolute URI again: a cover almost always points at this deployment's
// own /api/images/{name}, which has no scheme, and rejecting that would break
// every upload rather than only a hand-typed external link.
func TestGameAcceptsARelativeCoverImageURL(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":           "Celeste",
		"status":          models.StatusPlayed,
		"position":        1,
		"cover_image_url": "/api/images/deadbeef.jpg",
		"release_date":    "2018-01-25T00:00:00Z",
	})
	expectStatus(t, created, http.StatusCreated, "creating a game with a relative cover image URL")

	var game models.Game
	decode(t, created, &game)
	if game.CoverImageURL == nil || *game.CoverImageURL != "/api/images/deadbeef.jpg" {
		t.Errorf("cover_image_url = %v, want the relative path unchanged", game.CoverImageURL)
	}
	if game.ReleaseDate == nil {
		t.Error("release_date = nil, want it set")
	}
}

func TestGameTextIsStoredWithoutSurroundingBlankSpace(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":    "  Celeste ",
		"status":   models.StatusPlayed,
		"position": 1,
		"notes":    " Climb the mountain\n",
	})
	expectStatus(t, created, http.StatusCreated, "creating a game with padded text")

	var game models.Game
	decode(t, created, &game)
	if game.Title != "Celeste" {
		t.Errorf("title = %q, want it trimmed", game.Title)
	}
	if game.Notes == nil || *game.Notes != "Climb the mountain" {
		t.Errorf("notes = %v, want them trimmed", game.Notes)
	}

	blank := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":    "Celeste 64",
		"status":   models.StatusPlayed,
		"position": 2,
		"notes":    " \n\t ",
	})
	expectStatus(t, blank, http.StatusCreated, "creating a game with blank notes")

	var blankGame models.Game
	decode(t, blank, &blankGame)
	if blankGame.Notes != nil {
		t.Errorf("notes = %q, want none for nothing but blank space", *blankGame.Notes)
	}
}

// TestGamePositionIsRequiredAndRoundTrips guards the replace-semantics trap:
// position has no omitempty, so a client that forgets it gets a 422 rather
// than silently resetting the board's manual order to zero.
func TestGamePositionIsRequiredAndRoundTrips(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	missing := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":  "Celeste",
		"status": models.StatusPlayed,
	})
	expectStatus(t, missing, http.StatusUnprocessableEntity, "creating a game with no position")

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":    "Celeste",
		"status":   models.StatusPlayed,
		"position": 4.5,
	})
	expectStatus(t, created, http.StatusCreated, "creating a game with a position")

	var game models.Game
	decode(t, created, &game)
	if game.Position != 4.5 {
		t.Errorf("position = %v, want 4.5", game.Position)
	}

	moved := request(t, handler, http.MethodPut, itemPath("/api/games", game.ID), map[string]any{
		"title":    "Celeste",
		"status":   models.StatusPlayed,
		"position": 2.25,
	})
	expectStatus(t, moved, http.StatusOK, "moving a game")

	var updated models.Game
	decode(t, moved, &updated)
	if updated.Position != 2.25 {
		t.Errorf("position = %v, want 2.25", updated.Position)
	}
}

func TestGameRejectsAnUnknownStatus(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	// "finished" is not one of models.Statuses(), and the enum in the schema
	// is built from that list, so the request never reaches the database.
	rejected := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":  "Celeste",
		"status": "finished",
	})
	expectStatus(t, rejected, http.StatusUnprocessableEntity, "creating a game with an unknown status")
}

func TestGameRejectsAScoreOutOfRange(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	rejected := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":  "Celeste",
		"status": models.StatusPlayed,
		"score":  11,
	})
	expectStatus(t, rejected, http.StatusUnprocessableEntity, "creating a game scored above 10")
}

func TestGameRejectsAMissingRelation(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	// The id is well formed, so only the database can reject it: the foreign
	// key failure has to come back as a 422 rather than as a 500.
	rejected := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":       "Celeste",
		"status":      models.StatusPending,
		"platform_id": 404,
	})
	expectStatus(t, rejected, http.StatusUnprocessableEntity, "creating a game on a platform that does not exist")
}

func TestListGamesRejectsAnUnknownSortField(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	rejected := request(t, handler, http.MethodGet, "/api/games?sort=drop%20table", nil)
	expectStatus(t, rejected, http.StatusUnprocessableEntity, "sorting by an unknown field")
}

// TestNamesOfNothingButSpacesAreRejected: names are trimmed before they are
// stored, so one of nothing but spaces would be stored empty.
func TestNamesOfNothingButSpacesAreRejected(t *testing.T) {
	db := testsupport.NewDatabase(t)
	bare := newBareRouter(db, false)
	player := signedIn(t, bare, db, "player", false)
	admin := signedIn(t, bare, db, "boss", true)

	for _, tc := range []struct {
		handler      http.Handler
		method, path string
		body         map[string]any
	}{
		{player, http.MethodPost, "/api/games", map[string]any{"title": "   ", "status": models.StatusPending, "position": 0}},
		{player, http.MethodPost, "/api/games", map[string]any{
			"title": "Celeste", "status": models.StatusPending, "position": 0,
			"new_developers": []map[string]any{{"name": " \t "}},
		}},
		{player, http.MethodPost, "/api/games", map[string]any{
			"title": "Celeste", "status": models.StatusPending, "position": 0,
			"new_platform": map[string]any{"name": "  "},
		}},
		{player, http.MethodPost, "/api/games", map[string]any{
			"title": "Celeste", "status": models.StatusPending, "position": 0,
			"new_genres": []map[string]any{{"name": "  "}},
		}},
		{player, http.MethodPost, "/api/genres", map[string]any{"name": "  "}},
		{player, http.MethodPut, "/api/auth/profile", map[string]any{"name": "  "}},
		{admin, http.MethodPost, "/api/users", map[string]any{"username": "  ", "password": testPassword}},
	} {
		rec := request(t, tc.handler, tc.method, tc.path, tc.body)
		expectStatus(t, rec, http.StatusUnprocessableEntity, tc.method+" "+tc.path+" with a blank name")
	}

	if games := listGames(t, player); len(games) != 0 {
		t.Errorf("the library holds %d games, want none", len(games))
	}
}

// TestGameWritePlacesNewGenres: a genre created with the game goes where its
// position says among the others, or after them without one, and so does one
// the library already has.
func TestGameWritePlacesNewGenres(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	action := createLookup(t, handler, "/api/genres", "Action")
	puzzle := createLookup(t, handler, "/api/genres", "Puzzle")

	for _, tc := range []struct {
		title string
		new   []map[string]any
		want  []string
	}{
		{"At the end", []map[string]any{{"name": "Rhythm"}}, []string{"Puzzle", "Action", "Rhythm"}},
		{"First", []map[string]any{{"name": "Rhythm", "position": 0}}, []string{"Rhythm", "Puzzle", "Action"}},
		{"Between", []map[string]any{{"name": "Rhythm", "position": 1}, {"name": "Party", "position": 3}},
			[]string{"Puzzle", "Rhythm", "Action", "Party"}},
		{"Past the end", []map[string]any{{"name": "Rhythm", "position": 9}}, []string{"Puzzle", "Action", "Rhythm"}},
		{"Given twice", []map[string]any{{"name": "ACTION", "position": 0}}, []string{"Action", "Puzzle"}},
	} {
		rec := request(t, handler, http.MethodPost, "/api/games", map[string]any{
			"title": tc.title, "status": models.StatusPlayed, "position": 1,
			"genre_ids": []uint64{puzzle, action}, "new_genres": tc.new,
		})
		expectStatus(t, rec, http.StatusCreated, "creating "+tc.title)
		var game models.Game
		decode(t, rec, &game)

		names := make([]string, 0, len(game.Genres))
		for _, genre := range game.Genres {
			names = append(names, genre.Name)
		}
		if !slices.Equal(names, tc.want) {
			t.Errorf("%s: genres = %q, want %q", tc.title, names, tc.want)
		}
	}

	rec := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title": "Before the first", "status": models.StatusPlayed, "position": 1,
		"new_genres": []map[string]any{{"name": "Rhythm", "position": -1}},
	})
	expectStatus(t, rec, http.StatusUnprocessableEntity, "a genre at a negative position")
}

// TestGameWritePlacesNewCompanies: a developer or a publisher created with the
// game goes where its position says too, each among their own.
func TestGameWritePlacesNewCompanies(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	rec := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title": "Hollow Knight", "status": models.StatusPlayed, "position": 1,
		"developer_ids":  []uint64{createLookup(t, handler, "/api/developers", "Aspyr")},
		"new_developers": []map[string]any{{"name": "Team Cherry", "position": 0}},
		"publisher_ids":  []uint64{createLookup(t, handler, "/api/publishers", "Team Cherry")},
		"new_publishers": []map[string]any{{"name": "Fangamer"}},
	})
	expectStatus(t, rec, http.StatusCreated, "creating a game")
	var game models.Game
	decode(t, rec, &game)

	if len(game.Developers) != 2 || game.Developers[0].Name != "Team Cherry" || game.Developers[1].Name != "Aspyr" {
		t.Errorf("developers = %+v, want Team Cherry, then Aspyr", game.Developers)
	}
	if len(game.Publishers) != 2 || game.Publishers[0].Name != "Team Cherry" || game.Publishers[1].Name != "Fangamer" {
		t.Errorf("publishers = %+v, want Team Cherry, then Fangamer", game.Publishers)
	}
}

// TestGameWriteCreatesGenres: a genre named rather than numbered is created
// with the game, and one the library has, spelled differently, is attached
// rather than created again, once even when also given by id.
func TestGameWriteCreatesGenres(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	rpg := createLookup(t, handler, "/api/genres", "Rol")

	rec := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":      "Hollow Knight",
		"status":     models.StatusPlayed,
		"position":   1,
		"genre_ids":  []uint64{rpg},
		"new_genres": []map[string]any{{"name": " Metroidvania "}, {"name": "ROL"}},
	})
	expectStatus(t, rec, http.StatusCreated, "creating a game with new genres")
	var game models.Game
	decode(t, rec, &game)

	names := make([]string, 0, len(game.Genres))
	for _, genre := range game.Genres {
		names = append(names, genre.Name)
	}
	slices.Sort(names)
	if !slices.Equal(names, []string{"Metroidvania", "Rol"}) {
		t.Errorf("game genres = %v, want Metroidvania and Rol", names)
	}

	rec = request(t, handler, http.MethodGet, "/api/genres", nil)
	expectStatus(t, rec, http.StatusOK, "listing genres")
	var genres []struct {
		Name string `json:"name"`
	}
	decode(t, rec, &genres)
	if len(genres) != 2 {
		t.Errorf("the library has %d genres, want 2: %v", len(genres), genres)
	}
}

// A game whose release date is TBD carries it as a flag of its own, which a release
// date always clears.
func TestGameReleaseDateTBD(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":            "Hollow Knight: Silksong",
		"status":           models.StatusWishlist,
		"position":         1,
		"release_date_tbd": true,
	})
	expectStatus(t, created, http.StatusCreated, "creating a game with its release date TBD")

	var game models.Game
	decode(t, created, &game)
	if !game.ReleaseDateTBD || game.ReleaseDate != nil {
		t.Errorf("release_date_tbd = %v, release_date = %v, want true and none", game.ReleaseDateTBD, game.ReleaseDate)
	}

	dated := request(t, handler, http.MethodPut, itemPath("/api/games", game.ID), map[string]any{
		"title":            "Hollow Knight: Silksong",
		"status":           models.StatusWishlist,
		"position":         1,
		"release_date":     "2025-09-04T00:00:00Z",
		"release_date_tbd": true,
	})
	expectStatus(t, dated, http.StatusOK, "dating the game")

	decode(t, dated, &game)
	if game.ReleaseDateTBD || game.ReleaseDate == nil {
		t.Errorf("release_date_tbd = %v, release_date = %v, want the date to win", game.ReleaseDateTBD, game.ReleaseDate)
	}
}

// A date written with a time zone keeps the day it is written with.
func TestGameDateWithATimeZoneKeepsItsDay(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":        "Elden Ring",
		"status":       models.StatusPlayed,
		"position":     1,
		"release_date": "2022-02-25T00:00:00+02:00",
		"logged_date":  "2024-05-17T23:30:00-05:00",
	})
	expectStatus(t, created, http.StatusCreated, "creating a game with dates in other time zones")

	var game models.Game
	decode(t, created, &game)
	if game.ReleaseDate == nil || game.ReleaseDate.Format(time.DateOnly) != "2022-02-25" {
		t.Errorf("release_date = %v, want 2022-02-25", game.ReleaseDate)
	}
	if game.LoggedDate == nil || game.LoggedDate.Format(time.DateOnly) != "2024-05-17" {
		t.Errorf("logged_date = %v, want 2024-05-17", game.LoggedDate)
	}
}

// Notes are capped where the column would otherwise fail.
func TestGameNotesHaveALimit(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	game := func(notes string) map[string]any {
		return map[string]any{"title": "Hades", "status": models.StatusPlayed, "position": 1, "notes": notes}
	}
	expectStatus(t, request(t, handler, http.MethodPost, "/api/games", game(strings.Repeat("é", 10001))),
		http.StatusUnprocessableEntity, "a note over the limit")
	expectStatus(t, request(t, handler, http.MethodPost, "/api/games", game(strings.Repeat("é", 10000))),
		http.StatusCreated, "a note at the limit")
}
