package mcpserver

import (
	"errors"
	"fmt"
	"image"
	"log/slog"
	"math"
	"strconv"

	"github.com/mperezfo/gamelog/internal/models"
)

// crop is the part of a cover that the app's lists show, as an assistant reads
// it: the centre of the crop, from 0 to 1 along each side of the image, and the
// zoom, from 1 (the largest 3:4 crop that fits in the image) to 3.
//
// A game does not store that centre. It stores where the crop is within the room
// it has to move, from 0 (against the left or top edge) to 1 (against the right
// or bottom edge), like object-position in CSS (see focalOf and centreOf in the
// frontend's CoverCropEditor).
type crop struct{ x, y, zoom float64 }

// cropSize returns the fractions of an image's width and height that its crop
// takes.
func cropSize(width, height int, zoom float64) (w, h float64) {
	shape := float64(width) / float64(height)
	return min(portraitShape/shape, 1) / zoom, min(shape/portraitShape, 1) / zoom
}

// cropOf returns the crop of a game's cover. width and height are the size of
// the cover image.
func cropOf(game *models.Game, width, height int) crop {
	zoom := valueOr(game.CoverZoom, 1)
	w, h := cropSize(width, height, zoom)
	centre := func(moved *float64, shown float64) float64 { return (1-shown)*valueOr(moved, 0.5) + shown/2 }
	return crop{x: centre(game.CoverFocalX, w), y: centre(game.CoverFocalY, h), zoom: zoom}
}

func valueOr(value *float64, other float64) float64 {
	if value == nil {
		return other
	}
	return *value
}

// apply sets the crop of a game's cover. width and height are the size of the
// cover image. The crop stays inside the image, so its middle may not be the
// point asked for: at zoom 1, for example, the crop of a wide cover cannot move
// up or down.
//
// The largest crop, in the middle of the image, is what a cover without a crop
// shows. As in the app, nothing is stored for it.
func (c crop) apply(game *models.Game, width, height int) {
	w, h := cropSize(width, height, c.zoom)
	moved := func(at, shown float64) *float64 {
		along := 0.5
		if shown < 1 {
			along = min(max((at-shown/2)/(1-shown), 0), 1)
		}
		return &along
	}
	game.CoverFocalX, game.CoverFocalY, game.CoverZoom = moved(c.x, w), moved(c.y, h), nil
	if c.zoom > 1 {
		game.CoverZoom = &c.zoom
	} else if isMiddle(*game.CoverFocalX) && isMiddle(*game.CoverFocalY) {
		game.CoverFocalX, game.CoverFocalY = nil, nil
	}
}

// isMiddle reports whether a stored position is in the middle, to the three
// decimals that an assistant reads.
func isMiddle(at float64) bool { return math.Abs(at-0.5) < 0.0005 }

// box returns the rectangle that the crop covers in an image with the given
// bounds.
func (c crop) box(bounds image.Rectangle) image.Rectangle {
	width, height := bounds.Dx(), bounds.Dy()
	w, h := cropSize(width, height, c.zoom)
	along := func(at float64, length int) int { return int(math.Round(at * float64(length))) }
	return image.Rect(along(c.x-w/2, width), along(c.y-h/2, height), along(c.x+w/2, width), along(c.y+h/2, height)).
		Add(bounds.Min).Intersect(bounds)
}

// String gives the numbers with at most three decimals: a thousandth of a cover
// is less than a pixel on the screen.
func (c crop) String() string {
	short := func(value float64) string {
		return strconv.FormatFloat(math.Round(value*1000)/1000, 'f', -1, 64)
	}
	return fmt.Sprintf("x %s, y %s, zoom %s", short(c.x), short(c.y), short(c.zoom))
}

// maxZoom is the largest zoom that an assistant can give a crop, the same as in
// the app.
const maxZoom = 3

// cropInput is a crop as an assistant gives it.
type cropInput struct {
	X    *float64 `json:"x,omitempty" jsonschema:"The point of the image to put in the middle of the crop: from 0 (left) to 1 (right)."`
	Y    *float64 `json:"y,omitempty" jsonschema:"The same point, from 0 (top) to 1 (bottom)."`
	Zoom *float64 `json:"zoom,omitempty" jsonschema:"From 1 (the largest crop) to 3. Only zoom in when the subject would be too small to recognise."`
}

// over returns a copy of the crop `at` in which the values that the assistant
// gives replace the old ones. It returns an error if none is given or one is out
// of range.
func (in cropInput) over(at crop) (crop, error) {
	if in == (cropInput{}) {
		return crop{}, errors.New("cover_crop is empty: give x, y or zoom")
	}
	for _, side := range []struct {
		name  string
		value *float64
	}{{"x", in.X}, {"y", in.Y}} {
		if side.value != nil && (*side.value < 0 || *side.value > 1) {
			return crop{}, fmt.Errorf("%s in cover_crop must be between 0 and 1, but it was %v", side.name, *side.value)
		}
	}
	if in.Zoom != nil && (*in.Zoom < 1 || *in.Zoom > maxZoom) {
		return crop{}, fmt.Errorf("zoom in cover_crop must be between 1 and %d, but it was %v", maxZoom, *in.Zoom)
	}
	return crop{x: valueOr(in.X, at.x), y: valueOr(in.Y, at.y), zoom: valueOr(in.Zoom, at.zoom)}, nil
}

// recrop changes the crop of the cover a game has.
func (l library) recrop(game *models.Game, in cropInput) error {
	if game.CoverImageURL == nil {
		return errors.New("the game has no cover to crop: to give it one, send cover_crop together with a cover_url from search_covers")
	}
	_, size, err := l.coverOf(game)
	if err != nil {
		slog.Warn("the MCP server could not read a cover to crop it", "cover", *game.CoverImageURL, "error", err)
		return errors.New("the cover could not be read, and nothing was changed")
	}
	at, err := in.over(cropOf(game, size.Width, size.Height))
	if err != nil {
		return err
	}
	at.apply(game, size.Width, size.Height)
	return nil
}

// cropped returns the crop of a game's cover as text, or an empty string if the
// game has no cover or the cover cannot be read.
func (l library) cropped(game *models.Game) string {
	if game.CoverImageURL == nil {
		return ""
	}
	_, size, err := l.coverOf(game)
	if err != nil {
		return ""
	}
	return cropOf(game, size.Width, size.Height).String()
}
