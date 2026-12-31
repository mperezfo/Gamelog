package mcpserver_test

import (
	"context"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/mcpserver"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// deletedDays is how long the tests' servers keep a deleted game.
const deletedDays = 30

// edited is what edit_game answers with.
type edited struct {
	Title   string `json:"title"`
	Slug    string `json:"slug"`
	Changes []struct {
		Field  string `json:"field"`
		Before string `json:"before"`
		After  string `json:"after"`
	} `json:"changes"`
	Created []string `json:"created"`
}

// changes are an edit's changes, each as "field: before -> after".
func (e edited) changes() []string {
	var out []string
	for _, c := range e.Changes {
		out = append(out, c.Field+": "+c.Before+" -> "+c.After)
	}
	return out
}

// assistant starts a server with one account, whose assistant may do what the
// permissions say, and returns the account's id and the assistant's session.
func assistant(t *testing.T, permissions models.TokenPermissions) (*gorm.DB, uint64, *mcp.ClientSession) {
	t.Helper()
	return assistantOf(t, mcpserver.Options{}, permissions)
}

// assistantOf is assistant, on a server built from options.
func assistantOf(t *testing.T, options mcpserver.Options, permissions models.TokenPermissions) (*gorm.DB, uint64, *mcp.ClientSession) {
	t.Helper()
	options.DeletedDays = deletedDays
	db := testsupport.NewDatabase(t)
	service := auth.NewService(db, auth.Options{Lifetime: time.Hour})
	player, _ := account(t, service, "player", false)
	_, token := newToken(t, service, models.APIToken{UserID: player, Assistant: true, TokenPermissions: permissions})
	server := httptest.NewServer(mcpserver.Handler(db, service, options))
	t.Cleanup(server.Close)
	return db, player, connect(t, server.URL, token)
}

func editor(t *testing.T) (*gorm.DB, uint64, *mcp.ClientSession) {
	t.Helper()
	return assistant(t, models.TokenPermissions{CanEdit: true})
}

func gameCalled(t *testing.T, db *gorm.DB, userID uint64, title string) models.Game {
	t.Helper()
	games, err := repository.NewGameRepository(db, userID).FindByTitle(context.Background(), title)
	if err != nil || len(games) != 1 {
		t.Fatalf("found %d games called %q (%v), want 1", len(games), title, err)
	}
	return games[0]
}

func TestEditingAGameChangesOnlyWhatIsGiven(t *testing.T) {
	db, player, session := editor(t)
	notes, cover, igdb := "Took the long way round.", "/api/images/celeste.webp", uint64(26226)
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlaying, Notes: &notes, Position: 7,
		CoverImageURL: &cover, IGDBID: &igdb, ReleaseDate: date("2018-01-25")}, "Switch", "Platformer", "Indie")

	var out edited
	if msg := call(t, session, "edit_game", map[string]any{
		"game": "celeste", "status": "Played", "score": 9.25, "logged_date": "2026-12-30",
	}, &out); msg != "" {
		t.Fatal(msg)
	}
	want := []string{"status: playing -> played", "score:  -> 9.3", "logged_date:  -> 2026-12-30"}
	if got := out.changes(); !slices.Equal(got, want) || len(out.Created) != 0 {
		t.Errorf("changes = %q, created = %q, want %q and nothing created", got, out.Created, want)
	}

	game := gameCalled(t, db, player, "Celeste")
	if game.Status != models.StatusPlayed || *game.Score != 9.3 || game.LoggedDate.Format(time.DateOnly) != "2026-12-30" {
		t.Errorf("saved as %+v, want it played on 2026-12-30 with a 9.3", game)
	}
	if game.Notes == nil || *game.Notes != notes || game.Position != 7 || game.CoverImageURL == nil || *game.CoverImageURL != cover ||
		game.IGDBID == nil || *game.IGDBID != igdb || game.ReleaseDate == nil || game.Platform == nil || game.Platform.Name != "Switch" ||
		len(game.Genres) != 2 || game.Genres[0].Name != "Platformer" {
		t.Errorf("saved as %+v, want everything else as it was", game)
	}

	// The same again changes nothing, and a null is not a way to clear.
	if msg := call(t, session, "edit_game", map[string]any{"game": "Celeste", "status": "played", "notes": nil}, &out); msg != "" || len(out.Changes) != 0 {
		t.Errorf("the same edit again changed %q (%s), want nothing", out.changes(), msg)
	}

	// Emptied by name.
	if msg := call(t, session, "edit_game", map[string]any{
		"game": "celeste", "clear": []string{"score", "notes", "platform", "genres", "release_date"},
	}, &out); msg != "" {
		t.Fatal(msg)
	}
	game = gameCalled(t, db, player, "Celeste")
	if game.Score != nil || game.Notes != nil || game.Platform != nil || len(game.Genres) != 0 || game.ReleaseDate != nil || game.LoggedDate == nil {
		t.Errorf("saved as %+v, want those five empty and the rest as it was", game)
	}
	if !slices.Contains(out.changes(), "notes: "+notes+" -> ") {
		t.Errorf("changes = %q, want the notes there were", out.changes())
	}

	// A new title moves the slug, and TBD stands in for a date.
	if msg := call(t, session, "edit_game", map[string]any{"game": "celeste", "title": " Celeste 64 ", "release_date": "tbd"}, &out); msg != "" ||
		out.Title != "Celeste 64" || out.Slug != "celeste-64" {
		t.Errorf("renamed to %q, %q (%s), want Celeste 64", out.Title, out.Slug, msg)
	}
	if game = gameCalled(t, db, player, "Celeste 64"); !game.ReleaseDateTBD || game.ReleaseDate != nil {
		t.Errorf("saved as %+v, want its release date TBD", game)
	}
}

