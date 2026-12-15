package repository

import (
	"context"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
)

// DeletedRepository is the data access for one owner's deleted items (see
// migration 00030), scoped like GameRepository.
type DeletedRepository struct {
	db     *gorm.DB
	userID uint64
}

// NewDeletedRepository builds the repository of one account's deleted items.
func NewDeletedRepository(db *gorm.DB, userID uint64) *DeletedRepository {
	return &DeletedRepository{db: db, userID: userID}
}

func (r *DeletedRepository) scoped(ctx context.Context) *gorm.DB {
	return r.db.WithContext(ctx).Where("user_id = ?", r.userID)
}

// Create stores an item, stamped with the repository's owner.
func (r *DeletedRepository) Create(ctx context.Context, item *models.DeletedItem) error {
	item.UserID = r.userID
	return translate(r.db.WithContext(ctx).Create(item).Error)
}

// List returns every item, most recently deleted first.
func (r *DeletedRepository) List(ctx context.Context) ([]models.DeletedItem, error) {
	items := []models.DeletedItem{}
	err := r.scoped(ctx).Order("deleted_at DESC, id DESC").Find(&items).Error
	return items, translate(err)
}

// Get returns the item with that id, or ErrNotFound.
func (r *DeletedRepository) Get(ctx context.Context, id uint64) (*models.DeletedItem, error) {
	var item models.DeletedItem
	if err := r.scoped(ctx).First(&item, id).Error; err != nil {
		return nil, translate(err)
	}
	return &item, nil
}

// Latest returns the most recently deleted item of that kind and name, or
// ErrNotFound. Names compare like the records' own, ignoring case and
// accents (see migration 00001).
func (r *DeletedRepository) Latest(ctx context.Context, kind models.DeletedKind, name string) (*models.DeletedItem, error) {
	var item models.DeletedItem
	err := r.scoped(ctx).Where("kind = ? AND name = ?", kind, name).
		Order("deleted_at DESC, id DESC").First(&item).Error
	if err != nil {
		return nil, translate(err)
	}
	return &item, nil
}

// Delete removes one item, or returns ErrNotFound.
func (r *DeletedRepository) Delete(ctx context.Context, id uint64) error {
	result := r.scoped(ctx).Delete(&models.DeletedItem{}, id)
	if result.Error != nil {
		return translate(result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteAll removes every item, and returns how many there were.
func (r *DeletedRepository) DeleteAll(ctx context.Context) (int64, error) {
	result := r.scoped(ctx).Delete(&models.DeletedItem{})
	return result.RowsAffected, translate(result.Error)
}
