package mcpserver

import (
	"fmt"
	"image"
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
