package handlers_test

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/config"
	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/router"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// imagesRouter is newRouter with an images directory of its own, which the
// tests convert and delete images in. It stores images at any resolution.
func imagesRouter(t *testing.T, db *gorm.DB) (handler http.Handler, dir string) {
	t.Helper()

	dir = t.TempDir()
	cfg := config.Config{SessionLifetime: testSessionLifetime, ImagesDir: dir,
		ImageMaxSize: config.DefaultImageMaxSizeMiB << 20}
	bare := router.New(cfg, db, newAuthService(db), handlers.Sources{}, "test")
	return signedIn(t, bare, db, "player", false), dir
}

// uploadWide stores an image wide enough to be shrunk, and returns its URL.
// Each height makes a different image.
func uploadWide(t *testing.T, handler http.Handler, height int) string {
	t.Helper()

	var data bytes.Buffer
	if err := jpeg.Encode(&data, image.NewGray(image.Rect(0, 0, 7680, height)), nil); err != nil {
		t.Fatalf("encoding the test JPEG: %v", err)
	}
	uploaded := uploadFile(t, handler, data.Bytes(), "wide.jpg", "image/jpeg")
	expectStatus(t, uploaded, http.StatusCreated, "uploading a wide image")
	var stored struct {
		URL string `json:"url"`
	}
	decode(t, uploaded, &stored)
	return stored.URL
}

// shrink converts the image at url as the server menu does, and returns the
// URL it has afterwards.
func shrink(t *testing.T, db *gorm.DB, dir, url string) string {
	t.Helper()

	report, err := imagefile.NormalizeStored(
		context.Background(), db, nil, dir, []string{filepath.Base(url)}, 3840, false)
	if err != nil {
		t.Fatalf("shrinking the images: %v", err)
	}
	if len(report.Converted) != 1 {
		t.Fatalf("converted %d images, want 1", len(report.Converted))
	}
	return imagefile.URLPrefix + report.Converted[0].To
}

func deleteImage(t *testing.T, dir, url string) {
	t.Helper()

	if err := os.Remove(filepath.Join(dir, filepath.Base(url))); err != nil {
		t.Fatalf("deleting an image: %v", err)
	}
}

// expectImage checks the image a record points at, "" for none.
func expectImage(t *testing.T, got *string, want, context string) {
	t.Helper()

	url := ""
	if got != nil {
		url = *got
	}
	if url != want {
		t.Errorf("%s: image = %q, want %q", context, url, want)
	}
}

// A tab opened before the images were shrunk saves a game with the old name
// of its cover, whose file is gone.
func TestSavingAGameKeepsItsCoverWhenTheOneSentIsMissing(t *testing.T) {
	db := testsupport.NewDatabase(t)
	handler, dir := imagesRouter(t, db)

	oldCover := uploadWide(t, handler, 100)
	body := map[string]any{"title": "Celeste", "status": models.StatusPlayed, "position": 1, "cover_image_url": oldCover}
	created := request(t, handler, http.MethodPost, "/api/games", body)
	expectStatus(t, created, http.StatusCreated, "creating the game")
	var game models.Game
	decode(t, created, &game)

	save := func(cover any, context string) models.Game {
		t.Helper()
		body["cover_image_url"] = cover
		saved := request(t, handler, http.MethodPut, itemPath("/api/games", game.ID), body)
		expectStatus(t, saved, http.StatusOK, context)
		var after models.Game
		decode(t, saved, &after)
		return after
	}

	newCover := shrink(t, db, dir, oldCover)
	body["score"], body["cover_focal_x"], body["cover_zoom"] = 9.5, 0.25, 2
	after := save(oldCover, "saving with the old name")
	expectImage(t, after.CoverImageURL, newCover, "saving with the old name")
	if after.Score == nil || *after.Score != 9.5 {
		t.Errorf("score = %v, want the 9.5 sent", after.Score)
	}
	if after.CoverFocalX == nil || *after.CoverFocalX != 0.25 || after.CoverZoom == nil || *after.CoverZoom != 2 {
		t.Errorf("crop = %v at zoom %v, want the one sent", after.CoverFocalX, after.CoverZoom)
	}

	patched := request(t, handler, http.MethodPatch, itemPath("/api/games", game.ID), map[string]any{"cover_image_url": oldCover})
	expectStatus(t, patched, http.StatusOK, "changing only the cover, with the old name")
	decode(t, patched, &game)
	expectImage(t, game.CoverImageURL, newCover, "changing only the cover, with the old name")

	other := uploadWide(t, handler, 200)
	expectImage(t, save(other, "saving another cover").CoverImageURL, other, "saving another cover")

	deleteImage(t, dir, other)
	expectImage(t, save(oldCover, "saving with both files gone").CoverImageURL, other, "saving with both files gone")

	external := "https://example.com/cover.jpg"
	expectImage(t, save(external, "saving an external cover").CoverImageURL, external, "saving an external cover")

	expectImage(t, save(nil, "removing the cover").CoverImageURL, "", "removing the cover")
	expectImage(t, save(oldCover, "saving with no cover to keep").CoverImageURL, "", "saving with no cover to keep")
}

