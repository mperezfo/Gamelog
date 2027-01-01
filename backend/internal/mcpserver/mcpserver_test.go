package mcpserver_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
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

// account creates an account with an API token, and returns its id and the
// token.
func account(t *testing.T, service *auth.Service, username string, readOnly bool) (uint64, string) {
	t.Helper()
	ctx := context.Background()

	user := &models.User{Username: username, PasswordHash: "unused"}
	if err := service.Users().Create(ctx, user); err != nil {
		t.Fatalf("creating %q: %v", username, err)
	}
	_, token := newToken(t, service, models.APIToken{UserID: user.ID, ReadOnly: readOnly})
	return user.ID, token
}

// newToken stores a token as record describes it, and returns it with the
// token itself.
func newToken(t *testing.T, service *auth.Service, record models.APIToken) (*models.APIToken, string) {
	t.Helper()
	token, hash, err := auth.NewAPIToken()
	if err != nil {
		t.Fatal(err)
	}
	record.Name, record.TokenHash = "Assistant", hash
	if err := service.APITokens().Create(context.Background(), &record); err != nil {
		t.Fatalf("creating a token: %v", err)
	}
	return &record, token
}

// addGame adds a game to an account's library, on a platform and with
// genres, which are created as needed.
func addGame(t *testing.T, db *gorm.DB, userID uint64, game models.Game, platform string, genres ...string) {
	t.Helper()
	ctx := context.Background()

	if platform != "" {
		platforms := repository.NewLookupRepository[models.Platform](db, userID)
		found, err := platforms.FindByName(ctx, platform)
		if err != nil {
			found = &models.Platform{Record: models.Record{Name: platform}}
			if err := platforms.Create(ctx, found); err != nil {
				t.Fatalf("creating the platform %q: %v", platform, err)
			}
		}
		game.PlatformID = &found.ID
	}
	var rel repository.GameRelations
	for _, genre := range genres {
		id, err := repository.NewLookupRepository[models.Genre](db, userID).FindOrCreate(ctx, genre)
		if err != nil {
			t.Fatalf("creating the genre %q: %v", genre, err)
		}
		rel.GenreIDs = append(rel.GenreIDs, id)
	}
	if err := repository.NewGameRepository(db, userID).Create(ctx, &game, rel); err != nil {
		t.Fatalf("creating %q: %v", game.Title, err)
	}
}

// bearer sends every request with a token.
type bearer struct{ token string }

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+b.token)
	return http.DefaultTransport.RoundTrip(r)
}

// connect opens an MCP session with the server, as an assistant would.
func connect(t *testing.T, url, token string) *mcp.ClientSession {
	t.Helper()
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:   url,
		HTTPClient: &http.Client{Transport: bearer{token}},
		MaxRetries: -1,
	}, nil)
	if err != nil {
		t.Fatalf("connecting: %v", err)
	}
	t.Cleanup(func() { _ = session.Close() })
	return session
}

// call calls a tool and decodes its structured result into out, or returns
// the error text the tool answered with.
func call(t *testing.T, session *mcp.ClientSession, tool string, args map[string]any, out any) string {
	t.Helper()
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: tool, Arguments: args})
	if err != nil {
		t.Fatalf("calling %s: %v", tool, err)
	}
	if result.IsError {
		return result.Content[0].(*mcp.TextContent).Text
	}
	raw, err := json.Marshal(result.StructuredContent)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, out); err != nil {
		t.Fatalf("decoding what %s returned: %v", tool, err)
	}
	return ""
}

