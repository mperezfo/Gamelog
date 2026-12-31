package handlers_test

import (
	"fmt"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// exportLibrary reads the whole library back through the API.
func exportLibrary(t *testing.T, handler http.Handler) service.Document {
	t.Helper()

	rec := request(t, handler, http.MethodGet, "/api/export", nil)
	expectStatus(t, rec, http.StatusOK, "exporting the library")

	var document service.Document
	decode(t, rec, &document)
	return document
}

// importLibrary posts a document and returns the report.
func importLibrary(t *testing.T, handler http.Handler, target string, body any) service.ImportReport {
	t.Helper()

	rec := request(t, handler, http.MethodPost, target, body)
	expectStatus(t, rec, http.StatusOK, "importing "+target)

	var report service.ImportReport
	decode(t, rec, &report)
	return report
}

// listGames reads the games back through the API.
func listGames(t *testing.T, handler http.Handler) []models.Game {
	t.Helper()

	rec := request(t, handler, http.MethodGet, "/api/games", nil)
	expectStatus(t, rec, http.StatusOK, "listing games")

	var games []models.Game
	decode(t, rec, &games)
	return games
}

// A library that is exported and imported back has to come out the same, or
// the format is not a backup.
func TestExportAndImportRoundTrip(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	platformID := createLookup(t, handler, "/api/platforms", "Nintendo Switch")
	genreID := createLookup(t, handler, "/api/genres", "Metroidvania")
	otherGenreID := createLookup(t, handler, "/api/genres", "2D platformer")
	lastGenreID := createLookup(t, handler, "/api/genres", "Action")
	developerID := createLookup(t, handler, "/api/developers", "Team Cherry")
	otherDeveloperID := createLookup(t, handler, "/api/developers", "Aspyr")
	publisherID := createLookup(t, handler, "/api/publishers", "Team Cherry")
	otherPublisherID := createLookup(t, handler, "/api/publishers", "Fangamer")

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":           "Hollow Knight",
		"status":          models.StatusPlayed,
		"position":        1,
		"score":           9.2,
		"notes":           "One of the good ones.",
		"cover_image_url": "https://example.com/hk.png",
		"release_date":    "2017-02-24T00:00:00Z",
		"logged_date":     "2026-01-15T00:00:00Z",
		"platform_id":     platformID,
		"genre_ids":       []uint64{genreID, otherGenreID, lastGenreID},
		"developer_ids":   []uint64{developerID, otherDeveloperID},
		"publisher_ids":   []uint64{publisherID, otherPublisherID},
		"igdb_id":         14593,
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")

	// A game write that links the platform to IGDB, for the export to carry.
	linked := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title": "Celeste", "status": models.StatusPlayed, "position": 2, "platform_id": platformID,
		"platform_link": map[string]any{"id": platformID, "igdb_platform_id": 130},
	})
	expectStatus(t, linked, http.StatusCreated, "creating a game linking its platform")

	exported := exportLibrary(t, handler)

	if exported.Version != service.FormatVersion {
		t.Errorf("version = %d, want %d", exported.Version, service.FormatVersion)
	}
	if len(exported.Games) != 2 {
		t.Fatalf("exported %d games, want 2", len(exported.Games))
	}
	if len(exported.Platforms) != 1 || fmt.Sprint(exported.Platforms[0].IGDBPlatformIDs) != "[130]" {
		t.Errorf("platforms = %+v, want Nintendo Switch linked to IGDB platform 130", exported.Platforms)
	}

	game := exported.Games[1]
	if game.Platform == nil || *game.Platform != "Nintendo Switch" {
		t.Errorf("platform = %v, want it written by name", game.Platform)
	}
	if want := []string{"Metroidvania", "2D platformer", "Action"}; !slices.Equal(game.Genres, want) {
		t.Errorf("genres = %v, want them written by name, in the game's order: %v", game.Genres, want)
	}
	if want := []string{"Team Cherry", "Aspyr"}; !slices.Equal(game.Developers, want) {
		t.Errorf("developers = %v, want %v", game.Developers, want)
	}
	if want := []string{"Team Cherry", "Fangamer"}; !slices.Equal(game.Publishers, want) {
		t.Errorf("publishers = %v, want %v", game.Publishers, want)
	}
	if game.IGDBID == nil || *game.IGDBID != 14593 {
		t.Errorf("igdb_id = %v, want 14593", game.IGDBID)
	}
	if want := time.Date(2017, time.February, 24, 0, 0, 0, 0, time.UTC); game.ReleaseDate == nil ||
		!game.ReleaseDate.Time.Equal(want) {
		t.Errorf("release_date = %+v, want %v", game.ReleaseDate, want)
	}

	// A browser following the link saves a file rather than painting JSON.
	rec := request(t, handler, http.MethodGet, "/api/export", nil)
	if disposition := rec.Header().Get("Content-Disposition"); disposition == "" {
		t.Error("the export carries no Content-Disposition header")
	}

	// Loading the export over the library it came from has to leave it as it
	// was, whichever mode it runs in.
	for _, mode := range []string{"replace", "merge"} {
		report := importLibrary(t, handler, "/api/import?mode="+mode, exported)
		if len(report.Skipped) != 0 {
			t.Errorf("%s: skipped %+v, want nothing skipped", mode, report.Skipped)
		}

		reexported := exportLibrary(t, handler)

		exported.ExportedAt = time.Time{}
		reexported.ExportedAt = time.Time{}
		if !reflect.DeepEqual(exported, reexported) {
			t.Errorf("%s: the library changed across a round trip\nbefore: %+v\nafter:  %+v",
				mode, exported, reexported)
		}
	}
}

