// Package auth is everything about who is making a request: passwords,
// sessions, and the middleware that turns a cookie into an account.
//
// The design it implements is deliberately small: one library per user, an
// opaque session token in a cookie, and a single is_admin boolean instead of a
// role system.
package auth

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"gorm.io/gorm"

	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// AdminUsername is the name of the one account that manages the others.
//
// It is fixed rather than chosen: the first run asks for a password, not for a
// name, and having one well-known management account is one less thing to
// remember about a deployment.
const AdminUsername = "admin"

// CookieName is where the session token travels.
const CookieName = "gamelog_session"

// refreshInterval is how stale a session's last_used_at is allowed to get
// before it is written back. Recording every request would turn reading a page
// into a write for no benefit: the timestamp only exists so that an abandoned
// session is recognisable.
const refreshInterval = time.Hour

var (
	// ErrInvalidCredentials is returned for both an unknown username and a
	// wrong password. Which of the two it was is never disclosed.
	ErrInvalidCredentials = errors.New("incorrect username or password")
	// ErrNoSession is returned when a token is unknown, expired or absent.
	ErrNoSession = errors.New("no session")
	// ErrAlreadySetUp is returned by Bootstrap once any account exists.
	ErrAlreadySetUp = errors.New("already set up")
	// ErrUnknownInvite is returned for an invite link that is not there: it
	// was used, or its account was deleted, or it never existed.
	ErrUnknownInvite = errors.New("this link was used or cancelled")
	// ErrExpiredInvite is returned for an invite link past its expiry.
	ErrExpiredInvite = errors.New("this link has expired. The admin can make a new one")
	// ErrHasPassword is returned for a new invite link to an account that
	// already has a password.
	ErrHasPassword = errors.New("this account already has a password")
)

// InviteLifetime is how long an invite link works.
const InviteLifetime = 7 * 24 * time.Hour

// Options are the two deployment decisions authentication needs.
type Options struct {
	// Lifetime is how long a session lasts without being used. It is long on
	// purpose: this is a private game library, not a bank.
	Lifetime time.Duration
	// SecureCookie marks the cookie Secure, which stops a browser from
	// sending it over plain HTTP. It has to be configurable rather than
	// always on: a deployment reached over http:// on a Tailscale address
	// would otherwise never send the cookie back and nobody could log in.
	SecureCookie bool
	// Limiter holds logins back after too many failures (see LoginLimiter).
	// Nil sets no limit.
	Limiter *LoginLimiter
	// MinPasswordLength is the shortest password a new one can be. Below
	// MinPasswordLength, the package's, it is that one.
	MinPasswordLength int
}

// Service is authentication: logging in, resolving a session, and the
// first-run bootstrap.
type Service struct {
	db       *gorm.DB
	users    *repository.UserRepository
	sessions *repository.SessionRepository
	tokens   *repository.APITokenRepository
	invites  *repository.InviteRepository
	recovery *repository.RecoveryCodeRepository
	options  Options
}

// NewService builds the authentication service.
func NewService(db *gorm.DB, options Options) *Service {
	return &Service{
		db:       db,
		users:    repository.NewUserRepository(db),
		sessions: repository.NewSessionRepository(db),
		tokens:   repository.NewAPITokenRepository(db),
		invites:  repository.NewInviteRepository(db),
		recovery: repository.NewRecoveryCodeRepository(db),
		options:  options,
	}
}

// inTransaction runs fn with a service whose reads and writes all go in one
// transaction: either every write is made, or none is.
func (s *Service) inTransaction(ctx context.Context, fn func(tx *Service) error) error {
	return s.db.WithContext(ctx).Transaction(func(db *gorm.DB) error {
		return fn(NewService(db, s.options))
	})
}

// Limiter is what holds logins back after too many failures. A nil one,
// for a service built without, limits nothing.
func (s *Service) Limiter() *LoginLimiter { return s.options.Limiter }

