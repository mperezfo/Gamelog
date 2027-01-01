package mcpserver_test

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/mcpserver"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/steamgriddb"
)

// fakeSteamGridDB has two games of the same title, and images for each.
type fakeSteamGridDB struct {
	images map[uint64][]steamgriddb.Image
	err    error
}

func (f *fakeSteamGridDB) Search(context.Context, string) ([]steamgriddb.Game, error) {
	return []steamgriddb.Game{
		{ID: 1, Name: "Dead Space 2", ReleaseDate: date("2011-01-25")},
		{ID: 2, Name: "Dead Space", ReleaseDate: date("2008-10-14")},
		{ID: 3, Name: "Dead Space", ReleaseDate: date("2023-01-27")},
	}, f.err
}

func (f *fakeSteamGridDB) Images(_ context.Context, id uint64) ([]steamgriddb.Image, error) {
	return f.images[id], f.err
}

// imageHosts answers for the hosts of IGDB and SteamGridDB, with an image of
// 1600x900 at every address but those with "missing" or "text" in them.
type imageHosts struct{}

func (imageHosts) RoundTrip(req *http.Request) (*http.Response, error) {
	recorded := func(status int, body []byte) (*http.Response, error) {
		return &http.Response{StatusCode: status, Header: http.Header{}, Body: readCloser{bytes.NewReader(body)}, ContentLength: int64(len(body)), Request: req}, nil
	}
	switch {
	case strings.Contains(req.URL.Path, "missing"):
		return recorded(http.StatusNotFound, nil)
	case strings.Contains(req.URL.Path, "text"):
		return recorded(http.StatusOK, []byte("not an image"))
	case strings.Contains(req.URL.Path, "tall"):
		return recorded(http.StatusOK, picture(600, 1200))
	default:
		return recorded(http.StatusOK, picture(1600, 900))
	}
}

type readCloser struct{ *bytes.Reader }

func (readCloser) Close() error { return nil }

// picture is a JPEG of that size.
func picture(width, height int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, width, height))
	for x := range width {
		img.Set(x, height/2, color.RGBA{R: uint8(x), A: 0xff})
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, img, nil); err != nil {
		panic(err)
	}
	return out.Bytes()
}

// storage is a place for covers, whose images come from imageHosts.
func storage(t *testing.T) imagefile.Storage {
	t.Helper()
	return imagefile.Storage{Dir: t.TempDir(), MaxSize: 8 << 20, Client: &http.Client{Transport: imageHosts{}}}
}

// deadSpace is what IGDB and SteamGridDB have for a remake and its original.
func deadSpace(images imagefile.Storage) mcpserver.Options {
	banner := func(name string) steamgriddb.Image {
		return steamgriddb.Image{URL: "https://cdn2.steamgriddb.com/" + name, ThumbURL: "https://cdn2.steamgriddb.com/thumb/" + name, Width: 1920, Height: 620, Kind: steamgriddb.KindHero}
	}
	return mcpserver.Options{
		Images: images,
		IGDB: &fakeIGDB{
			games: []igdb.Game{
				{ID: 37, Name: "Dead Space", ReleaseDate: date("2008-10-14")},
				{ID: 159119, Name: "Dead Space", ReleaseDate: date("2023-01-27")},
			},
			images: []igdb.Image{
				{URL: "https://images.igdb.com/box", Width: 600, Height: 800, Kind: igdb.KindCover},
				{URL: "https://images.igdb.com/icon", Width: 48, Height: 48, Kind: igdb.KindArtwork},
				{URL: "https://images.igdb.com/art", Width: 1920, Height: 1080, Kind: igdb.KindArtwork},
			},
		},
		SteamGridDB: &fakeSteamGridDB{images: map[uint64][]steamgriddb.Image{
			1: {banner("sequel")}, 2: {banner("original")}, 3: {banner("remake"), banner("missing")},
		}},
	}
}

