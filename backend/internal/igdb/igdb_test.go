package igdb

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

// fakeIGDB stands in for both Twitch's token endpoint and the IGDB API.
type fakeIGDB struct {
	server *httptest.Server

	tokens atomic.Int32
	// rejectFirst answers the first API request with a 401, as IGDB does for
	// a token revoked before its time.
	rejectFirst atomic.Bool
	queries     []string
	authHeaders []string
	response    string
	// respond, when set, answers each query in place of response.
	respond func(query string) string
}

func newFakeIGDB(t *testing.T, response string) *fakeIGDB {
	t.Helper()

	fake := &fakeIGDB{response: response}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			t.Errorf("token request: %v", err)
		}
		if r.Form.Get("client_id") != "id" || r.Form.Get("client_secret") != "secret" ||
			r.Form.Get("grant_type") != "client_credentials" {
			t.Errorf("token request form = %v", r.Form)
		}
		n := fake.tokens.Add(1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"access_token":"token-`+string(rune('0'+n))+`","expires_in":5000000,"token_type":"bearer"}`)
	})
	mux.HandleFunc("POST /v4/games", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		fake.queries = append(fake.queries, string(body))
		fake.authHeaders = append(fake.authHeaders, r.Header.Get("Authorization"))
		if r.Header.Get("Client-ID") != "id" {
			t.Errorf("Client-ID = %q, want %q", r.Header.Get("Client-ID"), "id")
		}
		if fake.rejectFirst.CompareAndSwap(true, false) {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if fake.respond != nil {
			_, _ = io.WriteString(w, fake.respond(string(body)))
			return
		}
		_, _ = io.WriteString(w, fake.response)
	})

	fake.server = httptest.NewServer(mux)
	t.Cleanup(fake.server.Close)
	return fake
}

// testSearchLimit is the search limit of the clients the tests build.
const testSearchLimit = 10

func (f *fakeIGDB) client() *Client {
	client := New("id", "secret", testSearchLimit)
	client.tokenURL = f.server.URL + "/token"
	client.apiURL = f.server.URL + "/v4"
	return client
}

func TestSearchMapsResults(t *testing.T) {
	fake := newFakeIGDB(t, `[{
		"id": 26192,
		"name": "Resident Evil 4",
		"first_release_date": 1679616000,
		"release_dates": [{"date": 1679616000, "date_format": 0}],
		"platforms": [{"id": 6, "name": "PC (Microsoft Windows)", "abbreviation": "PC"}, {"id": 167, "name": "PlayStation 5"}],
		"cover": {"id": 1, "image_id": "co6bo0"},
		"involved_companies": [
			{"company": {"id": 37, "name": "Capcom", "country": 392}, "developer": true, "publisher": true},
			{"company": {"id": 37, "name": "Capcom", "country": 392}, "developer": true, "publisher": false},
			{"company": {"id": 900, "name": "Some Port House"}, "developer": true, "publisher": false}
		]
	}, {
		"id": 1,
		"name": "Unknown"
	}, {
		"id": 2,
		"name": "Sometime Next Year",
		"first_release_date": 1798675200,
		"release_dates": [{"date": 1798675200, "date_format": 2}]
	}]`)

	games, err := fake.client().Search(context.Background(), "Resident Evil 4")
	if err != nil {
		t.Fatalf("Search: %v", err)
	}
	if len(games) != 3 {
		t.Fatalf("got %d games, want 3", len(games))
	}

	game := games[0]
	if game.ID != 26192 || game.Name != "Resident Evil 4" {
		t.Errorf("game = %d %q", game.ID, game.Name)
	}
	if want := time.Date(2023, 3, 24, 0, 0, 0, 0, time.UTC); game.ReleaseDate == nil || !game.ReleaseDate.Equal(want) {
		t.Errorf("ReleaseDate = %v, want %v", game.ReleaseDate, want)
	}
	if !game.ReleaseDateExact {
		t.Error("ReleaseDateExact = false for a release known to the day")
	}
	if year := games[2]; year.ReleaseDate == nil || year.ReleaseDateExact {
		t.Errorf("a release known by its year: ReleaseDate = %v, ReleaseDateExact = %v, want a date not exact", year.ReleaseDate, year.ReleaseDateExact)
	}
	if len(game.Platforms) != 2 || game.Platforms[0] != (Platform{6, "PC (Microsoft Windows)", "PC"}) ||
		game.Platforms[1] != (Platform{167, "PlayStation 5", ""}) {
		t.Errorf("Platforms = %v", game.Platforms)
	}
	if want := "https://images.igdb.com/igdb/image/upload/t_cover_small/co6bo0.jpg"; game.CoverURL == nil || *game.CoverURL != want {
		t.Errorf("CoverURL = %v, want %q", game.CoverURL, want)
	}
	if len(game.Developers) != 2 || game.Developers[0] != (Company{37, "Capcom", "JP"}) || game.Developers[1] != (Company{900, "Some Port House", ""}) {
		t.Errorf("Developers = %v", game.Developers)
	}
	if len(game.Publishers) != 1 || game.Publishers[0] != (Company{37, "Capcom", "JP"}) {
		t.Errorf("Publishers = %v", game.Publishers)
	}

	bare := games[1]
	if bare.ReleaseDate != nil || bare.CoverURL != nil || len(bare.Developers) != 0 || len(bare.Publishers) != 0 {
		t.Errorf("a game with nothing but a name = %+v", bare)
	}
}

func TestGame(t *testing.T) {
	fake := newFakeIGDB(t, `[{"id": 26192, "name": "Resident Evil 4", "first_release_date": 1679616000,
		"involved_companies": [{"company": {"id": 37, "name": "Capcom", "country": 392}, "developer": true}]}]`)
	game, err := fake.client().Game(context.Background(), 26192)
	if err != nil {
		t.Fatal(err)
	}
	if game.ID != 26192 || game.ReleaseDateExact || len(game.Developers) != 1 || game.Developers[0].Country != "JP" {
		t.Errorf("game = %+v", game)
	}
	if len(fake.queries) != 1 || !strings.Contains(fake.queries[0], "where id = (26192)") {
		t.Errorf("asked %q", fake.queries)
	}

	if _, err := newFakeIGDB(t, `[]`).client().Game(context.Background(), 1); !errors.Is(err, ErrNotFound) {
		t.Errorf("an unknown game gave %v, want ErrNotFound", err)
	}
}

func TestSearchEscapesTheTitle(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)

	if _, err := fake.client().Search(context.Background(), `Say "hi" \o/`); err != nil {
		t.Fatalf("Search: %v", err)
	}
	if len(fake.queries) != 2 {
		t.Fatalf("sent %d queries, want 2", len(fake.queries))
	}
	if want := `where name ~ "Say \"hi\" \\o/" &`; !strings.Contains(fake.queries[0], want) {
		t.Errorf("exact query = %q, want it to contain %q", fake.queries[0], want)
	}
	if want := `search "Say \"hi\" \\o/";`; !strings.HasPrefix(fake.queries[1], want) {
		t.Errorf("search query = %q, want it to start with %q", fake.queries[1], want)
	}
}

func TestSearchPutsExactMatchesFirst(t *testing.T) {
	fake := newFakeIGDB(t, "")
	fake.respond = func(query string) string {
		if strings.HasPrefix(query, "search ") {
			// IGDB's search leaves "against" and "the" out, and ranks the
			// game itself below whatever else has "storm" in its name.
			var results []string
			for id := range 10 {
				results = append(results, `{"id": `+strconv.Itoa(100+id)+`, "name": "Storm `+strconv.Itoa(id)+`"}`)
			}
			results[9] = `{"id": 147519, "name": "Against the Storm"}`
			return "[" + strings.Join(results, ",") + "]"
		}
		return `[{"id": 147519, "name": "Against the Storm"}]`
	}

	games, err := fake.client().Search(context.Background(), "against the storm")
	if err != nil {
		t.Fatalf("Search: %v", err)
	}
	if len(games) != testSearchLimit {
		t.Fatalf("got %d games, want %d", len(games), testSearchLimit)
	}
	if games[0].ID != 147519 {
		t.Errorf("first game = %d %q, want the exact match", games[0].ID, games[0].Name)
	}
	for _, game := range games[1:] {
		if game.ID == 147519 {
			t.Errorf("the exact match is listed twice")
		}
	}
	if games[testSearchLimit-1].ID != 108 {
		t.Errorf("last game = %d, want the search results to fill the rest in order", games[testSearchLimit-1].ID)
	}
}

func TestSearchHonoursTheLimit(t *testing.T) {
	fake := newFakeIGDB(t, `[{"id": 1, "name": "One"}, {"id": 2, "name": "Two"}, {"id": 3, "name": "Three"}]`)
	client := fake.client()
	client.searchLimit = 2

	games, err := client.Search(context.Background(), "Celeste")
	if err != nil {
		t.Fatalf("Search: %v", err)
	}
	if len(games) != 2 {
		t.Errorf("got %d games, want 2", len(games))
	}
	for _, query := range fake.queries {
		if !strings.HasSuffix(query, "limit 2;") {
			t.Errorf("query = %q, want it to ask for 2 games", query)
		}
	}
}

func TestTokenIsReused(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)
	client := fake.client()

	for range 3 {
		if _, err := client.Search(context.Background(), "Celeste"); err != nil {
			t.Fatalf("Search: %v", err)
		}
	}
	if got := fake.tokens.Load(); got != 1 {
		t.Errorf("fetched %d tokens, want 1", got)
	}
	for _, header := range fake.authHeaders {
		if header != "Bearer token-1" {
			t.Errorf("Authorization = %q, want %q", header, "Bearer token-1")
		}
	}
}

func TestTokenIsRenewedWhenItRunsOut(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)
	client := fake.client()
	now := time.Now()
	client.now = func() time.Time { return now }

	if _, err := client.Search(context.Background(), "Celeste"); err != nil {
		t.Fatalf("Search: %v", err)
	}
	// Within the margin of its expiry.
	now = now.Add(5000000*time.Second - tokenMargin/2)
	if _, err := client.Search(context.Background(), "Celeste"); err != nil {
		t.Fatalf("Search: %v", err)
	}
	if got := fake.tokens.Load(); got != 2 {
		t.Errorf("fetched %d tokens, want 2", got)
	}
}

func TestTokenIsRenewedAfterAnUnauthorizedResponse(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)
	fake.rejectFirst.Store(true)

	if _, err := fake.client().Search(context.Background(), "Celeste"); err != nil {
		t.Fatalf("Search: %v", err)
	}
	if got := fake.tokens.Load(); got != 2 {
		t.Errorf("fetched %d tokens, want 2", got)
	}
	if len(fake.authHeaders) != 3 || fake.authHeaders[1] != "Bearer token-2" || fake.authHeaders[2] != "Bearer token-2" {
		t.Errorf("Authorization headers = %v, want the retry and what follows to carry the new token", fake.authHeaders)
	}
}

// TestRequestsWaitForTheirTurn: the first ones go at once, and the rest as
// soon as IGDB takes them, whatever asks for them.
func TestRequestsWaitForTheirTurn(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		client := New("id", "secret", testSearchLimit)
		start := time.Now()
		sent := make([]time.Duration, 10)
		var wait sync.WaitGroup
		for i := range sent {
			wait.Go(func() {
				if err := client.waitForTurn(t.Context()); err != nil {
					t.Error(err)
				}
				sent[i] = time.Since(start)
			})
		}
		wait.Wait()
		slices.Sort(sent)
		for i, at := range sent {
			if want := time.Duration(i/maxPerWindow) * window; at != want {
				t.Errorf("request %d went after %v, want %v", i+1, at, want)
			}
		}

		// One that is given up on does not wait.
		ctx, cancel := context.WithCancel(t.Context())
		cancel()
		before := time.Now()
		if err := client.waitForTurn(ctx); !errors.Is(err, context.Canceled) || time.Since(before) != 0 {
			t.Errorf("a cancelled request waited %v (%v)", time.Since(before), err)
		}
	})
}

func TestSearchReportsAFailedResponse(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/token" {
			_, _ = io.WriteString(w, `{"access_token":"t","expires_in":5000000}`)
			return
		}
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = io.WriteString(w, `{"message":"Too Many Requests"}`)
	}))
	t.Cleanup(server.Close)

	client := New("id", "secret", testSearchLimit)
	client.tokenURL = server.URL + "/token"
	client.apiURL = server.URL + "/v4"

	_, err := client.Search(context.Background(), "Celeste")
	if err == nil || !strings.Contains(err.Error(), "status 429") {
		t.Errorf("err = %v, want one naming status 429", err)
	}
}

func TestCompanyURL(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"access_token":"t","expires_in":5000000}`)
	})
	var query string
	mux.HandleFunc("POST /v4/companies", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		query = string(body)
		switch {
		case strings.Contains(query, "where id = 37;"):
			_, _ = io.WriteString(w, `[{"id":37,"url":"https://www.igdb.com/companies/capcom"}]`)
		case strings.Contains(query, "where id = 66;"):
			_, _ = io.WriteString(w, `[{"id":66,"url":"https://elsewhere.example/capcom"}]`)
		default:
			_, _ = io.WriteString(w, `[]`)
		}
	})
	fake.server.Config.Handler = mux
	client := fake.client()

	url, err := client.CompanyURL(context.Background(), 37)
	if err != nil || url != "https://www.igdb.com/companies/capcom" {
		t.Errorf("CompanyURL(37) = %q, %v", url, err)
	}
	if !strings.Contains(query, "fields url;") {
		t.Errorf("query = %q, want it to ask for the url", query)
	}
	if _, err := client.CompanyURL(context.Background(), 1); !errors.Is(err, ErrNotFound) {
		t.Errorf("CompanyURL(1) err = %v, want ErrNotFound", err)
	}
	if _, err := client.CompanyURL(context.Background(), 66); err == nil {
		t.Error("CompanyURL(66) followed a URL outside igdb.com")
	}
}

