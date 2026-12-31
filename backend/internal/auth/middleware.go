package auth

import (
	"errors"
	"fmt"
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

// permissionsKey is where an operation records the permissions an API token
// without full access can use it with.
const permissionsKey = "gamelog:permissions"

// Permission is something an API token without full access may be allowed to
// do besides reading. Its text completes "permission to".
type Permission string

const (
	AddGames    Permission = "add games"
	EditGames   Permission = "edit games"
	DeleteGames Permission = "delete games"
)

// grantedTo reports whether a token has the permission.
func (p Permission) grantedTo(token *models.APIToken) bool {
	switch p {
	case AddGames:
		return token.CanAdd
	case EditGames:
		return token.CanEdit
	case DeleteGames:
		return token.CanDelete
	default:
		return false
	}
}

// Require is the operation metadata that demands an access level.
//
// Operations that say nothing get AccessUser, which is the fail-closed
// default: a new endpoint added without a thought about authentication is
// protected rather than open.
func Require(access Access) map[string]any {
	return map[string]any{metadataKey: access}
}

// RequireSession is Require for an operation that needs a signed-in browser
// rather than an API token: what could take the account over or replace all of
// it (its password, its tokens, a restore) is out of a token's reach, whatever
// access it has.
func RequireSession(access Access) map[string]any {
	return map[string]any{metadataKey: access, sessionOnlyKey: true}
}

// AllowTokens is the metadata of an operation that writes, for an API token
// with any of these permissions to use it. One that does not say so takes a
// token with full access, which is the fail-closed default here too.
func AllowTokens(permissions ...Permission) map[string]any {
	return map[string]any{permissionsKey: permissions}
}

// missing says what a token would need for a request it cannot make, or
// nothing when it can.
func missing(ctx huma.Context, token *models.APIToken) string {
	if !token.ReadOnly || ctx.Method() == http.MethodGet || ctx.Method() == http.MethodHead {
		return ""
	}
	var enough []string
	if operation := ctx.Operation(); operation != nil {
		permissions, _ := operation.Metadata[permissionsKey].([]Permission)
		for _, permission := range permissions {
			if permission.grantedTo(token) {
				return ""
			}
			enough = append(enough, string(permission))
		}
	}
	if len(enough) == 0 {
		return "full access"
	}
	return "permission to " + strings.Join(enough, " or ") + ", or full access"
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

		user, token, ok := authenticate(api, ctx, service)
		if !ok {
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

		ctx = huma.WithValue(ctx, userKey{}, user)
		if token != nil {
			ctx = huma.WithValue(ctx, tokenKey{}, token)
		}
		next(ctx)
	}
}

// authenticate finds the account a request is made as, from an API token
// when it carries one, which it returns too, and from the session cookie
// otherwise. It answers the request itself when it cannot go on.
func authenticate(api huma.API, ctx huma.Context, service *Service) (*models.User, *models.APIToken, bool) {
	failed := func(err error, what string) {
		if !errors.Is(err, ErrNoSession) {
			// The error is logged rather than answered (see ServerFailure in
			// the handlers package).
			huma.WriteErr(api, ctx, http.StatusInternalServerError, "something went wrong on the server",
				fmt.Errorf("could not resolve %s: %w", what, err))
			return
		}
		unauthorised(api, ctx)
	}

	if bearer, ok := bearerToken(ctx); ok {
		user, token, err := service.ResolveAPIToken(ctx.Context(), bearer)
		if err != nil {
			failed(err, "an API token")
			return nil, nil, false
		}
		if token.Assistant {
			huma.WriteErr(api, ctx, http.StatusForbidden, "this token is for an AI assistant: it only works with the MCP server")
			return nil, nil, false
		}
		if sessionOnly(ctx.Operation()) {
			huma.WriteErr(api, ctx, http.StatusForbidden, "an API token cannot do this: sign in instead")
			return nil, nil, false
		}
		if needed := missing(ctx, token); needed != "" {
			huma.WriteErr(api, ctx, http.StatusForbidden, "this API token cannot do this: it needs "+needed)
			return nil, nil, false
		}
		return user, token, true
	}

	cookie, err := huma.ReadCookie(ctx, CookieName)
	if err != nil {
		unauthorised(api, ctx)
		return nil, nil, false
	}

	user, renewed, err := service.Resolve(ctx.Context(), cookie.Value)
	if err != nil {
		failed(err, "a session")
		return nil, nil, false
	}

	// The session now outlives the cookie the browser holds, whose Max-Age
	// was fixed when it was set: without a fresh one, the browser drops it
	// on that date and the account is signed out all the same. A handler
	// that opens a session of its own (a password change) sets the cookie
	// after this, and its cookie is the one that stays.
	if renewed != nil {
		fresh := service.Cookie(*renewed)
		ctx.AppendHeader("Set-Cookie", fresh.String())
	}
	return user, nil, true
}

// unauthorised is the one answer given for an absent, unknown and expired
// session alike. Telling them apart would only tell a stranger which tokens
// once existed.
func unauthorised(api huma.API, ctx huma.Context) {
	huma.WriteErr(api, ctx, http.StatusUnauthorized, "sign in to continue")
}
