package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// Deleting a game or a record keeps a copy of it, in the interchange format of
// the export, which it can be restored from. A restore goes through the
// importer, the same way a file of one game would, but never writes over
// anything: what it would collide with is a conflict, and the copy stays.

// DeletedEntry is one deleted item, as the list of them shows it.
type DeletedEntry struct {
	ID        uint64             `json:"id" doc:"Id of the deleted item." example:"12"`
	Kind      models.DeletedKind `json:"kind" enum:"game,platform,genre,developer,publisher" doc:"What was deleted." example:"game"`
	Name      string             `json:"name" doc:"Its title or name." example:"Hollow Knight"`
	DeletedAt time.Time          `json:"deleted_at" doc:"When it was deleted."`
	ExpiresAt *time.Time         `json:"expires_at" doc:"When it is deleted for good. Null when it is kept until deleted by hand."`
	Game      *GameEntry         `json:"game,omitempty" doc:"The game, as an export writes it. Only for a game."`
	Record    *LookupEntry       `json:"record,omitempty" doc:"The record, as an export writes it. Only for a platform, genre, developer or publisher."`
}

// RestoreConflictError is a restore refused because it would write over
// something: a game with that title, or a record with that name, is in the
// library again.
type RestoreConflictError struct {
	Reason string
}

func (e *RestoreConflictError) Error() string { return e.Reason }

// DeleteGame deletes one of the user's games and keeps a copy of it, and
// returns the copy's id, to restore it from. The copy and the delete are one
// transaction.
func DeleteGame(ctx context.Context, db *gorm.DB, userID, id uint64) (uint64, error) {
	var kept uint64
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		games := repository.NewGameRepository(tx, userID)
		game, err := games.Get(ctx, id)
		if err != nil {
			return err
		}

		entry := exportGame(*game)
		// The cover is kept in a column of its own (see migration 00030).
		image := entry.CoverImageURL
		entry.CoverImageURL = nil
		if kept, err = keep(ctx, tx, userID, models.DeletedGame, game.Title, image, entry); err != nil {
			return err
		}
		return games.Delete(ctx, id)
	}, repository.GameWrites)
	return kept, err
}

// DeleteLookup deletes one of the user's platforms, genres, developers or
// publishers and keeps a copy of it, and returns the copy's id. It is
// refused with repository.ErrInUse, and nothing kept, while a game carries
// it.
func DeleteLookup[T repository.Lookup](ctx context.Context, db *gorm.DB, userID, id uint64) (uint64, error) {
	var kept uint64
	err := db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		records := repository.NewLookupRepository[T](tx, userID)
		record, err := records.Get(ctx, id)
		if err != nil {
			return err
		}
		if err := records.Delete(ctx, id); err != nil {
			return err
		}
		entry := exportLookup(*record)
		kept, err = keep(ctx, tx, userID, lookupKind[T](), entry.Name, nil, entry)
		return err
	})
	return kept, err
}

// keep stores the copy of a deleted item, and returns its id.
func keep(ctx context.Context, tx *gorm.DB, userID uint64, kind models.DeletedKind, name string, image *string, entry any) (uint64, error) {
	snapshot, err := json.Marshal(entry)
	if err != nil {
		return 0, err
	}
	item := &models.DeletedItem{
		Kind:      kind,
		Name:      name,
		ImageURL:  image,
		DeletedAt: time.Now().UTC(),
		Snapshot:  snapshot,
	}
	if err := repository.NewDeletedRepository(tx, userID).Create(ctx, item); err != nil {
		return 0, err
	}
	return item.ID, nil
}

