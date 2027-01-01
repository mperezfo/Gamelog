package mcpserver

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"image"
	"log/slog"
	"math"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/namematch"
	"github.com/mperezfo/gamelog/internal/steamgriddb"
)

// SteamGridDB is what the tools need from SteamGridDB. *steamgriddb.Client is
// the one in use.
type SteamGridDB interface {
	Search(ctx context.Context, title string) ([]steamgriddb.Game, error)
	Images(ctx context.Context, gameID uint64) ([]steamgriddb.Image, error)
}

const (
	// maxCandidates is how many images of a game an assistant sees: each one
	// takes time to download, and tokens to look at.
	maxCandidates = 16
	// maxOfAKind is how many of those are of one kind, so that the fifty
	// banners a game may have leave room for its artworks.
	maxOfAKind = 8
	// maxSamples is how many covers of the library it sees along with them.
	maxSamples = 6
	// previewSide is how long the longer side of what it sees is, in pixels.
	previewSide = 480
	// minCoverSide is how long the shorter side of a cover is at least: less
	// than that is an icon.
	minCoverSide = 300
	// coversTimeout bounds a search for covers, the downloads included.
	coversTimeout = 20 * time.Second
	// screenShape is the shape looked for first in a library without covers.
	screenShape = 16.0 / 9
	// squarish is how far from a square an image still counts as one.
	squarish = 1.2
	// portraitShape is that of the crop the app's cards show, as width over
	// height (see PORTRAIT_ASPECT in the frontend).
	portraitShape = 3.0 / 4
)

// --- search_covers ---

type searchCoversInput struct {
	Title  string `json:"title" jsonschema:"The game's title, or its slug when it is in the library."`
	IGDBID uint64 `json:"igdb_id,omitempty" jsonschema:"From search_igdb, for a game that is not linked to IGDB yet: it tells a remake from its original."`
}

// wanted is the game whose images are looked for.
type wanted struct {
	title    string
	igdbID   uint64
	released *time.Time
}

// candidate is an image a game could have as its cover.
type candidate struct {
	// url is the image itself, and preview a smaller copy of all of it.
	url, preview  string
	width, height int
	// kind is what it is and where it is from, and of the game it is of
	// there.
	kind, of string
}

func (c candidate) shape() float64 { return float64(c.width) / float64(c.height) }

// searchCovers answers with images rather than with data, so it has no
// output of its own.
func (l library) searchCovers(ctx context.Context, _ *mcp.CallToolRequest, in searchCoversInput) (*mcp.CallToolResult, any, error) {
	ctx, cancel := context.WithTimeout(ctx, coversTimeout)
	defer cancel()

	want, err := l.wantedCalled(ctx, in)
	if err != nil {
		return nil, nil, err
	}

	var found []candidate
	var silent []string
	for _, source := range l.coversOf(ctx, want) {
		if source.err != nil {
			slog.Warn("the MCP server could not look for covers", "source", source.name, "error", source.err)
			silent = append(silent, source.name)
		}
		found = append(found, source.images...)
	}

	samples, shape := l.sampleCovers(ctx)
	previews := l.previewsOf(ctx, closestInShape(found, shape))
	if len(previews) == 0 {
		if len(silent) > 0 {
			return nil, nil, fmt.Errorf("%s did not answer, and there is nothing else to choose from: leave the game without a cover, and tell the owner", strings.Join(silent, " and "))
		}
		return nil, nil, errors.New("no image of this game fits the covers of the library: leave it without a cover, and tell the owner")
	}

	var content []mcp.Content
	say := func(format string, args ...any) {
		content = append(content, &mcp.TextContent{Text: fmt.Sprintf(format, args...)})
	}
	if len(samples) > 0 {
		say("Covers from all over the library, for the style to look for, with or without a title on them:")
		for _, sample := range samples {
			content = append(content, imageContent(sample))
		}
	}
	say("Images of the game, each after its address. Leave out loose logos, and any that is of another game.")
	for _, preview := range previews {
		say("%s\n%s of %s, %dx%d", preview.url, preview.kind, preview.of, preview.width, preview.height)
		content = append(content, imageContent(preview.data))
	}
	if len(silent) > 0 {
		say("%s did not answer, so its images are not here.", strings.Join(silent, " and "))
	}
	say("Give the address of the best one to add_game or edit_game as cover_url, with cover_crop. " +
		"The lists show a portrait crop of it, which cuts off a title that runs across the image: prefer an image without such a title. " +
		"If you cannot see these images, none of them fits or you are not sure, leave the game without a cover and tell the owner why.")
	return &mcp.CallToolResult{Content: content}, nil, nil
}

