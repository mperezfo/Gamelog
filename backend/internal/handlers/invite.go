package handlers

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"

	"github.com/mperezfo/gamelog/internal/auth"
)

// The token travels in the body rather than in the path, so that it stays
// out of logs. The page that sends it keeps it in its address's fragment,
// which a browser never sends anywhere, for the same reason.
type inviteInput struct {
	Body struct {
		Token string `json:"token" minLength:"1" maxLength:"64" doc:"The token of the invite link."`
	}
}

type invitedOutput struct {
	Body struct {
		Username string `json:"username" doc:"The username of the account the link is for." example:"martin"`
	}
}

type acceptInviteInput struct {
	Body struct {
		Token    string `json:"token" minLength:"1" maxLength:"64" doc:"The token of the invite link."`
		Password string `json:"password" minLength:"8" maxLength:"72" doc:"The password the account's owner chose. At least 8 characters, or the minimum the deployment sets (password_min_length in GET /api/setup), and at most 72 bytes: an accented letter takes two."`
	}
}

// registerInvites registers what the owner of an account created with an
// invite link does with it: see whose it is, and choose a password.
func registerInvites(api huma.API, service *auth.Service) {
	huma.Register(api, huma.Operation{
		OperationID: "read-invite",
		Method:      http.MethodPost,
		Path:        "/api/invites/read",
		Summary:     "Read an invite link",
		Description: "Returns the account an invite link is for. The link stays usable. A used link, or one " +
			"whose account was deleted, gives 404. An expired link gives 410.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessPublic),
		Errors:   []int{http.StatusNotFound, http.StatusGone},
	}, func(ctx context.Context, input *inviteInput) (*invitedOutput, error) {
		user, err := service.Invited(ctx, input.Body.Token)
		if err != nil {
			return nil, apiError(err, "")
		}
		output := &invitedOutput{}
		output.Body.Username = user.Username
		return output, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "accept-invite",
		Method:      http.MethodPost,
		Path:        "/api/invites/accept",
		Summary:     "Accept an invite link",
		Description: "Sets the password the owner chose and opens a session, as logging in does. " +
			"The link can't be used again.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessPublic),
		Errors:   []int{http.StatusNotFound, http.StatusGone, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *acceptInviteInput) (*sessionOutput, error) {
		user, session, err := service.AcceptInvite(ctx, input.Body.Token, input.Body.Password)
		if err != nil {
			return nil, apiError(err, "")
		}
		return &sessionOutput{SetCookie: service.Cookie(session), Body: user}, nil
	})
}
