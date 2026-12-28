package imagefile

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"image/png"

	"golang.org/x/image/draw"
)

// MaxDecodePixels caps the images the backend decodes, to reduce one (Shrink),
// convert one (Normalize) or make its thumbnails, and how many pixels it holds
// decoded at once across them all (see Budget). Decoded, a pixel takes up to
// four bytes, so this keeps the server under about 400 MiB for images however
// many are being decoded and however few bytes their files take. A cover is
// usually a fraction of it; the largest key art found online is about half.
const MaxDecodePixels = 100_000_000

// ErrTooManyPixels is returned for an image larger than MaxDecodePixels.
var ErrTooManyPixels = errors.New("the image has too many pixels to be decoded")

// Shrink re-encodes an image to take less space: scaled down so that its
// longer side is at most maxSide pixels long, then encoded as a JPEG, or as
// a PNG when it has transparency to keep (see opaque). It is for an image too heavy to
// store as it is, such as a SteamGridDB banner several times the size of the
// screen it is shown on.
//
// Unlike Normalize, it always re-encodes, which loses a little quality, and
// it reads no EXIF orientation: what it is given is artwork, not a phone
// photo.
func Shrink(ctx context.Context, budget *Budget, data []byte, maxSide int) ([]byte, error) {
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, ErrUnsupported
	}
	// Checked before decoding: the header alone says how much memory the
	// pixels would take.
	if config.Width*config.Height > MaxDecodePixels {
		return nil, ErrTooManyPixels
	}

	release, err := budget.Acquire(ctx, config.Width*config.Height)
	if err != nil {
		return nil, err
	}
	defer release()

	src, err := Decode(data)
	if err != nil {
		return nil, err
	}
	out, _, err := encode(fitInside(src, maxSide), opaque(src))
	return out, err
}

// fitInside scales img down so that its longer side is at most maxSide
// pixels long, or returns it as it is when it already is.
func fitInside(img image.Image, maxSide int) image.Image {
	bounds := img.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	longer := max(width, height)
	if longer <= maxSide {
		return img
	}
	scaled := image.NewRGBA(image.Rect(0, 0,
		max(1, (width*maxSide+longer/2)/longer),
		max(1, (height*maxSide+longer/2)/longer),
	))
	draw.CatmullRom.Scale(scaled, scaled.Bounds(), img, bounds, draw.Src, nil)
	return scaled
}

// minOpacity is the alpha from which a pixel passes for opaque: 90%, a
// difference no one sees. SteamGridDB has banners with a few pixels like that
// along an edge, left over from how they were exported.
const minOpacity = 0xffff * 9 / 10

// opaque reports whether img has no transparency worth keeping, which is
// what decides between a JPEG and a PNG.
func opaque(img image.Image) bool {
	if o, ok := img.(interface{ Opaque() bool }); ok && o.Opaque() {
		return true
	}
	pixels, ok := img.(image.RGBA64Image)
	if !ok {
		return false
	}
	bounds := img.Bounds()
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			if pixels.RGBA64At(x, y).A < minOpacity {
				return false
			}
		}
	}
	return true
}

// encode writes img as a JPEG when it is opaque, or as a PNG otherwise, and
// returns the extension it is stored under.
func encode(img image.Image, opaque bool) ([]byte, string, error) {
	var buf bytes.Buffer
	if opaque {
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: jpegQuality}); err != nil {
			return nil, "", err
		}
		return buf.Bytes(), stored[JPEG].ext, nil
	}
	encoder := png.Encoder{CompressionLevel: png.BestCompression}
	if err := encoder.Encode(&buf, img); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), stored[PNG].ext, nil
}
