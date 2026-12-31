package mcpserver

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/jpeg"
	"log/slog"
	"sync"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
)

const (
	// maxViewed is the maximum number of covers in one answer. Some assistants
	// limit an answer to about 150,000 characters, and four covers of this size
	// and quality take about 80,000 on average.
	maxViewed   = 4
	viewSide    = 360
	viewQuality = 75
	// cutBrightness is how much of its brightness the part outside the crop
	// keeps, from 0 to 1.
	cutBrightness = 0.35
)

// --- view_covers ---

type viewCoversInput struct {
	Games    []string `json:"games" jsonschema:"1 to 4 games, each by its slug, as list_games gives it, or by its exact title."`
	ShowCrop bool     `json:"show_crop,omitempty" jsonschema:"Darken the part of each cover that the lists cut off."`
}

// viewed is a cover as an assistant sees it.
type viewed struct {
	game *models.Game
	crop crop
	data []byte
	err  error
}

// viewCovers answers with images and text, so it has no structured output. A
// game whose cover cannot be shown does not keep the others from being shown.
func (l library) viewCovers(ctx context.Context, _ *mcp.CallToolRequest, in viewCoversInput) (*mcp.CallToolResult, any, error) {
	if len(in.Games) == 0 {
		return nil, nil, errors.New("say which games: their slugs or their titles")
	}
	if len(in.Games) > maxViewed {
		return nil, nil, fmt.Errorf("%d games are too many for one call: ask for %d at most, and call view_covers again for the rest", len(in.Games), maxViewed)
	}

	covers := make([]viewed, len(in.Games))
	var wait sync.WaitGroup
	for i, ref := range in.Games {
		wait.Go(func() { covers[i] = l.view(ctx, ref, in.ShowCrop) })
	}
	wait.Wait()

	var content []mcp.Content
	var failed []error
	for _, cover := range covers {
		if cover.err != nil {
			failed = append(failed, cover.err)
			continue
		}
		content = append(content,
			&mcp.TextContent{Text: fmt.Sprintf("%s (%s). Crop: %s", cover.game.Title, cover.game.Slug, cover.crop)},
			imageContent(cover.data))
	}
	if len(content) == 0 {
		return nil, nil, errors.Join(failed...)
	}
	for _, err := range failed {
		content = append(content, &mcp.TextContent{Text: "Not shown: " + err.Error()})
	}
	return &mcp.CallToolResult{Content: content}, nil, nil
}

// view returns the cover of the game that an assistant names, or the reason why
// it cannot be shown.
func (l library) view(ctx context.Context, ref string, showCrop bool) viewed {
	game, err := l.findGame(ctx, ref)
	if err != nil {
		return viewed{err: err}
	}
	if game.CoverImageURL == nil {
		return viewed{err: fmt.Errorf("%q has no cover", game.Title)}
	}
	data, at, err := l.picture(ctx, game, showCrop)
	if err != nil {
		slog.Warn("the MCP server could not show a cover", "cover", *game.CoverImageURL, "error", err)
		return viewed{err: fmt.Errorf("the cover of %q could not be read", game.Title)}
	}
	return viewed{game: game, crop: at, data: data}
}

// picture returns a game's cover as a small JPEG, and its crop.
func (l library) picture(ctx context.Context, game *models.Game, showCrop bool) ([]byte, crop, error) {
	data, size, err := l.coverOf(game)
	if err != nil {
		return nil, crop{}, err
	}
	at := cropOf(game, size.Width, size.Height)

	data, err = imagefile.Shrink(ctx, l.Images.Budget, data, viewSide)
	if err != nil {
		return nil, crop{}, err
	}
	small, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, crop{}, err
	}
	// A JPEG has no transparency, so the cover is drawn over grey, on which both
	// a white logo and a black one can be seen. A PNG would keep the
	// transparency, but take several times the space.
	canvas := image.NewRGBA(small.Bounds())
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(color.Gray{Y: 0x80}), image.Point{}, draw.Src)
	draw.Draw(canvas, canvas.Bounds(), small, small.Bounds().Min, draw.Over)
	if showCrop {
		darkenAround(canvas, at.box(canvas.Bounds()))
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, canvas, &jpeg.Options{Quality: viewQuality}); err != nil {
		return nil, crop{}, err
	}
	return out.Bytes(), at, nil
}

// coverOf reads the image of a game's cover, and its size.
func (l library) coverOf(game *models.Game) ([]byte, image.Config, error) {
	data, err := l.Images.Read(*game.CoverImageURL)
	if err != nil {
		return nil, image.Config{}, err
	}
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	return data, size, err
}

// darkenAround darkens what is outside the box, and draws a white line around
// the box: on a dark cover, the darkening alone may not be visible.
func darkenAround(img *image.RGBA, box image.Rectangle) {
	line := box.Inset(-1)
	bounds := img.Bounds()
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			at := image.Pt(x, y)
			switch {
			case at.In(box):
			case at.In(line):
				img.SetRGBA(x, y, color.RGBA{0xff, 0xff, 0xff, 0xff})
			default:
				c := img.RGBAAt(x, y)
				img.SetRGBA(x, y, color.RGBA{dim(c.R), dim(c.G), dim(c.B), 0xff})
			}
		}
	}
}

func dim(channel uint8) uint8 { return uint8(float64(channel) * cutBrightness) }