// A platform's colour is the one field the four simple entities do not share
// (models.Platform), so it has to be carried and restored by hand rather than
// by the same code path as name and icon.
func TestExportAndImportKeepAPlatformsColor(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/platforms", map[string]any{
		"name":  "Nintendo Switch 2",
		"color": "#e60012",
	})
	expectStatus(t, created, http.StatusCreated, "creating a platform with a color")

	exported := exportLibrary(t, handler)
	if len(exported.Platforms) != 1 || exported.Platforms[0].Color == nil ||
		*exported.Platforms[0].Color != "#e60012" {
		t.Fatalf("platforms = %+v, want the color exported", exported.Platforms)
	}

	// A genre has no color column at all; the export must not invent one.
	createLookup(t, handler, "/api/genres", "Metroidvania")
	exported = exportLibrary(t, handler)
	if len(exported.Genres) != 1 || exported.Genres[0].Color != nil {
		t.Fatalf("genres = %+v, want no color on an entity that has none", exported.Genres)
	}

	// Restoring the export onto an empty library must bring the color back,
	// including through the alias a spreadsheet would use.
	fresh := newRouter(t, testsupport.NewDatabase(t), false)
	importLibrary(t, fresh, "/api/import", exported)

	var platforms []struct {
		Name  string  `json:"name"`
		Color *string `json:"color"`
	}
	rec := request(t, fresh, http.MethodGet, "/api/platforms", nil)
	expectStatus(t, rec, http.StatusOK, "listing platforms after an import")
	decode(t, rec, &platforms)
	if len(platforms) != 1 || platforms[0].Color == nil || *platforms[0].Color != "#e60012" {
		t.Fatalf("platforms = %+v, want the color restored", platforms)
	}

	importLibrary(t, fresh, "/api/import", map[string]any{
		"platforms": []map[string]any{{"name": "Nintendo Switch 2", "colour": "#1a1a1a"}},
	})
	rec = request(t, fresh, http.MethodGet, "/api/platforms", nil)
	expectStatus(t, rec, http.StatusOK, "listing platforms after updating the color by its alias")
	decode(t, rec, &platforms)
	if len(platforms) != 1 || platforms[0].Color == nil || *platforms[0].Color != "#1a1a1a" {
		t.Fatalf("platforms = %+v, want the color updated through the \"colour\" alias", platforms)
	}
}

