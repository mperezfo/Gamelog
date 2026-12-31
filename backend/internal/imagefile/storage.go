package imagefile

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

// Storage is where images are kept, and how large.
type Storage struct {
	Dir string
	// MaxSide is how long the longer side of a stored image is at most, 0
	// for no limit (see Normalize).
	MaxSide int
	// MaxSize is the largest upload taken, in bytes.
	MaxSize int64
	// Budget is what decoding an image waits for: one for the whole server.
	Budget *Budget
	// Client downloads the images found with a search, which only ever come
	// from one of importHosts. Nil uses a client of its own; tests pass one
	// that answers for those hosts.
	Client *http.Client
}

// Read is the image served from url.
func (s Storage) Read(url string) ([]byte, error) {
	name, ok := strings.CutPrefix(url, URLPrefix)
	if !ok || !ValidName(name) {
		return nil, fmt.Errorf("%q is not a stored image", url)
	}
	return os.ReadFile(filepath.Join(s.Dir, name))
}

// Save keeps an image, whether uploaded or downloaded, and returns the URL it
// is served from. An image that is not one to keep fails with ErrUnsupported or
// ErrTooManyPixels.
func (s Storage) Save(ctx context.Context, data []byte) (string, error) {
	data, ext, err := Normalize(ctx, s.Budget, data, s.MaxSide)
	switch {
	case errors.Is(err, ErrTooManyPixels):
		return "", err
	case ctx.Err() != nil:
		return "", ctx.Err()
	case err != nil:
		return "", ErrUnsupported
	}
	// Content-addressed: identical bytes already on disk need no second write,
	// and two uploads of the same cover image collapse onto the same URL.
	name := Name(data, ext)
	if err := Store(filepath.Join(s.Dir, name), data); err != nil {
		return "", err
	}
	return URLPrefix + name, nil
}
