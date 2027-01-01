package service

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// PlatformLookup reads IGDB platforms by id, as igdb.Client.Platforms does.
type PlatformLookup func(ctx context.Context, ids []uint64) ([]igdb.Platform, error)

// GameNameLookup names IGDB games by id, as igdb.Client.GameNames does.
type GameNameLookup func(ctx context.Context, ids []uint64) ([]igdb.GameName, error)

// igdbPace spaces the requests of the startup pass, so that naming a large
// library stays under the four requests a second IGDB allows, and leaves
// room for the searches of whoever is using the app meanwhile.
const igdbPace = 250 * time.Millisecond

// FillIGDBNames names every IGDB company, platform and game that some
// account links to and igdb_names has no name for yet (see migrations 00021
// and 00025): the links made before the table existed, and those a backup
// brought in since.
//
// Unlike BackfillCompanyCountries it runs on every startup, since a restore
// can bring new links in at any time, and it has nothing to undo by hand:
// with every link named it only reads the database. A record IGDB does not
// know stays unnamed, and is asked about again on the next startup, as is
// the rest of a kind whose lookup failed: the other kinds are named all the
// same. It returns how many records it named.
func FillIGDBNames(
	ctx context.Context, db *gorm.DB, companies CompanyLookup, platforms PlatformLookup, games GameNameLookup,
) (int, error) {
	n1, err1 := fillIGDBNames(ctx, db, repository.IGDBCompany, companies,
		func(c igdb.Company) models.IGDBName { return models.IGDBName{ID: c.ID, Name: c.Name} })
	n2, err2 := fillIGDBNames(ctx, db, repository.IGDBPlatform, platforms,
		func(p igdb.Platform) models.IGDBName { return models.IGDBName{ID: p.ID, Name: p.Name} })
	n3, err3 := fillIGDBNames(ctx, db, repository.IGDBGame, games,
		func(g igdb.GameName) models.IGDBName { return models.IGDBName{ID: g.ID, Name: g.Name} })
	return n1 + n2 + n3, errors.Join(err1, err2, err3)
}

// fillIGDBNames names the unnamed links of one kind, reading them from IGDB
// with lookup as many at once as it answers, one request every igdbPace.
func fillIGDBNames[R any](
	ctx context.Context, db *gorm.DB, kind repository.IGDBKind,
	lookup func(ctx context.Context, ids []uint64) ([]R, error), nameOf func(R) models.IGDBName,
) (int, error) {
	named := 0
	ids, err := repository.UnnamedIGDBLinks(ctx, db, kind)
	if err != nil {
		return named, err
	}
	// igdb.Client reads platforms and games as many at once as companies.
	for batch := range slices.Chunk(ids, companiesPerRequest) {
		select {
		case <-ctx.Done():
			return named, ctx.Err()
		case <-time.After(igdbPace):
		}
		found, err := lookup(ctx, batch)
		if err != nil {
			return named, fmt.Errorf("getting the names of IGDB %ss: %w", kind, err)
		}
		names := make([]models.IGDBName, 0, len(found))
		for _, record := range found {
			names = append(names, nameOf(record))
		}
		if err := repository.SaveIGDBNames(ctx, db, kind, names); err != nil {
			return named, err
		}
		named += len(names)
	}
	return named, nil
}
