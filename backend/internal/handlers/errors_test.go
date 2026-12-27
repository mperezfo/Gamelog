package handlers_test

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"

	"github.com/mperezfo/gamelog/internal/handlers"
	"github.com/mperezfo/gamelog/internal/service"
)

// TestAnUnexpectedErrorIsNotShown: an error a handler returns as it is, with
// words meant for the log, is answered with a sentence that gives none away.
func TestAnUnexpectedErrorIsNotShown(t *testing.T) {
	mux := chi.NewRouter()
	api := humachi.New(mux, huma.DefaultConfig("Test", "1"))
	huma.Get(api, "/fails", func(context.Context, *struct{}) (*struct{}, error) {
		return nil, errors.New("dial tcp 10.0.0.3:3306: connection refused")
	})

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/fails", nil))
	expectStatus(t, rec, http.StatusInternalServerError, "a handler returning a plain error")

	var body huma.ErrorModel
	decode(t, rec, &body)
	if body.Detail != handlers.ServerError || len(body.Errors) != 0 {
		t.Errorf("answered %q and %d errors, want only %q", body.Detail, len(body.Errors), handlers.ServerError)
	}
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