// listGames calls list_games and reads its table back, a map per game from
// column to cell, or returns the error text it answered with.
func listGames(t *testing.T, session *mcp.ClientSession, args map[string]any) ([]map[string]string, string) {
	t.Helper()
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "list_games", Arguments: args})
	if err != nil {
		t.Fatalf("calling list_games: %v", err)
	}
	text := result.Content[0].(*mcp.TextContent).Text
	if result.IsError {
		return nil, text
	}
	lines := strings.Split(text, "\n")
	header := strings.Split(lines[1], "\t")
	var games []map[string]string
	for _, line := range lines[2:] {
		game := map[string]string{}
		for i, cell := range strings.Split(line, "\t") {
			game[header[i]] = cell
		}
		games = append(games, game)
	}
	if want := fmt.Sprintf("%d game", len(games)); !strings.HasPrefix(lines[0], want) {
		t.Errorf("list_games starts with %q, want %q", lines[0], want)
	}
	return games, ""
}

func date(s string) *time.Time {
	at, _ := time.Parse(time.DateOnly, s)
	return &at
}

func score(s float64) *float64 { return &s }

func TestTheMCPServerReadsTheTokensLibrary(t *testing.T) {
	db := testsupport.NewDatabase(t)
	service := auth.NewService(db, auth.Options{Lifetime: time.Hour})
	player, token := account(t, service, "player", true)
	other, _ := account(t, service, "other", false)

	notes := "Took the long way round."
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed, Score: score(9), Notes: &notes,
		LoggedDate: date("2024-03-01")}, "Switch", "Platformer")
	addGame(t, db, player, models.Game{Title: "Hades", Status: models.StatusPlaying, LoggedDate: date("2025-01-10")},
		"Switch", "Roguelike")
	addGame(t, db, player, models.Game{Title: "Hollow Knight: Silksong", Status: models.StatusWishlist, ReleaseDateTBD: true},
		"PC", "Platformer")
	addGame(t, db, other, models.Game{Title: "Hades II", Status: models.StatusPlaying}, "Switch")

	server := httptest.NewServer(mcpserver.Handler(db, service, mcpserver.Options{DeletedDays: deletedDays}))
	t.Cleanup(server.Close)
	session := connect(t, server.URL, token)

	tools, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range tools.Tools {
		names = append(names, tool.Name)
		if tool.Annotations == nil || !tool.Annotations.ReadOnlyHint {
			t.Errorf("%s is not marked read-only", tool.Name)
		}
	}
	slices.Sort(names)
	if want := []string{"average_scores", "get_game", "library_overview", "list_games", "view_covers"}; !slices.Equal(names, want) {
		t.Errorf("tools = %v, want %v", names, want)
	}

	var overview struct {
		Games        int            `json:"games"`
		ByStatus     map[string]int `json:"by_status"`
		AverageScore float64        `json:"average_score"`
		FirstLogged  string         `json:"first_logged"`
		Platforms    []struct {
			Name  string `json:"name"`
			Games int    `json:"games"`
		} `json:"platforms"`
	}
	if msg := call(t, session, "library_overview", nil, &overview); msg != "" {
		t.Fatal(msg)
	}
	if overview.Games != 3 || overview.ByStatus["playing"] != 1 || overview.ByStatus["pending"] != 0 ||
		overview.AverageScore != 9 || overview.FirstLogged != "2024-03-01" {
		t.Errorf("overview = %+v, want the player's 3 games only", overview)
	}
	if len(overview.Platforms) != 2 || overview.Platforms[0].Name != "Switch" || overview.Platforms[0].Games != 2 {
		t.Errorf("platforms = %+v, want Switch (2) first, then PC", overview.Platforms)
	}

	// Names are matched ignoring case, and filters add up.
	games, msg := listGames(t, session, map[string]any{"platform": "switch", "status": "PLAYING"})
	if msg != "" || len(games) != 1 || games[0]["title"] != "Hades" {
		t.Errorf("playing on Switch = %v (%s), want Hades only, never the other account's Hades II", games, msg)
	}
	games, msg = listGames(t, session, map[string]any{"genre": "platformer", "sort": "title", "descending": true})
	if msg != "" || len(games) != 2 || games[0]["release_date"] != "TBD" || games[1]["title"] != "Celeste" ||
		games[1]["score"] != "9" || games[1]["genres"] != "Platformer" {
		t.Errorf("platformers = %v (%s), want Silksong (TBD), then Celeste", games, msg)
	}
	if games, msg = listGames(t, session, map[string]any{"title": "silk"}); msg != "" || len(games) != 1 {
		t.Errorf("searching the titles for silk = %v (%s), want Silksong", games, msg)
	}
	if _, msg = listGames(t, session, map[string]any{"platform": "Dreamcast"}); !strings.Contains(msg, "library_overview") {
		t.Errorf("an unknown platform answered %q, want an error pointing to library_overview", msg)
	}

	var game struct {
		Title string `json:"title"`
		Notes string `json:"notes"`
	}
	for _, ref := range []string{"celeste", "CELESTE"} {
		if msg := call(t, session, "get_game", map[string]any{"game": ref}, &game); msg != "" || game.Notes != notes {
			t.Errorf("get_game %q = %+v (%s), want Celeste with its notes", ref, game, msg)
		}
	}
	if msg := call(t, session, "get_game", map[string]any{"game": "hades-ii"}, &game); msg == "" {
		t.Errorf("get_game found the other account's game: %+v", game)
	}
}

