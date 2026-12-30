package repository

import (
	"context"
	"errors"
	"fmt"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/slug"
)

// Lookup constrains the four entities that share the same id/name/slug
// shape, so that they get one generic repository instead of four identical
// ones.
type Lookup interface {
	models.Genre | models.Developer | models.Publisher | models.Platform
}

// LookupRepository is the CRUD for a simple named entity, scoped to one
// owner exactly like GameRepository: the id is fixed at construction so no
// call site can forget the filter, and an id belonging to somebody else does
// not exist as far as this repository is concerned.
//
// Listing the games related to one of these is not here: it is a filter on
// GameRepository.List, which already has to support the same joins for the
// main table.
type LookupRepository[T Lookup] struct {
	db     *gorm.DB
	userID uint64
}

// NewLookupRepository builds a repository for one of the simple entities,
// scoped to one account's own records.
func NewLookupRepository[T Lookup](db *gorm.DB, userID uint64) *LookupRepository[T] {
	return &LookupRepository[T]{db: db, userID: userID}
}

// scoped starts a query restricted to this repository's owner.
func (r *LookupRepository[T]) scoped(ctx context.Context) *gorm.DB {
	return r.db.WithContext(ctx).Where("user_id = ?", r.userID)
}

// Create inserts entity, stamped with the repository's owner, and fills in
// its generated ID and slug.
func (r *LookupRepository[T]) Create(ctx context.Context, entity *T) error {
	RecordOf(entity).UserID = r.userID
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		assigned, err := r.assignSlug(ctx, tx, RecordOf(entity).Name, 0)
		if err != nil {
			return err
		}
		RecordOf(entity).Slug = assigned
		return tx.Create(entity).Error
	})
	return translate(err)
}

// Get returns the entity with the given ID, or ErrNotFound.
func (r *LookupRepository[T]) Get(ctx context.Context, id uint64) (*T, error) {
	var entity T
	if err := r.scoped(ctx).First(&entity, id).Error; err != nil {
		return nil, translate(err)
	}
	found := []T{entity}
	if err := r.attachIGDBLinks(ctx, found); err != nil {
		return nil, err
	}
	return &found[0], nil
}

// List returns every entity the owner has, ordered by name.
func (r *LookupRepository[T]) List(ctx context.Context) ([]T, error) {
	var entities []T
	if err := r.scoped(ctx).Order("name").Find(&entities).Error; err != nil {
		return nil, translate(err)
	}
	if err := r.attachIGDBLinks(ctx, entities); err != nil {
		return nil, err
	}
	return entities, nil
}

// Update overwrites the stored entity, stamped with the repository's owner so
// a request body cannot move a record to another account, and recomputes its
// slug from the new name the same way a game's is recomputed on a rename.
// Select("*") makes GORM write every column, including the zero values it
// would otherwise skip, so clearing an icon actually clears it.
func (r *LookupRepository[T]) Update(ctx context.Context, entity *T) error {
	RecordOf(entity).UserID = r.userID
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		assigned, err := r.assignSlug(ctx, tx, RecordOf(entity).Name, RecordOf(entity).ID)
		if err != nil {
			return err
		}
		RecordOf(entity).Slug = assigned

		result := tx.Model(entity).Where("user_id = ?", r.userID).Select("*").Updates(entity)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return ErrNotFound
		}
		return nil
	})
	if err != nil {
		return translate(err)
	}
	// Read back with its links, which a write leaves as they were, so that
	// what a caller hands back is the whole record, as a read would.
	updated := []T{*entity}
	if err := r.attachIGDBLinks(ctx, updated); err != nil {
		return err
	}
	*entity = updated[0]
	return nil
}

// assignSlug computes a unique slug for a name, scoped to this repository's
// owner. Like a game's, since these four entities are now one account's own
// records rather than shared, two accounts are free to both have a genre
// that folds to the same slug. excludeID lets Update recompute an entity's
// own slug without colliding with the row it is already on.
func (r *LookupRepository[T]) assignSlug(ctx context.Context, tx *gorm.DB, name string, excludeID uint64) (string, error) {
	base := slug.Make(name)
	candidate := base

	for suffix := 2; ; suffix++ {
		var zero T
		query := tx.WithContext(ctx).Model(&zero).Where("user_id = ? AND slug = ?", r.userID, candidate)
		if excludeID != 0 {
			query = query.Where("id != ?", excludeID)
		}

		var count int64
		if err := query.Count(&count).Error; err != nil {
			return "", err
		}
		if count == 0 {
			return candidate, nil
		}
		candidate = fmt.Sprintf("%s-%d", base, suffix)
	}
}

// RecordOf is the fields a genre, developer, publisher or platform shares
// with the other three, to read or write.
func RecordOf[T Lookup](entity *T) *models.Record {
	return any(entity).(interface{ Base() *models.Record }).Base()
}

