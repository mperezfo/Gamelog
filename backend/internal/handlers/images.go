package handlers

import (
	"context"
	"errors"
	"fmt"
	"image"
	"io"
	"net/http"
	"os"
	"path/filepath"

	"github.com/danielgtaylor/huma/v2"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/imagefile"
)

type uploadImageInput struct {
	RawBody huma.MultipartFormFiles[struct {
		// AVIF is accepted and converted (see imagefile.Normalize). The
		// declared type only gets a file this far: what it really is comes
		// from its bytes, since a browser takes it from the file name.
		File huma.FormFile `form:"file" contentType:"image/png,image/jpeg,image/webp,image/gif,image/avif" required:"true"`
	}]
}

type uploadImageOutput struct {
	Body struct {
		// URL is a path relative to the API, ready to store as a game's
		// cover_image_url and to hand straight to an <img> tag.
		URL string `json:"url" doc:"Where the stored image is served from." example:"/api/images/3f2504e...jpg"`
	}
}

type importImageInput struct {
	Body struct {
		URL string `json:"url" format:"uri" maxLength:"2048" doc:"The image to copy: the url of one of the images that search-game-images returns." example:"https://images.igdb.com/igdb/image/upload/t_original/co6bo0.jpg"`
	}
}

type getImageInput struct {
	Name string `path:"name" doc:"Filename returned by the upload." example:"3f2504e....jpg"`
	Size string `query:"size" enum:"sm,md,lg" doc:"A smaller copy whose shorter side is 160 (sm), 640 (md) or 1200 (lg) pixels long, made on the first request for it. If omitted, the original is served. An original that is already smaller is served as it is."`
}

type getImageOutput struct {
	ContentType string `header:"Content-Type"`
	// A year: the filename is content-addressed, so the same name never
	// points at different bytes and can be cached as if it never changes.
	// Private, as only a signed-in account can fetch it.
	CacheControl string `header:"Cache-Control"`
	// The original's size, whichever copy is served: the cover view shows
	// it, and reads it off a thumbnail it already has rather than download
	// the original for it.
	ImageSize string `header:"X-Image-Size" doc:"Width and height of the original image in pixels, such as 3840x2160, whichever size is served. Left out when it cannot be read."`
	Body      []byte
}

// registerImages registers cover image upload and retrieval.
//
// Notion-style external URLs are not supported here on purpose: a game's
// cover_image_url only ever points at a file this deployment has a copy of,
// so the library survives the day the original hosting page does not.
func registerImages(api huma.API, images imagefile.Storage) {
	store := newImageStore(images.Dir, images.Budget)

	huma.Register(api, huma.Operation{
		OperationID: "upload-image",
		Method:      http.MethodPost,
		Path:        "/api/images",
		Summary:     "Upload an image",
		Description: "Stores an image (a cover or a profile picture) and returns the URL to use for it, " +
			"for example as a game's cover_image_url. Uploading the same bytes twice returns the " +
			"same URL. An upload can be at most 8 MiB, or the limit the deployment sets.\n\n" +
			"A JPEG, PNG, WebP or GIF is stored as it is, with two exceptions. An image larger " +
			"than 3840 pixels on its longer side (or the limit the deployment sets) is scaled " +
			"down to that size. A PNG over 1 MiB with no visible transparency is converted to a " +
			"JPEG. Neither is done if the result would be a larger file. An AVIF is always " +
			"converted to a JPEG, or to a PNG if it has transparency. An image over 100 million " +
			"pixels is refused.",
		Tags:          []string{"Images"},
		Metadata:      auth.AllowTokens(auth.AddGames, auth.EditGames),
		DefaultStatus: http.StatusCreated,
		Errors:        []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusRequestEntityTooLarge},
		Middlewares:   huma.Middlewares{limitUpload(api, images.MaxSize, imageTooLarge(images.MaxSize))},
	}, func(ctx context.Context, input *uploadImageInput) (*uploadImageOutput, error) {
		return uploadImage(ctx, images, input)
	})

	huma.Register(api, huma.Operation{
		OperationID: "import-image",
		Method:      http.MethodPost,
		Path:        "/api/images/import",
		Summary:     "Import a cover image from a search",
		Description: "Downloads an image found with search-game-images, stores it as upload-image does, " +
			"and returns the URL to use as a game's cover_image_url. Only images hosted by IGDB " +
			"or SteamGridDB are accepted. An image over the upload limit (8 MiB, or the limit the " +
			"deployment sets), but no larger than 32 MiB, is reduced before it is stored: to at " +
			"most 3840 pixels on its longer side, as a JPEG (a PNG if it has transparency).",
		Tags:          []string{"Images"},
		Metadata:      auth.AllowTokens(auth.AddGames, auth.EditGames),
		DefaultStatus: http.StatusCreated,
		Errors: []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusRequestEntityTooLarge,
			http.StatusFailedDependency},
	}, func(ctx context.Context, input *importImageInput) (*uploadImageOutput, error) {
		data, err := images.Download(ctx, input.Body.URL)
		if err != nil {
			return nil, imageError(err)
		}
		return storeImage(ctx, images, data)
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-image",
		Method:      http.MethodGet,
		Path:        "/api/images/{name}",
		Summary:     "Get a stored cover image",
		Description: "Returns an uploaded image or, with `size`, a thumbnail of it for views that show it " +
			"at a small size.",
		Tags: []string{"Images"},
		// No Metadata: the default is AccessUser, same as everything else
		// about a library. The admin owns no games and has no reason to see
		// their covers either.
		Errors: []int{http.StatusUnauthorized, http.StatusNotFound, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *getImageInput) (*getImageOutput, error) {
		return getImage(ctx, store, input)
	})
}