func imageContent(data []byte) mcp.Content {
	return &mcp.ImageContent{Data: data, MIMEType: http.DetectContentType(data)}
}

// wantedCalled is the game an assistant names: one of the library without a
// cover, or one that is about to be added.
func (l library) wantedCalled(ctx context.Context, in searchCoversInput) (wanted, error) {
	matches, err := l.gamesCalled(ctx, in.Title)
	if err != nil {
		return wanted{}, err
	}
	want := wanted{title: strings.TrimSpace(in.Title), igdbID: in.IGDBID}
	switch len(matches) {
	case 0:
	case 1:
		game := matches[0]
		if game.CoverImageURL != nil {
			return wanted{}, errHasCover
		}
		want.title, want.released = game.Title, game.ReleaseDate
		if want.igdbID == 0 && game.IGDBID != nil {
			want.igdbID = *game.IGDBID
		}
	default:
		return wanted{}, severalCalled(in.Title, matches)
	}
	if in.IGDBID == 0 || l.IGDB == nil {
		return want, nil
	}
	// Its title and its date on IGDB find it on SteamGridDB too.
	game, err := l.igdbGame(ctx, in.IGDBID)
	if err != nil {
		return wanted{}, err
	}
	want.title, want.released = game.Name, game.ReleaseDate
	return want, nil
}

var errHasCover = errors.New("the game already has a cover: only the owner can replace it, in the app. To change the part of it that the lists show, send cover_crop without cover_url")

// sourceCovers is what one source has for a game.
type sourceCovers struct {
	name   string
	images []candidate
	err    error
}

// coversOf asks every source there is for the images of a game, all at once.
func (l library) coversOf(ctx context.Context, want wanted) []sourceCovers {
	ctx, cancel := context.WithTimeout(ctx, sourceTimeout)
	defer cancel()

	var sources []sourceCovers
	var ask []func(context.Context, wanted) ([]candidate, error)
	if l.SteamGridDB != nil {
		sources, ask = append(sources, sourceCovers{name: "SteamGridDB"}), append(ask, l.steamGridDBCovers)
	}
	if l.IGDB != nil {
		sources, ask = append(sources, sourceCovers{name: "IGDB"}), append(ask, l.igdbCovers)
	}
	var wait sync.WaitGroup
	for i := range sources {
		wait.Go(func() { sources[i].images, sources[i].err = ask[i](ctx, want) })
	}
	wait.Wait()
	return sources
}

func (l library) steamGridDBCovers(ctx context.Context, want wanted) ([]candidate, error) {
	games, err := l.SteamGridDB.Search(ctx, want.title)
	if err != nil || len(games) == 0 {
		return nil, err
	}
	game := games[bestResult(want, len(games), func(i int) (string, *time.Time) { return games[i].Name, games[i].ReleaseDate })]
	images, err := l.SteamGridDB.Images(ctx, game.ID)
	if err != nil {
		return nil, err
	}
	var out []candidate
	for _, image := range images {
		out = append(out, candidate{
			url: image.URL, preview: image.ThumbURL, width: image.Width, height: image.Height,
			kind: "SteamGridDB " + image.Kind, of: calledIn(game.Name, game.ReleaseDate),
		})
	}
	return out, nil
}

