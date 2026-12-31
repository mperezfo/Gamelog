package service

import (
	"cmp"
	"context"
	"log/slog"
	"slices"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/namematch"
	"github.com/mperezfo/gamelog/internal/repository"
)

// Identify's guesses: which record of a library an IGDB company or platform
// most likely is, for a game being identified on IGDB.

// MatchReason says how a company or platform was matched to a record of
// the library.
type MatchReason string

const (
	// MatchLinked is a record already linked to the IGDB record: no guess.
	MatchLinked MatchReason = "linked"
)

// MatchTarget is the record of the library a company or platform is likely
// to be.
type MatchTarget struct {
	ID     uint64      `json:"id" doc:"Id of the developer, publisher or platform." example:"3"`
	Name   string      `json:"name" doc:"Its name." example:"Sony"`
	Reason MatchReason `json:"reason" enum:"linked,name,normalized,prefix" doc:"How it was found: linked to this IGDB record already, the same name ignoring case and accents, the same name without company suffixes and generic words, or one name starting with the other (companies only). Only linked is certain; the rest are suggestions."`
}

// CompanyMatch is a developer or publisher of a candidate, with the record of
// the library it most likely is.
type CompanyMatch struct {
	IGDBCompanyID uint64       `json:"igdb_company_id" doc:"IGDB's id for the company." example:"10100"`
	Name          string       `json:"name" doc:"The company's name on IGDB." example:"Sony Interactive Entertainment"`
	Country       *string      `json:"country" doc:"Where the company is from on IGDB, as an ISO 3166-1 two-letter code. Send it along with the company's link when creating or updating a game (see developer_links there). Null when IGDB does not say." example:"JP"`
	Match         *MatchTarget `json:"match" doc:"The developer or publisher in the library that this company most likely matches. Null when none is close enough to suggest."`
}

// PlatformMatch is a platform of a candidate, with the platform of the
// library it most likely is.
type PlatformMatch struct {
	IGDBPlatformID uint64       `json:"igdb_platform_id" doc:"IGDB's id for the platform." example:"167"`
	Name           string       `json:"name" doc:"The platform's name on IGDB." example:"PlayStation 5"`
	Abbreviation   string       `json:"abbreviation" doc:"IGDB's short name for it. Empty when IGDB has none." example:"PS5"`
	Match          *MatchTarget `json:"match" doc:"The platform in the library that this IGDB platform most likely matches. When several are linked to it, the one with the most games. Null when none is close enough to suggest."`
}

// CompanyMatcher pairs IGDB companies with the records of one library, read
// once per search rather than once per company.
type CompanyMatcher struct {
	candidates []namematch.Candidate
	names      map[uint64]string
	// links maps an IGDB company id onto the record it is linked to.
	links map[uint64]uint64
}

// NewCompanyMatcher reads the developers or publishers of one library.
func NewCompanyMatcher[T models.Developer | models.Publisher](ctx context.Context, db *gorm.DB, userID uint64) (*CompanyMatcher, error) {
	repo := repository.NewLookupRepository[T](db, userID)

	// The listing comes with each record's links, so the map of links is
	// built from it rather than read a second time.
	records, err := repo.List(ctx)
	if err != nil {
		return nil, err
	}

	matcher := &CompanyMatcher{
		candidates: make([]namematch.Candidate, 0, len(records)),
		names:      make(map[uint64]string, len(records)),
		links:      map[uint64]uint64{},
	}
	for _, record := range records {
		id, name, companies := lookupIdentity(record)
		matcher.candidates = append(matcher.candidates, namematch.Candidate{ID: id, Name: name})
		matcher.names[id] = name
		for _, company := range companies {
			matcher.links[company] = id
		}
	}
	return matcher, nil
}

// lookupIdentity reads the id, name and IGDB links of a developer or publisher.
func lookupIdentity[T models.Developer | models.Publisher](record T) (uint64, string, []uint64) {
	switch r := any(record).(type) {
	case models.Developer:
		return r.ID, r.Name, r.IGDBCompanyIDs
	case models.Publisher:
		return r.ID, r.Name, r.IGDBCompanyIDs
	default:
		// Unreachable: the constraint lists exactly those two.
		panic("not a developer or publisher")
	}
}

// MatchAll pairs each company with the record it most likely is.
func (m *CompanyMatcher) MatchAll(companies []igdb.Company) []CompanyMatch {
	out := make([]CompanyMatch, 0, len(companies))
	for _, company := range companies {
		out = append(out, CompanyMatch{
			IGDBCompanyID: company.ID,
			Name:          company.Name,
			Country:       optional(company.Country),
			Match:         m.match(company),
		})
	}
	return out
}

// optional is text that may be empty, as JSON: null when it is.
func optional(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}