// MinPasswordLength is the shortest a new password can be.
func (s *Service) MinPasswordLength() int {
	return max(s.options.MinPasswordLength, MinPasswordLength)
}

// HashPassword returns the hash to store for a new password, or an error
// wrapping ErrWeakPassword when it breaks the deployment's rules. Existing
// passwords are never checked against them: the rules apply when one is set.
func (s *Service) HashPassword(password string) (string, error) {
	return HashPassword(password, s.MinPasswordLength())
}

// ValidatePassword returns why a new password is refused, with the
// deployment's minimum length, or nil when it may be used.
func (s *Service) ValidatePassword(password string) error {
	return ValidatePassword(password, s.MinPasswordLength())
}

// Users exposes the account repository, which the admin's management
// endpoints write through.
func (s *Service) Users() *repository.UserRepository { return s.users }

// Invites exposes the invite links, for the admin's list of accounts.
func (s *Service) Invites() *repository.InviteRepository { return s.invites }

// Sessions exposes the session repository, so that removing an account or
// resetting a password can end the sessions that went with it.
func (s *Service) Sessions() *repository.SessionRepository { return s.sessions }

// Session is a freshly opened session, as the caller needs it: the token to
// put in a cookie and the moment it stops working.
type Session struct {
	Token     string
	ExpiresAt time.Time
}

// Login verifies a username and a password and opens a session.
func (s *Service) Login(ctx context.Context, username, password string) (*models.User, Session, error) {
	user, err := s.users.FindByUsername(ctx, username)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			// Verify the password against a throwaway hash anyway, so that an
			// unknown username takes as long to reject as a wrong password
			// and the response time does not reveal which accounts exist.
			comparePassword(decoyHash(), password)
			return nil, Session{}, ErrInvalidCredentials
		}
		return nil, Session{}, err
	}

	// An account still waiting for its owner to choose a password (see
	// Invite) has none to sign in with, and takes as long to say so.
	if user.PasswordHash == "" {
		comparePassword(decoyHash(), password)
		return nil, Session{}, ErrInvalidCredentials
	}
	if !comparePassword(user.PasswordHash, password) {
		return nil, Session{}, ErrInvalidCredentials
	}

	session, err := s.Open(ctx, user.ID)
	if err != nil {
		return nil, Session{}, err
	}
	return user, session, nil
}

// Verify reports whether a password is an account's current one, without
// opening anything. It is what a password change checks before replacing it:
// going through Login instead would leave a session behind on every check.
func (s *Service) Verify(user *models.User, password string) bool {
	return comparePassword(user.PasswordHash, password)
}

// Open starts a session for an account that has already been vouched for.
func (s *Service) Open(ctx context.Context, userID uint64) (Session, error) {
	token, hash, err := newToken()
	if err != nil {
		return Session{}, err
	}

	now := time.Now().UTC()
	record := &models.Session{
		TokenHash:  hash,
		UserID:     userID,
		CreatedAt:  now,
		LastUsedAt: now,
		ExpiresAt:  now.Add(s.options.Lifetime),
	}
	if err := s.sessions.Create(ctx, record); err != nil {
		return Session{}, err
	}

	return Session{Token: token, ExpiresAt: record.ExpiresAt}, nil
}

// Resolve turns a token into the account it belongs to, or ErrNoSession.
//
// renewed is the session with its new expiry when resolving it pushed that
// expiry back (see refresh), and nil otherwise. The cookie carrying the token
// was given a lifetime of its own when it was set, so the caller has to send
// it again for the browser to keep it as long as the session now lasts.
func (s *Service) Resolve(ctx context.Context, token string) (user *models.User, renewed *Session, err error) {
	if token == "" {
		return nil, nil, ErrNoSession
	}

	now := time.Now().UTC()
	session, user, err := s.sessions.Resolve(ctx, HashToken(token), now)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, nil, ErrNoSession
		}
		return nil, nil, err
	}

	if expiry, ok := s.refresh(ctx, session, now); ok {
		renewed = &Session{Token: token, ExpiresAt: expiry}
	}
	return user, renewed, nil
}