// The shortcut the whole format is designed around: a file holding nothing but
// games, in whatever shape it left the other tool in, is a complete import.
func TestImportCreatesWhatTheGamesName(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	report := importLibrary(t, handler, "/api/import", []map[string]any{
		{
			"Nombre":               "Hollow Knight",
			"Estado":               "Terminado",
			"Puntuación":           "9,2",
			"Plataforma":           "Nintendo Switch",
			"Tags":                 "Metroidvania, Action",
			"Desarrollador":        "Team Cherry",
			"Fecha de lanzamiento": "24/02/2017",
		},
		{
			"title":    "Celeste",
			"status":   "backlog",
			"platform": "Nintendo Switch",
			"genres":   []string{"Platformer"},
		},
	})

	if report.Created.Games != 2 {
		t.Errorf("created %d games, want 2", report.Created.Games)
	}
	// The platform is named by both games and has to be created once.
	if report.Created.Platforms != 1 {
		t.Errorf("created %d platforms, want 1", report.Created.Platforms)
	}
	if report.Created.Genres != 3 {
		t.Errorf("created %d genres, want 3", report.Created.Genres)
	}
	if report.Created.Developers != 1 {
		t.Errorf("created %d developers, want 1", report.Created.Developers)
	}

	games := listGames(t, handler)
	if len(games) != 2 {
		t.Fatalf("the library holds %d games, want 2", len(games))
	}

	byTitle := map[string]models.Game{}
	for _, game := range games {
		byTitle[game.Title] = game
	}

	hollowKnight := byTitle["Hollow Knight"]
	if hollowKnight.Status != models.StatusPlayed {
		t.Errorf("status = %q, want %q read from Terminado", hollowKnight.Status, models.StatusPlayed)
	}
	if hollowKnight.Score == nil || *hollowKnight.Score != 9.2 {
		t.Errorf("score = %v, want 9.2 read from a string with a comma", hollowKnight.Score)
	}
	if hollowKnight.Platform == nil || hollowKnight.Platform.Name != "Nintendo Switch" {
		t.Errorf("platform = %+v, want the one the entry named", hollowKnight.Platform)
	}
	if len(hollowKnight.Genres) != 2 {
		t.Errorf("genres = %+v, want the two the comma-separated list held", hollowKnight.Genres)
	}
	if hollowKnight.ReleaseDate == nil ||
		!hollowKnight.ReleaseDate.Equal(time.Date(2017, time.February, 24, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("release_date = %v, want the date read day first", hollowKnight.ReleaseDate)
	}
	if byTitle["Celeste"].Status != models.StatusPending {
		t.Errorf("status = %q, want %q read from backlog", byTitle["Celeste"].Status, models.StatusPending)
	}

	// Importing the same file again matches what is there instead of
	// duplicating it, which is what makes the format safe to re-run.
	again := importLibrary(t, handler, "/api/import", []map[string]any{
		{"title": "hollow knight", "score": 9.5},
	})
	if again.Created.Games != 0 || again.Updated.Games != 1 {
		t.Errorf("created %d and updated %d games, want 0 and 1 matched by title ignoring case",
			again.Created.Games, again.Updated.Games)
	}
	if games := listGames(t, handler); len(games) != 2 {
		t.Errorf("the library holds %d games, want the same 2", len(games))
	}
}

// A merge writes the fields the document carries and leaves the rest of the
// game alone: that is what turns a spreadsheet of new scores into an update.
func TestImportMergeOnlyWritesWhatTheDocumentCarries(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	genreID := createLookup(t, handler, "/api/genres", "Metroidvania")
	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":     "Hollow Knight",
		"status":    models.StatusPlaying,
		"position":  1,
		"score":     9.2,
		"genre_ids": []uint64{genreID},
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")

	importLibrary(t, handler, "/api/import", map[string]any{
		"games": []map[string]any{{
			"title":  "Hollow Knight",
			"status": "played",
			"notes":  "Finished it at last.",
		}},
	})

	games := listGames(t, handler)
	if len(games) != 1 {
		t.Fatalf("the library holds %d games, want 1", len(games))
	}

	game := games[0]
	if game.Status != models.StatusPlayed {
		t.Errorf("status = %q, want it written over", game.Status)
	}
	if game.Notes == nil {
		t.Error("the notes the document carried were not written")
	}
	if game.Score == nil || *game.Score != 9.2 {
		t.Errorf("score = %v, want the stored one kept", game.Score)
	}
	if len(game.Genres) != 1 {
		t.Errorf("genres = %+v, want the stored one kept", game.Genres)
	}
	if game.Position != 1 {
		t.Errorf("position = %v, want the stored one kept", game.Position)
	}

	// A field sent empty, on the other hand, is a field being cleared.
	importLibrary(t, handler, "/api/import", map[string]any{
		"games": []map[string]any{{"title": "Hollow Knight", "notes": "", "genres": []string{}}},
	})

	game = listGames(t, handler)[0]
	if game.Notes != nil {
		t.Errorf("notes = %q, want them cleared by the empty string", *game.Notes)
	}
	if len(game.Genres) != 0 {
		t.Errorf("genres = %+v, want them cleared by the empty list", game.Genres)
	}
}

// A tagline, which games no longer have a field for, is still read from a
// document: it becomes the first line of the notes, the way migration 00026
// folded in the ones already stored, and only once.
func TestImportFoldsTheTaglineIntoTheNotes(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":    "Hades",
		"status":   models.StatusPlayed,
		"position": 1,
		"notes":    "Ran it a hundred times.",
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")

	document := map[string]any{
		"games": []map[string]any{
			{"title": "Hollow Knight", "tagline": " Lonely bug, big map ", "notes": "One of the good ones."},
			{"title": "Celeste", "Four words": "Climb the mountain"},
			{"title": "Hades", "tagline": "Die, learn, repeat"},
			{"title": "Outer Wilds", "tagline": "Twenty-two minutes,\nthen the sun goes", "notes": "Go see the quantum moon."},
		},
	}
	want := map[string]string{
		"Hollow Knight": "Lonely bug, big map\n\nOne of the good ones.",
		"Celeste":       "Climb the mountain",
		"Hades":         "Die, learn, repeat\n\nRan it a hundred times.",
		"Outer Wilds":   "Twenty-two minutes,\nthen the sun goes\n\nGo see the quantum moon.",
	}

	for _, run := range []string{"first import", "same document again"} {
		importLibrary(t, handler, "/api/import", document)

		games := listGames(t, handler)
		if len(games) != len(want) {
			t.Fatalf("%s: the library holds %d games, want %d", run, len(games), len(want))
		}
		for _, game := range games {
			if game.Notes == nil || *game.Notes != want[game.Title] {
				t.Errorf("%s: notes of %s = %v, want %q", run, game.Title, game.Notes, want[game.Title])
			}
		}
	}
}

// A permissive import still has to be honest about what it did, and has to be
// rehearsable before it is run.
func TestImportReportsWhatItCannotReadAndCanBeRehearsed(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	document := map[string]any{
		"games": []map[string]any{
			{"title": "Celeste", "status": "no idea"},
			{"status": "played"},
			{"title": "Tunic"},
		},
		"genres": []any{"RPG", map[string]any{"name": "   "}},
	}

	rehearsal := importLibrary(t, handler, "/api/import?dry_run=true", document)

	if !rehearsal.DryRun {
		t.Error("the report does not say it was a rehearsal")
	}
	if rehearsal.Created.Games != 2 {
		t.Errorf("the rehearsal created %d games, want the 2 it would have", rehearsal.Created.Games)
	}
	if len(rehearsal.Skipped) != 2 {
		t.Errorf("skipped = %+v, want the game with no title and the genre with no name", rehearsal.Skipped)
	}
	if len(rehearsal.Warnings) != 1 {
		t.Errorf("warnings = %+v, want the one about a status that means nothing", rehearsal.Warnings)
	}
	if games := listGames(t, handler); len(games) != 0 {
		t.Errorf("a rehearsal wrote %d games, want none", len(games))
	}

	report := importLibrary(t, handler, "/api/import", document)
	if report.Created.Games != 2 {
		t.Errorf("created %d games, want 2", report.Created.Games)
	}

	games := listGames(t, handler)
	if len(games) != 2 {
		t.Fatalf("the library holds %d games, want the 2 readable entries", len(games))
	}
	// An entry the importer could not read does not stop the ones it could.
	for _, game := range games {
		if game.Status != models.StatusPending {
			t.Errorf("%s: status = %q, want the default %q", game.Title, game.Status, models.StatusPending)
		}
	}
}

// TestImportLeavesOutWhatDoesNotFit: a value past what its column takes is
// left out with a note, rather than refused by the database and the whole
// import with it, and a document past the 1 MiB other bodies get is read.
func TestImportLeavesOutWhatDoesNotFit(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	long := strings.Repeat("x", 300)
	report := importLibrary(t, handler, "/api/import", map[string]any{
		"platforms": []map[string]any{{"name": "Switch", "color": "red"}},
		"genres":    []any{long[:101], map[string]any{"name": "RPG", "icon": long}},
		"games": []map[string]any{
			{"title": long},
			{"title": "Celeste", "genres": []string{"Platformer", long[:101]}},
		},
	})

	if len(report.Skipped) != 2 {
		t.Errorf("skipped = %+v, want the genre and the game whose name and title are too long", report.Skipped)
	}
	if len(report.Warnings) != 3 {
		t.Errorf("warnings = %+v, want the colour, the icon and the genre name", report.Warnings)
	}

	games := listGames(t, handler)
	if len(games) != 1 {
		t.Fatalf("the library holds %d games, want Celeste alone", len(games))
	}
	if len(games[0].Genres) != 1 || games[0].Genres[0].Name != "Platformer" {
		t.Errorf("genres = %+v, want Platformer alone", games[0].Genres)
	}

	// A large library's export, notes and all, is well past 1 MiB.
	notes := strings.Repeat("A long note. ", 5000)
	entries := make([]map[string]any, 0, 40)
	for i := range 40 {
		entries = append(entries, map[string]any{"title": fmt.Sprintf("Game %d", i), "notes": notes})
	}
	report = importLibrary(t, handler, "/api/import", map[string]any{"games": entries})
	if report.Created.Games != 40 {
		t.Errorf("created %d games from a 2.5 MiB document, want 40", report.Created.Games)
	}
}

// The replace mode is the other half of a backup: what comes out is exactly
// what went in, with whatever was there gone.
// TestImportReplaceEmptiesTheGamesOnly covers what replace means now that
// there is more than one library.
//
// It empties the caller's games and nothing else. The genres, developers,
// publishers and platforms survive too, same as a merge: at worst it leaves
// an unused entry in a dropdown, which is its own deliberate delete.
func TestImportReplaceEmptiesTheGamesOnly(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	createLookup(t, handler, "/api/genres", "Shooter")
	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":    "Doom",
		"status":   models.StatusPlayed,
		"position": 1,
	})
	expectStatus(t, created, http.StatusCreated, "creating a game")

	report := importLibrary(t, handler, "/api/import?mode=replace", map[string]any{
		"games": []map[string]any{{"title": "Celeste", "status": "played"}},
	})

	if report.Deleted.Games != 1 {
		t.Errorf("deleted games = %d, want the one that was there", report.Deleted.Games)
	}
	if report.Deleted.Genres != 0 {
		t.Errorf("deleted genres = %d, want 0: replace only empties games", report.Deleted.Genres)
	}

	games := listGames(t, handler)
	if len(games) != 1 || games[0].Title != "Celeste" {
		t.Errorf("the library holds %+v, want only the imported game", games)
	}

	var genres []struct {
		Name string `json:"name"`
	}
	rec := request(t, handler, http.MethodGet, "/api/genres", nil)
	expectStatus(t, rec, http.StatusOK, "listing the genres after a replace")
	decode(t, rec, &genres)
	if len(genres) != 1 || genres[0].Name != "Shooter" {
		t.Errorf("the genres are %+v, want the one that was there to survive", genres)
	}
}

