package service_test

import (
	"context"
	"errors"
	"testing"

	"github.com/mperezfo/gamelog/internal/igdb"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

func TestFillIGDBNamesNamesWhatIsMissing(t *testing.T) {
	ctx := context.Background()
	db := testsupport.NewDatabase(t)

	users := repository.NewUserRepository(db)
	var owners []uint64
	for _, name := range []string{"alice", "bob"} {
		user := &models.User{Username: name, PasswordHash: "not a real hash"}
		if err := users.Create(ctx, user); err != nil {
			t.Fatalf("creating %s: %v", name, err)
		}
		owners = append(owners, user.ID)
	}

	developers := repository.NewLookupRepository[models.Developer](db, owners[0])
	publishers := repository.NewLookupRepository[models.Publisher](db, owners[1])
	platforms := repository.NewLookupRepository[models.Platform](db, owners[1])

	nintendo := models.Developer{Record: models.Record{Name: "Nintendo"}}
	if err := developers.Create(ctx, &nintendo); err != nil {
		t.Fatalf("creating Nintendo: %v", err)
	}
	devolver := models.Publisher{Record: models.Record{Name: "Devolver Digital"}}
	if err := publishers.Create(ctx, &devolver); err != nil {
		t.Fatalf("creating Devolver Digital: %v", err)
	}
	pc := models.Platform{Record: models.Record{Name: "PC"}}
	if err := platforms.Create(ctx, &pc); err != nil {
		t.Fatalf("creating PC: %v", err)
	}

	// 70 is linked twice, in two accounts, and 900 already has a name.
	if err := developers.LinkIGDB(ctx, []repository.IGDBLink{
		{ID: nintendo.ID, IGDBID: 70}, {ID: nintendo.ID, IGDBID: 900}, {ID: nintendo.ID, IGDBID: 5},
	}); err != nil {
		t.Fatalf("linking developers: %v", err)
	}
	if err := publishers.LinkIGDB(ctx, []repository.IGDBLink{{ID: devolver.ID, IGDBID: 70}}); err != nil {
		t.Fatalf("linking publishers: %v", err)
	}
	if err := platforms.LinkIGDB(ctx, []repository.IGDBLink{{ID: pc.ID, IGDBID: 6}}); err != nil {
		t.Fatalf("linking platforms: %v", err)
	}
	if err := repository.SaveIGDBNames(ctx, db, repository.IGDBCompany,
		[]models.IGDBName{{ID: 900, Name: "Nintendo EPD"}}); err != nil {
		t.Fatalf("naming 900: %v", err)
	}

	// One game linked to IGDB game 26192 and one to none.
	games := repository.NewGameRepository(db, owners[1])
	re4ID := uint64(26192)
	re4 := models.Game{Title: "RE4", Status: models.StatusWishlist, IGDBID: &re4ID}
	if err := games.Create(ctx, &re4, repository.GameRelations{}); err != nil {
		t.Fatalf("creating RE4: %v", err)
	}
	if err := games.Create(ctx, &models.Game{Title: "Unlinked", Status: models.StatusWishlist}, repository.GameRelations{}); err != nil {
		t.Fatalf("creating an unlinked game: %v", err)
	}

	var askedCompanies, askedPlatforms, askedGames [][]uint64
	companies := func(_ context.Context, ids []uint64) ([]igdb.Company, error) {
		askedCompanies = append(askedCompanies, ids)
		out := []igdb.Company{}
		for _, id := range ids {
			// 5 is unknown to IGDB.
			if id == 70 {
				out = append(out, igdb.Company{ID: id, Name: "Nintendo"})
			}
		}
		return out, nil
	}
	lookupPlatforms := func(_ context.Context, ids []uint64) ([]igdb.Platform, error) {
		askedPlatforms = append(askedPlatforms, ids)
		return []igdb.Platform{{ID: 6, Name: "PC (Microsoft Windows)"}}, nil
	}
	gameNames := func(_ context.Context, ids []uint64) ([]igdb.GameName, error) {
		askedGames = append(askedGames, ids)
		return []igdb.GameName{{ID: 26192, Name: "Resident Evil 4"}}, nil
	}

	named, err := service.FillIGDBNames(ctx, db, companies, lookupPlatforms, gameNames)
	if err != nil {
		t.Fatalf("naming: %v", err)
	}
	if named != 3 {
		t.Errorf("named %d records, want 70, 6 and 26192", named)
	}
	if len(askedCompanies) != 1 || len(askedCompanies[0]) != 2 ||
		askedCompanies[0][0] != 5 || askedCompanies[0][1] != 70 {
		t.Errorf("asked IGDB about companies %v, want once about the unnamed 5 and 70", askedCompanies)
	}
	if len(askedPlatforms) != 1 || len(askedPlatforms[0]) != 1 {
		t.Errorf("asked IGDB about platforms %v, want once about 6", askedPlatforms)
	}
	if len(askedGames) != 1 || len(askedGames[0]) != 1 || askedGames[0][0] != 26192 {
		t.Errorf("asked IGDB about games %v, want once about 26192, and not about the unlinked game", askedGames)
	}
	gotGame, err := games.Get(ctx, re4.ID)
	if err != nil {
		t.Fatalf("reading RE4: %v", err)
	}
	if gotGame.IGDBName == nil || *gotGame.IGDBName != "Resident Evil 4" {
		t.Errorf("RE4 reads with igdb_name %v, want Resident Evil 4", gotGame.IGDBName)
	}

	got, err := developers.Get(ctx, nintendo.ID)
	if err != nil {
		t.Fatalf("reading Nintendo: %v", err)
	}
	want := []models.IGDBName{{ID: 70, Name: "Nintendo"}, {ID: 900, Name: "Nintendo EPD"}}
	if len(got.IGDBNames) != len(want) || got.IGDBNames[0] != want[0] || got.IGDBNames[1] != want[1] {
		t.Errorf("Nintendo reads with igdb_names %+v, want %+v", got.IGDBNames, want)
	}
	if len(got.IGDBCompanyIDs) != 3 {
		t.Errorf("Nintendo reads with igdb_company_ids %v, want all three", got.IGDBCompanyIDs)
	}

	// With everything named that IGDB knows, a second run only asks about
	// the record it does not.
	askedCompanies, askedPlatforms, askedGames = nil, nil, nil
	named, err = service.FillIGDBNames(ctx, db, companies, lookupPlatforms, gameNames)
	if err != nil || named != 0 {
		t.Errorf("second run named %d (%v), want nothing", named, err)
	}
	if len(askedCompanies) != 1 || len(askedCompanies[0]) != 1 || askedCompanies[0][0] != 5 || len(askedPlatforms) != 0 || len(askedGames) != 0 {
		t.Errorf("second run asked about companies %v, platforms %v and games %v, want only company 5",
			askedCompanies, askedPlatforms, askedGames)
	}

	// A kind whose lookup fails is reported, and the others are named all
	// the same.
	kestrelID := uint64(1)
	kestrel := models.Game{Title: "Kestrel", Status: models.StatusWishlist, IGDBID: &kestrelID}
	if err := games.Create(ctx, &kestrel, repository.GameRelations{}); err != nil {
		t.Fatalf("creating Kestrel: %v", err)
	}
	failing := func(context.Context, []uint64) ([]igdb.Company, error) { return nil, errors.New("IGDB is down") }
	kestrelName := func(_ context.Context, ids []uint64) ([]igdb.GameName, error) {
		return []igdb.GameName{{ID: 1, Name: "Project Kestrel"}}, nil
	}
	named, err = service.FillIGDBNames(ctx, db, failing, lookupPlatforms, kestrelName)
	if err == nil || named != 1 {
		t.Errorf("run with companies failing named %d (%v), want Kestrel and the error", named, err)
	}
	if got, err := games.Get(ctx, kestrel.ID); err != nil || got.IGDBName == nil || *got.IGDBName != "Project Kestrel" {
		t.Errorf("Kestrel reads with igdb_name %v (%v), want Project Kestrel despite the companies failing", got.IGDBName, err)
	}
}
