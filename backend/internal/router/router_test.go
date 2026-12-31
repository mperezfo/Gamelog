package router

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/mperezfo/gamelog/internal/handlers"
)

// TestRequestTimeoutLeavesLibraryLoadsRunning: restoring or downloading a
// backup and importing a library run for as long as they need, and nothing
// else does.
func TestRequestTimeoutLeavesLibraryLoadsRunning(t *testing.T) {
	// Answers once it has worked for longer than the timeout below, unless
	// its context is cancelled first.
	slow := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-time.After(100 * time.Millisecond):
			w.WriteHeader(http.StatusOK)
		}
	})
	handler := requestTimeout(10 * time.Millisecond)(slow)

	for _, tc := range []struct {
		method, path string
		want         int
	}{
		{http.MethodPost, "/api/backup", http.StatusOK},
		{http.MethodPost, "/api/import", http.StatusOK},
		{http.MethodGet, "/api/backup", http.StatusOK},
		{http.MethodGet, "/api/backup/scheduled/2026-12-13", http.StatusOK},
		{http.MethodGet, "/api/backup/by-admin/2026-12-13_10-00-00", http.StatusOK},
		{http.MethodGet, "/api/backup/scheduled", http.StatusGatewayTimeout},
		{http.MethodPost, "/api/games", http.StatusGatewayTimeout},
	} {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
		if rec.Code != tc.want {
			t.Errorf("%s %s: status = %d, want %d", tc.method, tc.path, rec.Code, tc.want)
		}
	}
}

// TestClientAddressTrustsOnlyTheBundledProxy: the address failed logins are
// counted against comes from X-Real-IP only when Caddy sent the request.
func TestClientAddressTrustsOnlyTheBundledProxy(t *testing.T) {
	var seen string
	handler := clientAddress(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen = middleware.GetClientIP(r.Context())
		if seen == "" {
			seen = r.RemoteAddr
		}
	}))

	for _, tc := range []struct {
		name, remote, realIP, want string
	}{
		{"from the bundled Caddy", "127.0.0.1:51234", "203.0.113.7", "203.0.113.7"},
		{"from the bundled Caddy over IPv6", "[::1]:51234", "2001:db8::7", "2001:db8::7"},
		{"from the bundled Caddy without a header", "127.0.0.1:51234", "", "127.0.0.1:51234"},
		{"from the bundled Caddy with nonsense", "127.0.0.1:51234", "not an address", "127.0.0.1:51234"},
		{"from anyone else", "192.0.2.1:4000", "203.0.113.7", "192.0.2.1"},
	} {
		req := httptest.NewRequest(http.MethodGet, "/api/health", nil)
		req.RemoteAddr = tc.remote
		if tc.realIP != "" {
			req.Header.Set("X-Real-IP", tc.realIP)
		}
		handler.ServeHTTP(httptest.NewRecorder(), req)
		if seen != tc.want {
			t.Errorf("%s: client address = %q, want %q", tc.name, seen, tc.want)
		}
	}
}

// TestAPanicAnswersWithASentence: a panic answers as any other failure of
// the server, and says nothing of what it was: the line of the log with the
// same code does.
func TestAPanicAnswersWithASentence(t *testing.T) {
	var log bytes.Buffer
	before := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&log, nil)))
	t.Cleanup(func() { slog.SetDefault(before) })

	handler := recoverPanics(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("index out of range [3]")
	}))
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/games", nil))

	var body huma.ErrorModel
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("the answer is not JSON: %v", err)
	}
	if rec.Code != http.StatusInternalServerError || body.Detail != handlers.ServerError {
		t.Errorf("answered %d %q, want 500 %q", rec.Code, body.Detail, handlers.ServerError)
	}
	if strings.Contains(rec.Body.String(), "index") {
		t.Errorf("the answer says what went wrong: %s", rec.Body)
	}
	if body.Instance == "" || !strings.Contains(log.String(), "index out of range [3]\" code="+body.Instance) {
		t.Errorf("the log does not say what went wrong with the code %q: %s", body.Instance, &log)
	}
}
