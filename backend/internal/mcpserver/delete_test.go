package mcpserver_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// deleted is what delete_game answers with.
type deleted struct {
	Title     string `json:"title"`
	KeptUntil string `json:"kept_until"`
}

func TestDeletingAGameAndRestoringIt(t *testing.T) {
	ctx := context.Background()
	db, player, session := assistant(t, models.TokenPermissions{CanDelete: true})
	cover := "/api/images/celeste.webp"
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed, Score: score(9), Position: 7,
		CoverImageURL: &cover}, "Switch", "Platformer")
	addGame(t, db, player, models.Game{Title: "Celeste 64", Status: models.StatusPlayed}, "")
	other := &models.User{Username: "other", PasswordHash: "unused"}
	if err := repository.NewUserRepository(db).Create(ctx, other); err != nil {
		t.Fatal(err)
	}
	addGame(t, db, other.ID, models.Game{Title: "Hades", Status: models.StatusPlaying}, "")

	if msg := call(t, session, "restore_game", map[string]any{"title": "Celeste"}, &added{}); !strings.Contains(msg, "there are no deleted games") {
		t.Errorf("restoring what was not deleted answered %q", msg)
	}
	for _, game := range []string{"hades", "Cele", ""} {
		if msg := call(t, session, "delete_game", map[string]any{"game": game}, &deleted{}); msg == "" {
			t.Errorf("deleting %q went through", game)
		}
	}

	var gone deleted
	if msg := call(t, session, "delete_game", map[string]any{"game": "celeste"}, &gone); msg != "" {
		t.Fatal(msg)
	}
	if want := time.Now().UTC().AddDate(0, 0, deletedDays).Format(time.DateOnly); gone.Title != "Celeste" || gone.KeptUntil != want {
		t.Errorf("delete_game answered %+v, want Celeste kept until %s", gone, want)
	}
	games := repository.NewGameRepository(db, player)
	if left, err := games.List(ctx, repository.GameFilter{}); err != nil || len(left) != 1 || left[0].Title != "Celeste 64" {
		t.Errorf("left %+v (%v), want only Celeste 64", left, err)
	}
	if msg := call(t, session, "restore_game", map[string]any{"title": "Celest"}, &added{}); !strings.Contains(msg, `The last ones deleted: "Celeste"`) {
		t.Errorf("restoring by another title answered %q", msg)
	}

	var back added
	if msg := call(t, session, "restore_game", map[string]any{"title": "celeste"}, &back); msg != "" {
		t.Fatal(msg)
	}
	if back.Slug != "celeste" || back.Score != 9 || back.Platform != "Switch" {
		t.Errorf("restore_game answered %+v", back)
	}
	if game := gameCalled(t, db, player, "Celeste"); game.CoverImageURL == nil || *game.CoverImageURL != cover || game.Position != 7 {
		t.Errorf("restored %+v, want its cover and its place", game)
	}

	// Not over a game added since, and not once its time is past.
	if msg := call(t, session, "delete_game", map[string]any{"game": "celeste"}, &gone); msg != "" {
		t.Fatal(msg)
	}
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusWishlist}, "")
	if msg := call(t, session, "restore_game", map[string]any{"title": "Celeste"}, &back); !strings.Contains(msg, "in the library already") {
		t.Errorf("restoring over another game answered %q", msg)
	}
	if err := db.Model(&models.DeletedItem{}).Where("name = ?", "Celeste").
		Update("deleted_at", time.Now().AddDate(0, 0, -deletedDays-1)).Error; err != nil {
		t.Fatal(err)
	}
	if msg := call(t, session, "restore_game", map[string]any{"title": "Celeste"}, &back); !strings.Contains(msg, "there are no deleted games") {
		t.Errorf("restoring an expired game answered %q", msg)
	}
}

// "Prey" is also the slug of the first game, except for the case of a letter.
func TestTwoGamesWithTheSameTitleHaveToBeToldApart(t *testing.T) {
	db, player, session := assistant(t, models.TokenPermissions{CanEdit: true, CanDelete: true})
	for range 2 {
		addGame(t, db, player, models.Game{Title: "Prey", Status: models.StatusPlayed}, "")
	}

	for tool, args := range map[string]map[string]any{
		"edit_game":   {"game": "Prey", "score": 9},
		"delete_game": {"game": "Prey"},
	} {
		if msg := call(t, session, tool, args, &struct{}{}); !strings.Contains(msg, `2 games are called "Prey"`) || !strings.Contains(msg, "prey, prey-2") {
			t.Errorf("%s answered %q, want the slugs of both games", tool, msg)
		}
	}
	games := repository.NewGameRepository(db, player)
	if left, err := games.FindByTitle(context.Background(), "Prey"); err != nil || len(left) != 2 || left[0].Score != nil || left[1].Score != nil {
		t.Errorf("left %+v (%v), want both games as they were", left, err)
	}

	if msg := call(t, session, "delete_game", map[string]any{"game": "prey-2"}, &deleted{}); msg != "" {
		t.Fatal(msg)
	}
	if left := gameCalled(t, db, player, "Prey"); left.Slug != "prey" {
		t.Errorf("left %q, want prey", left.Slug)
	}
	// With one game left, the title is enough. A slug with capital letters is
	// enough too, if no game has it as its title.
	if msg := call(t, session, "edit_game", map[string]any{"game": "Prey", "score": 9}, &edited{}); msg != "" {
		t.Error(msg)
	}
	addGame(t, db, player, models.Game{Title: "Hollow Knight", Status: models.StatusPlayed}, "")
	if msg := call(t, session, "edit_game", map[string]any{"game": "Hollow-Knight", "score": 9}, &edited{}); msg != "" {
		t.Error(msg)
	}
}