// TestImportReplaceKeepsGamesThatShareATitle: titles are matched ignoring
// case and accents, and a replace that matched each entry against the games
// it had just created would fold "Doom" and "DOOM" into one game.
func TestImportReplaceKeepsGamesThatShareATitle(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	report := importLibrary(t, handler, "/api/import?mode=replace", map[string]any{
		"games": []map[string]any{
			{"title": "Doom", "status": "played", "release_date": "1993-12-10"},
			{"title": "DOOM", "status": "played", "release_date": "2016-05-13"},
		},
	})

	if report.Created.Games != 2 || report.Updated.Games != 0 {
		t.Errorf("created %d and updated %d games, want 2 created", report.Created.Games, report.Updated.Games)
	}
	games := listGames(t, handler)
	if len(games) != 2 {
		t.Fatalf("the library holds %d games, want both", len(games))
	}
	titles := map[string]bool{}
	for _, game := range games {
		titles[game.Title] = true
	}
	if !titles["Doom"] || !titles["DOOM"] {
		t.Errorf("the library holds %+v, want Doom and DOOM", games)
	}
}

// TestImportMergeWithGamesThatShareATitle: a merge creates every entry whose
// title is new, and skips the ones that could each be the game already in the
// library. Titles that differ only in case or accents are the same title.
func TestImportMergeWithGamesThatShareATitle(t *testing.T) {
	tests := []struct {
		name    string
		library []string
		titles  []string
		created int
		updated int
		skipped int
		message string
	}{
		{name: "none in the library, two in the document",
			titles: []string{"Pokémon", "POKEMON"}, created: 2},
		{name: "one in the library, one in the document",
			library: []string{"Pokémon"}, titles: []string{"pokemon"}, updated: 1},
		{name: "one in the library, two in the document",
			library: []string{"Pokémon"}, titles: []string{"Pokémon", "POKEMON"}, skipped: 2,
			message: "the library already holds a game with this title and the document has 2"},
		{name: "two in the library, one in the document",
			library: []string{"Pokémon", "Pokemon"}, titles: []string{"Pokémon"}, skipped: 1,
			message: "the library already holds 2 games with this title"},
		{name: "two in the library, two in the document",
			library: []string{"Pokémon", "Pokemon"}, titles: []string{"Pokémon", "Pokemon"}, skipped: 2,
			message: "the library already holds 2 games with this title"},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			handler := newRouter(t, testsupport.NewDatabase(t), false)
			for position, title := range test.library {
				created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
					"title": title, "status": models.StatusPlayed, "position": position + 1, "score": 9,
				})
				expectStatus(t, created, http.StatusCreated, "creating a game")
			}
			before := listGames(t, handler)

			// An entry with another title is imported whatever happens to the
			// rest, and one with no title counts for nothing.
			entries := []map[string]any{{"title": "Celeste"}, {"score": 5}}
			for _, title := range test.titles {
				entries = append(entries, map[string]any{"title": title, "score": 5})
			}
			document := map[string]any{"games": entries}

			rehearsal := importLibrary(t, handler, "/api/import?mode=merge&dry_run=true", document)
			if after := listGames(t, handler); !reflect.DeepEqual(before, after) {
				t.Errorf("the rehearsal changed the library\nbefore: %+v\nafter:  %+v", before, after)
			}

			report := importLibrary(t, handler, "/api/import?mode=merge", document)
			rehearsal.DryRun = false
			if !reflect.DeepEqual(rehearsal, report) {
				t.Errorf("the rehearsal reported %+v, want the same as the import: %+v", rehearsal, report)
			}

			if report.Created.Games != test.created+1 || report.Updated.Games != test.updated {
				t.Errorf("created %d and updated %d games, want %d and %d",
					report.Created.Games, report.Updated.Games, test.created+1, test.updated)
			}
			// The first note is the entry with no title.
			if len(report.Skipped) != test.skipped+1 {
				t.Fatalf("skipped = %+v, want %d entries besides the one with no title", report.Skipped, test.skipped)
			}
			for i, note := range report.Skipped[1:] {
				if note.Index != i+2 || note.Entry != test.titles[i] || !strings.Contains(note.Message, test.message) {
					t.Errorf("note = %+v, want entry %d, %q, saying %q", note, i+2, test.titles[i], test.message)
				}
			}

			after := map[uint64]models.Game{}
			for _, game := range listGames(t, handler) {
				after[game.ID] = game
			}
			if want := len(test.library) + test.created + 1; len(after) != want {
				t.Errorf("the library holds %d games, want %d", len(after), want)
			}
			for _, game := range before {
				if test.updated == 0 && !reflect.DeepEqual(game, after[game.ID]) {
					t.Errorf("a game no entry was written to changed\nbefore: %+v\nafter:  %+v", game, after[game.ID])
				}
				if test.updated == 1 && (after[game.ID].Score == nil || *after[game.ID].Score != 5) {
					t.Errorf("score = %v, want the document's 5", after[game.ID].Score)
				}
			}
		})
	}
}

