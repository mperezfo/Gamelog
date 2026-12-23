package repository

import (
	"context"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
)

// RecoveryCodeRepository is the data access for an account's recovery codes.
type RecoveryCodeRepository struct {
	db *gorm.DB
}

// NewRecoveryCodeRepository builds the recovery code repository.
func NewRecoveryCodeRepository(db *gorm.DB) *RecoveryCodeRepository {
	return &RecoveryCodeRepository{db: db}
}

// Replace gives an account these codes in place of the ones it had. No
// codes leaves it with none.
func (r *RecoveryCodeRepository) Replace(ctx context.Context, userID uint64, codes []models.RecoveryCode) error {
	return translate(r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("user_id = ?", userID).Delete(&models.RecoveryCode{}).Error; err != nil {
			return err
		}
		if len(codes) == 0 {
			return nil
		}
		return tx.Create(&codes).Error
	}))
}

// Count returns how many codes an account has left.
func (r *RecoveryCodeRepository) Count(ctx context.Context, userID uint64) (int64, error) {
	var count int64
	err := r.db.WithContext(ctx).Model(&models.RecoveryCode{}).Where("user_id = ?", userID).Count(&count).Error
	return count, translate(err)
}

// Spend deletes an account's code with that hash, and reports whether it
// had one. Deleting is what makes a code single-use, even for two requests
// at once: only one of them deletes the row.
func (r *RecoveryCodeRepository) Spend(ctx context.Context, userID uint64, codeHash []byte) (bool, error) {
	result := r.db.WithContext(ctx).
		Where("user_id = ? AND code_hash = ?", userID, codeHash).
		Delete(&models.RecoveryCode{})
	return result.RowsAffected == 1, translate(result.Error)
}