// Logout ends the session a token names. Ending one that is not there is not
// an error: logging out twice is not a failure.
func (s *Service) Logout(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	return s.sessions.Delete(ctx, HashToken(token))
}

// refresh keeps a session that is in use alive, and reports the new expiry
// when it pushed it back.
//
// The expiry is pushed back once more than half the lifetime has been spent,
// which is what makes a session that is opened every few months never end.
// Neither write happens on every request, and neither is worth failing a
// request over: a session that could not be refreshed still works.
func (s *Service) refresh(ctx context.Context, session *models.Session, now time.Time) (time.Time, bool) {
	renew := session.ExpiresAt.Sub(now) < s.options.Lifetime/2
	stale := now.Sub(session.LastUsedAt) > refreshInterval
	if !renew && !stale {
		return time.Time{}, false
	}

	expiry := session.ExpiresAt
	if renew {
		expiry = now.Add(s.options.Lifetime)
	}

	if err := s.sessions.Refresh(ctx, session.TokenHash, now, expiry); err != nil {
		slog.Warn("could not refresh a session", "error", err)
		return time.Time{}, false
	}
	return expiry, renew
}

// Pending reports whether the first-run bootstrap is still available, which is
// exactly "there are no accounts yet".
func (s *Service) Pending(ctx context.Context) (bool, error) {
	count, err := s.users.Count(ctx)
	if err != nil {
		return false, err
	}
	return count == 0, nil
}

// Bootstrap creates the admin account on a deployment that has none, and
// returns ErrAlreadySetUp on one that does.
func (s *Service) Bootstrap(ctx context.Context, password string) (*models.User, error) {
	hash, err := s.HashPassword(password)
	if err != nil {
		return nil, err
	}

	user := &models.User{Username: AdminUsername, PasswordHash: hash, IsAdmin: true}
	if err := s.users.CreateFirst(ctx, user); err != nil {
		if errors.Is(err, repository.ErrNotEmpty) {
			return nil, ErrAlreadySetUp
		}
		return nil, err
	}

	slog.Info("admin account created", "username", user.Username)
	return user, nil
}

// SetPassword replaces an account's password and ends every session it had.
//
// Ending the sessions is the point of changing a password: a browser somebody
// else is holding open must stop working. The caller reopens its own session
// afterwards when the account is the one asking.
func (s *Service) SetPassword(ctx context.Context, userID uint64, password string) error {
	hash, err := s.HashPassword(password)
	if err != nil {
		return err
	}
	return s.inTransaction(ctx, func(tx *Service) error {
		return tx.storePassword(ctx, userID, hash)
	})
}

// storePassword is SetPassword once the password is hashed, for a caller
// that writes more in the same transaction.
func (s *Service) storePassword(ctx context.Context, userID uint64, hash string) error {
	if err := s.users.SetPassword(ctx, userID, hash); err != nil {
		return err
	}
	// An account given a password needs its invite link no more.
	if err := s.invites.Delete(ctx, userID); err != nil {
		return err
	}
	_, err := s.sessions.DeleteForUser(ctx, userID)
	return err
}

// ResetPassword is SetPassword for an account whose owner lost control of
// it: the admin's reset, and -reset-admin-password. Its API tokens are
// revoked too, since whoever took the account over could have made one. A
// password change of the owner's own keeps them, so that the scripts using
// them go on working.
func (s *Service) ResetPassword(ctx context.Context, userID uint64, password string) error {
	hash, err := s.HashPassword(password)
	if err != nil {
		return err
	}
	return s.inTransaction(ctx, func(tx *Service) error {
		if err := tx.storePassword(ctx, userID, hash); err != nil {
			return err
		}
		_, err := tx.tokens.DeleteForUser(ctx, userID)
		return err
	})
}