// searchCovers calls search_covers. It returns the addresses it offers, in
// order, the heights of the covers it shows before the first of them, and all
// its text.
func searchCovers(t *testing.T, session *mcp.ClientSession, args map[string]any) (offered []string, samples []int, text string) {
	t.Helper()
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "search_covers", Arguments: args})
	if err != nil {
		t.Fatal(err)
	}
	for _, content := range result.Content {
		switch c := content.(type) {
		case *mcp.TextContent:
			text += c.Text + "\n"
			if strings.HasPrefix(c.Text, "https://") {
				offered = append(offered, strings.SplitN(c.Text, "\n", 2)[0])
			}
		case *mcp.ImageContent:
			config, _, err := image.DecodeConfig(bytes.NewReader(c.Data))
			if err != nil || max(config.Width, config.Height) != 480 || c.MIMEType != "image/jpeg" {
				t.Errorf("showed a %s of %dx%d (%v), want a small JPEG", c.MIMEType, config.Width, config.Height, err)
			}
			if len(offered) == 0 {
				samples = append(samples, config.Height)
			}
		}
	}
	return offered, samples, text
}

// addCovered adds a game with a stored cover of that size.
func addCovered(t *testing.T, db *gorm.DB, userID uint64, images imagefile.Storage, title string, width, height int) {
	t.Helper()
	url, err := images.Save(context.Background(), picture(width, height))
	if err != nil {
		t.Fatal(err)
	}
	addGame(t, db, userID, models.Game{Title: title, Status: models.StatusPlayed, CoverImageURL: &url}, "")
}

func TestSearchingCovers(t *testing.T) {
	images := storage(t)
	db, player, session := assistantOf(t, deadSpace(images), models.TokenPermissions{CanAdd: true})

	// Nothing to go by: every shape there is, that of a screen first.
	offered, samples, _ := searchCovers(t, session, map[string]any{"title": "Dead Space", "igdb_id": 159119})
	if want := []string{"https://images.igdb.com/art", "https://cdn2.steamgriddb.com/remake", "https://images.igdb.com/box"}; len(samples) != 0 || !slices.Equal(offered, want) {
		t.Errorf("offered %q after the covers %v, want %q and none", offered, samples, want)
	}

	// A library of landscape covers is not offered box art. The two games
	// that share a cover count once.
	addCovered(t, db, player, images, "Celeste", 1600, 900)
	addCovered(t, db, player, images, "Celeste Classic", 1600, 900)
	addCovered(t, db, player, images, "Hades", 1920, 620)
	addCovered(t, db, player, images, "Tetris", 700, 700)
	offered, samples, text := searchCovers(t, session, map[string]any{"title": "Dead Space", "igdb_id": 37})
	if want := []string{"https://images.igdb.com/art", "https://cdn2.steamgriddb.com/original"}; len(samples) != 3 || !slices.Equal(offered, want) {
		t.Errorf("offered %q after the covers %v, want %q after 3", offered, samples, want)
	}
	if !strings.Contains(text, "SteamGridDB hero of Dead Space (2008), 1920x620") {
		t.Errorf("answered %q, want what each image is", text)
	}

	// A game of the library is told apart by its own date.
	addGame(t, db, player, models.Game{Title: "Dead Space", Status: models.StatusPending, ReleaseDate: date("2023-01-27")}, "")
	if offered, _, _ := searchCovers(t, session, map[string]any{"title": "dead-space"}); !slices.Contains(offered, "https://cdn2.steamgriddb.com/remake") {
		t.Errorf("offered %q, want those of the remake", offered)
	}
	if _, _, text := searchCovers(t, session, map[string]any{"title": "Celeste"}); !strings.Contains(text, "already has a cover") {
		t.Errorf("for a game with a cover, answered %q", text)
	}
}

// TestTheCoversShownComeFromAllOverTheLibrary, and not from its latest games,
// whose covers an assistant may have chosen itself.
func TestTheCoversShownComeFromAllOverTheLibrary(t *testing.T) {
	images := storage(t)
	db, player, session := assistantOf(t, deadSpace(images), models.TokenPermissions{CanAdd: true})
	// Shown at 480 pixels wide, they are 200, 210, 220... pixels tall.
	for i := range 11 {
		addCovered(t, db, player, images, "Game "+strconv.Itoa(i), 960, 400+20*i)
	}
	_, samples, _ := searchCovers(t, session, map[string]any{"title": "Dead Space"})
	if want := []int{200, 220, 240, 260, 280, 300}; !slices.Equal(samples, want) {
		t.Errorf("showed the covers %v, want %v: every other one, from the first to the last", samples, want)
	}
}

