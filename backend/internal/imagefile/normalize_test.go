package imagefile

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"math/rand/v2"
	"path/filepath"
	"testing"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// testMaxSide is the limit the tests store images under, the default one.
const testMaxSide = 3840

// rect is a width x height image of one colour.
func rect(width, height int, c color.NRGBA) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := range height {
		for x := range width {
			img.SetNRGBA(x, y, c)
		}
	}
	return img
}

// noise is a size x size image of random pixels, which no PNG compresses:
// heavy for its size, the way a screenshot saved losslessly is.
func noise(size int, alpha uint8) *image.NRGBA {
	random := rand.New(rand.NewPCG(1, 2))
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	for i := 0; i < len(img.Pix); i += 4 {
		img.Pix[i], img.Pix[i+1], img.Pix[i+2] = uint8(random.Uint32()), uint8(random.Uint32()), uint8(random.Uint32())
		img.Pix[i+3] = alpha
	}
	return img
}

// withOrientation inserts an EXIF segment carrying only an Orientation tag
// right after the JPEG's start-of-image marker, as a camera would write it.
func withOrientation(data []byte, orientation byte) []byte {
	tiff := []byte{
		'M', 'M', 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, // header, IFD0 at 8
		0x00, 0x01, // one entry
		0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00,
		0x00, 0x00, 0x00, 0x00, // no next IFD
	}
	payload := append([]byte("Exif\x00\x00"), tiff...)
	length := len(payload) + 2
	segment := append([]byte{0xff, 0xe1, byte(length >> 8), byte(length)}, payload...)

	out := append([]byte{}, data[:2]...)
	out = append(out, segment...)
	return append(out, data[2:]...)
}

func decodedSize(t *testing.T, data []byte) (int, int) {
	t.Helper()
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("reading the result: %v", err)
	}
	return config.Width, config.Height
}

func TestNormalizeScalesDownAnImageLargerThanTheCap(t *testing.T) {
	data, ext, err := Normalize(context.Background(), nil, encodeJPEG(t, rect(testMaxSide*2, 100, red)), testMaxSide)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if ext != ".jpg" {
		t.Errorf("ext = %q, want .jpg", ext)
	}
	if width, height := decodedSize(t, data); width != testMaxSide || height != 50 {
		t.Errorf("stored at %dx%d, want %dx50", width, height, testMaxSide)
	}
}

// Scaling a phone photo down drops its EXIF, so the turn it asks for is
// applied to the pixels.
func TestNormalizeTurnsAPhotoItScalesDown(t *testing.T) {
	photo := withOrientation(encodeJPEG(t, rect(testMaxSide*2, testMaxSide, red)), 6)
	data, _, err := Normalize(context.Background(), nil, photo, testMaxSide)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if width, height := decodedSize(t, data); width != testMaxSide/2 || height != testMaxSide {
		t.Errorf("stored at %dx%d, want it upright at %dx%d", width, height, testMaxSide/2, testMaxSide)
	}
}

func TestNormalizeTurnsAHeavyOpaquePNGIntoAJPEG(t *testing.T) {
	original := encodePNG(t, noise(700, 255))
	if len(original) <= heavyPNG {
		t.Fatalf("the test PNG is %d bytes, not heavy enough", len(original))
	}
	data, ext, err := Normalize(context.Background(), nil, original, testMaxSide)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if ext != ".jpg" || Sniff(data) != JPEG {
		t.Fatalf("got %s bytes as %q, want a JPEG as .jpg", Sniff(data), ext)
	}
	if width, height := decodedSize(t, data); width != 700 || height != 700 {
		t.Errorf("stored at %dx%d, want its own 700x700", width, height)
	}
}

func TestNormalizeKeepsAHeavyPNGWithTransparency(t *testing.T) {
	original := encodePNG(t, noise(700, 128))
	data, ext, err := Normalize(context.Background(), nil, original, testMaxSide)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if ext != ".png" || !bytes.Equal(data, original) {
		t.Error("a PNG with transparency was re-encoded instead of kept as it was")
	}
}

func TestNormalizeKeepsALightOpaquePNG(t *testing.T) {
	original := encodePNG(t, square(64, red))
	data, _, err := Normalize(context.Background(), nil, original, testMaxSide)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if !bytes.Equal(data, original) {
		t.Error("a small PNG was re-encoded instead of kept as it was")
	}
}

// A large image waits until the pixels being decoded leave it room, while a
// small one goes through beside another.
func TestBudgetMakesALargeImageWait(t *testing.T) {
	ctx := context.Background()
	budget := NewBudget()

	release, err := budget.Acquire(ctx, MaxDecodePixels/2)
	if err != nil {
		t.Fatal(err)
	}
	small, err := budget.Acquire(ctx, 1000)
	if err != nil {
		t.Fatalf("a small image waited: %v", err)
	}
	small()

	waiting, cancel := context.WithTimeout(ctx, 50*time.Millisecond)
	defer cancel()
	if _, err := budget.Acquire(waiting, MaxDecodePixels); err == nil {
		t.Fatal("a large image was let through while half the budget was taken")
	}

	release()
	large, err := budget.Acquire(ctx, MaxDecodePixels)
	if err != nil {
		t.Fatalf("a large image waited with the budget free: %v", err)
	}
	large()
}

