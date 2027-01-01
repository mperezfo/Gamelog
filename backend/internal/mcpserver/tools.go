package mcpserver

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/namematch"
	"github.com/mperezfo/gamelog/internal/repository"
)

// library is one account's games, as the tools read and change them.
type library struct {
	db     *gorm.DB
	userID uint64
	Options
}

func (l library) games() *repository.GameRepository {
	return repository.NewGameRepository(l.db, l.userID)
}

// statusCalled is the status an assistant names.
func statusCalled(name string) (models.Status, error) {
	status := models.Status(strings.ToLower(strings.TrimSpace(name)))
	if !status.Valid() {
		return "", fmt.Errorf("no status is called %q: it is one of wishlist, pending, playing or played", name)
	}
	return status, nil
}

// unreadable stands in for an error from the database, which is logged
// rather than handed to the assistant.
func unreadable(err error) error {
	slog.Error("the MCP server could not read a library", "error", err)
	return errors.New("the library could not be read, try again later")
}

// tbd is what a game not dated yet shows in place of its release date.
const tbd = "TBD"

// gameRow is a game as list_games gives it, as a row of its table:
// everything but its notes.
type gameRow struct {
	Slug        string        `json:"slug" jsonschema:"What get_game takes to find the game."`
	Title       string        `json:"title"`
	Status      models.Status `json:"status" jsonschema:"wishlist, pending, playing or played."`
	Score       *float64      `json:"score,omitempty" jsonschema:"From 0 to 10, with one decimal."`
	Platform    string        `json:"platform,omitempty"`
	Genres      []string      `json:"genres,omitempty" jsonschema:"The main one first."`
	Developers  []string      `json:"developers,omitempty"`
	Publishers  []string      `json:"publishers,omitempty"`
	ReleaseDate string        `json:"release_date,omitempty" jsonschema:"YYYY-MM-DD, or TBD for a game announced but not dated yet."`
	LoggedDate  string        `json:"logged_date,omitempty" jsonschema:"YYYY-MM-DD: usually the day it was finished."`
}

func rowOf(game *models.Game) gameRow {
	row := gameRow{
		Slug:        game.Slug,
		Title:       game.Title,
		Status:      game.Status,
		Score:       game.Score,
		Genres:      namesOf(game.Genres),
		Developers:  namesOf(game.Developers),
		Publishers:  namesOf(game.Publishers),
		ReleaseDate: day(game.ReleaseDate),
		LoggedDate:  day(game.LoggedDate),
	}
	if game.Platform != nil {
		row.Platform = game.Platform.Name
	}
	if game.ReleaseDateTBD {
		row.ReleaseDate = tbd
	}
	return row
}

// namesOf is the names of a game's genres, developers or publishers.
func namesOf[T repository.Lookup](records []T) []string {
	if len(records) == 0 {
		return nil
	}
	names := make([]string, len(records))
	for i := range records {
		names[i] = repository.RecordOf(&records[i]).Name
	}
	return names
}

func day(at *time.Time) string {
	if at == nil {
		return ""
	}
	return at.Format(time.DateOnly)
}

// --- library_overview ---

type overviewInput struct{}

type overviewOutput struct {
	Games        int            `json:"games" jsonschema:"How many games there are in all."`
	ByStatus     map[string]int `json:"by_status" jsonschema:"How many games there are in each status."`
	AverageScore *float64       `json:"average_score,omitempty" jsonschema:"The average score of the played games that have one, to one decimal."`
	FirstLogged  string         `json:"first_logged,omitempty" jsonschema:"The earliest logged date, YYYY-MM-DD."`
	LastLogged   string         `json:"last_logged,omitempty" jsonschema:"The latest logged date, YYYY-MM-DD."`
	Platforms    []namedCount   `json:"platforms"`
	Genres       []namedCount   `json:"genres"`
	Developers   []namedCount   `json:"developers"`
	Publishers   []namedCount   `json:"publishers"`
}

type namedCount struct {
	Name  string `json:"name"`
	Games int    `json:"games"`
}

