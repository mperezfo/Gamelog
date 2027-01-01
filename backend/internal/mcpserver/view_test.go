package mcpserver_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"slices"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/mperezfo/gamelog/internal/mcpserver"
	"github.com/mperezfo/gamelog/internal/models"
)

// viewCovers calls view_covers, and returns its texts and its images.
func viewCovers(t *testing.T, session *mcp.ClientSession, args map[string]any) (texts []string, images []image.Image) {
	t.Helper()
	result, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "view_covers", Arguments: args})
	if err != nil {
		t.Fatal(err)
	}
	for _, content := range result.Content {
		switch c := content.(type) {
		case *mcp.TextContent:
			texts = append(texts, c.Text)
		case *mcp.ImageContent:
			img, format, err := image.Decode(bytes.NewReader(c.Data))
			if err != nil || format != "jpeg" || c.MIMEType != "image/jpeg" {
				t.Fatalf("showed a %s that is a %s (%v), want a JPEG", c.MIMEType, format, err)
			}
			images = append(images, img)
		}
	}
	return texts, images
}

func TestViewingCovers(t *testing.T) {
	images := storage(t)
	db, player, session := assistantOf(t, mcpserver.Options{Images: images}, models.TokenPermissions{})

	// Every cover is plain orange, so that the darkened part can be told apart
	// from the rest.
	add := func(title string, width, height int, x, y, zoom *float64) {
		t.Helper()
		img := image.NewNRGBA(image.Rect(0, 0, width, height))
		draw.Draw(img, img.Bounds(), image.NewUniform(color.NRGBA{R: 240, G: 120, A: 255}), image.Point{}, draw.Src)
		var out bytes.Buffer
		if err := png.Encode(&out, img); err != nil {
			t.Fatal(err)
		}
		url, err := images.Save(context.Background(), out.Bytes())
		if err != nil {
			t.Fatal(err)
		}
		addGame(t, db, player, models.Game{Title: title, Status: models.StatusPlayed, CoverImageURL: &url, CoverFocalX: x, CoverFocalY: y, CoverZoom: zoom}, "")
	}
	add("Wide", 1600, 900, nil, nil, nil)
	add("Moved", 1600, 900, score(0), nil, nil)
	add("Zoomed", 1600, 900, score(1), score(0), score(2))
	add("Tall", 600, 1200, nil, score(1), nil)
	gone := "/api/images/" + strings.Repeat("0", 64) + ".webp"
	addGame(t, db, player, models.Game{Title: "Gone", Status: models.StatusPlayed, CoverImageURL: &gone}, "")
	addGame(t, db, player, models.Game{Title: "Bare", Status: models.StatusPlayed}, "")

	// At zoom 1, the crop takes 0.422 of the width of a 16:9 cover and all of its
	// height, and 0.667 of the height of a 1:2 cover and all of its width. At zoom
	// 2, it takes half as much of each side.
	texts, shown := viewCovers(t, session, map[string]any{"games": []string{"wide", "Moved", "zoomed", "tall"}, "show_crop": true})
	if want := []string{
		"Wide (wide). Crop: x 0.5, y 0.5, zoom 1",
		"Moved (moved). Crop: x 0.211, y 0.5, zoom 1",
		"Zoomed (zoomed). Crop: x 0.895, y 0.25, zoom 2",
		"Tall (tall). Crop: x 0.5, y 0.667, zoom 1",
	}; !slices.Equal(texts, want) {
		t.Fatalf("said %q, want %q", texts, want)
	}
	for i, test := range []struct {
		width, height int
		in, out       image.Point
	}{
		{360, 203, image.Pt(180, 5), image.Pt(95, 100)},
		{360, 203, image.Pt(10, 100), image.Pt(160, 100)},
		{360, 203, image.Pt(320, 50), image.Pt(320, 110)},
		{180, 360, image.Pt(90, 350), image.Pt(90, 110)},
	} {
		if size := shown[i].Bounds().Size(); size != image.Pt(test.width, test.height) {
			t.Errorf("%s is shown at %v, want %dx%d", texts[i], size, test.width, test.height)
		}
		if in, out := red(shown[i], test.in), red(shown[i], test.out); in < 230 || out > 100 {
			t.Errorf("%s: inside the crop, red is %d, and outside, %d: want only the outside dark", texts[i], in, out)
		}
	}

	// No cover is darkened unless show_crop is set, and a cover that cannot be
	// shown does not keep the others from being shown.
	texts, shown = viewCovers(t, session, map[string]any{"games": []string{"bare", "wide", "gone", "nothing"}})
	if len(shown) != 1 || red(shown[0], image.Pt(5, 100)) < 230 || len(texts) != 4 ||
		!strings.Contains(texts[1], `"Bare" has no cover`) || !strings.Contains(texts[2], `"Gone" could not be read`) || !strings.Contains(texts[3], `"nothing"`) {
		t.Errorf("showed %d covers and said %q, want Wide alone, and why not the others", len(shown), texts)
	}

	for _, games := range [][]string{{}, {"bare"}, {"wide", "moved", "zoomed", "tall", "gone"}} {
		var out any
		if msg := call(t, session, "view_covers", map[string]any{"games": games}, &out); msg == "" {
			t.Errorf("viewing %q is not refused", games)
		}
	}

	var game struct {
		HasCover bool `json:"has_cover"`
	}
	for title, want := range map[string]bool{"wide": true, "bare": false} {
		if msg := call(t, session, "get_game", map[string]any{"game": title}, &game); msg != "" || game.HasCover != want {
			t.Errorf("get_game %s says has_cover %v (%s), want %v", title, game.HasCover, msg, want)
		}
	}
}

func red(img image.Image, at image.Point) uint8 {
	return color.RGBAModel.Convert(img.At(at.X, at.Y)).(color.RGBA).R
}

// TestViewingACoverWithTransparency checks that a cover with transparency is
// shown as a JPEG, over grey. As a PNG, it would take several times the space in
// the answer.
func TestViewingACoverWithTransparency(t *testing.T) {
	images := storage(t)
	db, player, session := assistantOf(t, mcpserver.Options{Images: images}, models.TokenPermissions{})
	var out bytes.Buffer
	if err := png.Encode(&out, image.NewNRGBA(image.Rect(0, 0, 400, 400))); err != nil {
		t.Fatal(err)
	}
	url, err := images.Save(context.Background(), out.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	addGame(t, db, player, models.Game{Title: "Clear", Status: models.StatusPlayed, CoverImageURL: &url}, "")
	if _, shown := viewCovers(t, session, map[string]any{"games": []string{"clear"}}); len(shown) != 1 || red(shown[0], image.Pt(100, 100)) != 0x80 {
		t.Errorf("showed %d covers, want one over grey", len(shown))
	}
}