// A game's page comes from the games endpoint, and has to be a game page:
// the prefix differs from a company's.
func TestGameURL(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"access_token":"t","expires_in":5000000}`)
	})
	mux.HandleFunc("POST /v4/games", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		switch query := string(body); {
		case strings.Contains(query, "where id = 26192;"):
			_, _ = io.WriteString(w, `[{"id":26192,"url":"https://www.igdb.com/games/resident-evil-4--1"}]`)
		case strings.Contains(query, "where id = 37;"):
			_, _ = io.WriteString(w, `[{"id":37,"url":"https://www.igdb.com/companies/capcom"}]`)
		default:
			_, _ = io.WriteString(w, `[]`)
		}
	})
	fake.server.Config.Handler = mux
	client := fake.client()

	url, err := client.GameURL(context.Background(), 26192)
	if err != nil || url != "https://www.igdb.com/games/resident-evil-4--1" {
		t.Errorf("GameURL(26192) = %q, %v", url, err)
	}
	if _, err := client.GameURL(context.Background(), 1); !errors.Is(err, ErrNotFound) {
		t.Errorf("GameURL(1) err = %v, want ErrNotFound", err)
	}
	if _, err := client.GameURL(context.Background(), 37); err == nil {
		t.Error("GameURL(37) followed a URL that is not a game page")
	}
}

func TestCompanies(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)
	mux := http.NewServeMux()
	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.WriteString(w, `{"access_token":"t","expires_in":5000000}`)
	})
	var query string
	mux.HandleFunc("POST /v4/companies", func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		query = string(body)
		// IGDB answers in an order of its own.
		_, _ = io.WriteString(w, `[{"id":37,"name":"Capcom","country":392},{"id":70,"name":"Nintendo","country":392},{"id":1,"name":"Gone","country":810}]`)
	})
	fake.server.Config.Handler = mux

	companies, err := fake.client().Companies(context.Background(), []uint64{70, 1, 37})
	if err != nil {
		t.Fatalf("Companies: %v", err)
	}
	if !strings.Contains(query, "fields name,country;") || !strings.Contains(query, "where id = (70,1,37);") {
		t.Errorf("query = %q, want the names and countries of the three ids", query)
	}
	// A numeric code ISO 3166-1 no longer has is no country at all.
	want := []Company{{70, "Nintendo", "JP"}, {1, "Gone", ""}, {37, "Capcom", "JP"}}
	if !slices.Equal(companies, want) {
		t.Errorf("companies = %v, want %v, in the order asked for", companies, want)
	}
}

func TestGameNames(t *testing.T) {
	fake := newFakeIGDB(t, `[{"id": 26192, "name": "Resident Evil 4"}, {"id": 7346, "name": "The Legend of Zelda: Breath of the Wild"}]`)

	names, err := fake.client().GameNames(context.Background(), []uint64{7346, 1, 26192})
	if err != nil {
		t.Fatalf("GameNames: %v", err)
	}
	if !strings.Contains(fake.queries[0], "fields name;") || !strings.Contains(fake.queries[0], "where id = (7346,1,26192);") {
		t.Errorf("query = %q, want the names of the three ids", fake.queries[0])
	}
	want := []GameName{{7346, "The Legend of Zelda: Breath of the Wild"}, {26192, "Resident Evil 4"}}
	if !slices.Equal(names, want) {
		t.Errorf("names = %v, want %v, in the order asked for and without the unknown 1", names, want)
	}
}

func TestReleaseDates(t *testing.T) {
	// 1798675200 is 2026-12-31, 1814313600 2027-06-30, at midnight UTC.
	fake := newFakeIGDB(t, `[
		{"id": 2, "first_release_date": 1814313600, "release_dates": [{"date": 1814313600, "date_format": 4}]},
		{"id": 1, "name": "Ōkami 2", "first_release_date": 1798675200, "release_dates": [
			{"date": 1830211200, "date_format": 2},
			{"date": 1798675200, "date_format": 0}
		]},
		{"id": 3},
		{"id": 4, "first_release_date": 1798675200, "release_dates": [{"date": 1798675200}]}
	]`)

	dates, err := fake.client().ReleaseDates(context.Background(), []uint64{1, 2, 3, 4, 5})
	if err != nil {
		t.Fatalf("ReleaseDates: %v", err)
	}
	if !strings.Contains(fake.queries[0], "fields name,first_release_date,release_dates.date,release_dates.date_format;") ||
		!strings.Contains(fake.queries[0], "where id = (1,2,3,4,5);") {
		t.Errorf("query = %q, want the release dates of the five ids", fake.queries[0])
	}

	// Known to the day only for the first: the second is only a quarter
	// (its date is the quarter's last day), the third has none, and the
	// fourth does not say how precise it is. The unknown fifth is left out.
	day := time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC)
	if len(dates) != 4 || dates[0].GameID != 1 || dates[0].Date == nil || !dates[0].Date.Equal(day) {
		t.Fatalf("dates = %+v, want 2026-12-31 for game 1 first", dates)
	}
	if dates[0].Name != "Ōkami 2" || dates[1].Name != "" {
		t.Errorf("names = %q, %q, want Ōkami 2 and none", dates[0].Name, dates[1].Name)
	}
	for _, date := range dates[1:] {
		if date.Date != nil {
			t.Errorf("game %d date = %v, want none known to the day", date.GameID, date.Date)
		}
	}
	if dates[1].GameID != 2 || dates[2].GameID != 3 || dates[3].GameID != 4 {
		t.Errorf("dates = %+v, want the order asked for", dates)
	}
}

func TestImages(t *testing.T) {
	fake := newFakeIGDB(t, `[{
		"id": 26192,
		"cover": {"id": 1, "image_id": "co6bo0", "width": 1200, "height": 1600},
		"artworks": [
			{"id": 2, "image_id": "ar1", "width": 3840, "height": 2160},
			{"id": 3, "image_id": ""}
		]
	}]`)

	images, err := fake.client().Images(context.Background(), 26192)
	if err != nil {
		t.Fatalf("Images: %v", err)
	}
	want := []Image{
		{
			URL:      "https://images.igdb.com/igdb/image/upload/t_original/co6bo0.jpg",
			ThumbURL: "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co6bo0.jpg",
			Width:    1200, Height: 1600, Kind: KindCover,
		},
		{
			URL:      "https://images.igdb.com/igdb/image/upload/t_original/ar1.jpg",
			ThumbURL: "https://images.igdb.com/igdb/image/upload/t_screenshot_big/ar1.jpg",
			Width:    3840, Height: 2160, Kind: KindArtwork,
		},
	}
	if len(images) != len(want) {
		t.Fatalf("images = %+v, want %+v", images, want)
	}
	for i := range want {
		if images[i] != want[i] {
			t.Errorf("images[%d] = %+v, want %+v", i, images[i], want[i])
		}
	}
	if !strings.Contains(fake.queries[0], "where id = 26192;") {
		t.Errorf("query = %q, want it to ask for the game by id", fake.queries[0])
	}
}

func TestImagesOfAnUnknownGame(t *testing.T) {
	fake := newFakeIGDB(t, `[]`)

	if _, err := fake.client().Images(context.Background(), 1); !errors.Is(err, ErrNotFound) {
		t.Errorf("err = %v, want ErrNotFound", err)
	}
}