func TestSearchingCoversWithASourceDown(t *testing.T) {
	options := deadSpace(storage(t))
	options.IGDB.(*fakeIGDB).err = errors.New("status 500: secret")
	_, _, session := assistantOf(t, options, models.TokenPermissions{CanEdit: true})
	offered, _, text := searchCovers(t, session, map[string]any{"title": "Dead Space"})
	if !slices.Equal(offered, []string{"https://cdn2.steamgriddb.com/original"}) || !strings.Contains(text, "IGDB did not answer") {
		t.Errorf("without IGDB, offered %q and said %q", offered, text)
	}

	options.SteamGridDB.(*fakeSteamGridDB).err = errors.New("status 500: secret")
	offered, _, text = searchCovers(t, session, map[string]any{"title": "Dead Space"})
	if len(offered) != 0 || !strings.Contains(text, "SteamGridDB and IGDB did not answer") || strings.Contains(text, "secret") {
		t.Errorf("without either, offered %q and said %q", offered, text)
	}
}

func TestSearchingCoversTakesAPermissionAndASource(t *testing.T) {
	if _, _, session := assistantOf(t, deadSpace(storage(t)), models.TokenPermissions{CanDelete: true}); hasTool(t, session, "search_covers") {
		t.Error("an assistant that gives no game a cover is offered search_covers")
	}
	if _, _, session := assistant(t, models.TokenPermissions{CanAdd: true}); hasTool(t, session, "search_covers") {
		t.Error("search_covers is offered with nowhere to search")
	}
}

// TestOnlyAnAssistantThatCanCompleteGamesIsToldHow, and how many to do before
// it asks.
func TestOnlyAnAssistantThatCanCompleteGamesIsToldHow(t *testing.T) {
	told := func(options mcpserver.Options, permissions models.TokenPermissions) bool {
		_, _, session := assistantOf(t, options, permissions)
		return strings.Contains(descriptions(t, session)["edit_game"], "10 games at most")
	}
	edits := models.TokenPermissions{CanEdit: true}
	if !told(deadSpace(storage(t)), edits) {
		t.Error("an assistant that can edit games is not told how to complete many")
	}
	if told(deadSpace(storage(t)), models.TokenPermissions{CanAdd: true}) || told(mcpserver.Options{}, edits) {
		t.Error("an assistant that cannot complete a game is told how to complete many")
	}
}

