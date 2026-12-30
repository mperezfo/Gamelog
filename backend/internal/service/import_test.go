package service_test

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"testing"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
	"github.com/mperezfo/gamelog/internal/service"
	"github.com/mperezfo/gamelog/internal/testsupport"
)

// TestImportsInTwoAccountsAtOnce: MariaDB cancels one of two transactions that
// wait for each other, so neither import may lock what the other one writes.
func TestImportsInTwoAccountsAtOnce(t *testing.T) {
	ctx := context.Background()
	db := testsupport.NewDatabase(t)
	users := repository.NewUserRepository(db)

	const count = 60
	entries := make([]map[string]any, count)
	for i := range entries {
		entries[i] = map[string]any{
			"title":      fmt.Sprintf("Game %d", i),
			"genres":     []string{fmt.Sprintf("Genre %d", i%5)},
			"developers": []string{fmt.Sprintf("Developer %d", i%20)},
			"publishers": []string{fmt.Sprintf("Publisher %d", i%20)},
			"platform":   fmt.Sprintf("Platform %d", i%5),
		}
	}
	data, err := json.Marshal(map[string]any{"games": entries})
	if err != nil {
		t.Fatalf("writing the document: %v", err)
	}
	var document service.ImportDocument
	if err := json.Unmarshal(data, &document); err != nil {
		t.Fatalf("reading the document: %v", err)
	}

	for round := range 5 {
		// New accounts each time: one with no games locks more than one with
		// some.
		var accounts [2]uint64
		for i := range accounts {
			user := &models.User{Username: fmt.Sprintf("player%d-%d", round, i), PasswordHash: "not a real hash"}
			if err := users.Create(ctx, user); err != nil {
				t.Fatalf("creating an account: %v", err)
			}
			accounts[i] = user.ID
		}

		for _, step := range []struct {
			name    string
			options service.ImportOptions
		}{
			{"replacing in empty libraries", service.ImportOptions{Mode: service.ImportModeReplace}},
			{"restoring over full libraries", service.ImportOptions{Mode: service.ImportModeReplace, ReplaceRecords: true}},
			{"merging into full libraries", service.ImportOptions{Mode: service.ImportModeMerge}},
		} {
			var wait sync.WaitGroup
			for _, account := range accounts {
				wait.Go(func() {
					if _, err := service.NewImporter(db, account).Import(ctx, document, step.options); err != nil {
						t.Errorf("round %d, %s: %v", round, step.name, err)
					}
				})
			}
			wait.Wait()
		}

		for _, account := range accounts {
			games, err := repository.NewGameRepository(db, account).List(ctx, repository.GameFilter{})
			if err != nil {
				t.Fatalf("listing the games: %v", err)
			}
			if len(games) != count {
				t.Errorf("round %d: the library has %d games, want %d", round, len(games), count)
			}
		}
	}
}

// TestGamesInTwoAccountsAtOnce is the same for games created one by one.
func TestGamesInTwoAccountsAtOnce(t *testing.T) {
	ctx := context.Background()
	db := testsupport.NewDatabase(t)
	users := repository.NewUserRepository(db)

	var wait sync.WaitGroup
	for i := range 2 {
		user := &models.User{Username: fmt.Sprintf("player%d", i), PasswordHash: "not a real hash"}
		if err := users.Create(ctx, user); err != nil {
			t.Fatalf("creating an account: %v", err)
		}
		genre := &models.Genre{Record: models.Record{Name: "Shooter"}}
		if err := repository.NewLookupRepository[models.Genre](db, user.ID).Create(ctx, genre); err != nil {
			t.Fatalf("creating a genre: %v", err)
		}
		games := repository.NewGameRepository(db, user.ID)
		wait.Go(func() {
			for n := range 100 {
				game := &models.Game{Title: fmt.Sprintf("Game %d", n), Status: models.StatusPlayed}
				if err := games.Create(ctx, game, repository.GameRelations{GenreIDs: []uint64{genre.ID}}); err != nil {
					t.Errorf("creating game %d: %v", n, err)
				}
			}
		})
	}
	wait.Wait()
}