func (l library) overview(ctx context.Context, _ *mcp.CallToolRequest, _ overviewInput) (*mcp.CallToolResult, overviewOutput, error) {
	games, err := l.games().List(ctx, repository.GameFilter{})
	if err != nil {
		return nil, overviewOutput{}, unreadable(err)
	}

	out := overviewOutput{Games: len(games), ByStatus: map[string]int{}}
	for _, status := range models.Statuses() {
		out.ByStatus[string(status)] = 0
	}
	platforms, genres, developers, publishers := counter{}, counter{}, counter{}, counter{}
	var scores tally
	var first, last *time.Time
	for i := range games {
		game := &games[i]
		out.ByStatus[string(game.Status)]++
		if game.Status == models.StatusPlayed && game.Score != nil {
			scores.add(*game.Score)
		}
		if at := game.LoggedDate; at != nil {
			if first == nil || at.Before(*first) {
				first = at
			}
			if last == nil || at.After(*last) {
				last = at
			}
		}
		if game.Platform != nil {
			platforms.add(game.Platform.Name)
		}
		for _, g := range game.Genres {
			genres.add(g.Name)
		}
		for _, d := range game.Developers {
			developers.add(d.Name)
		}
		for _, p := range game.Publishers {
			publishers.add(p.Name)
		}
	}
	if scores.games > 0 {
		average := oneDecimal(scores.average())
		out.AverageScore = &average
	}
	out.FirstLogged, out.LastLogged = day(first), day(last)

	// Every name, including those no game uses yet, so the assistant knows
	// them all.
	lookups := []struct {
		counts counter
		names  func(context.Context) ([]string, error)
		into   *[]namedCount
	}{
		{platforms, lookupNames[models.Platform](l), &out.Platforms},
		{genres, lookupNames[models.Genre](l), &out.Genres},
		{developers, lookupNames[models.Developer](l), &out.Developers},
		{publishers, lookupNames[models.Publisher](l), &out.Publishers},
	}
	for _, lookup := range lookups {
		names, err := lookup.names(ctx)
		if err != nil {
			return nil, overviewOutput{}, unreadable(err)
		}
		*lookup.into = lookup.counts.sorted(names)
	}
	return nil, out, nil
}

type counter map[string]int

func (c counter) add(name string) { c[name]++ }

// sorted is every name with its count, the most used first.
func (c counter) sorted(names []string) []namedCount {
	out := make([]namedCount, 0, len(names))
	for _, name := range names {
		out = append(out, namedCount{Name: name, Games: c[name]})
	}
	slices.SortStableFunc(out, func(a, b namedCount) int { return cmp.Compare(b.Games, a.Games) })
	return out
}

func lookupNames[T repository.Lookup](l library) func(context.Context) ([]string, error) {
	return func(ctx context.Context) ([]string, error) {
		records, err := repository.NewLookupRepository[T](l.db, l.userID).List(ctx)
		if err != nil {
			return nil, err
		}
		names := make([]string, len(records))
		for i := range records {
			names[i] = repository.RecordOf(&records[i]).Name
		}
		return names, nil
	}
}

// --- list_games ---

type listGamesInput struct {
	Status     string `json:"status,omitempty" jsonschema:"Only the games in this status: wishlist, pending, playing or played."`
	Platform   string `json:"platform,omitempty" jsonschema:"Only the games on this platform, by name."`
	Genre      string `json:"genre,omitempty" jsonschema:"Only the games of this genre, by name."`
	Developer  string `json:"developer,omitempty" jsonschema:"Only the games by this developer, by name."`
	Publisher  string `json:"publisher,omitempty" jsonschema:"Only the games by this publisher, by name."`
	Title      string `json:"title,omitempty" jsonschema:"Only the games whose title contains this."`
	Notes      string `json:"notes,omitempty" jsonschema:"Only the games whose notes contain this text. Case and accents are ignored, but a synonym does not match. The notes_excerpt column then shows the part of the notes around it."`
	Missing    string `json:"missing,omitempty" jsonschema:"Only the games without this: cover, or igdb for the games not linked to IGDB."`
	Sort       string `json:"sort,omitempty" jsonschema:"title (the default), status, score, release_date, logged_date, created_at or updated_at."`
	Descending bool   `json:"descending,omitempty" jsonschema:"Sort the other way round."`
}

// listColumns are the columns of the table list_games answers with.
var listColumns = []string{
	"title", "slug", "status", "score", "platform", "genres", "developers", "publishers", "release_date", "logged_date",
}

// excerptColumn is added after listColumns when the games are filtered by their
// notes.
const excerptColumn = "notes_excerpt"

// cells is a row of that table. A list is joined with semicolons, and an
// empty cell is a value the game does not have.
func (row gameRow) cells() []string {
	score := ""
	if row.Score != nil {
		score = strconv.FormatFloat(*row.Score, 'f', -1, 64)
	}
	return []string{
		row.Title, row.Slug, string(row.Status), score, row.Platform, strings.Join(row.Genres, "; "),
		strings.Join(row.Developers, "; "), strings.Join(row.Publishers, "; "), row.ReleaseDate, row.LoggedDate,
	}
}