// AccountName is the username of the account a typed username signs in to,
// or the typed one when there is none. The database finds an account ignoring
// case, accents and letter widths ("ｍａｒｔｉｎ" is "martin"), and failed
// attempts are counted against the account, not against each way of writing
// its name.
func (s *Service) AccountName(ctx context.Context, username string) string {
	user, err := s.users.FindByUsername(ctx, username)
	if err != nil {
		return username
	}
	return user.Username
}

// CreateInvited creates an account with no password together with its
// invite link, in one transaction: there is never one without the other.
func (s *Service) CreateInvited(ctx context.Context, user *models.User) (string, time.Time, error) {
	var token string
	var expiry time.Time
	err := s.inTransaction(ctx, func(tx *Service) error {
		if err := tx.users.Create(ctx, user); err != nil {
			return err
		}
		var err error
		token, expiry, err = tx.Invite(ctx, user)
		return err
	})
	return token, expiry, err
}

// Invite makes a new invite link for an account with no password yet, in
// place of any it had, and returns its token, shown this once, and when it
// stops working.
func (s *Service) Invite(ctx context.Context, user *models.User) (string, time.Time, error) {
	if user.PasswordHash != "" {
		return "", time.Time{}, ErrHasPassword
	}
	token, hash, err := newToken()
	if err != nil {
		return "", time.Time{}, err
	}
	now := time.Now().UTC()
	invite := &models.Invite{UserID: user.ID, TokenHash: hash, ExpiresAt: now.Add(InviteLifetime), CreatedAt: now}
	if err := s.invites.Put(ctx, invite); err != nil {
		return "", time.Time{}, err
	}
	return token, invite.ExpiresAt, nil
}

// Invited returns the account an invite link is for, or ErrUnknownInvite or
// ErrExpiredInvite.
func (s *Service) Invited(ctx context.Context, token string) (*models.User, error) {
	invite, user, err := s.invites.Resolve(ctx, HashToken(token))
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, ErrUnknownInvite
		}
		return nil, err
	}
	if time.Now().After(invite.ExpiresAt) {
		return nil, ErrExpiredInvite
	}
	return user, nil
}

// AcceptInvite gives the account an invite link is for the password its
// owner chose, which uses the link up, and opens a session for it.
func (s *Service) AcceptInvite(ctx context.Context, token, password string) (*models.User, Session, error) {
	user, err := s.Invited(ctx, token)
	if err != nil {
		return nil, Session{}, err
	}
	hash, err := s.HashPassword(password)
	if err != nil {
		return nil, Session{}, err
	}
	// The link is used up in the same transaction that sets the password:
	// of two requests with it at once, the second finds it gone.
	err = s.inTransaction(ctx, func(tx *Service) error {
		spent, err := tx.invites.Spend(ctx, HashToken(token))
		if err != nil {
			return err
		}
		if !spent {
			return ErrUnknownInvite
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
	slog.Info("invite accepted", "username", user.Username, "id", user.ID)
	return user, session, nil
}

// Cookie is the Set-Cookie carrying a session.
//
// HttpOnly keeps the token out of reach of any script on the page, SameSite
// Lax is what stops another site from making a browser use the session, and
// MaxAge rather than a session cookie is what survives closing the browser,
// which is the whole point of a year-long session.
func (s *Service) Cookie(session Session) http.Cookie {
	return http.Cookie{
		Name:     CookieName,
		Value:    session.Token,
		Path:     "/",
		MaxAge:   int(s.options.Lifetime.Seconds()),
		HttpOnly: true,
		Secure:   s.options.SecureCookie,
		SameSite: http.SameSiteLaxMode,
	}
}

// ClearCookie is the Set-Cookie that removes the session cookie. Its
// attributes have to match the ones it was set with or the browser keeps the
// original.
func (s *Service) ClearCookie() http.Cookie {
	return http.Cookie{
		Name:     CookieName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   s.options.SecureCookie,
		SameSite: http.SameSiteLaxMode,
	}
}
