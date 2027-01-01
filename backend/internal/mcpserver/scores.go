package mcpserver

import (
	"cmp"
	"context"
	"fmt"
	"math/big"
	"slices"
	"strconv"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// --- average_scores ---

type averageScoresInput struct {
	By   string `json:"by" jsonschema:"What to group the games by: genre, platform, developer, publisher or year (the year of the logged date)."`
	Year int    `json:"year,omitempty" jsonschema:"Only the games logged in the given year, for example 2026."`
}

// groupsOf maps each value of `by` to a function that returns the names of the
// groups that a game is in. A game with two genres is in both. The game must
// have a logged date, because "year" reads it.
var groupsOf = map[string]func(*models.Game) []string{
	"genre":     func(game *models.Game) []string { return namesOf(game.Genres) },
	"developer": func(game *models.Game) []string { return namesOf(game.Developers) },
	"publisher": func(game *models.Game) []string { return namesOf(game.Publishers) },
	"platform": func(game *models.Game) []string {
		if game.Platform == nil {
			return nil
		}
		return []string{game.Platform.Name}
	},
	"year": func(game *models.Game) []string { return []string{strconv.Itoa(game.LoggedDate.Year())} },
}

// tally adds up the scores of some games.
type tally struct {
	games int
	total float64
}

func (t *tally) add(score float64) {
	t.games++
	t.total += score
}

func (t *tally) average() float64 { return t.total / float64(t.games) }

// oneDecimal rounds an average to one decimal, exactly as toFixed(1) does in the
// app. It rounds the number that is really stored: 8.25 becomes 8.3, but 8.45,
// which is stored as 8.4499999999999993, becomes 8.4.
func oneDecimal(average float64) float64 {
	rounded, _ := strconv.ParseFloat(new(big.Rat).SetFloat64(average).FloatString(1), 64)
	return rounded
}

// averageScores counts the same games as the Stats page of the app: the played
// ones with a logged date. It answers with a table, as list_games does.
func (l library) averageScores(ctx context.Context, _ *mcp.CallToolRequest, in averageScoresInput) (*mcp.CallToolResult, any, error) {
	by := strings.ToLower(strings.TrimSpace(in.By))
	groups, ok := groupsOf[by]
	if !ok {
		return nil, nil, fmt.Errorf("cannot group by %q: \"by\" must be genre, platform, developer, publisher or year", in.By)
	}
	played := models.StatusPlayed
	games, err := l.games().List(ctx, repository.GameFilter{Status: &played})
	if err != nil {
		return nil, nil, unreadable(err)
	}

	var overall tally
	undated := 0
	byName := map[string]*tally{}
	for i := range games {
		game := &games[i]
		if game.Score == nil {
			continue
		}
		if game.LoggedDate == nil {
			undated++
			continue
		}
		if in.Year != 0 && game.LoggedDate.Year() != in.Year {
			continue
		}
		overall.add(*game.Score)
		for _, name := range groups(game) {
			if byName[name] == nil {
				byName[name] = &tally{}
			}
			byName[name].add(*game.Score)
		}
	}

	period := ""
	if in.Year != 0 {
		period = fmt.Sprintf(" in %d", in.Year)
	}
	var text strings.Builder
	if overall.games == 0 {
		fmt.Fprintf(&text, "No played game with a logged date%s has a score.", period)
	} else {
		fmt.Fprintf(&text, "Average score of all the games logged%s: %.1f (%s).\n", period, oneDecimal(overall.average()), scoredGames(overall.games))
		text.WriteString(by + "\taverage_score\tscored_games")
		names := make([]string, 0, len(byName))
		for name := range byName {
			names = append(names, name)
		}
		slices.SortFunc(names, func(a, b string) int {
			return cmp.Or(
				cmp.Compare(byName[b].average(), byName[a].average()),
				cmp.Compare(byName[b].games, byName[a].games),
				cmp.Compare(a, b),
			)
		})
		for _, name := range names {
			fmt.Fprintf(&text, "\n%s\t%.1f\t%d", clean([]string{name})[0], oneDecimal(byName[name].average()), byName[name].games)
		}
	}
	if undated > 0 {
		fmt.Fprintf(&text, "\nScored games not counted because they have no logged date: %d.", undated)
	}
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: text.String()}}}, nil, nil
}

func scoredGames(count int) string {
	if count == 1 {
		return "1 scored game"
	}
	return fmt.Sprintf("%d scored games", count)
}
