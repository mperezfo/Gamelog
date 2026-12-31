package mcpserver_test

import (
	"context"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/mcpserver"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// TestATokenOnlyHasTheToolsItAllows: each permission brings its own tools
// and no other, neither a script's token nor an assistant without any can
// change a thing, and a permission taken away is gone at once.
func TestATokenOnlyHasTheToolsItAllows(t *testing.T) {
	ctx := context.Background()
	db := testsupport.NewDatabase(t)
	service := auth.NewService(db, auth.Options{Lifetime: time.Hour})
	player, full := account(t, service, "player", false)
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlaying}, "")
	server := httptest.NewServer(mcpserver.Handler(db, service, mcpserver.Options{DeletedDays: deletedDays}))
	t.Cleanup(server.Close)

	// A call to each tool that would change the library if it went through.
	writes := map[string]map[string]any{
		"add_game":     {"title": "Hades", "status": "pending"},
		"edit_game":    {"game": "celeste", "status": "played"},
		"delete_game":  {"game": "celeste"},
		"restore_game": {"title": "Celeste"},
	}
	// expect checks which of those a session has, and that the others are
	// refused also when called without being offered.
	expect := func(name string, session *mcp.ClientSession, want ...string) {
		t.Helper()
		tools, err := session.ListTools(ctx, nil)
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, tool := range tools.Tools {
			if !tool.Annotations.ReadOnlyHint {
				got = append(got, tool.Name)
			}
		}
		slices.Sort(got)
		if !slices.Equal(got, want) {
			t.Errorf("%s is offered %q, want %q", name, got, want)
		}
		for tool, args := range writes {
			if slices.Contains(want, tool) {
				continue
			}
			if result, err := session.CallTool(ctx, &mcp.CallToolParams{Name: tool, Arguments: args}); err == nil && !result.IsError {
				t.Errorf("%s got %s through", name, tool)
			}
		}
		games, err := repository.NewGameRepository(db, player).List(ctx, repository.GameFilter{})
		if err != nil || len(games) != 1 || games[0].Status != models.StatusPlaying {
			t.Fatalf("%s changed the library: %+v (%v)", name, games, err)
		}
	}

	expect("a full token", connect(t, server.URL, full))
	_, script := newToken(t, service, models.APIToken{UserID: player, ReadOnly: true,
		TokenPermissions: models.TokenPermissions{CanAdd: true, CanEdit: true, CanDelete: true}})
	expect("a script with every permission", connect(t, server.URL, script))
	for name, test := range map[string]struct {
		permissions models.TokenPermissions
		want        []string
		cannot      string
	}{
		"an assistant that only reads": {models.TokenPermissions{}, nil, "cannot add or edit or delete games"},
		"one that adds":                {models.TokenPermissions{CanAdd: true}, []string{"add_game"}, "cannot edit or delete games"},
		"one that edits":               {models.TokenPermissions{CanEdit: true}, []string{"edit_game"}, "cannot add or delete games"},
		"one that deletes":             {models.TokenPermissions{CanDelete: true}, []string{"delete_game", "restore_game"}, "cannot add or edit games"},
	} {
		record, token := newToken(t, service, models.APIToken{UserID: player, Assistant: true, TokenPermissions: test.permissions})
		session := connect(t, server.URL, token)
		expect(name, session, test.want...)

		for where, told := range map[string]string{
			"the instructions": session.InitializeResult().Instructions,
			"library_overview": descriptions(t, session)["library_overview"],
		} {
			if !strings.Contains(told, test.cannot) {
				t.Errorf("%s of %s say %q, want %q in it", where, name, told, test.cannot)
			}
		}

		// Taken away while the assistant is connected.
		record.TokenPermissions = models.TokenPermissions{}
		if err := service.APITokens().SetAccess(ctx, record); err != nil {
			t.Fatal(err)
		}
		expect(name+", no longer", session)
	}
}

// descriptions returns the description of each tool a session has, by name.
func descriptions(t *testing.T, session *mcp.ClientSession) map[string]string {
	t.Helper()
	tools, err := session.ListTools(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	out := map[string]string{}
	for _, tool := range tools.Tools {
		out[tool.Name] = tool.Description
	}
	return out
}

// TestEachToolSaysHowToUseIt: some clients do not give the model the
// instructions, so each description has to say how to use its tool.
func TestEachToolSaysHowToUseIt(t *testing.T) {
	_, _, session := assistantOf(t, deadSpace(storage(t)), models.TokenPermissions{CanAdd: true, CanEdit: true, CanDelete: true})
	got := descriptions(t, session)
	for tool, rules := range map[string][]string{
		"library_overview": {`"pending" is owned`},
		"list_games":       {`"pending" is owned`, "is not out yet", "usually the day the game was finished"},
		"get_game":         {`"pending" is owned`},
		"add_game":         {`"pending" is owned`, "list_games first", "search_igdb before adding it", "with search_covers"},
		"edit_game":        {`"pending" is owned`, "only what the owner asks for", "cannot be undone", "ask first", "10 games at most"},
		"delete_game":      {"only when the owner asks", "ask first"},
	} {
		for _, rule := range rules {
			if !strings.Contains(got[tool], rule) {
				t.Errorf("%s does not say %q: %q", tool, rule, got[tool])
			}
		}
	}
	if strings.Contains(got["library_overview"], "cannot") {
		t.Errorf("an assistant that can do everything is told it cannot: %q", got["library_overview"])
	}
	// Some clients truncate descriptions longer than this.
	const longest = 2048
	for tool, description := range got {
		if len(description) > longest {
			t.Errorf("the description of %s has %d characters, more than %d", tool, len(description), longest)
		}
	}
}
