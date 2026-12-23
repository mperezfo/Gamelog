package handlers

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/mperezfo/gamelog/internal/auth"
)

type recoveryCodesLeftOutput struct {
	Body struct {
		Left int64 `json:"left" doc:"How many unused recovery codes the account has."`
	}
}

type recoveryPasswordInput struct {
	Body struct {
		Password string `json:"password" minLength:"1" maxLength:"72" doc:"The account's current password."`
	}
	// address is the client's, which a wrong password is counted against.
	address string
}

// Resolve reads the client's address, as loginInput does.
func (i *recoveryPasswordInput) Resolve(ctx huma.Context) []error {
	var login loginInput
	login.Resolve(ctx)
	i.address = login.address
	return nil
}

type recoveryCodesOutput struct {
	Body struct {
		Codes []string `json:"codes" doc:"The new codes. They are only returned this once. Each one works once." example:"[\"k7m2-q9xd-4p8w\"]"`
	}
}

type recoverInput struct {
	Body struct {
		Username string `json:"username" minLength:"1" maxLength:"64" doc:"The username. Compared ignoring case and accents." example:"martin"`
		Code     string `json:"code" minLength:"1" maxLength:"64" doc:"One of the account's recovery codes. Case, spaces and dashes do not matter." example:"k7m2-q9xd-4p8w"`
		Password string `json:"password" minLength:"8" maxLength:"72" doc:"The account's new password. At least 8 characters, or the minimum the deployment sets (password_min_length in GET /api/setup), and at most 72."`
	}
	// address is the client's, which failed attempts are counted against,
	// together with the failed logins.
	address string
}

// Resolve reads the client's address, as loginInput does.
func (i *recoverInput) Resolve(ctx huma.Context) []error {
	var login loginInput
	login.Resolve(ctx)
	i.address = login.address
	return nil
}

// registerRecovery registers the recovery codes: getting them, and getting
// back in with one.
func registerRecovery(api huma.API, service *auth.Service) {
	huma.Register(api, huma.Operation{
		OperationID: "count-recovery-codes",
		Method:      http.MethodGet,
		Path:        "/api/auth/recovery-codes",
		Summary:     "Count your recovery codes",
		Description: "Returns how many unused recovery codes the account has. The codes themselves are " +
			"only shown when they are made.\n\nNot with an API token.",
		Tags:     []string{authTag},
		Metadata: auth.RequireSession(auth.AccessAny),
		Errors:   []int{http.StatusUnauthorized, http.StatusForbidden},
	}, func(ctx context.Context, _ *struct{}) (*recoveryCodesLeftOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		left, err := service.RecoveryCodesLeft(ctx, user.ID)
		if err != nil {
			return nil, apiError(err, "no such account")
		}
		output := &recoveryCodesLeftOutput{}
		output.Body.Left = left
		return output, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-recovery-codes",
		Method:      http.MethodDelete,
		Path:        "/api/auth/recovery-codes",
		Summary:     "Delete your recovery codes",
		Description: "Deletes every recovery code of the account. They no longer work afterwards. Asks " +
			"for the password, as making them does: the codes are a way back in without the admin, " +
			"which a session left open should not be able to take away.\n\nNot with an API token.",
		Tags:          []string{authTag},
		Metadata:      auth.RequireSession(auth.AccessAny),
		DefaultStatus: http.StatusNoContent,
		Errors: []int{
			http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity, http.StatusTooManyRequests,
		},
	}, func(ctx context.Context, input *recoveryPasswordInput) (*struct{}, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		if err := checkPassword(service, user, input.Body.Password, input.address); err != nil {
			return nil, err
		}
		if err := service.DeleteRecoveryCodes(ctx, user.ID); err != nil {
			return nil, apiError(err, "no such account")
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "generate-recovery-codes",
		Method:      http.MethodPost,
		Path:        "/api/auth/recovery-codes",
		Summary:     "Make new recovery codes",
		Description: "Makes ten recovery codes. Each one sets a new password once (see `recover-account`). " +
			"The old codes stop working. The new ones are only shown this once. Asks for the " +
			"password.\n\nNot with an API token.",
		Tags:     []string{authTag},
		Metadata: auth.RequireSession(auth.AccessAny),
		Errors:   []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusUnprocessableEntity, http.StatusTooManyRequests},
	}, func(ctx context.Context, input *recoveryPasswordInput) (*recoveryCodesOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		if err := checkPassword(service, user, input.Body.Password, input.address); err != nil {
			return nil, err
		}
		codes, err := service.GenerateRecoveryCodes(ctx, user.ID)
		if err != nil {
			return nil, apiError(err, "no such account")
		}
		output := &recoveryCodesOutput{}
		output.Body.Codes = codes
		return output, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "recover-account",
		Method:      http.MethodPost,
		Path:        "/api/auth/recover",
		Summary:     "Get back in with a recovery code",
		Description: "Uses up one recovery code to set a new password. Every session of the account ends. " +
			"Then a new session opens, as logging in does.\n\n" +
			"An unknown username gets the same answer as a wrong, used or replaced code. These " +
			"count as failed logins, under the same limits. A new password that is refused is " +
			"answered first, and does not count.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessPublic),
		Errors:   []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusTooManyRequests},
	}, func(ctx context.Context, input *recoverInput) (*sessionOutput, error) {
		// A new password that is refused is not an attempt at the code: it
		// is said at once, and does not count as a failed login.
		if err := service.ValidatePassword(input.Body.Password); err != nil {
			return nil, apiError(err, "no such account")
		}
		limiter := service.Limiter()
		username := service.AccountName(ctx, input.Body.Username)
		if wait := limiter.Attempt(username, input.address); wait > 0 {
			return nil, tooManyAttempts(wait)
		}

		user, session, err := service.Recover(ctx, input.Body.Username, input.Body.Code, input.Body.Password)
		if err != nil {
			if errors.Is(err, auth.ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("incorrect username or recovery code")
			}
			return nil, apiError(err, "no such account")
		}
		limiter.Succeeded(username, input.address)

		return &sessionOutput{SetCookie: service.Cookie(session), Body: user}, nil
	})
}
