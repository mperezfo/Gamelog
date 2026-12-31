package handlers_test

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"

	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// captureLog collects what is logged until the test ends.
func captureLog(t *testing.T) *bytes.Buffer {
	t.Helper()

	var log bytes.Buffer
	before := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&log, nil)))
	t.Cleanup(func() { slog.SetDefault(before) })
	return &log
}

// expectServerFailure checks that an answer says no more than that the
// server failed, with a code that is on the line of the log about cause.
func expectServerFailure(t *testing.T, rec *httptest.ResponseRecorder, log *bytes.Buffer, cause, context string) {
	t.Helper()
	expectStatus(t, rec, http.StatusInternalServerError, context)

	var body huma.ErrorModel
	decode(t, rec, &body)
	if body.Detail != handlers.ServerError || len(body.Errors) != 0 {
		t.Errorf("%s: answered %q and %d errors, want only %q", context, body.Detail, len(body.Errors), handlers.ServerError)
	}
	if strings.Contains(rec.Body.String(), cause) {
		t.Errorf("%s: the answer says what went wrong: %s", context, rec.Body)
	}
	if body.Instance == "" {
		t.Fatalf("%s: the answer has no code: %s", context, rec.Body)
	}
	for line := range strings.Lines(log.String()) {
		if strings.Contains(line, "code="+body.Instance) && strings.Contains(line, cause) {
			return
		}
	}
	t.Errorf("%s: no line of the log has both %q and the code %q:\n%s", context, cause, body.Instance, log)
}

// TestAnUnexpectedErrorIsNotShown: an error a handler returns as it is, with
// words meant for the log, is answered with a sentence that gives none away,
// and a code of its own each time.
func TestAnUnexpectedErrorIsNotShown(t *testing.T) {
	log := captureLog(t)
	mux := chi.NewRouter()
	api := humachi.New(mux, huma.DefaultConfig("Test", "1"))
	huma.Get(api, "/fails", func(context.Context, *struct{}) (*struct{}, error) {
		return nil, errors.New("dial tcp 10.0.0.3:3306: connection refused")
	})

	first, second := get(mux, "/fails"), get(mux, "/fails")
	expectServerFailure(t, first, log, "10.0.0.3:3306", "a handler returning a plain error")
	expectServerFailure(t, second, log, "10.0.0.3:3306", "the same handler again")
	if first.Body.String() == second.Body.String() {
		t.Errorf("two failures share a code: %s", first.Body)
	}
}

// TestADatabaseFailureIsFoundByItsCode: the same for the errors of the
// database, in a handler and while finding out who is asking.
func TestADatabaseFailureIsFoundByItsCode(t *testing.T) {
	db := testsupport.NewDatabase(t)
	handler := newRouter(t, db, false)
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("obtaining the connection pool: %v", err)
	}
	if err := sqlDB.Close(); err != nil {
		t.Fatalf("closing the connection pool: %v", err)
	}

	log := captureLog(t)
	expectServerFailure(t, get(handler, "/api/setup"), log, "database is closed", "a handler")
	expectServerFailure(t, get(handler, "/api/games"), log, "could not resolve a session", "resolving the session")
}

// TestADamagedBackupSaysSo: a gamelog.json that does not hold what a backup
// does is reported without the decoder's own words.
func TestADamagedBackupSaysSo(t *testing.T) {
	var file bytes.Buffer
	archive := zip.NewWriter(&file)
	entry, err := archive.Create(service.BackupDocumentName)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := entry.Write([]byte(`{"games": "none"}`)); err != nil {
		t.Fatal(err)
	}
	if err := archive.Close(); err != nil {
		t.Fatal(err)
	}

	_, err = service.ReadBackup(bytes.NewReader(file.Bytes()), int64(file.Len()), 0)
	if err == nil || strings.Contains(err.Error(), "json:") {
		t.Errorf("reading a damaged backup: %v, want an error with no words of the decoder", err)
	}
}