func TestSearchingTheNotes(t *testing.T) {
	db, player, session := assistantOf(t, mcpserver.Options{}, models.TokenPermissions{})
	long := strings.Repeat("Many hours of combat. ", 10) + "The music\nof the Pokémon center\tis æthereal, " + strings.Repeat("and the end is slow ", 10)
	short := "The MUSIC is great."
	japanese := strings.Repeat("音", 200) + "楽" + strings.Repeat("声", 200)
	addGame(t, db, player, models.Game{Title: "Pokémon", Status: models.StatusPlayed, Notes: &long}, "")
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed, Notes: &short}, "")
	addGame(t, db, player, models.Game{Title: "Okami", Status: models.StatusPlayed, Notes: &japanese}, "")
	addGame(t, db, player, models.Game{Title: "Music Racer", Status: models.StatusPending}, "")

	for _, test := range []struct {
		args map[string]any
		want map[string]string
	}{
		{map[string]any{"notes": "music"}, map[string]string{
			"Celeste": short,
			"Pokémon": "…hours of combat. Many hours of combat. Many hours of combat. The music of the Pokémon center is æthereal, and the end is slow and the end is…",
		}},
		// Ignoring case and accents, and across a line break.
		{map[string]any{"notes": " Músic  of the POKEMON "}, map[string]string{
			"Pokémon": "…hours of combat. Many hours of combat. Many hours of combat. The music of the Pokémon center is æthereal, and the end is slow and the end is slow and the…",
		}},
		{map[string]any{"notes": "aethereal, and", "title": "poke"}, map[string]string{
			"Pokémon": "…of combat. Many hours of combat. The music of the Pokémon center is æthereal, and the end is slow and the end is slow and the end is slow and the end…",
		}},
		{map[string]any{"notes": "music", "status": "pending"}, nil},
		{map[string]any{"notes": "nothing like it"}, nil},
		// With no spaces to cut at.
		{map[string]any{"notes": "楽"}, map[string]string{"Okami": "…" + strings.Repeat("音", 70) + "楽" + strings.Repeat("声", 70) + "…"}},
	} {
		games, msg := listGames(t, session, test.args)
		got := map[string]string{}
		for _, game := range games {
			got[game["title"]] = game["notes_excerpt"]
		}
		if msg != "" || !maps.Equal(got, test.want) {
			t.Errorf("listing with %v = %q (%s), want %q", test.args, got, msg, test.want)
		}
	}

	games, _ := listGames(t, session, map[string]any{"title": "celeste", "notes": " "})
	if _, there := games[0]["notes_excerpt"]; len(games) != 1 || there {
		t.Errorf("listing with blank notes = %v, want Celeste without an excerpt", games)
	}
}

