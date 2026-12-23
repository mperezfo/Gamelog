package repository

import (
	"context"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
)

// InviteRepository is the data access for the links an account is created
// with, for its owner to choose a password.
type InviteRepository struct {
	db *gorm.DB
}

// NewInviteRepository builds the invite repository.
func NewInviteRepository(db *gorm.DB) *InviteRepository {
	return &InviteRepository{db: db}
}

// Put stores an account's link, in place of the one it had.
func (r *InviteRepository) Put(ctx context.Context, invite *models.Invite) error {
	return translate(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("user_id = ?", invite.UserID).Delete(&models.Invite{}).Error; err != nil {
			return err
		}
		return tx.Create(invite).Error
	}))
}

// Resolve returns the link with that hash together with its account, or
// ErrNotFound.
func (r *InviteRepository) Resolve(ctx context.Context, tokenHash []byte) (*models.Invite, *models.User, error) {
	var invite models.Invite
	if err := r.db.WithContext(ctx).Where("token_hash = ?", tokenHash).First(&invite).Error; err != nil {
		return nil, nil, translate(err)
	}

	var user models.User
	if err := r.db.WithContext(ctx).First(&user, invite.UserID).Error; err != nil {
		return nil, nil, translate(err)
	}
	return &invite, &user, nil
}

// Expiries returns when each account's link stops working, by account.
func (r *InviteRepository) Expiries(ctx context.Context) (map[uint64]time.Time, error) {
	var invites []models.Invite
	if err := r.db.WithContext(ctx).Find(&invites).Error; err != nil {
		return nil, translate(err)
	}
	expiries := make(map[uint64]time.Time, len(invites))
	for _, invite := range invites {
		expiries[invite.UserID] = invite.ExpiresAt
	}
	return expiries, nil
}

// Spend removes the link with that hash, and reports whether there was one:
// of two requests using the same link at once, only one finds it.
func (r *InviteRepository) Spend(ctx context.Context, tokenHash []byte) (bool, error) {
	result := r.db.WithContext(ctx).Where("token_hash = ?", tokenHash).Delete(&models.Invite{})
	return result.RowsAffected == 1, translate(result.Error)
}

// Delete removes an account's link, if it has one.
func (r *InviteRepository) Delete(ctx context.Context, userID uint64) error {
	return translate(r.db.WithContext(ctx).Where("user_id = ?", userID).Delete(&models.Invite{}).Error)
}