func TestEditingAGameNamesItsRecords(t *testing.T) {
	db, player, session := editor(t)
	addGame(t, db, player, models.Game{Title: "Hades", Status: models.StatusPlaying}, "PS5", "Roguelike", "Action")
	platform := gameCalled(t, db, player, "Hades").Platform
	// What IGDB calls it, which is nothing like the library's name.
	if err := repository.NewLookupRepository[models.Platform](db, player).
		LinkIGDB(context.Background(), []repository.IGDBLink{{ID: platform.ID, IGDBID: 167}}); err != nil {
		t.Fatal(err)
	}
	if err := repository.SaveIGDBNames(context.Background(), db, repository.IGDBPlatform,
		[]models.IGDBName{{ID: 167, Name: "PlayStation 5"}}); err != nil {
		t.Fatal(err)
	}
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed}, "Switch", "Platformer")

	var out edited
	for name, test := range map[string]struct {
		args map[string]any
		want string
	}{
		"another name for one": {map[string]any{"platform": "PlayStation 5"}, `The closest one is "PS5"`},
		"nothing like it":      {map[string]any{"platform": "Dreamcast"}, "There are: PS5, Switch."},
		"one of several":       {map[string]any{"genres": []string{"Action", "Rogue-like"}}, `The closest one is "Roguelike"`},
	} {
		test.args["game"] = "celeste"
		if msg := call(t, session, "edit_game", test.args, &out); !strings.Contains(msg, test.want) {
			t.Errorf("%s: answered %q, want %q in it", name, msg, test.want)
		}
	}
	if game := gameCalled(t, db, player, "Celeste"); game.Platform.Name != "Switch" || game.Genres[0].Name != "Platformer" {
		t.Errorf("a refused edit changed the game: %+v", game)
	}

	// Its own order, ignoring case, and new ones only when asked for.
	if msg := call(t, session, "edit_game", map[string]any{
		"game": "celeste", "platform": "ps5", "genres": []string{"Precision", "action", "precision"}, "create_missing": true,
	}, &out); msg != "" {
		t.Fatal(msg)
	}
	want := []string{"platform: Switch -> PS5", "genres: Platformer -> Precision; Action"}
	if got := out.changes(); !slices.Equal(got, want) || !slices.Equal(out.Created, []string{"genre: Precision"}) {
		t.Errorf("changes = %q, created = %q, want %q and the genre Precision", got, out.Created, want)
	}
}

