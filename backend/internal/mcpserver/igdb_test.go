package mcpserver_test

import (
	"context"
	"errors"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/mcpserver"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// fakeIGDB answers with its games, or with its error.
type fakeIGDB struct {
	games []igdb.Game
	err   error
}

func (f *fakeIGDB) Search(context.Context, string) ([]igdb.Game, error) { return f.games, f.err }

func (f *fakeIGDB) Game(_ context.Context, id uint64) (*igdb.Game, error) {
	if f.err != nil {
		return nil, f.err
	}
	for _, game := range f.games {
		if game.ID == id {
			return &game, nil
		}
	}
	return nil, igdb.ErrNotFound
}

// residentEvil is a remake and its original.
func residentEvil() *fakeIGDB {
	capcom := igdb.Company{ID: 37, Name: "Capcom", Country: "JP"}
	return &fakeIGDB{games: []igdb.Game{
		{ID: 132181, Name: "Resident Evil 4", ReleaseDate: date("2023-03-24"), ReleaseDateExact: true,
			Platforms: []igdb.Platform{{ID: 167, Name: "PlayStation 5"}}, Developers: []igdb.Company{capcom}, Publishers: []igdb.Company{capcom}},
		{ID: 974, Name: "Resident Evil 4", ReleaseDate: date("2005-12-31")},
	}}
}

// lookingUp is assistant, on a server that looks games up on source.
func lookingUp(t *testing.T, source mcpserver.IGDB, permissions models.TokenPermissions) (*gorm.DB, uint64, *mcp.ClientSession) {
	t.Helper()
	db := testsupport.NewDatabase(t)
	service := auth.NewService(db, auth.Options{Lifetime: time.Hour})
	player, _ := account(t, service, "player", false)
	_, token := newToken(t, service, models.APIToken{UserID: player, Assistant: true, TokenPermissions: permissions})
	server := httptest.NewServer(mcpserver.Handler(db, service, "test", deletedDays, source))
	t.Cleanup(server.Close)
	return db, player, connect(t, server.URL, token)
}

func hasTool(t *testing.T, session *mcp.ClientSession, name string) bool {
	t.Helper()
	tools, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	return slices.ContainsFunc(tools.Tools, func(tool *mcp.Tool) bool { return tool.Name == name })
}

func TestSearchingIGDB(t *testing.T) {
	db, player, session := lookingUp(t, residentEvil(), models.TokenPermissions{CanEdit: true})
	original := uint64(974)
	addGame(t, db, player, models.Game{Title: "Resident Evil 4 (2005)", Status: models.StatusPlayed, IGDBID: &original}, "")

	var out struct {
		Results []struct {
			IGDBID      uint64   `json:"igdb_id"`
			ReleaseDate string   `json:"release_date"`
			Platforms   []string `json:"platforms"`
			Publishers  []string `json:"publishers"`
			InLibrary   string   `json:"in_library"`
		} `json:"results"`
	}
	if msg := call(t, session, "search_igdb", map[string]any{"title": "resident evil 4"}, &out); msg != "" {
		t.Fatal(msg)
	}
	if len(out.Results) != 2 {
		t.Fatalf("found %+v, want the remake and the original", out.Results)
	}
	remake, first := out.Results[0], out.Results[1]
	if remake.IGDBID != 132181 || remake.ReleaseDate != "2023-03-24" || !slices.Equal(remake.Platforms, []string{"PlayStation 5"}) ||
		!slices.Equal(remake.Publishers, []string{"Capcom"}) || remake.InLibrary != "" {
		t.Errorf("the remake is %+v", remake)
	}
	// Known only to the year, and not to be taken for the last day of it.
	if first.ReleaseDate != "2005" || first.InLibrary != "resident-evil-4-2005" {
		t.Errorf("the original is %+v", first)
	}
	if msg := call(t, session, "search_igdb", map[string]any{"title": " "}, &out); msg == "" {
		t.Error("a blank title was looked up")
	}
}

func TestSearchingIGDBTakesAPermissionAndASource(t *testing.T) {
	if _, _, session := lookingUp(t, residentEvil(), models.TokenPermissions{CanDelete: true}); hasTool(t, session, "search_igdb") {
		t.Error("an assistant that fills no game in is offered search_igdb")
	}
	_, _, session := lookingUp(t, nil, models.TokenPermissions{CanAdd: true})
	if hasTool(t, session, "search_igdb") {
		t.Error("search_igdb is offered without IGDB")
	}
	if msg := call(t, session, "add_game", map[string]any{"title": "Celeste", "status": "played", "igdb_id": 1}, &added{}); !strings.Contains(msg, "leave igdb_id out") {
		t.Errorf("without IGDB, igdb_id was answered %q", msg)
	}
}

func TestAddingAGameFromIGDB(t *testing.T) {
	ctx := context.Background()
	capcom, square := igdb.Company{ID: 37, Name: "Capcom", Country: "JP"}, igdb.Company{ID: 26, Name: "Square Enix"}
	source := &fakeIGDB{games: []igdb.Game{{ID: 132181, Name: "Resident Evil 4", ReleaseDate: date("2023-03-24"), ReleaseDateExact: true,
		Developers: []igdb.Company{capcom}, Publishers: []igdb.Company{square, capcom}}}}
	db, player, session := lookingUp(t, source, models.TokenPermissions{CanAdd: true})
	// Alike, but nobody is there to say that it is the same one.
	if _, err := repository.NewLookupRepository[models.Publisher](db, player).FindOrCreate(ctx, "Square"); err != nil {
		t.Fatal(err)
	}
	developers := repository.NewLookupRepository[models.Developer](db, player)
	known, err := developers.FindOrCreate(ctx, "CAPCOM Co., Ltd.")
	if err != nil {
		t.Fatal(err)
	}

	var out struct {
		added
		IGDB struct {
			Name   string   `json:"name"`
			Fields []string `json:"fields"`
		} `json:"igdb"`
	}
	if msg := call(t, session, "add_game", map[string]any{"title": "Resident Evil 4", "status": "pending", "igdb_id": 132181}, &out); msg != "" {
		t.Fatal(msg)
	}
	if want := []string{"publisher: Square Enix", "publisher: Capcom"}; !slices.Equal(out.Created, want) {
		t.Errorf("created %q, want %q", out.Created, want)
	}
	if want := []string{"release_date", "developers", "publishers"}; out.IGDB.Name != "Resident Evil 4" || !slices.Equal(out.IGDB.Fields, want) {
		t.Errorf("got %+v from IGDB, want %q", out.IGDB, want)
	}
	game := gameCalled(t, db, player, "Resident Evil 4")
	if game.IGDBID == nil || *game.IGDBID != 132181 || game.ReleaseDate == nil || game.ReleaseDate.Format(time.DateOnly) != "2023-03-24" ||
		len(game.Developers) != 1 || game.Developers[0].ID != known || len(game.Publishers) != 2 ||
		game.Publishers[0].Name != "Square Enix" || game.Publishers[1].Name != "Capcom" {
		t.Errorf("saved %+v", game)
	}
	// Linked, so that the next game of theirs is no guess.
	if linked, err := developers.Get(ctx, known); err != nil || !slices.Equal(linked.IGDBCompanyIDs, []uint64{37}) {
		t.Errorf("the developer is %+v (%v), want it linked to IGDB's", linked, err)
	}

	// The same IGDB game twice, under another title.
	if msg := call(t, session, "add_game", map[string]any{"title": "RE4", "status": "played", "igdb_id": 132181}, &out); !strings.Contains(msg, "the slug resident-evil-4") {
		t.Errorf("a second game linked to it was answered %q", msg)
	}
	if msg := call(t, session, "add_game", map[string]any{"title": "RE4", "status": "played", "igdb_id": 5}, &out); !strings.Contains(msg, "no game with the id 5") {
		t.Errorf("an unknown id was answered %q", msg)
	}
}

func TestIGDBOnlyFillsWhatIsEmpty(t *testing.T) {
	next := time.Now().AddDate(1, 0, 0)
	source := &fakeIGDB{games: []igdb.Game{
		{ID: 7, Name: "Celeste", ReleaseDate: date("2018-01-25"), ReleaseDateExact: true,
			Developers: []igdb.Company{{ID: 1, Name: "Maddy Makes Games"}}, Publishers: []igdb.Company{{ID: 2, Name: "Matt Makes Games"}}},
		{ID: 8, Name: "Earthblade", ReleaseDate: &next},
	}}
	db, player, session := lookingUp(t, source, models.TokenPermissions{CanAdd: true, CanEdit: true})
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed, ReleaseDate: date("2018-02-01")}, "")

	// The date stays, the developer is the owner's, and only the publisher
	// is left for IGDB.
	var out edited
	if msg := call(t, session, "edit_game", map[string]any{
		"game": "celeste", "igdb_id": 7, "developers": []string{"Extremely OK Games"}, "create_missing": true,
	}, &out); msg != "" {
		t.Fatal(msg)
	}
	want := []string{"developers:  -> Extremely OK Games", "publishers:  -> Matt Makes Games"}
	if got := out.changes(); !slices.Equal(got, want) {
		t.Errorf("changes = %q, want %q", got, want)
	}

	// What is cleared in the same edit is not filled back in.
	if msg := call(t, session, "edit_game", map[string]any{"game": "celeste", "igdb_id": 7, "clear": []string{"release_date"}}, &out); msg != "" {
		t.Fatal(msg)
	}
	if game := gameCalled(t, db, player, "Celeste"); game.ReleaseDate != nil {
		t.Errorf("the date is %v, want it cleared", game.ReleaseDate)
	}
	if msg := call(t, session, "edit_game", map[string]any{"game": "celeste", "igdb_id": 8}, &out); !strings.Contains(msg, "another IGDB game") {
		t.Errorf("another link was answered %q", msg)
	}

	// Still to come, and not known to the day.
	if msg := call(t, session, "add_game", map[string]any{"title": "Earthblade", "status": "wishlist", "igdb_id": 8}, &added{}); msg != "" {
		t.Fatal(msg)
	}
	if game := gameCalled(t, db, player, "Earthblade"); !game.ReleaseDateTBD || game.ReleaseDate != nil {
		t.Errorf("saved %+v, want its release date TBD", game)
	}
}

func TestIGDBFailingChangesNothing(t *testing.T) {
	db, player, session := lookingUp(t, &fakeIGDB{err: errors.New("status 500: secret")}, models.TokenPermissions{CanAdd: true})
	for tool, args := range map[string]map[string]any{
		"search_igdb": {"title": "Celeste"},
		"add_game":    {"title": "Celeste", "status": "played", "igdb_id": 7},
	} {
		if msg := call(t, session, tool, args, &added{}); !strings.Contains(msg, "IGDB did not answer") || strings.Contains(msg, "secret") {
			t.Errorf("%s answered %q", tool, msg)
		}
	}
	games, err := repository.NewGameRepository(db, player).List(context.Background(), repository.GameFilter{})
	if err != nil || len(games) != 0 {
		t.Errorf("there are %d games (%v), want none", len(games), err)
	}
}
