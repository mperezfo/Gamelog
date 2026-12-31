package repository

import (
	"context"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
)

// APITokenRepository is the data access for personal API tokens.
type APITokenRepository struct {
	db *gorm.DB
}

// NewAPITokenRepository builds the API token repository.
func NewAPITokenRepository(db *gorm.DB) *APITokenRepository {
	return &APITokenRepository{db: db}
}

// Create stores a new token.
func (r *APITokenRepository) Create(ctx context.Context, token *models.APIToken) error {
	return translate(r.db.WithContext(ctx).Create(token).Error)
}

// List returns the tokens of one account, newest first.
func (r *APITokenRepository) List(ctx context.Context, userID uint64) ([]models.APIToken, error) {
	tokens := []models.APIToken{}
	err := r.db.WithContext(ctx).
		Where("user_id = ?", userID).
		Order("created_at DESC, id DESC").
		Find(&tokens).Error
	return tokens, translate(err)
}

// Get returns one of an account's tokens, or ErrNotFound when it has none
// with that id.
func (r *APITokenRepository) Get(ctx context.Context, userID, id uint64) (*models.APIToken, error) {
	var token models.APIToken
	if err := r.db.WithContext(ctx).Where("user_id = ?", userID).Take(&token, id).Error; err != nil {
		return nil, translate(err)
	}
	return &token, nil
}

// SetAccess stores what a token may do.
func (r *APITokenRepository) SetAccess(ctx context.Context, token *models.APIToken) error {
	return translate(r.db.WithContext(ctx).
		Model(&models.APIToken{}).
		Where("user_id = ? AND id = ?", token.UserID, token.ID).
		Updates(map[string]any{
			"read_only":  token.ReadOnly,
			"can_add":    token.CanAdd,
			"can_edit":   token.CanEdit,
			"can_delete": token.CanDelete,
		}).Error)
}

// Count returns how many tokens an account has.
func (r *APITokenRepository) Count(ctx context.Context, userID uint64) (int64, error) {
	var count int64
	err := r.db.WithContext(ctx).Model(&models.APIToken{}).Where("user_id = ?", userID).Count(&count).Error
	return count, translate(err)
}

// Resolve returns the token with that hash together with its account, or
// ErrNotFound.
func (r *APITokenRepository) Resolve(ctx context.Context, tokenHash []byte) (*models.APIToken, *models.User, error) {
	var token models.APIToken
	if err := r.db.WithContext(ctx).Where("token_hash = ?", tokenHash).First(&token).Error; err != nil {
		return nil, nil, translate(err)
	}

	var user models.User
	if err := r.db.WithContext(ctx).First(&user, token.UserID).Error; err != nil {
		return nil, nil, translate(err)
	}
	return &token, &user, nil
}

// Touch records that a token was used.
func (r *APITokenRepository) Touch(ctx context.Context, id uint64, at time.Time) error {
	return translate(r.db.WithContext(ctx).
		Model(&models.APIToken{}).
		Where("id = ?", id).
		Update("last_used_at", at).Error)
}

// DeleteForUser revokes every token of one account, and returns how many
// there were.
func (r *APITokenRepository) DeleteForUser(ctx context.Context, userID uint64) (int64, error) {
	result := r.db.WithContext(ctx).Where("user_id = ?", userID).Delete(&models.APIToken{})
	return result.RowsAffected, translate(result.Error)
}

// Delete revokes one of an account's tokens, or returns ErrNotFound when it
// has none with that id.
func (r *APITokenRepository) Delete(ctx context.Context, userID, id uint64) error {
	result := r.db.WithContext(ctx).
		Where("user_id = ? AND id = ?", userID, id).
		Delete(&models.APIToken{})
	if result.Error != nil {
		return translate(result.Error)
	}
	if result.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}