func TestListingTheGamesThatLackSomething(t *testing.T) {
	db, player, session := assistantOf(t, mcpserver.Options{}, models.TokenPermissions{})
	cover, linked := "/api/images/celeste.webp", uint64(26226)
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed, CoverImageURL: &cover, IGDBID: &linked}, "")
	addGame(t, db, player, models.Game{Title: "Hades", Status: models.StatusPlayed, CoverImageURL: &cover}, "")
	addGame(t, db, player, models.Game{Title: "Norco", Status: models.StatusPending}, "")

	for _, test := range []struct {
		args map[string]any
		want []string
	}{
		{map[string]any{"missing": "cover"}, []string{"Norco"}},
		{map[string]any{"missing": "IGDB"}, []string{"Hades", "Norco"}},
		{map[string]any{"missing": "igdb", "status": "played"}, []string{"Hades"}},
		{map[string]any{"missing": "cover", "title": "hades"}, nil},
	} {
		games, msg := listGames(t, session, test.args)
		var titles []string
		for _, game := range games {
			titles = append(titles, game["title"])
		}
		if msg != "" || !slices.Equal(titles, test.want) {
			t.Errorf("listing with %v = %q (%s), want %q", test.args, titles, msg, test.want)
		}
	}
	if _, msg := listGames(t, session, map[string]any{"missing": "score"}); !strings.Contains(msg, "cover or igdb") {
		t.Errorf("games without a score answered %q, want an error naming what can be looked for", msg)
	}
}

func TestTheMCPServerNeedsAToken(t *testing.T) {
	db := testsupport.NewDatabase(t)
	service := auth.NewService(db, auth.Options{Lifetime: time.Hour})
	_, token := account(t, service, "player", false)
	server := httptest.NewServer(mcpserver.Handler(db, service, mcpserver.Options{DeletedDays: deletedDays}))
	t.Cleanup(server.Close)

	initialize := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}`
	for name, header := range map[string]string{
		"no token":      "",
		"a wrong token": "Bearer " + auth.APITokenPrefix + "wrong",
		"a session":     "Bearer " + strings.TrimPrefix(token, auth.APITokenPrefix),
		"a full token":  "Bearer " + token,
	} {
		req, _ := http.NewRequest(http.MethodPost, server.URL, strings.NewReader(initialize))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "application/json, text/event-stream")
		if header != "" {
			req.Header.Set("Authorization", header)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		want := http.StatusUnauthorized
		if name == "a full token" {
			want = http.StatusOK
		}
		if res.StatusCode != want {
			t.Errorf("with %s: status %d, want %d", name, res.StatusCode, want)
		}
	}
}

// TestTheMCPServerLogsATokenItCouldNotCheck: why a token could not be
// checked is in the log, and not in the answer.
func TestTheMCPServerLogsATokenItCouldNotCheck(t *testing.T) {
	db := testsupport.NewDatabase(t)
	service := auth.NewService(db, auth.Options{Lifetime: time.Hour})
	_, token := account(t, service, "player", true)
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("obtaining the connection pool: %v", err)
	}
	if err := sqlDB.Close(); err != nil {
		t.Fatalf("closing the connection pool: %v", err)
	}

	var log bytes.Buffer
	before := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&log, nil)))
	t.Cleanup(func() { slog.SetDefault(before) })

	req := httptest.NewRequest(http.MethodPost, mcpserver.Path, nil)
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	mcpserver.Handler(db, service, mcpserver.Options{DeletedDays: deletedDays}).ServeHTTP(rec, req)

	const cause = "database is closed"
	if rec.Code != http.StatusInternalServerError || strings.Contains(rec.Body.String(), cause) {
		t.Errorf("answered %d %q, want a 500 that does not say why", rec.Code, rec.Body)
	}
	if !strings.Contains(log.String(), cause) {
		t.Errorf("the log does not say %q: %s", cause, &log)
	}
}