// Importing the same document twice makes no copies, also when two of its
// games share a title: the second time, the library already has both.
func TestImportMergeTwiceWithGamesThatShareATitle(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	document := map[string]any{
		"games": []map[string]any{
			{"title": "Resident Evil 4", "release_date": "2005-01-11"},
			{"title": "Resident Evil 4", "release_date": "2023-03-24"},
		},
	}

	first := importLibrary(t, handler, "/api/import", document)
	if first.Created.Games != 2 || first.Updated.Games != 0 || len(first.Skipped) != 0 {
		t.Errorf("first import: %+v, want 2 games created", first)
	}
	before := listGames(t, handler)
	if len(before) != 2 {
		t.Fatalf("the library holds %d games, want both", len(before))
	}

	second := importLibrary(t, handler, "/api/import", document)
	if second.Created.Games != 0 || second.Updated.Games != 0 || len(second.Skipped) != 2 {
		t.Errorf("second import: %+v, want both entries skipped", second)
	}
	if after := listGames(t, handler); !reflect.DeepEqual(before, after) {
		t.Errorf("the second import changed the library\nbefore: %+v\nafter:  %+v", before, after)
	}
}

// An entry identical to an earlier one is the same game written twice: a merge
// counts it once, whether the library has the game or not.
func TestImportMergeCountsARepeatedEntryOnce(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)
	entry := map[string]any{"title": "Celeste", "score": 9, "release_date": "2018-01-25", "genres": []string{"Platformer"}}
	document := map[string]any{"games": []map[string]any{entry, entry}}

	first := importLibrary(t, handler, "/api/import", document)
	if first.Created.Games != 1 || first.Updated.Games != 0 || len(first.Skipped) != 1 || first.Skipped[0].Index != 1 {
		t.Errorf("first import: %+v, want one game created and the second entry skipped", first)
	}
	second := importLibrary(t, handler, "/api/import", document)
	if second.Created.Games != 0 || second.Updated.Games != 1 || len(second.Skipped) != 1 {
		t.Errorf("second import: %+v, want the game updated and the second entry skipped", second)
	}
	if games := listGames(t, handler); len(games) != 1 {
		t.Errorf("the library holds %d games, want 1", len(games))
	}

	// Replace keeps every entry, as a backup restore needs.
	if replaced := importLibrary(t, handler, "/api/import?mode=replace", document); replaced.Created.Games != 2 {
		t.Errorf("replace created %d games, want 2", replaced.Created.Games)
	}
}