func uploadImage(ctx context.Context, images imagefile.Storage, input *uploadImageInput) (*uploadImageOutput, error) {
	file := input.RawBody.Data().File
	defer file.Close()
	if file.Size > images.MaxSize {
		return nil, huma.Error413RequestEntityTooLarge(imageTooLarge(images.MaxSize))
	}

	data, err := io.ReadAll(io.LimitReader(file, images.MaxSize+1))
	if err != nil {
		return nil, apiError(fmt.Errorf("reading the uploaded image: %w", err), "")
	}
	if int64(len(data)) > images.MaxSize {
		return nil, huma.Error413RequestEntityTooLarge(imageTooLarge(images.MaxSize))
	}
	return storeImage(ctx, images, data)
}

// storeImage keeps an image, whether uploaded or imported, and returns the
// URL it is served from.
func storeImage(ctx context.Context, images imagefile.Storage, data []byte) (*uploadImageOutput, error) {
	url, err := images.Save(ctx, data)
	if err != nil {
		return nil, imageError(err)
	}
	out := &uploadImageOutput{}
	out.Body.URL = url
	return out, nil
}

// imageError maps the ways an image is not downloaded or stored onto HTTP
// responses.
func imageError(err error) error {
	switch {
	case errors.Is(err, imagefile.ErrNotImportable):
		return huma.Error422UnprocessableEntity(err.Error())
	case errors.Is(err, imagefile.ErrTooLarge):
		return huma.Error413RequestEntityTooLarge(err.Error())
	case errors.Is(err, imagefile.ErrTooManyPixels):
		return huma.Error413RequestEntityTooLarge("this image has too many pixels to be stored: the limit is 100 million")
	case errors.Is(err, imagefile.ErrUnsupported):
		return huma.Error422UnprocessableEntity(
			"unsupported image type: only PNG, JPEG, WEBP, GIF and AVIF are accepted")
	case errors.As(err, new(*imagefile.DownloadError)):
		// A 424 rather than a 502, for the reason given in registerMetadata.
		return huma.NewError(http.StatusFailedDependency, err.Error())
	default:
		return apiError(err, "")
	}
}

func getImage(ctx context.Context, store *imageStore, input *getImageInput) (*getImageOutput, error) {
	if !imagefile.ValidName(input.Name) {
		return nil, huma.Error404NotFound("no image with that name")
	}

	path := filepath.Join(store.dir, input.Name)
	if input.Size != "" {
		thumbnail, err := store.thumbnailPath(ctx, input.Name, input.Size)
		if os.IsNotExist(err) {
			return nil, huma.Error404NotFound("no image with that name")
		}
		if err != nil {
			return nil, apiError(err, "")
		}
		path = thumbnail
	}

	data, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, huma.Error404NotFound("no image with that name")
		}
		return nil, apiError(fmt.Errorf("reading %s: %w", input.Name, err), "")
	}

	out := &getImageOutput{
		ContentType:  imagefile.ContentType(filepath.Ext(path)),
		CacheControl: "private, max-age=31536000, immutable",
		ImageSize:    originalSize(filepath.Join(store.dir, input.Name)),
		Body:         data,
	}
	return out, nil
}

// originalSize is the size of the image at path, as "<width>x<height>", read
// from its header alone. Empty when it cannot be read.
func originalSize(path string) string {
	file, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer file.Close()
	config, _, err := image.DecodeConfig(file)
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%dx%d", config.Width, config.Height)
}

// imageTooLarge is the error for an upload over maxSize bytes.
func imageTooLarge(maxSize int64) string {
	return fmt.Sprintf("images are capped at %d MiB", maxSize>>20)
}
