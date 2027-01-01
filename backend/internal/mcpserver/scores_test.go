package mcpserver_test

import (
	"context"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/mcpserver"
	"github.com/mperezfo/gamelog/internal/models"
)

// averageScores calls average_scores, and returns its text and whether it is an
// error.
func averageScores(t *testing.T, session *mcp.ClientSession, args map[string]any) (string, bool) {
	t.Helper()
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "average_scores", Arguments: args})
	if err != nil {
		t.Fatal(err)
	}
	return result.Content[0].(*mcp.TextContent).Text, result.IsError
}

func TestAveragingTheScores(t *testing.T) {
	db, player, session := assistantOf(t, mcpserver.Options{}, models.TokenPermissions{})
	if text, failed := averageScores(t, session, map[string]any{"by": "genre"}); failed || text != "No played game with a logged date has a score." {
		t.Errorf("an empty library answered %q", text)
	}

	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed, Score: score(9), LoggedDate: date("2024-03-01")}, "Switch", "Platformer")
	addGame(t, db, player, models.Game{Title: "Spelunky", Status: models.StatusPlayed, Score: score(7.5), LoggedDate: date("2025-03-01")}, "PC", "Platformer", "Roguelike")
	addGame(t, db, player, models.Game{Title: "Hades", Status: models.StatusPlayed, Score: score(9), LoggedDate: date("2025-06-01")}, "", "Roguelike", "Action")
	// None of these count.
	addGame(t, db, player, models.Game{Title: "Undated", Status: models.StatusPlayed, Score: score(1)}, "PC", "Platformer")
	addGame(t, db, player, models.Game{Title: "Unscored", Status: models.StatusPlayed, LoggedDate: date("2025-06-01")}, "PC", "Puzzle")
	addGame(t, db, player, models.Game{Title: "Unfinished", Status: models.StatusPlaying, Score: score(1), LoggedDate: date("2025-06-01")}, "PC", "Platformer")

	const undated = "Scored games not counted because they have no logged date: 1."
	for _, test := range []struct {
		args map[string]any
		want []string
	}{
		// 8.25 is rounded up, as in the app.
		{map[string]any{"by": "genre"}, []string{
			"Average score of all the games logged: 8.5 (3 scored games).", "genre\taverage_score\tscored_games",
			"Action\t9.0\t1", "Platformer\t8.3\t2", "Roguelike\t8.3\t2", undated,
		}},
		{map[string]any{"by": " Platform "}, []string{
			"Average score of all the games logged: 8.5 (3 scored games).", "platform\taverage_score\tscored_games",
			"Switch\t9.0\t1", "PC\t7.5\t1", undated,
		}},
		{map[string]any{"by": "year"}, []string{
			"Average score of all the games logged: 8.5 (3 scored games).", "year\taverage_score\tscored_games",
			"2024\t9.0\t1", "2025\t8.3\t2", undated,
		}},
		{map[string]any{"by": "genre", "year": 2024}, []string{
			"Average score of all the games logged in 2024: 9.0 (1 scored game).", "genre\taverage_score\tscored_games",
			"Platformer\t9.0\t1", undated,
		}},
		{map[string]any{"by": "genre", "year": 1999}, []string{"No played game with a logged date in 1999 has a score.", undated}},
	} {
		if text, failed := averageScores(t, session, test.args); failed || text != strings.Join(test.want, "\n") {
			t.Errorf("averages with %v = %q, want %q", test.args, text, test.want)
		}
	}
	if text, failed := averageScores(t, session, map[string]any{"by": "status"}); !failed || !strings.Contains(text, "developer, publisher or year") {
		t.Errorf("grouping by status answered %q, want an error naming what there is", text)
	}
}

// An average of 8.45 is stored as slightly less, so the app shows 8.4.
func TestAveragesAreRoundedAsInTheApp(t *testing.T) {
	db, player, session := assistantOf(t, mcpserver.Options{}, models.TokenPermissions{})
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed, Score: score(8.4), LoggedDate: date("2025-03-01")}, "")
	addGame(t, db, player, models.Game{Title: "Hades", Status: models.StatusPlayed, Score: score(8.5), LoggedDate: date("2025-06-01")}, "")

	want := "Average score of all the games logged: 8.4 (2 scored games).\nyear\taverage_score\tscored_games\n2025\t8.4\t2"
	if text, failed := averageScores(t, session, map[string]any{"by": "year"}); failed || text != want {
		t.Errorf("averages = %q, want %q", text, want)
	}
}