// A TBD release date travels in a backup, and an import that sets it on a game
// with a date clears the date, unless it gives one too.
func TestImportCarriesReleaseDateTBD(t *testing.T) {
	handler := newRouter(t, testsupport.NewDatabase(t), false)

	created := request(t, handler, http.MethodPost, "/api/games", map[string]any{
		"title":            "Hades II",
		"status":           models.StatusWishlist,
		"position":         1,
		"release_date_tbd": true,
	})
	expectStatus(t, created, http.StatusCreated, "creating a game with its release date TBD")

	document := exportLibrary(t, handler)
	if len(document.Games) != 1 || !document.Games[0].ReleaseDateTBD {
		t.Fatalf("exported games = %+v, want the one with its release date TBD", document.Games)
	}
	importLibrary(t, handler, "/api/import?mode=replace", document)
	if game := listGames(t, handler)[0]; !game.ReleaseDateTBD {
		t.Error("the game lost its TBD release date once imported back")
	}

	importLibrary(t, handler, "/api/import", map[string]any{
		"games": []map[string]any{{"title": "Hades II", "release_date": "2025-09-25"}},
	})
	if game := listGames(t, handler)[0]; game.ReleaseDateTBD || game.ReleaseDate == nil {
		t.Errorf("release_date_tbd = %v, release_date = %v, want the imported date to win", game.ReleaseDateTBD, game.ReleaseDate)
	}

	importLibrary(t, handler, "/api/import", map[string]any{
		"games": []map[string]any{{"title": "Hades II", "release_date_tbd": true}},
	})
	if game := listGames(t, handler)[0]; !game.ReleaseDateTBD || game.ReleaseDate != nil {
		t.Errorf("release_date_tbd = %v, release_date = %v, want the date cleared", game.ReleaseDateTBD, game.ReleaseDate)
	}
}
