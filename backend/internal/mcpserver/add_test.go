package mcpserver_test

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// added is what add_game answers with, and restore_game too.
type added struct {
	Slug     string   `json:"slug"`
	Title    string   `json:"title"`
	Status   string   `json:"status"`
	Score    float64  `json:"score"`
	Platform string   `json:"platform"`
	Genres   []string `json:"genres"`
	Created  []string `json:"created"`
}

func TestAddingAGame(t *testing.T) {
	db, player, session := assistant(t, models.TokenPermissions{CanAdd: true})
	addGame(t, db, player, models.Game{Title: "Pokémon Red", Status: models.StatusPlayed}, "Switch", "Platformer")

	var out added
	if msg := call(t, session, "add_game", map[string]any{
		"title": " Celeste ", "status": "Played", "score": 9.25, "platform": "switch", "genres": []string{"Precision", "platformer"},
		"release_date": "2018-01-25", "logged_date": "2026-12-30", "notes": "", "developers": []string{""}, "create_missing": true,
	}, &out); msg != "" {
		t.Fatal(msg)
	}
	if out.Slug != "celeste" || out.Title != "Celeste" || out.Status != "played" || out.Score != 9.3 || out.Platform != "Switch" ||
		!slices.Equal(out.Genres, []string{"Precision", "Platformer"}) || !slices.Equal(out.Created, []string{"genre: Precision"}) {
		t.Errorf("add_game answered %+v", out)
	}
	game := gameCalled(t, db, player, "Celeste")
	if game.Notes != nil || len(game.Developers) != 0 || game.LoggedDate.Format(time.DateOnly) != "2026-12-30" {
		t.Errorf("saved %+v, want no notes, no developers and its logged date", game)
	}
	// Last on the board, as a game added in the app: 0 would be first.
	if age := time.Since(time.UnixMilli(int64(game.Position))); age < 0 || age > time.Minute {
		t.Errorf("position = %v, want the time it was added", game.Position)
	}

	// The least there can be.
	if msg := call(t, session, "add_game", map[string]any{"title": "Hollow Knight", "status": "wishlist"}, &out); msg != "" {
		t.Error(msg)
	}
}

func TestAddingAGameRefusesWhatTheAppWould(t *testing.T) {
	db, player, session := assistant(t, models.TokenPermissions{CanAdd: true})
	addGame(t, db, player, models.Game{Title: "Pokémon Red", Status: models.StatusPlayed}, "PS5")

	for name, test := range map[string]struct {
		args map[string]any
		want string
	}{
		"a game that is there": {map[string]any{"title": "pokemon red"}, "the slug pokemon-red"},
		"a blank title":        {map[string]any{"title": " "}, "say which game"},
		"no such status":       {map[string]any{"status": "abandoned"}, "wishlist, pending, playing or played"},
		"a score out of range": {map[string]any{"score": 95}, "from 0 to 10"},
		"an unknown platform":  {map[string]any{"platform": "PS4"}, "PS5"},
		// The genre would be new, and must not stay behind.
		"a new genre, and a bad date": {map[string]any{"genres": []string{"Precision"}, "create_missing": true, "release_date": "2018"}, "YYYY-MM-DD"},
	} {
		args := map[string]any{"title": "Celeste", "status": "played"}
		for key, value := range test.args {
			args[key] = value
		}
		if msg := call(t, session, "add_game", args, &added{}); !strings.Contains(msg, test.want) {
			t.Errorf("%s: answered %q, want %q in it", name, msg, test.want)
		}
	}

	games, err := repository.NewGameRepository(db, player).List(context.Background(), repository.GameFilter{})
	if err != nil || len(games) != 1 {
		t.Errorf("there are %d games (%v), want only the first", len(games), err)
	}
	genres, err := repository.NewLookupRepository[models.Genre](db, player).List(context.Background())
	if err != nil || len(genres) != 0 {
		t.Errorf("a refused game left the genres %+v (%v)", genres, err)
	}
}