// ListDeleted returns the user's deleted items, most recently deleted first,
// with when each is deleted for good when they are kept for days (0 is until
// deleted by hand).
func ListDeleted(ctx context.Context, db *gorm.DB, userID uint64, days int) ([]DeletedEntry, error) {
	items, err := repository.NewDeletedRepository(db, userID).List(ctx)
	if err != nil {
		return nil, err
	}

	entries := make([]DeletedEntry, 0, len(items))
	for _, item := range items {
		entry := DeletedEntry{ID: item.ID, Kind: item.Kind, Name: item.Name, DeletedAt: item.DeletedAt}
		if days > 0 {
			expires := item.DeletedAt.AddDate(0, 0, days)
			entry.ExpiresAt = &expires
		}
		if item.Kind == models.DeletedGame {
			game, err := gameSnapshot(item)
			if err != nil {
				return nil, err
			}
			entry.Game = game
		} else {
			var record LookupEntry
			if err := json.Unmarshal(item.Snapshot, &record); err != nil {
				return nil, fmt.Errorf("reading deleted item %d: %w", item.ID, err)
			}
			entry.Record = &record
		}
		entries = append(entries, entry)
	}
	return entries, nil
}

// gameSnapshot reads a deleted game back, with its cover.
func gameSnapshot(item models.DeletedItem) (*GameEntry, error) {
	var game GameEntry
	if err := json.Unmarshal(item.Snapshot, &game); err != nil {
		return nil, fmt.Errorf("reading deleted item %d: %w", item.ID, err)
	}
	game.CoverImageURL = item.ImageURL
	return &game, nil
}

// RestoreDeleted puts a deleted item back in the library and forgets the
// copy. A game comes back as it was, with its cover, platform, genres,
// developers and publishers. A record a game names that is not in the
// library is restored along with it from its own copy when there is one, and
// created with nothing but its name otherwise.
//
// It never writes over anything: a game with the same title, or a record
// with the same name, is a *RestoreConflictError, and the copy stays.
func RestoreDeleted(ctx context.Context, db *gorm.DB, userID, id uint64) error {
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		deleted := repository.NewDeletedRepository(tx, userID)
		item, err := deleted.Get(ctx, id)
		if err != nil {
			return err
		}

		document := Document{
			Version:    FormatVersion,
			Platforms:  []LookupEntry{},
			Genres:     []LookupEntry{},
			Developers: []LookupEntry{},
			Publishers: []LookupEntry{},
			Games:      []GameEntry{},
		}

		if item.Kind == models.DeletedGame {
			game, err := gameSnapshot(*item)
			if err != nil {
				return err
			}
			taken, err := repository.NewGameRepository(tx, userID).FindByTitle(ctx, game.Title)
			if err != nil {
				return err
			}
			if len(taken) > 0 {
				return &RestoreConflictError{Reason: fmt.Sprintf("a game titled %q is in the library already", game.Title)}
			}
			if err := withRecords(ctx, tx, userID, game, &document); err != nil {
				return err
			}
			document.Games = append(document.Games, *game)
		} else {
			kind, ok := lookupKinds[item.Kind]
			if !ok {
				return fmt.Errorf("deleted item %d is of an unknown kind %q", item.ID, item.Kind)
			}
			var record LookupEntry
			if err := json.Unmarshal(item.Snapshot, &record); err != nil {
				return fmt.Errorf("reading deleted item %d: %w", item.ID, err)
			}
			exists, err := kind.exists(ctx, tx, userID, record.Name)
			if err != nil {
				return err
			}
			if exists {
				return &RestoreConflictError{Reason: fmt.Sprintf("a %s named %q is in the library already", item.Kind, record.Name)}
			}
			*kind.section(&document) = append(*kind.section(&document), record)
		}

		if err := importRestored(ctx, tx, userID, document); err != nil {
			return err
		}
		return deleted.Delete(ctx, item.ID)
	}, repository.GameWrites)
}

