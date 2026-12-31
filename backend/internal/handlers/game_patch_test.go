package handlers_test

import (
	"maps"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/mperezfo/gamelog/internal/testsupport"
)

// fullGame creates a game with a value in every field, and returns it as the
// API does, along with the ids of a platform and a genre that the game does not
// have.
func fullGame(t *testing.T, handler http.Handler) (game map[string]any, platform, genre uint64) {
	t.Helper()

	platform = createLookup(t, handler, "/api/platforms", "PC")
	genre = createLookup(t, handler, "/api/genres", "Puzzle")
	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":           "Hollow Knight",
		"status":          "playing",
		"position":        2.5,
		"score":           9.2,
		"notes":           "Lonely bug, big map",
		"cover_image_url": "https://example.com/cover.jpg",
		"cover_focal_x":   0.25,
		"cover_focal_y":   0.75,
		"cover_zoom":      1.5,
		"release_date":    "2017-02-24T00:00:00Z",
		"logged_date":     "2026-01-15T00:00:00Z",
		"platform_id":     createLookup(t, handler, "/api/platforms", "Switch"),
		"igdb_id":         14593,
		"genre_ids": []uint64{
			createLookup(t, handler, "/api/genres", "Metroidvania"),
			createLookup(t, handler, "/api/genres", "Action"),
		},
		"developer_ids": []uint64{createLookup(t, handler, "/api/developers", "Team Cherry")},
		"publisher_ids": []uint64{createLookup(t, handler, "/api/publishers", "Fangamer")},
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")
	decode(t, created, &game)
	return game, platform, genre
}

// patch changes some fields of a game. It returns the names of all the fields
// of the game that changed, except updated_at, and the game after the change.
func patch(t *testing.T, handler http.Handler, before, body map[string]any) (changed []string, after map[string]any) {
	t.Helper()

	target := itemPath("/api/games", uint64(before["id"].(float64)))
	expectStatus(t, request(t, handler, http.MethodPatch, target, body), http.StatusOK, "changing a game")
	decode(t, request(t, handler, http.MethodGet, target, nil), &after)
	// The field names of the game before and after the change, since the API
	// leaves out a relation that is empty.
	names := maps.Clone(before)
	maps.Copy(names, after)
	for name := range names {
		if name != "updated_at" && !reflect.DeepEqual(after[name], before[name]) {
			changed = append(changed, name)
		}
	}
	slices.Sort(changed)
	return changed, after
}

// TestPatchChangesOnlyWhatIsSent: a field missing from bodyOf would be cleared
// by every PATCH that does not send it.
func TestPatchChangesOnlyWhatIsSent(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	game, platform, genre := fullGame(t, handler)
	for name, value := range game {
		if value == nil && name != "igdb_name" {
			t.Fatalf("the test game has no %s, so losing it would not be noticed", name)
		}
	}

	for _, test := range []struct {
		body map[string]any
		want []string
	}{
		{map[string]any{}, nil},
		{map[string]any{"title": "Silksong"}, []string{"slug", "title"}},
		{map[string]any{"status": "played", "position": 7}, []string{"position", "status"}},
		{map[string]any{"score": 8}, []string{"score"}},
		{map[string]any{"score": nil}, []string{"score"}},
		{map[string]any{"notes": "Finished"}, []string{"notes"}},
		{map[string]any{"notes": nil}, []string{"notes"}},
		{map[string]any{"cover_image_url": nil, "cover_zoom": nil}, []string{"cover_image_url", "cover_zoom"}},
		{map[string]any{"release_date": "2018-06-12T00:00:00Z"}, []string{"release_date"}},
		{map[string]any{"release_date_tbd": true}, []string{"release_date", "release_date_tbd"}},
		{map[string]any{"release_date": "2017-02-24T00:00:00Z"}, []string{"release_date", "release_date_tbd"}},
		{map[string]any{"logged_date": nil}, []string{"logged_date"}},
		{map[string]any{"platform_id": platform}, []string{"platform", "platform_id"}},
		{map[string]any{"igdb_id": nil}, []string{"igdb_id"}},
		{map[string]any{"genre_ids": []uint64{genre}}, []string{"genres"}},
		{map[string]any{"new_genres": []any{map[string]any{"name": "Souls-like"}}}, []string{"genres"}},
		{map[string]any{"developer_ids": []uint64{}}, []string{"developers"}},
		{map[string]any{"publisher_ids": nil}, []string{"publishers"}},
	} {
		changed, after := patch(t, handler, game, test.body)
		if !slices.Equal(changed, test.want) {
			t.Errorf("sending %v changed %v, want %v", test.body, changed, test.want)
		}
		for name, sent := range test.body {
			if sent == nil && after[name] != nil {
				t.Errorf("sending a null %s left %v", name, after[name])
			}
		}
		game = after
	}
	if genres := game["genres"].([]any); len(genres) != 2 {
		t.Errorf("the game has the genres %v, want the one set and the one added after it", genres)
	}
}

func TestPatchRefusesWhatAPutRefuses(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	game, _, _ := fullGame(t, handler)
	target := itemPath("/api/games", uint64(game["id"].(float64)))

	for _, body := range []map[string]any{
		{"title": " "},
		{"status": "abandoned"},
		{"score": 11},
		{"platform_id": 999},
		{"genre_ids": []uint64{999}},
		{"new_developers": []any{map[string]any{"name": "Team Cherry", "country": "ZZ"}}},
		{"updated_at": "2026-01-15T00:00:00Z"},
	} {
		body["notes"] = "Must not be saved"
		expectStatus(t, request(t, handler, http.MethodPatch, target, body), http.StatusUnprocessableEntity, "sending a wrong value")
	}
	if changed, _ := patch(t, handler, game, map[string]any{}); changed != nil {
		t.Errorf("the refused changes changed %v", changed)
	}
}

// TestTwoPatchesAtOnceKeepBoth: each writes the whole game, so one that did not
// wait for the other would undo it.
func TestTwoPatchesAtOnceKeepBoth(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	game, _, _ := fullGame(t, handler)
	target := itemPath("/api/games", uint64(game["id"].(float64)))

	for round := range 20 {
		notes, score := strings.Repeat("x", round+1), float64(round%10)+0.5
		var wait sync.WaitGroup
		for _, body := range []map[string]any{{"notes": notes}, {"score": score}} {
			wait.Go(func() {
				if rec := request(t, handler, http.MethodPatch, target, body); rec.Code != http.StatusOK {
					t.Errorf("sending %v: status = %d; body: %s", body, rec.Code, rec.Body)
				}
			})
		}
		wait.Wait()
		decode(t, request(t, handler, http.MethodGet, target, nil), &game)
		if game["notes"] != notes || game["score"] != score {
			t.Fatalf("round %d saved the notes %v and the score %v, want both changes", round, game["notes"], game["score"])
		}
	}
}
