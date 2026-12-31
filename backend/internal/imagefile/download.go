package imagefile

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// downloadTimeout bounds one download, up to 32 MiB from a CDN, leaving time
// to reduce it within the 30 seconds a request gets (see
// router.RequestTimeout).
const downloadTimeout = 20 * time.Second

// maxDownloadSize caps a download, which can be larger than an upload: one
// over the upload limit is reduced to downloadMaxSide before it is stored (see
// Storage.Download), so that what is kept stays under the same cap as an
// upload. SteamGridDB's banners are what needs it: PNGs of up to 3840 pixels
// wide, some of them past 8 MiB.
const maxDownloadSize = 32 << 20 // 32 MiB

// downloadMaxSide is how long the longer side of a reduced image is at most:
// a 4K screen's width, more than any view of the app shows a cover at.
const downloadMaxSide = 3840

// importHosts are the only hosts an image is imported from: those the image
// search returns images on. Anything else is turned down, so that the
// operation cannot be used to make the server fetch an arbitrary address,
// such as one on its own network.
var importHosts = []string{
	"images.igdb.com",
	// SteamGridDB serves its images from a CDN under its own domain, which
	// has had more than one name over time.
	"*.steamgriddb.com",
}

// importHostAllowed reports whether u is an HTTPS URL on one of importHosts.
func importHostAllowed(u *url.URL) bool {
	if u.Scheme != "https" || u.User != nil || u.Port() != "" {
		return false
	}
	host := strings.ToLower(u.Hostname())
	for _, allowed := range importHosts {
		if suffix, ok := strings.CutPrefix(allowed, "*"); ok {
			if strings.HasSuffix(host, suffix) {
				return true
			}
		} else if host == allowed {
			return true
		}
	}
	return false
}

// errImportRedirect is a redirect off importHosts, which is not followed.
var errImportRedirect = errors.New("redirected off the allowed hosts")

// The ways a download fails that say something about the image asked for.
var (
	// ErrNotImportable is an address off importHosts, or that is none.
	ErrNotImportable = errors.New("only images found with the image search can be imported")
	// ErrTooLarge is an image over the limits, even reduced.
	ErrTooLarge = errors.New("this image is too large to import, even reduced")
)

// DownloadError is a download that failed through no fault of whoever asked.
type DownloadError struct{ Host string }

func (e *DownloadError) Error() string {
	return fmt.Sprintf("the image could not be downloaded from %s", e.Host)
}

// client is the storage's own client, or one like it, that only follows
// redirects within importHosts, whatever it was configured to do.
func (s Storage) client() *http.Client {
	own := http.Client{Timeout: downloadTimeout}
	if s.Client != nil {
		own = *s.Client
	}
	own.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 5 {
			return errors.New("too many redirects")
		}
		if !importHostAllowed(req.URL) {
			return errImportRedirect
		}
		return nil
	}
	return &own
}

// Download fetches the image at raw, which has to be on importHosts, up to
// maxDownloadSize (or the upload limit, when that is larger), and reduces it
// when it is over the upload limit. It fails with ErrNotImportable,
// ErrTooLarge, ErrUnsupported or a DownloadError.
func (s Storage) Download(ctx context.Context, raw string) ([]byte, error) {
	u, err := url.Parse(raw)
	if err != nil || !importHostAllowed(u) {
		return nil, ErrNotImportable
	}

	ctx, cancel := context.WithTimeout(ctx, downloadTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, ErrNotImportable
	}

	resp, err := s.client().Do(req)
	if err != nil {
		slog.Warn("downloading an image to import failed", "url", raw, "error", err)
		return nil, &DownloadError{u.Hostname()}
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		slog.Warn("downloading an image to import failed", "url", raw, "status", resp.StatusCode)
		return nil, &DownloadError{u.Hostname()}
	}
	limit := max(maxDownloadSize, s.MaxSize)
	if resp.ContentLength > limit {
		return nil, ErrTooLarge
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		slog.Warn("downloading an image to import failed", "url", raw, "error", err)
		return nil, &DownloadError{u.Hostname()}
	}
	if int64(len(data)) > limit {
		return nil, ErrTooLarge
	}
	if int64(len(data)) <= s.MaxSize {
		return data, nil
	}

	shrunk, err := Shrink(ctx, s.Budget, data, downloadMaxSide)
	if errors.Is(err, ErrTooManyPixels) {
		return nil, ErrTooLarge
	}
	if err != nil {
		return nil, ErrUnsupported
	}
	// Still too heavy, which only a large image with transparency to keep
	// can be.
	if int64(len(shrunk)) > s.MaxSize {
		return nil, ErrTooLarge
	}
	slog.Info("reduced an imported image", "url", raw, "from", len(data), "to", len(shrunk))
	return shrunk, nil
}