// withRecords adds to the document the deleted records a game names that the
// library does not have, and forgets their copies: they come back with it.
func withRecords(ctx context.Context, tx *gorm.DB, userID uint64, game *GameEntry, document *Document) error {
	deleted := repository.NewDeletedRepository(tx, userID)
	named := map[models.DeletedKind][]string{
		models.DeletedGenre:     game.Genres,
		models.DeletedDeveloper: game.Developers,
		models.DeletedPublisher: game.Publishers,
	}
	if game.Platform != nil {
		named[models.DeletedPlatform] = []string{*game.Platform}
	}

	for kindName, names := range named {
		kind := lookupKinds[kindName]
		for _, name := range names {
			exists, err := kind.exists(ctx, tx, userID, name)
			if err != nil {
				return err
			}
			if exists {
				continue
			}
			item, err := deleted.Latest(ctx, kindName, name)
			if errors.Is(err, repository.ErrNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			var record LookupEntry
			if err := json.Unmarshal(item.Snapshot, &record); err != nil {
				return fmt.Errorf("reading deleted item %d: %w", item.ID, err)
			}
			*kind.section(document) = append(*kind.section(document), record)
			if err := deleted.Delete(ctx, item.ID); err != nil {
				return err
			}
		}
	}
	return nil
}

// importRestored writes the document of a restore, which holds nothing that
// is in the library already, so the merge only ever creates.
func importRestored(ctx context.Context, tx *gorm.DB, userID uint64, document Document) error {
	data, err := json.Marshal(document)
	if err != nil {
		return err
	}
	var parsed ImportDocument
	if err := json.Unmarshal(data, &parsed); err != nil {
		return err
	}

	report, err := NewImporter(tx, userID).Import(ctx, parsed, ImportOptions{Mode: ImportModeMerge})
	if err != nil {
		return err
	}
	// A copy is the importer's own output, so nothing in it is ever skipped;
	// if something were, the restore would be incomplete.
	if len(report.Skipped) > 0 {
		return fmt.Errorf("the restore left out %s: %s", report.Skipped[0].Entry, report.Skipped[0].Message)
	}
	return nil
}

// ForgetDeleted deletes one copy for good.
func ForgetDeleted(ctx context.Context, db *gorm.DB, userID, id uint64) error {
	return repository.NewDeletedRepository(db, userID).Delete(ctx, id)
}

// PurgeDeleted deletes for good, in every account, the copies of what was
// deleted more than days ago, and returns how many there were. With days 0
// it deletes nothing: they are kept until deleted by hand.
func PurgeDeleted(ctx context.Context, db *gorm.DB, days int, now time.Time) (int64, error) {
	if days <= 0 {
		return 0, nil
	}
	result := db.WithContext(ctx).Where("deleted_at < ?", now.AddDate(0, 0, -days)).Delete(&models.DeletedItem{})
	return result.RowsAffected, result.Error
}

// EmptyDeleted deletes every copy for good.
func EmptyDeleted(ctx context.Context, db *gorm.DB, userID uint64) error {
	_, err := repository.NewDeletedRepository(db, userID).DeleteAll(ctx)
	return err
}

// lookupKind is what a deleted record of an entity is.
func lookupKind[T repository.Lookup]() models.DeletedKind {
	var record T
	switch any(record).(type) {
	case models.Platform:
		return models.DeletedPlatform
	case models.Genre:
		return models.DeletedGenre
	case models.Developer:
		return models.DeletedDeveloper
	case models.Publisher:
		return models.DeletedPublisher
	}
	panic("unreachable: Lookup has four members")
}

// lookupKindOps is what a restore needs of each of the four entities.
type lookupKindOps struct {
	exists  func(ctx context.Context, tx *gorm.DB, userID uint64, name string) (bool, error)
	section func(document *Document) *[]LookupEntry
}

var lookupKinds = map[models.DeletedKind]lookupKindOps{
	models.DeletedPlatform:  {lookupExists[models.Platform], func(d *Document) *[]LookupEntry { return &d.Platforms }},
	models.DeletedGenre:     {lookupExists[models.Genre], func(d *Document) *[]LookupEntry { return &d.Genres }},
	models.DeletedDeveloper: {lookupExists[models.Developer], func(d *Document) *[]LookupEntry { return &d.Developers }},
	models.DeletedPublisher: {lookupExists[models.Publisher], func(d *Document) *[]LookupEntry { return &d.Publishers }},
}

// lookupExists reports whether the user has a record of that entity with
// that name.
func lookupExists[T repository.Lookup](ctx context.Context, tx *gorm.DB, userID uint64, name string) (bool, error) {
	_, err := repository.NewLookupRepository[T](tx, userID).FindByName(ctx, name)
	if errors.Is(err, repository.ErrNotFound) {
		return false, nil
	}
	return err == nil, err
}
