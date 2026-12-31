package auth

import (
	"context"

	"github.com/mperezfo/gamelog/internal/models"
)

// userKey is the context key the middleware stores the account under. It is an
// unexported empty struct so that nothing outside this package can collide
// with it or set it by hand.
type userKey struct{}

// tokenKey is the context key for the API token of a request that carries
// one.
type tokenKey struct{}

// UserFrom returns the account a request was authenticated as.
//
// It reports false only for an operation the middleware let through without a
// session, which is to say a public one.
func UserFrom(ctx context.Context) (*models.User, bool) {
	user, ok := ctx.Value(userKey{}).(*models.User)
	return user, ok && user != nil
}

// FullAccess reports whether a request can do everything its account can: it
// comes from a signed-in browser, or from an API token with full access.
func FullAccess(ctx context.Context) bool {
	token, ok := ctx.Value(tokenKey{}).(*models.APIToken)
	return !ok || !token.ReadOnly
}