func (l library) listGames(ctx context.Context, _ *mcp.CallToolRequest, in listGamesInput) (*mcp.CallToolResult, any, error) {
	filter := repository.GameFilter{Sort: in.Sort, Descending: in.Descending}
	if in.Status != "" {
		status, err := statusCalled(in.Status)
		if err != nil {
			return nil, nil, err
		}
		filter.Status = &status
	}
	if in.Sort != "" && !slices.Contains(repository.SortFields(), in.Sort) {
		return nil, nil, fmt.Errorf("cannot sort by %q", in.Sort)
	}

	lacks, err := lacking(in.Missing)
	if err != nil {
		return nil, nil, err
	}

	if filter.PlatformID, err = findID[models.Platform](ctx, l, "platform", in.Platform); err != nil {
		return nil, nil, err
	}
	if filter.GenreID, err = findID[models.Genre](ctx, l, "genre", in.Genre); err != nil {
		return nil, nil, err
	}
	if filter.DeveloperID, err = findID[models.Developer](ctx, l, "developer", in.Developer); err != nil {
		return nil, nil, err
	}
	if filter.PublisherID, err = findID[models.Publisher](ctx, l, "publisher", in.Publisher); err != nil {
		return nil, nil, err
	}

	games, err := l.games().List(ctx, filter)
	if err != nil {
		return nil, nil, unreadable(err)
	}

	// A table rather than JSON, which would repeat every column's name on
	// every game: a whole library has to fit in what an assistant takes
	// from one call.
	title := namematch.Fold(strings.TrimSpace(in.Title))
	notes := namematch.Fold(oneLine(in.Notes))
	columns := listColumns
	if notes != "" {
		columns = append(slices.Clone(listColumns), excerptColumn)
	}
	var table strings.Builder
	count := 0
	for i := range games {
		if !strings.Contains(namematch.Fold(games[i].Title), title) || !lacks(&games[i]) {
			continue
		}
		cells := rowOf(&games[i]).cells()
		if notes != "" {
			found := excerpt(games[i].Notes, notes)
			if found == "" {
				continue
			}
			cells = append(cells, found)
		}
		count++
		table.WriteString("\n")
		table.WriteString(strings.Join(clean(cells), "\t"))
	}
	noun := "games"
	if count == 1 {
		noun = "game"
	}
	text := fmt.Sprintf("%d %s.\n%s%s", count, noun, strings.Join(columns, "\t"), table.String())
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: text}}}, nil, nil
}

// lacking tells which games go without what an assistant names, which is
// something it can then fill in. If it names nothing, all of them pass.
func lacking(what string) (func(*models.Game) bool, error) {
	switch strings.ToLower(strings.TrimSpace(what)) {
	case "":
		return func(*models.Game) bool { return true }, nil
	case "cover":
		return func(game *models.Game) bool { return game.CoverImageURL == nil }, nil
	case "igdb":
		return func(game *models.Game) bool { return game.IGDBID == nil }, nil
	default:
		return nil, fmt.Errorf("cannot look for games without %q: missing is cover or igdb", what)
	}
}

// excerptRoom is the maximum number of characters an excerpt shows on each side
// of the text that was searched for.
const excerptRoom = 70

// excerpt returns the part of a game's notes around the first match of
// `wanted`, or an empty string when there is no match. `wanted` must already be
// folded and on one line.
func excerpt(notes *string, wanted string) string {
	if notes == nil {
		return ""
	}
	text := oneLine(*notes)
	// Most notes have no match, and folding a text in one go is much faster
	// than letter by letter.
	if !strings.Contains(namematch.Fold(text), wanted) {
		return ""
	}

	// Folded letter by letter, to know which letter of the original text each
	// byte of the folded text comes from. The positions differ, because "é"
	// takes fewer bytes once folded, and "æ" becomes two letters.
	letters := []rune(text)
	var folded strings.Builder
	var origin []int
	for i, letter := range letters {
		n, _ := folded.WriteString(namematch.Fold(string(letter)))
		origin = append(origin, slices.Repeat([]int{i}, n)...)
	}
	at := strings.Index(folded.String(), wanted)
	if at < 0 {
		return ""
	}
	first, last := origin[at], origin[at+len(wanted)-1]

	// Cut between words where there is a space to cut at.
	from, to := max(first-excerptRoom, 0), min(last+1+excerptRoom, len(letters))
	before, after := "", ""
	if from > 0 {
		before = "…"
		if space := slices.Index(letters[from:first], ' '); space >= 0 {
			from += space + 1
		}
	}
	if to < len(letters) {
		after = "…"
		for i := to; i > last; i-- {
			if letters[i] == ' ' {
				to = i
				break
			}
		}
	}
	return before + string(letters[from:to]) + after
}

