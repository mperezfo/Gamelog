package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"log/slog"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// RecoveryCodeCount is how many codes an account gets at a time.
const RecoveryCodeCount = 10

// recoveryAlphabet leaves out the characters that read alike: 0 and o, 1, i
// and l.
const recoveryAlphabet = "23456789abcdefghjkmnpqrstuvwxyz"

// recoveryGroups and recoveryGroupSize shape a code as k7m2-q9xd-4p8w: 12
// characters of 31, about 59 bits, far past what the failed-login limits
// let anybody try.
const (
	recoveryGroups    = 3
	recoveryGroupSize = 4
)

// newRecoveryCode returns a fresh code, as it is shown.
func newRecoveryCode() (string, error) {
	var code strings.Builder
	for i := range recoveryGroups * recoveryGroupSize {
		if i > 0 && i%recoveryGroupSize == 0 {
			code.WriteByte('-')
		}
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(recoveryAlphabet))))
		if err != nil {
			return "", fmt.Errorf("generating a recovery code: %w", err)
		}
		code.WriteByte(recoveryAlphabet[n.Int64()])
	}
	return code.String(), nil
}

// hashRecoveryCode is what is stored for a code. The code is read the way it
// is typed: case, spaces and dashes aside. The account is part of the hash,
// so that one cracked code is no help with anybody else's.
func hashRecoveryCode(userID uint64, code string) []byte {
	code = strings.Map(func(r rune) rune {
		if r == '-' || r == ' ' {
			return -1
		}
		return r
	}, strings.ToLower(strings.TrimSpace(code)))
	sum := sha256.Sum256([]byte(strconv.FormatUint(userID, 10) + ":" + code))
	return sum[:]
}

// GenerateRecoveryCodes gives an account a fresh set of codes, in place of
// the ones it had, and returns them: they are never shown again.
func (s *Service) GenerateRecoveryCodes(ctx context.Context, userID uint64) ([]string, error) {
	codes := make([]string, RecoveryCodeCount)
	records := make([]models.RecoveryCode, RecoveryCodeCount)
	now := time.Now().UTC()
	for i := range codes {
		code, err := newRecoveryCode()
		if err != nil {
			return nil, err
		}
		codes[i] = code
		records[i] = models.RecoveryCode{UserID: userID, CodeHash: hashRecoveryCode(userID, code), CreatedAt: now}
	}
	if err := s.recovery.Replace(ctx, userID, records); err != nil {
		return nil, err
	}
	slog.Info("recovery codes generated", "id", userID)
	return codes, nil
}

// DeleteRecoveryCodes leaves an account with no codes: for one that has
// another way back in, such as the admin's own access to the server.
func (s *Service) DeleteRecoveryCodes(ctx context.Context, userID uint64) error {
	if err := s.recovery.Replace(ctx, userID, nil); err != nil {
		return err
	}
	slog.Info("recovery codes deleted", "id", userID)
	return nil
}

// RecoveryCodesLeft returns how many unused codes an account has.
func (s *Service) RecoveryCodesLeft(ctx context.Context, userID uint64) (int64, error) {
	return s.recovery.Count(ctx, userID)
}

// Recover lets an account back in with a recovery code instead of its
// password: the code is spent, the account gets the new password, which
// ends every session it had, and a session opens.
//
// An unknown username and a wrong, spent or replaced code all give
// ErrInvalidCredentials, as a wrong password does.
func (s *Service) Recover(ctx context.Context, username, code, password string) (*models.User, Session, error) {
	// The new password is checked first, so that one that is refused does
	// not spend the code. Hashing it is the check, the same one every other
	// password goes through.
	hash, err := s.HashPassword(password)
	if err != nil {
		return nil, Session{}, err
	}
	user, err := s.users.FindByUsername(ctx, username)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			// The same query as a real account's, which matches nothing
			// (there is no account 0), so that the time the answer takes
			// does not tell an unknown username from a known one.
			_, _ = s.recovery.Spend(ctx, 0, hashRecoveryCode(0, code))
			return nil, Session{}, ErrInvalidCredentials
		}
		return nil, Session{}, err
	}
	// Spent in the same transaction that sets the password: a failure
	// after it leaves the code as it was.
	err = s.inTransaction(ctx, func(tx *Service) error {
		spent, err := tx.recovery.Spend(ctx, user.ID, hashRecoveryCode(user.ID, code))
		if err != nil {
			return err
		}
		if !spent {
			return ErrInvalidCredentials
		}
		return tx.storePassword(ctx, user.ID, hash)
	})
	if err != nil {
		return nil, Session{}, err
	}
	session, err := s.Open(ctx, user.ID)
	if err != nil {
		return nil, Session{}, err
	}
	slog.Info("account recovered with a code", "username", user.Username, "id", user.ID)
	return user, session, nil
}