// match prefers a link, which is the user's own earlier choice, over any
// guess from the name.
func (m *CompanyMatcher) match(company igdb.Company) *MatchTarget {
	if id, ok := m.links[company.ID]; ok {
		return &MatchTarget{ID: id, Name: m.names[id], Reason: MatchLinked}
	}
	if candidate, reason, ok := namematch.Best(company.Name, m.candidates); ok {
		return &MatchTarget{ID: candidate.ID, Name: candidate.Name, Reason: MatchReason(reason)}
	}
	return nil
}

// PlatformMatcher pairs IGDB platforms with the platforms of one library,
// read once per search.
type PlatformMatcher struct {
	candidates []namematch.Candidate
	names      map[uint64]string
	// links maps an IGDB platform id onto the platforms linked to it, the
	// one with the most games first.
	links map[uint64][]uint64
}

// NewPlatformMatcher reads the platforms of one library.
func NewPlatformMatcher(ctx context.Context, db *gorm.DB, userID uint64) (*PlatformMatcher, error) {
	records, err := repository.NewLookupRepository[models.Platform](db, userID).List(ctx)
	if err != nil {
		return nil, err
	}
	// How many games each platform has, to choose among the platforms one
	// IGDB platform is linked to: the library's own habit is the best guess.
	games, err := repository.NewGameRepository(db, userID).CountByPlatform(ctx)
	if err != nil {
		return nil, err
	}

	matcher := &PlatformMatcher{
		candidates: make([]namematch.Candidate, 0, len(records)),
		names:      make(map[uint64]string, len(records)),
		links:      map[uint64][]uint64{},
	}
	// The listing is ordered by name, so a stable sort by games keeps ties
	// in alphabetical order.
	slices.SortStableFunc(records, func(a, b models.Platform) int { return cmp.Compare(games[b.ID], games[a.ID]) })
	for _, record := range records {
		matcher.candidates = append(matcher.candidates, namematch.Candidate{ID: record.ID, Name: record.Name})
		matcher.names[record.ID] = record.Name
		for _, platform := range record.IGDBPlatformIDs {
			matcher.links[platform] = append(matcher.links[platform], record.ID)
		}
	}
	return matcher, nil
}

// MatchAll pairs each platform with the platform it most likely is.
func (m *PlatformMatcher) MatchAll(platforms []igdb.Platform) []PlatformMatch {
	out := make([]PlatformMatch, 0, len(platforms))
	for _, platform := range platforms {
		out = append(out, PlatformMatch{
			IGDBPlatformID: platform.ID,
			Name:           platform.Name,
			Abbreviation:   platform.Abbreviation,
			Match:          m.match(platform),
		})
	}
	return out
}

// match prefers a link over any guess, and guesses from the abbreviation
// before the name: a library tends to call a platform what IGDB abbreviates
// it to ("PS5"), more than its full name. A shared prefix is not a guess
// worth making here, unlike for companies: "Xbox" is not "Xbox Series X",
// nor "Switch" the "Switch 2".
func (m *PlatformMatcher) match(platform igdb.Platform) *MatchTarget {
	if linked := m.links[platform.ID]; len(linked) > 0 {
		return &MatchTarget{ID: linked[0], Name: m.names[linked[0]], Reason: MatchLinked}
	}
	for _, name := range []string{platform.Abbreviation, platform.Name} {
		if name == "" {
			continue
		}
		if candidate, reason, ok := namematch.Best(name, m.candidates); ok && reason != namematch.ReasonPrefix {
			return &MatchTarget{ID: candidate.ID, Name: candidate.Name, Reason: MatchReason(reason)}
		}
	}
	return nil
}

// RememberIGDBGames keeps the names of games IGDB has just given, and those of
// their companies and platforms, so that whichever of them a game write then
// links to is named from the start.
func RememberIGDBGames(ctx context.Context, db *gorm.DB, results []igdb.Game) {
	var games []models.IGDBName
	var companies []models.IGDBName
	var platforms []models.IGDBName
	for _, result := range results {
		games = append(games, models.IGDBName{ID: result.ID, Name: result.Name})
		for _, company := range slices.Concat(result.Developers, result.Publishers) {
			companies = append(companies, models.IGDBName{ID: company.ID, Name: company.Name})
		}
		for _, platform := range result.Platforms {
			platforms = append(platforms, models.IGDBName{ID: platform.ID, Name: platform.Name})
		}
	}
	RememberIGDBNames(ctx, db, repository.IGDBGame, games)
	RememberIGDBNames(ctx, db, repository.IGDBCompany, companies)
	RememberIGDBNames(ctx, db, repository.IGDBPlatform, platforms)
}

// RememberIGDBNames keeps names IGDB has just given (see migration 00021).
// A failure is only logged: the answer the names came with is still good,
// and the copy is caught up the next time IGDB is asked.
func RememberIGDBNames(ctx context.Context, db *gorm.DB, kind repository.IGDBKind, names []models.IGDBName) {
	if err := repository.SaveIGDBNames(ctx, db, kind, names); err != nil {
		slog.Warn("could not save the names received from IGDB", "kind", kind, "error", err)
	}
}