func TestGivingAGameACover(t *testing.T) {
	images := storage(t)
	db, player, session := assistantOf(t, deadSpace(images), models.TokenPermissions{CanAdd: true, CanEdit: true})

	// An image of 1600x900 shows 675 of its 1600 pixels in the portrait
	// crop, and one of 600x1200 shows 800 of its 1200.
	for title, test := range map[string]struct {
		url  string
		crop map[string]any
		x, y float64
		zoom *float64
	}{
		"to one side":  {"https://images.igdb.com/art", map[string]any{"x": 0.25, "y": 0.1}, (0.25*1600 - 337.5) / 925, 0.5, nil},
		"at the edge":  {"https://images.igdb.com/art", map[string]any{"x": 1, "y": 0.5, "zoom": 1}, 1, 0.5, nil},
		"near the top": {"https://images.igdb.com/tall", map[string]any{"x": 0.5, "y": 0.4}, 0.5, (0.4*1200 - 400) / 400, nil},
		"closer":       {"https://images.igdb.com/art", map[string]any{"x": 0.25, "y": 0.4, "zoom": 2}, (0.25*1600 - 168.75) / 1262.5, (0.4*900 - 225) / 450, score(2)},
	} {
		args := map[string]any{"title": title, "status": "pending", "cover_url": test.url, "cover_crop": test.crop}
		if msg := call(t, session, "add_game", args, &added{}); msg != "" {
			t.Fatal(msg)
		}
		game := gameCalled(t, db, player, title)
		if game.CoverImageURL == nil || imagefile.Missing(images.Dir, game.CoverImageURL) {
			t.Fatalf("%s: the cover is %v, want one that is stored", title, game.CoverImageURL)
		}
		if math.Abs(*game.CoverFocalX-test.x) > 0.001 || math.Abs(*game.CoverFocalY-test.y) > 0.001 {
			t.Errorf("%s: cropped at %v, %v, want %v, %v", title, *game.CoverFocalX, *game.CoverFocalY, test.x, test.y)
		}
		if (game.CoverZoom == nil) != (test.zoom == nil) || test.zoom != nil && *game.CoverZoom != *test.zoom {
			t.Errorf("%s: zoomed in %v, want %v", title, game.CoverZoom, test.zoom)
		}
	}

	// As in the app, nothing is stored for the largest crop in the middle.
	if msg := call(t, session, "add_game", map[string]any{"title": "in the middle", "status": "pending", "cover_url": "https://images.igdb.com/art", "cover_crop": map[string]any{"x": 0.5, "y": 0.5}}, &added{}); msg != "" {
		t.Fatal(msg)
	}
	if game := gameCalled(t, db, player, "in the middle"); game.CoverImageURL == nil || game.CoverFocalX != nil || game.CoverFocalY != nil || game.CoverZoom != nil {
		t.Errorf("in the middle: the cover is %v, cropped at %v, %v, %v, want a cover without a crop", game.CoverImageURL, game.CoverFocalX, game.CoverFocalY, game.CoverZoom)
	}

	// A game that is there gets one too, but never in place of its own.
	addGame(t, db, player, models.Game{Title: "Celeste", Status: models.StatusPlayed}, "")
	var out edited
	if msg := call(t, session, "edit_game", map[string]any{"game": "celeste", "cover_url": "https://images.igdb.com/art", "cover_crop": map[string]any{"x": 0.5, "y": 0.5}}, &out); msg != "" ||
		len(out.Changes) != 2 || out.Changes[0].Field != "cover" || out.Changes[0].Before != "" ||
		out.changes()[1] != "cover_crop:  -> x 0.5, y 0.5, zoom 1" {
		t.Errorf("changed %+v (%s), want its cover and its crop alone", out.Changes, msg)
	}
	before := *gameCalled(t, db, player, "Celeste").CoverImageURL
	if msg := call(t, session, "edit_game", map[string]any{"game": "celeste", "cover_url": "https://images.igdb.com/tall", "cover_crop": map[string]any{"x": 0.5, "y": 0.5}}, &out); !strings.Contains(msg, "already has a cover") {
		t.Errorf("a second cover was answered %q", msg)
	}
	if after := *gameCalled(t, db, player, "Celeste").CoverImageURL; after != before {
		t.Errorf("the cover went from %s to %s", before, after)
	}
}

