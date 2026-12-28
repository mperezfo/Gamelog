package handlers

import (
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
)

// multipartSlack is what a form upload carries besides its file: the
// boundaries and part headers around it.
const multipartSlack = 64 << 10 // 64 KiB

// limitUpload refuses an upload of more than maxSize bytes before it is read,
// for the operations that take a file: their form is otherwise copied to
// disk whole, whatever its size, before any handler sees it. 0 takes any
// size.
//
// A Content-Length over the limit is answered at once with message. A body
// that runs past it anyway stops being read there.
//
// It also deletes that copy on disk once the request is answered. net/http
// only does so for the request it made itself, and the middleware passes on
// another one.
func limitUpload(api huma.API, maxSize int64, message string) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		r, w := humachi.Unwrap(ctx)
		defer func() {
			if r.MultipartForm != nil {
				_ = r.MultipartForm.RemoveAll()
			}
		}()
		if maxSize <= 0 {
			next(ctx)
			return
		}
		limit := maxSize + multipartSlack
		if r.ContentLength > limit {
			huma.WriteErr(api, ctx, http.StatusRequestEntityTooLarge, message)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, limit)
		next(ctx)
	}
}