// clean keeps a cell from breaking the table: a title or a name with a tab
// or a line break in it would.
func clean(cells []string) []string {
	for i, cell := range cells {
		cells[i] = oneLine(cell)
	}
	return cells
}

// oneLine returns a text on one line: every run of spaces, tabs and line breaks
// becomes a single space, and there are none at the start or the end.
func oneLine(text string) string { return strings.Join(strings.Fields(text), " ") }

// findID is the id of the record called name, or nil for no name. A name
// that matches nothing is the assistant's mistake, said so in words it can
// act on.
func findID[T repository.Lookup](ctx context.Context, l library, kind, name string) (*uint64, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, nil
	}
	record, err := repository.NewLookupRepository[T](l.db, l.userID).FindByName(ctx, name)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, fmt.Errorf("no %s is called %q: library_overview lists them all", kind, name)
	}
	if err != nil {
		return nil, unreadable(err)
	}
	id := repository.RecordOf(record).ID
	return &id, nil
}

// --- get_game ---

type getGameInput struct {
	Game string `json:"game" jsonschema:"The game's slug, as list_games gives it, or its exact title."`
}

type gameDetail struct {
	gameRow
	Notes     string `json:"notes,omitempty" jsonschema:"What its owner wrote about it."`
	IGDBName  string `json:"igdb_name,omitempty" jsonschema:"The name IGDB gives the game, when it is linked to it."`
	HasCover  bool   `json:"has_cover" jsonschema:"Whether the game has a cover. To see it, use view_covers."`
	AddedDate string `json:"added_date" jsonschema:"YYYY-MM-DD: when it was added to the library."`
}

// findGame is the one game with that slug or title. None, or several, is the
// assistant's mistake, said so in words it can act on.
func (l library) findGame(ctx context.Context, ref string) (*models.Game, error) {
	matches, err := l.gamesCalled(ctx, ref)
	if err != nil {
		return nil, err
	}
	switch len(matches) {
	case 0:
		return nil, fmt.Errorf("no game has the slug or title %q: list_games can search titles", strings.TrimSpace(ref))
	case 1:
		return &matches[0], nil
	default:
		return nil, severalCalled(ref, matches)
	}
}

// gamesCalled returns the game with that slug, or else the games with that
// title.
func (l library) gamesCalled(ctx context.Context, ref string) ([]models.Game, error) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return nil, errors.New("say which game: its slug or its title")
	}
	repo := l.games()
	bySlug, err := repo.GetBySlug(ctx, ref)
	if err != nil && !errors.Is(err, repository.ErrNotFound) {
		return nil, unreadable(err)
	}
	// The database ignores case, so the title "Prey" also matches the slug
	// "prey". Another game can have that title too, so a slug that differs only
	// in case counts only when no game has that title.
	if bySlug != nil && bySlug.Slug == ref {
		return []models.Game{*bySlug}, nil
	}
	matches, err := repo.FindByTitle(ctx, ref)
	if err != nil {
		return nil, unreadable(err)
	}
	if len(matches) == 0 && bySlug != nil {
		return []models.Game{*bySlug}, nil
	}
	return matches, nil
}

// severalCalled asks for the slug of one of the games with that title.
func severalCalled(title string, matches []models.Game) error {
	slugs := make([]string, len(matches))
	for i, match := range matches {
		slugs[i] = match.Slug
	}
	return fmt.Errorf("%d games are called %q: ask for one of them by its slug, %s", len(matches), strings.TrimSpace(title), strings.Join(slugs, ", "))
}

func (l library) getGame(ctx context.Context, _ *mcp.CallToolRequest, in getGameInput) (*mcp.CallToolResult, gameDetail, error) {
	game, err := l.findGame(ctx, in.Game)
	if err != nil {
		return nil, gameDetail{}, err
	}

	detail := gameDetail{gameRow: rowOf(game), HasCover: game.CoverImageURL != nil, AddedDate: game.CreatedAt.Format(time.DateOnly)}
	if game.Notes != nil {
		detail.Notes = *game.Notes
	}
	if game.IGDBName != nil {
		detail.IGDBName = *game.IGDBName
	}
	return nil, detail, nil
}