func TestNormalizeStoredScalesDownAnOversizedCover(t *testing.T) {
	ctx := context.Background()
	db := testsupport.NewDatabase(t)
	dir := t.TempDir()

	users := repository.NewUserRepository(db)
	user := &models.User{Username: "ana", PasswordHash: "not a real hash"}
	if err := users.Create(ctx, user); err != nil {
		t.Fatalf("creating the account: %v", err)
	}

	bigData := encodeJPEG(t, rect(testMaxSide*2, 100, red))
	bigName := Name(bigData, ".jpg")
	store(t, dir, bigName, bigData)
	cover := URLPrefix + bigName
	game := &models.Game{Title: "Path of Exile 2", Status: models.StatusPlaying, CoverImageURL: &cover}
	if err := repository.NewGameRepository(db, user.ID).Create(ctx, game, repository.GameRelations{}); err != nil {
		t.Fatalf("creating the game: %v", err)
	}
	// A deleted game kept for restoring, with the same cover.
	kept := &models.DeletedItem{UserID: user.ID, Kind: models.DeletedGame, Name: "Path of Exile",
		ImageURL: &cover, DeletedAt: time.Now(), Snapshot: []byte("{}")}
	if err := db.Create(kept).Error; err != nil {
		t.Fatalf("keeping a deleted game: %v", err)
	}

	report, err := NormalizeStored(ctx, db, nil, dir, []string{bigName}, testMaxSide, false)
	if err != nil {
		t.Fatalf("NormalizeStored: %v", err)
	}
	if len(report.Converted) != 1 {
		t.Fatalf("converted %d images, want the oversized one", len(report.Converted))
	}
	conversion := report.Converted[0]
	if conversion.ToSize >= conversion.FromSize || conversion.Games != 2 {
		t.Errorf("conversion = %+v, want a smaller file and both games moved to it", conversion)
	}

	var after models.Game
	if err := db.First(&after, game.ID).Error; err != nil {
		t.Fatalf("reading the game: %v", err)
	}
	if after.CoverImageURL == nil || *after.CoverImageURL != URLPrefix+conversion.To {
		t.Errorf("cover = %v, want %s", after.CoverImageURL, URLPrefix+conversion.To)
	}
	var keptAfter models.DeletedItem
	if err := db.First(&keptAfter, kept.ID).Error; err != nil {
		t.Fatalf("reading the deleted game: %v", err)
	}
	if keptAfter.ImageURL == nil || *keptAfter.ImageURL != URLPrefix+conversion.To {
		t.Errorf("deleted game's cover = %v, want %s", keptAfter.ImageURL, URLPrefix+conversion.To)
	}
	if exists(filepath.Join(dir, bigName)) {
		t.Error("the oversized file was left behind")
	}

	// Run again, it finds nothing left to do.
	again, err := NormalizeStored(ctx, db, nil, dir, []string{conversion.To}, testMaxSide, false)
	if err != nil {
		t.Fatalf("running again: %v", err)
	}
	if len(again.Converted) != 0 {
		t.Errorf("running again converted %v, want nothing", again.Converted)
	}
}

// A PNG drawn in a palette (flat colours, hard edges) stays one, however
// heavy, rather than being blurred by a JPEG.
func TestNormalizeKeepsAHeavyPalettedPNG(t *testing.T) {
	palette := make(color.Palette, 256)
	for i := range palette {
		palette[i] = color.NRGBA{R: uint8(i), G: uint8(255 - i), B: uint8(i * 7), A: 255}
	}
	img := image.NewPaletted(image.Rect(0, 0, 1100, 1100), palette)
	random := rand.New(rand.NewPCG(3, 4))
	for i := range img.Pix {
		img.Pix[i] = uint8(random.Uint32())
	}
	original := encodePNG(t, img)
	if len(original) <= heavyPNG {
		t.Fatalf("the test PNG is %d bytes, not heavy enough", len(original))
	}
	data, _, err := Normalize(context.Background(), nil, original, testMaxSide)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if !bytes.Equal(data, original) {
		t.Error("a paletted PNG was re-encoded instead of kept as it was")
	}
}

// A JPEG saved at a low quality can come out heavier scaled down than it
// went in, and is then kept as it was.
func TestNormalizeNeverStoresSomethingHeavier(t *testing.T) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, noise(testMaxSide+400, 255).SubImage(image.Rect(0, 0, testMaxSide+400, 60)), &jpeg.Options{Quality: 5}); err != nil {
		t.Fatal(err)
	}
	original := buf.Bytes()
	data, _, err := Normalize(context.Background(), nil, original, testMaxSide)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if !bytes.Equal(data, original) {
		t.Errorf("stored %d bytes in place of the %d given", len(data), len(original))
	}
}

// With no limit set, a large image keeps its resolution.
func TestNormalizeKeepsTheResolutionWithNoLimit(t *testing.T) {
	original := encodeJPEG(t, rect(testMaxSide*2, 100, red))
	data, _, err := Normalize(context.Background(), nil, original, 0)
	if err != nil {
		t.Fatalf("Normalize: %v", err)
	}
	if !bytes.Equal(data, original) {
		t.Error("an image was scaled down with no limit set")
	}
}

// Scaling takes more memory than the image itself does, and has to count.
func TestScalingPixels(t *testing.T) {
	cover := image.Config{Width: 3840, Height: 2160}
	if got, want := ScalingPixels(cover, 640, 2160), 8*1137*2160; got != want {
		t.Errorf("a 4K cover's thumbnail = %d, want %d", got, want)
	}
	if got := ScalingPixels(cover, 3840, 3840); got != 0 {
		t.Errorf("an image that is not scaled = %d, want 0", got)
	}
}