func TestEditingAGameRefusesWhatTheAppWould(t *testing.T) {
	db, player, session := editor(t)
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlaying}, "")
	addGame(t, db, player, models.Game{Title: "Pokémon Red", Status: models.StatusPlayed}, "")
	other := &models.User{Username: "other", PasswordHash: "unused"}
	if err := repository.NewUserRepository(db).Create(context.Background(), other); err != nil {
		t.Fatal(err)
	}
	addGame(t, db, other.ID, models.Game{Title: "Hades", Status: models.StatusPlaying}, "")

	var out edited
	for name, test := range map[string]struct {
		args map[string]any
		want string
	}{
		"another account's game": {map[string]any{"game": "hades", "status": "played"}, "no game has"},
		"nothing to change":      {map[string]any{}, "no field was given"},
		"another game's title":   {map[string]any{"title": "pokemon red"}, "pokemon-red"},
		"a blank title":          {map[string]any{"title": "  "}, "cannot be blank"},
		"a long title":           {map[string]any{"title": strings.Repeat("é", models.MaxTitle+1)}, "at most 255"},
		"long notes":             {map[string]any{"notes": strings.Repeat("é", models.MaxNotes+1)}, "at most 10000"},
		"a long name":            {map[string]any{"platform": strings.Repeat("é", models.MaxName+1), "create_missing": true}, "at most 100"},
		"no such status":         {map[string]any{"status": "abandoned"}, "wishlist, pending, playing or played"},
		"a score out of range":   {map[string]any{"score": 95}, "from 0 to 10"},
		"another date format":    {map[string]any{"logged_date": "30/12/2026"}, "YYYY-MM-DD"},
		"TBD where it is not":    {map[string]any{"logged_date": "TBD"}, "YYYY-MM-DD"},
		"an empty list":          {map[string]any{"genres": []string{}}, "name it in clear"},
		"clearing the title":     {map[string]any{"clear": []string{"title"}}, "cannot be left empty"},
		"clearing what it sets":  {map[string]any{"score": 9, "clear": []string{"score"}}, "only one of the two"},
		"no such field":          {map[string]any{"rating": 9}, "rating"},
	} {
		if test.args["game"] == nil {
			test.args["game"] = "celeste"
		}
		result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "edit_game", Arguments: test.args})
		msg := ""
		switch {
		case err != nil:
			msg = err.Error()
		case result.IsError:
			msg = result.Content[0].(*mcp.TextContent).Text
		}
		if !strings.Contains(msg, test.want) {
			t.Errorf("%s: answered %q, want %q in it", name, msg, test.want)
		}
	}
	if game := gameCalled(t, db, player, "Celeste"); game.Status != models.StatusPlaying || game.Score != nil {
		t.Errorf("a refused edit changed the game: %+v", game)
	}
	// Its own title, written another way, is not another game's.
	if msg := call(t, session, "edit_game", map[string]any{"game": "celeste", "title": "CELESTE"}, &out); msg != "" || out.Title != "CELESTE" {
		t.Errorf("rewriting its own title answered %q %q", out.Title, msg)
	}
}

// TestTwoEditsAtOnceKeepBoth: each saves the whole game, so one that did not
// wait for the other would undo it.
func TestTwoEditsAtOnceKeepBoth(t *testing.T) {
	db, player, session := editor(t)
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlaying}, "")

	for round := range 20 {
		notes, points := strings.Repeat("x", round+1), float64(round%10)+0.5
		var wait sync.WaitGroup
		for _, args := range []map[string]any{{"notes": notes}, {"score": points}} {
			args["game"] = "celeste"
			wait.Go(func() {
				if result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "edit_game", Arguments: args}); err != nil || result.IsError {
					t.Errorf("editing: %v %+v", err, result)
				}
			})
		}
		wait.Wait()
		game := gameCalled(t, db, player, "Celeste")
		if game.Notes == nil || *game.Notes != notes || game.Score == nil || *game.Score != points {
			t.Fatalf("round %d saved the notes %v and the score %v, want both edits", round, game.Notes, game.Score)
		}
	}
}