// lookupTables are the tables that tell the four entities apart: its own, where
// a game points at one (the join table of the N:M ones, the games table itself
// for a platform), and where one is linked to IGDB, if it can be.
type lookupTables struct {
	table                   string
	usageTable, usageColumn string
	igdb                    *igdbLinkSpec
}

// tablesOf describes T's tables. A type switch rather than an argument to
// NewLookupRepository, so that the call sites stay as short as they are.
func tablesOf[T Lookup]() lookupTables {
	var zero T
	switch any(zero).(type) {
	case models.Genre:
		return lookupTables{"genres", "game_genres", "genre_id", nil}
	case models.Developer:
		return lookupTables{"developers", "game_developers", "developer_id",
			&igdbLinkSpec{"developer_igdb_companies", "igdb_company_id", "developer_id", true, "developers", IGDBCompany}}
	case models.Publisher:
		return lookupTables{"publishers", "game_publishers", "publisher_id",
			&igdbLinkSpec{"publisher_igdb_companies", "igdb_company_id", "publisher_id", true, "publishers", IGDBCompany}}
	case models.Platform:
		return lookupTables{"platforms", "games", "platform_id",
			&igdbLinkSpec{"platform_igdb_platforms", "igdb_platform_id", "platform_id", false, "", IGDBPlatform}}
	default:
		// Unreachable: the Lookup constraint lists exactly those four.
		panic("not a genre, developer, publisher or platform")
	}
}

// inUse reports whether any game still points at the record. The count is
// not scoped by owner: a game can only ever name a lookup row of its own
// account (see GameRepository's ownership validation), so an id already
// identifies at most one owner's usage.
func lookupInUse[T Lookup](db *gorm.DB, id uint64) (bool, error) {
	tables := tablesOf[T]()

	var count int64
	if err := db.Table(tables.usageTable).Where(tables.usageColumn+" = ?", id).Count(&count).Error; err != nil {
		return false, err
	}
	return count > 0, nil
}

// Delete removes the entity, unless a game still points at it, in which case
// it returns ErrInUse.
//
// The refusal is the point: the join tables cascade on delete and
// games.platform_id is set to NULL, so without it, deleting a genre would
// quietly strip it from every game that still carries it. Emptying a record
// of its last game first makes the deletion an explicit act rather than a
// side effect.
//
// The check and the delete share a transaction so that a game created in
// between cannot lose its genre to a delete that read a stale count. The
// record is looked up as the owner's first, so that another account's id is
// ErrNotFound, as it is everywhere else, whether or not its games use it.
func (r *LookupRepository[T]) Delete(ctx context.Context, id uint64) error {
	err := r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var entity T
		if err := tx.Where("user_id = ?", r.userID).First(&entity, id).Error; err != nil {
			return err
		}

		inUse, err := lookupInUse[T](tx, id)
		if err != nil {
			return err
		}
		if inUse {
			return ErrInUse
		}

		result := tx.Where("user_id = ?", r.userID).Delete(&entity, id)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return ErrNotFound
		}
		return nil
	})
	return translate(err)
}

// DeleteAll deletes every one of the owner's entities, whether or not games
// use them, and says how many there were. A game keeps the rest of itself:
// its platform is cleared, and its links to the others go with them (ON
// DELETE SET NULL and CASCADE, see migration 00001).
func (r *LookupRepository[T]) DeleteAll(ctx context.Context) (int64, error) {
	return deleteOwned(ctx, r.db, tablesOf[T]().table, r.userID)
}

// FindByName returns the owner's entity with that name, or ErrNotFound.
//
// The comparison is the database's, not Go's: the name columns use a case-
// and accent-insensitive collation, so "pokemon" finds "Pokémon". That is what
// makes the JSON import idempotent: importing the same file twice does not
// end up with the same genre stored under two spellings.
func (r *LookupRepository[T]) FindByName(ctx context.Context, name string) (*T, error) {
	var entity T
	if err := r.scoped(ctx).Where("name = ?", name).First(&entity).Error; err != nil {
		return nil, translate(err)
	}
	return &entity, nil
}

// FindOrCreate returns the id of the owner's record with that name, creating
// it first when there is none. The name is matched the same way FindByName
// matches it, ignoring case and accents.
func (r *LookupRepository[T]) FindOrCreate(ctx context.Context, name string) (uint64, error) {
	existing, err := r.FindByName(ctx, name)
	if err == nil {
		return RecordOf(existing).ID, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return 0, err
	}

	var entity T
	RecordOf(&entity).Name = name
	if err := r.Create(ctx, &entity); err != nil {
		return 0, err
	}
	return RecordOf(&entity).ID, nil
}
