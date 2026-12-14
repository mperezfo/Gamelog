package auth

import (
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"

	"github.com/mperezfo/gamelog/internal/models"
)

// Access is how much of a session an operation needs.
type Access string

const (
	// AccessPublic needs no session at all: logging in, and the first-run
	// bootstrap.
	AccessPublic Access = "public"
	// AccessUser needs a regular account. The admin is refused, because it
	// owns no library and has no business writing into somebody else's.
	AccessUser Access = "user"
	// AccessAdmin needs the admin account.
	AccessAdmin Access = "admin"
	// AccessAny needs a session and does not care which kind: the handful of
	// operations about the session itself.
	AccessAny Access = "any"
)

// metadataKey is where an operation records the access it needs.
const metadataKey = "gamelog:access"

// sessionOnlyKey marks an operation an API token cannot be used for.
const sessionOnlyKey = "gamelog:session-only"

// Require is the operation metadata that demands an access level.
//
// Operations that say nothing get AccessUser, which is the fail-closed
// default: a new endpoint added without a thought about authentication is
// protected rather than open.
func Require(access Access) map[string]any {
	return map[string]any{metadataKey: access}
}

// RequireSession is Require for an operation that needs a signed-in browser
// rather than an API token: what could take the account over (its password,
// a restore of a backup that carries one, its tokens) is out of a token's
// reach, whatever access it has.
func RequireSession(access Access) map[string]any {
	return map[string]any{metadataKey: access, sessionOnlyKey: true}
}

// sessionOnly reports whether an operation refuses API tokens.
func sessionOnly(operation *huma.Operation) bool {
	if operation == nil {
		return false
	}
	only, _ := operation.Metadata[sessionOnlyKey].(bool)
	return only
}

// bearerToken is the token an Authorization header carries, if any.
func bearerToken(ctx huma.Context) (string, bool) {
	scheme, token, found := strings.Cut(ctx.Header("Authorization"), " ")
	if !found || !strings.EqualFold(scheme, "Bearer") {
		return "", false
	}
	return strings.TrimSpace(token), true
}

// accessOf reads the level an operation asked for.
func accessOf(operation *huma.Operation) Access {
	if operation == nil {
		return AccessUser
	}
	if access, ok := operation.Metadata[metadataKey].(Access); ok {
		return access
	}
	return AccessUser
}

// Middleware turns the session cookie, or an API token, into an account,
// and refuses the requests that are not entitled to what they are asking
// for.
//
// It runs for every operation registered with huma.Register. It deliberately
// does not run for the OpenAPI document, which Huma serves through the adapter
// directly: the document describes the API, it does not grant access to it.
func Middleware(api huma.API, service *Service) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		access := accessOf(ctx.Operation())
		if access == AccessPublic {
			next(ctx)
			return
		}

		user, ok := authenticate(api, ctx, service)
		if !ok {
			return
		}

		// A password restored from a backup is not one the account chose just
		// now, so nothing but the operations about the session itself
		// (checking who is signed in, changing the password, signing out)
		// work until a new one replaces it.
		if user.MustChangePassword && access != AccessAny {
			huma.WriteErr(api, ctx, http.StatusForbidden,
				"your password was restored from a backup; change it before doing anything else")
			return
		}

		switch access {
		case AccessAdmin:
			if !user.IsAdmin {
				huma.WriteErr(api, ctx, http.StatusForbidden,
					"only the admin account can manage users")
				return
			}
		case AccessUser:
			if user.IsAdmin {
				huma.WriteErr(api, ctx, http.StatusForbidden,
					"the admin account manages users and has no library of its own")
				return
			}
		}

		next(huma.WithValue(ctx, userKey{}, user))
	}
}

// authenticate finds the account a request is made as, from an API token
// when it carries one and from the session cookie otherwise, and answers
// the request itself when it cannot go on.
func authenticate(api huma.API, ctx huma.Context, service *Service) (*models.User, bool) {
	failed := func(err error, what string) {
		if !errors.Is(err, ErrNoSession) {
			slog.Error("could not resolve "+what, "error", err)
			huma.WriteErr(api, ctx, http.StatusInternalServerError, "internal error")
			return
		}
		unauthorised(api, ctx)
	}

	if bearer, ok := bearerToken(ctx); ok {
		user, token, err := service.ResolveAPIToken(ctx.Context(), bearer)
		if err != nil {
			failed(err, "an API token")
			return nil, false
		}
		if sessionOnly(ctx.Operation()) {
			huma.WriteErr(api, ctx, http.StatusForbidden, "an API token cannot do this: sign in instead")
			return nil, false
		}
		if token.ReadOnly && ctx.Method() != http.MethodGet && ctx.Method() != http.MethodHead {
			huma.WriteErr(api, ctx, http.StatusForbidden, "this API token is read-only")
			return nil, false
		}
		return user, true
	}

	cookie, err := huma.ReadCookie(ctx, CookieName)
	if err != nil {
		unauthorised(api, ctx)
		return nil, false
	}

	user, renewed, err := service.Resolve(ctx.Context(), cookie.Value)
	if err != nil {
		failed(err, "a session")
		return nil, false
	}

	// The session now outlives the cookie the browser holds, whose Max-Age
	// was fixed when it was set: without a fresh one, the browser drops it
	// on that date and the account is signed out all the same. A handler
	// that opens a session of its own (a password change, a restore) sets
	// the cookie after this, and its cookie is the one that stays.
	if renewed != nil {
		fresh := service.Cookie(*renewed)
		ctx.AppendHeader("Set-Cookie", fresh.String())
	}
	return user, true
}

// unauthorised is the one answer given for an absent, unknown and expired
// session alike. Telling them apart would only tell a stranger which tokens
// once existed.
func unauthorised(api huma.API, ctx huma.Context) {
	huma.WriteErr(api, ctx, http.StatusUnauthorized, "sign in to continue")
}