func (l library) igdbCovers(ctx context.Context, want wanted) ([]candidate, error) {
	id, of := want.igdbID, calledIn(want.title, want.released)
	if id == 0 {
		games, err := l.IGDB.Search(ctx, want.title)
		if err != nil || len(games) == 0 {
			return nil, err
		}
		game := games[bestResult(want, len(games), func(i int) (string, *time.Time) { return games[i].Name, games[i].ReleaseDate })]
		id, of = game.ID, calledIn(game.Name, game.ReleaseDate)
	}
	images, err := l.IGDB.Images(ctx, id)
	if errors.Is(err, igdb.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out []candidate
	for _, image := range images {
		out = append(out, candidate{
			url: image.URL, preview: image.PreviewURL(), width: image.Width, height: image.Height,
			kind: "IGDB " + image.Kind, of: of,
		})
	}
	return out, nil
}

// calledIn is a game's title with its year, when there is one.
func calledIn(title string, released *time.Time) string {
	if released == nil {
		return title
	}
	return fmt.Sprintf("%s (%d)", title, released.Year())
}

// bestResult is which of a source's results is most likely the game: the one
// with its title and its year, or else with its title, or else the first.
func bestResult(want wanted, results int, at func(int) (string, *time.Time)) int {
	best, rank := 0, 0
	for i := range results {
		name, released := at(i)
		if namematch.Fold(name) != namematch.Fold(want.title) {
			continue
		}
		if want.released != nil && released != nil && released.Year() == want.released.Year() {
			return i
		}
		if rank == 0 {
			best, rank = i, 1
		}
	}
	return best
}

// closestInShape is the images an assistant gets to see: the ones closest to
// the shape of the library's covers, in the order of their source among those
// of the same one. One that lies the other way is left out rather than last:
// an assistant may well take box art for a library of banners.
func closestInShape(found []candidate, shape float64) []candidate {
	target := cmp.Or(shape, screenShape)
	found = slices.DeleteFunc(found, func(c candidate) bool {
		return min(c.width, c.height) < minCoverSide || shape > 0 && lies(c.shape()) != lies(shape)
	})
	distance := func(c candidate) float64 { return math.Abs(math.Log(c.shape() / target)) }
	slices.SortStableFunc(found, func(a, b candidate) int { return cmp.Compare(distance(a), distance(b)) })

	var out []candidate
	kinds := map[string]int{}
	for _, image := range found {
		if len(out) == maxCandidates {
			break
		}
		if kinds[image.kind]++; kinds[image.kind] <= maxOfAKind {
			out = append(out, image)
		}
	}
	return out
}

// lies is 1 for a landscape shape, -1 for a portrait one and 0 for one that is
// about square.
func lies(shape float64) int {
	switch {
	case shape > squarish:
		return 1
	case shape < 1/squarish:
		return -1
	default:
		return 0
	}
}

// sampleCovers are some covers of the library, small, and the shape they have,
// or 0 without any: the one in the middle, which an odd one out does not move.
//
// They come from all over the library. The latest ones may all be an
// assistant's own choices, which would then be all it has to go by.
func (l library) sampleCovers(ctx context.Context) (samples [][]byte, shape float64) {
	urls, err := l.games().Covers(ctx)
	if err != nil {
		// The images of the game can still be looked at.
		slog.Error("the MCP server could not read the covers of a library", "error", err)
		return nil, 0
	}
	urls = spread(urls, maxSamples)
	samples = l.smallOnes(ctx, len(urls), func(_ context.Context, i int) ([]byte, error) { return l.Images.Read(urls[i]) })
	var shapes []float64
	for _, sample := range samples {
		if config, _, err := image.DecodeConfig(bytes.NewReader(sample)); err == nil {
			shapes = append(shapes, float64(config.Width)/float64(config.Height))
		}
	}
	samples = slices.DeleteFunc(samples, func(sample []byte) bool { return sample == nil })
	if len(shapes) == 0 {
		return nil, 0
	}
	slices.Sort(shapes)
	return samples, shapes[len(shapes)/2]
}

// spread is n of the items, evenly apart from the first to the last, or all of
// them when there are no more.
func spread[T any](items []T, n int) []T {
	if len(items) <= n {
		return items
	}
	out := make([]T, n)
	for i := range out {
		out[i] = items[i*(len(items)-1)/(n-1)]
	}
	return out
}

// preview is a candidate, and what an assistant sees of it.
type preview struct {
	candidate
	data []byte
}

// previewsOf downloads the candidates, small. One that cannot be is left out.
func (l library) previewsOf(ctx context.Context, candidates []candidate) []preview {
	data := l.smallOnes(ctx, len(candidates), func(ctx context.Context, i int) ([]byte, error) {
		return l.Images.Download(ctx, candidates[i].preview)
	})
	var out []preview
	for i, candidate := range candidates {
		if data[i] != nil {
			out = append(out, preview{candidate, data[i]})
		}
	}
	return out
}

// smallOnes reads n images at once and scales them down to previewSide, nil
// for one that cannot be read.
func (l library) smallOnes(ctx context.Context, n int, read func(context.Context, int) ([]byte, error)) [][]byte {
	out := make([][]byte, n)
	var wait sync.WaitGroup
	for i := range n {
		wait.Go(func() {
			data, err := read(ctx, i)
			if err == nil {
				data, err = imagefile.Shrink(ctx, l.Images.Budget, data, previewSide)
			}
			if err != nil {
				slog.Warn("the MCP server left an image out", "error", err)
				return
			}
			out[i] = data
		})
	}
	wait.Wait()
	return out
}

// --- giving a game a cover, for add_game and edit_game ---

// newCover is a cover already stored, for a game that has none.
type newCover struct {
	url           string
	crop          crop
	width, height int
}

// storeCover downloads the image at the URL `raw` and stores it. It does nothing
// when `raw` is empty. `in` is the crop that the cover will have.
//
// It runs before the transaction that saves the game, as the request to IGDB
// does. If that transaction fails, the image is left without a game, and
// -prune-images deletes it.
func (l library) storeCover(ctx context.Context, raw string, in *cropInput) (*newCover, error) {
	if raw == "" {
		return nil, nil
	}
	// x and y are required because no default is good enough: the middle of a wide
	// image, for example, often leaves its subject out.
	if in == nil || in.X == nil || in.Y == nil {
		return nil, errors.New("cover_url also needs cover_crop, and nothing was changed: set its x and y to the point where the main subject of the image is")
	}
	at, err := in.over(crop{zoom: 1})
	if err != nil {
		return nil, err
	}

	data, err := l.Images.Download(ctx, raw)
	if errors.Is(err, imagefile.ErrNotImportable) {
		return nil, errors.New("cover_url is not an address of search_covers, and nothing was changed")
	}
	if err != nil {
		return nil, fmt.Errorf("%w, and nothing was changed: try another one, or go on without a cover", err)
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, errors.New("cover_url is not an image, and nothing was changed: try another one, or go on without a cover")
	}
	url, err := l.Images.Save(ctx, data)
	if err != nil {
		slog.Error("the MCP server could not store a cover", "error", err)
		return nil, errors.New("the cover could not be stored, and nothing was changed: go on without one")
	}
	return &newCover{url: url, crop: at, width: config.Width, height: config.Height}, nil
}

// dress gives a game its new cover, or returns errHasCover if it already has
// one. When there is no new cover, it changes the crop of the one the game has,
// if `in` is given.
func (l library) dress(game *models.Game, cover *newCover, in *cropInput) error {
	switch {
	case cover != nil && game.CoverImageURL != nil:
		return errHasCover
	case cover != nil:
		game.CoverImageURL = &cover.url
		cover.crop.apply(game, cover.width, cover.height)
		return nil
	case in != nil:
		return l.recrop(game, *in)
	default:
		return nil
	}
}