// A document exported before the images were shrunk names the cover by its old
// name too.
func TestImportKeepsACoverWhenTheOneInTheDocumentIsMissing(t *testing.T) {
	db := testsupport.NewDatabase(t)
	handler, dir := imagesRouter(t, db)

	oldCover := uploadWide(t, handler, 100)
	importCover := func(cover any, score float64, want, context string) service.ImportReport {
		t.Helper()
		report := importLibrary(t, handler, "/api/import", map[string]any{
			"games": []map[string]any{{"title": "Celeste", "score": score, "cover_image_url": cover}},
		})
		game := listGames(t, handler)[0]
		expectImage(t, game.CoverImageURL, want, context)
		if game.Score == nil || *game.Score != score {
			t.Errorf("%s: score = %v, want %v", context, game.Score, score)
		}
		return report
	}

	importCover(oldCover, 7, oldCover, "importing a new game")
	newCover := shrink(t, db, dir, oldCover)
	if report := importCover(oldCover, 8, newCover, "importing the old name"); len(report.Warnings) != 1 {
		t.Errorf("warnings = %+v, want one about the cover", report.Warnings)
	}
	other := uploadWide(t, handler, 200)
	importCover(other, 9, other, "importing another cover")
	importCover("", 10, "", "importing no cover")
}

// The same for the picture of an account.
func TestSavingAProfileKeepsItsPictureWhenTheOneSentIsMissing(t *testing.T) {
	db := testsupport.NewDatabase(t)
	handler, dir := imagesRouter(t, db)

	save := func(name string, picture any, context string) models.User {
		t.Helper()
		saved := request(t, handler, http.MethodPut, "/api/auth/profile", map[string]any{"name": name, "avatar_url": picture})
		expectStatus(t, saved, http.StatusOK, context)
		var after models.User
		decode(t, saved, &after)
		return after
	}

	oldPicture := uploadWide(t, handler, 100)
	expectImage(t, save("Player", oldPicture, "setting a picture").AvatarURL, oldPicture, "setting a picture")

	newPicture := shrink(t, db, dir, oldPicture)
	after := save("Player One", oldPicture, "saving with the old name")
	expectImage(t, after.AvatarURL, newPicture, "saving with the old name")
	if after.Name != "Player One" {
		t.Errorf("name = %q, want the one sent", after.Name)
	}

	deleteImage(t, dir, newPicture)
	expectImage(t, save("Player", oldPicture, "saving with both files gone").AvatarURL, newPicture, "saving with both files gone")

	expectImage(t, save("Player", nil, "removing the picture").AvatarURL, "", "removing the picture")
}