func TestCorrectingTheCropOfACover(t *testing.T) {
	images := storage(t)
	db, player, session := assistantOf(t, mcpserver.Options{Images: images}, models.TokenPermissions{CanEdit: true})
	addCovered(t, db, player, images, "Celeste", 1600, 900)
	addGame(t, db, player, models.Game{Title: "Hades", Status: models.StatusPlayed}, "")
	cover := *gameCalled(t, db, player, "Celeste").CoverImageURL

	crop := func(in map[string]any) ([]string, string) {
		t.Helper()
		var out edited
		msg := call(t, session, "edit_game", map[string]any{"game": "celeste", "cover_crop": in}, &out)
		return out.changes(), msg
	}
	// Each case starts from the crop that the previous one left.
	for _, test := range []struct {
		in            map[string]any
		before, after string
	}{
		{map[string]any{"x": 0.3, "zoom": 2}, "x 0.5, y 0.5, zoom 1", "x 0.3, y 0.5, zoom 2"},
		{map[string]any{"y": 0.7}, "x 0.3, y 0.5, zoom 2", "x 0.3, y 0.7, zoom 2"},
		// Never outside the image.
		{map[string]any{"x": 0, "y": 1}, "x 0.3, y 0.7, zoom 2", "x 0.105, y 0.75, zoom 2"},
		{map[string]any{"zoom": 1}, "x 0.105, y 0.75, zoom 2", "x 0.211, y 0.5, zoom 1"},
		// Sending the values of an earlier crop restores it.
		{map[string]any{"x": 0.3, "y": 0.7, "zoom": 2}, "x 0.211, y 0.5, zoom 1", "x 0.3, y 0.7, zoom 2"},
		{map[string]any{"x": 0.5, "y": 0.5, "zoom": 1}, "x 0.3, y 0.7, zoom 2", "x 0.5, y 0.5, zoom 1"},
	} {
		if changes, msg := crop(test.in); msg != "" || !slices.Equal(changes, []string{"cover_crop: " + test.before + " -> " + test.after}) {
			t.Errorf("cropping to %v changed %v (%s), want %q to %q", test.in, changes, msg, test.before, test.after)
		}
	}
	if changes, msg := crop(map[string]any{"x": 0.5}); msg != "" || len(changes) != 0 {
		t.Errorf("cropping it as it is changed %v (%s), want nothing", changes, msg)
	}
	// Back to how the cover started: without a crop.
	if game := gameCalled(t, db, player, "Celeste"); game.CoverFocalX != nil || game.CoverFocalY != nil || game.CoverZoom != nil {
		t.Errorf("cropped at %v, %v, %v, want no crop", game.CoverFocalX, game.CoverFocalY, game.CoverZoom)
	}

	for want, in := range map[string]map[string]any{
		"empty":           {},
		"x in cover_crop": {"x": 1.5},
		"y in cover_crop": {"x": 0.5, "y": -1},
		"between 1 and 3": {"zoom": 4},
	} {
		if _, msg := crop(in); !strings.Contains(msg, want) {
			t.Errorf("cropping to %v answered %q, want %q in it", in, msg, want)
		}
	}
	if msg := call(t, session, "edit_game", map[string]any{"game": "hades", "cover_crop": map[string]any{"x": 0.5}}, &edited{}); !strings.Contains(msg, "no cover to crop") {
		t.Errorf("cropping a game with no cover answered %q", msg)
	}
	if after := *gameCalled(t, db, player, "Celeste").CoverImageURL; after != cover {
		t.Errorf("the image went from %s to %s", cover, after)
	}
}

func TestACoverThatCannotBeStoredChangesNothing(t *testing.T) {
	db, player, session := assistantOf(t, deadSpace(storage(t)), models.TokenPermissions{CanAdd: true})
	middle := map[string]any{"x": 0.5, "y": 0.5}
	for name, test := range map[string]struct {
		args map[string]any
		want string
	}{
		"another host":          {map[string]any{"cover_url": "https://intranet.example/art", "cover_crop": middle}, "not an address of search_covers"},
		"no image there":        {map[string]any{"cover_url": "https://images.igdb.com/missing", "cover_crop": middle}, "could not be downloaded from images.igdb.com"},
		"something else":        {map[string]any{"cover_url": "https://images.igdb.com/text", "cover_crop": middle}, "not an image"},
		"with no crop":          {map[string]any{"cover_url": "https://images.igdb.com/art"}, "needs cover_crop"},
		"with half a crop":      {map[string]any{"cover_url": "https://images.igdb.com/art", "cover_crop": map[string]any{"x": 0.5}}, "needs cover_crop"},
		"cropped outside of it": {map[string]any{"cover_url": "https://images.igdb.com/art", "cover_crop": map[string]any{"x": 2, "y": 0.5}}, "between 0 and 1"},
		"a crop and no cover":   {map[string]any{"cover_crop": middle}, "no cover to crop"},
	} {
		test.args["title"], test.args["status"] = "Dead Space", "pending"
		if msg := call(t, session, "add_game", test.args, &added{}); !strings.Contains(msg, test.want) {
			t.Errorf("%s: answered %q, want %q in it", name, msg, test.want)
		}
	}
	games, err := repository.NewGameRepository(db, player).List(context.Background(), repository.GameFilter{})
	if err != nil || len(games) != 0 {
		t.Errorf("there are %d games (%v), want none", len(games), err)
	}
}
