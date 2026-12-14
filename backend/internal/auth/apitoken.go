package auth

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// APITokenPrefix starts every personal API token, so that one is
// recognisable as Gamelog's wherever it turns up: in a script, a log, or a
// secret scanner's findings.
const APITokenPrefix = "glt_"

// tokenTouchInterval is how stale a token's last_used_at is allowed to get
// before a request writes it again: often enough to tell a token in use
// from one that is not, without a write on every request.
const tokenTouchInterval = 5 * time.Minute

// NewAPIToken returns a fresh API token and the hash to store for it. It is
// as random as a session's, with the prefix in front.
func NewAPIToken() (token string, hash []byte, err error) {
	raw := make([]byte, tokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, fmt.Errorf("generating an API token: %w", err)
	}
	token = APITokenPrefix + base64.RawURLEncoding.EncodeToString(raw)
	return token, HashToken(token), nil
}

// APITokens exposes the API token repository, which the token management
// endpoints write through.
func (s *Service) APITokens() *repository.APITokenRepository { return s.tokens }

// ResolveAPIToken turns an API token into its account, or ErrNoSession: an
// unknown token is answered exactly like a missing session.
func (s *Service) ResolveAPIToken(ctx context.Context, token string) (*models.User, *models.APIToken, error) {
	if !strings.HasPrefix(token, APITokenPrefix) {
		return nil, nil, ErrNoSession
	}

	record, user, err := s.tokens.Resolve(ctx, HashToken(token))
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, nil, ErrNoSession
		}
		return nil, nil, err
	}

	// Not worth failing a request over: the token works all the same.
	now := time.Now().UTC()
	if record.LastUsedAt == nil || now.Sub(*record.LastUsedAt) > tokenTouchInterval {
		if err := s.tokens.Touch(ctx, record.ID, now); err != nil {
			slog.Warn("could not record that an API token was used", "error", err)
		}
	}
	return user, record, nil
}
