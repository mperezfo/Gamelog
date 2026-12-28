package handlers

import (
	"bytes"
	"context"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"golang.org/x/image/draw"

	// image.DecodeConfig below knows every format imagefile can read,
	// AVIF and WebP included, because importing it registers them.
	"github.com/mperezfo/gamelog/internal/imagefile"
)

// thumbnailSizes is every size GET /api/images/{name}?size= accepts, as the
// length in pixels of the shorter side of what it serves. The shorter side
// rather than the width: covers are cropped with object-fit: cover into
// portrait, square and landscape frames alike, and whichever frame it is,
// the shorter side is the one that has to fill it.
var thumbnailSizes = map[string]int{
	// Row icons, search results, the calendar and avatars: at most 64 CSS
	// pixels on a side, on a screen of up to 2.5x density.
	"sm": 160,
	// Cover cards and the board's landscape cards, up to about 250 CSS
	// pixels on the shorter side.
	"md": 640,
	// The game panel's banner, 384 CSS pixels tall, on a phone of up to 3x
	// density. In place of the original, which can be tens of megapixels:
	// enough to make the panel stutter on a phone while it decodes.
	"lg": 1200,
}

// thumbnailQuality is the JPEG quality thumbnails are encoded at. Past 80
// the files grow quickly for a difference nobody sees at card size.
const thumbnailQuality = 80

// imageStore is where uploaded images live, and the thumbnails made from
// them on the first request for each size.
type imageStore struct {
	dir string
	// slots bounds how many thumbnails are being made at once, one a CPU:
	// the first visit to a library asks for hundreds of them together.
	slots chan struct{}
	// budget bounds the memory they take (see imagefile.Budget): a 4K cover
	// is over 30 MiB once decoded, and the largest the backend decodes ten
	// times that.
	budget *imagefile.Budget
}

func newImageStore(dir string, budget *imagefile.Budget) *imageStore {
	return &imageStore{dir: dir, slots: make(chan struct{}, runtime.NumCPU()), budget: budget}
}

// thumbnailPath returns the file to serve for name at size, making it first
// if this is the first request for it. An original that is already no
// bigger than size is served as it is: a thumbnail is never upscaled.
func (s *imageStore) thumbnailPath(ctx context.Context, name, size string) (string, error) {
	original := filepath.Join(s.dir, name)
	stem := strings.TrimSuffix(name, filepath.Ext(name))
	thumbDir := filepath.Join(s.dir, "thumbs", size)

	if path, ok := existingThumbnail(thumbDir, stem); ok {
		return path, nil
	}

	file, err := os.Open(original)
	if err != nil {
		return "", err
	}
	config, _, err := image.DecodeConfig(file)
	file.Close()
	if err != nil || min(config.Width, config.Height) <= thumbnailSizes[size] ||
		config.Width*config.Height > imagefile.MaxDecodePixels {
		// Nothing to gain from a thumbnail, a file the decoder does not
		// understand, which the browser may still manage to show, or one
		// too large to decode here without risking the server's memory.
		return original, nil
	}

	s.slots <- struct{}{}
	defer func() { <-s.slots }()
	release, err := s.budget.Acquire(ctx, config.Width*config.Height+
		imagefile.ScalingPixels(config, thumbnailSizes[size], min(config.Width, config.Height)))
	if err != nil {
		return "", err
	}
	defer release()

	// Another request may have made it while this one waited for a slot.
	if path, ok := existingThumbnail(thumbDir, stem); ok {
		return path, nil
	}

	data, err := os.ReadFile(original)
	if err != nil {
		return "", fmt.Errorf("reading %s: %w", name, err)
	}
	encoded, ext, err := makeThumbnail(data, thumbnailSizes[size])
	if err != nil {
		slog.Warn("serving the original in place of a thumbnail", "image", name, "size", size, "error", err)
		return original, nil
	}

	path := filepath.Join(thumbDir, stem+ext)
	if err := imagefile.WriteFile(path, bytes.NewReader(encoded)); err != nil {
		return "", err
	}
	return path, nil
}

// existingThumbnail looks for a thumbnail already made from stem, in either
// of the two formats makeThumbnail produces.
func existingThumbnail(thumbDir, stem string) (string, bool) {
	for _, ext := range []string{".jpg", ".png"} {
		path := filepath.Join(thumbDir, stem+ext)
		if _, err := os.Stat(path); err == nil {
			return path, true
		}
	}
	return "", false
}

// makeThumbnail scales an image down so its shorter side is short pixels
// long, and returns it encoded along with the extension it should be stored
// under: JPEG for an opaque image (see imagefile.Opaque), PNG for one with
// transparency to keep.
// An animated GIF becomes its first frame.
func makeThumbnail(data []byte, short int) ([]byte, string, error) {
	src, err := imagefile.Decode(data)
	if err != nil {
		return nil, "", err
	}

	bounds := src.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	shorter := min(width, height)
	scaledWidth := max(1, (width*short+shorter/2)/shorter)
	scaledHeight := max(1, (height*short+shorter/2)/shorter)

	scaled := image.NewRGBA(image.Rect(0, 0, scaledWidth, scaledHeight))
	draw.CatmullRom.Scale(scaled, scaled.Bounds(), src, bounds, draw.Src, nil)
	// Rotating the thumbnail rather than the original: it is the same
	// rotation, done on a fraction of the pixels.
	result := imagefile.Orient(scaled, imagefile.JPEGOrientation(data))

	var buf bytes.Buffer
	if imagefile.Opaque(src) {
		if err := jpeg.Encode(&buf, result, &jpeg.Options{Quality: thumbnailQuality}); err != nil {
			return nil, "", fmt.Errorf("encoding the thumbnail: %w", err)
		}
		return buf.Bytes(), ".jpg", nil
	}
	if err := png.Encode(&buf, result); err != nil {
		return nil, "", fmt.Errorf("encoding the thumbnail: %w", err)
	}
	return buf.Bytes(), ".png", nil
}
