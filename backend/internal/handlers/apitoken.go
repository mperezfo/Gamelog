package handlers

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/models"
)

// apiTokensTag groups the personal API token operations.
const apiTokensTag = "API tokens"

// maxAPITokens is how many tokens one account can have: plenty for every
// script and service a person runs, and a bound on a table nothing else
// prunes.
const maxAPITokens = 50

// onlyAssistants refuses a permission for any other token.
const onlyAssistants = "only the token of an AI assistant has permissions"

type apiTokenListOutput struct {
	Body []models.APIToken
}

type createAPITokenInput struct {
	Body struct {
		Name      string `json:"name" minLength:"1" maxLength:"64" pattern:"\\S" patternDescription:"more than blank space" doc:"What the token is for, to tell it apart in the list." example:"Home Assistant"`
		ReadOnly  bool   `json:"read_only,omitempty" doc:"Refuse the token anything that writes: it can only read. Left out, it can do anything the account can, except what needs a signed-in browser."`
		Assistant bool   `json:"assistant,omitempty" doc:"Make the token for an AI assistant: it only works with the MCP server, where it can read, and do what the permissions below allow. read_only does not matter then."`
		CanAdd    bool   `json:"can_add,omitempty" doc:"Let the assistant add games. Only for the token of an assistant."`
		CanEdit   bool   `json:"can_edit,omitempty" doc:"Let the assistant edit games. Only for the token of an assistant."`
		CanDelete bool   `json:"can_delete,omitempty" doc:"Let the assistant delete games, and restore them. Only for the token of an assistant."`
		Password  string `json:"password" minLength:"1" maxLength:"72" doc:"The account's current password. A token outlives a password change, so a session alone is not enough to make one."`
	}
	clientAddress
}

type updateAPITokenInput struct {
	ID   uint64 `path:"id" doc:"Id of the token." example:"3"`
	Body struct {
		models.TokenPermissions
		Password string `json:"password" minLength:"1" maxLength:"72" doc:"The account's current password."`
	}
	clientAddress
}

type apiTokenOutput struct {
	Body *models.APIToken
}

type createdAPIToken struct {
	models.APIToken
	Token string `json:"token" doc:"The token itself, to send as \"Authorization: Bearer <token>\". Shown this once: only its hash is stored." example:"glt_Q2hhbmdlIG1lIHRvIHNvbWV0aGluZyByYW5kb20"`
}

type createAPITokenOutput struct {
	Body createdAPIToken
}

type apiTokenIDInput struct {
	ID uint64 `path:"id" doc:"Id of the token." example:"3"`
}

// registerAPITokens registers the management of personal API tokens. Each
// operation needs a signed-in browser: a token cannot make, list or revoke
// tokens, so one that leaks cannot make itself another.
func registerAPITokens(api huma.API, service *auth.Service) {
	tokens := service.APITokens()

	huma.Register(api, huma.Operation{
		OperationID: "list-api-tokens",
		Method:      http.MethodGet,
		Path:        "/api/tokens",
		Summary:     "List your API tokens",
		Description: "Returns your personal API tokens, newest first: their names, access and when " +
			"they were created and last used. Never the tokens themselves.",
		Tags:     []string{apiTokensTag},
		Metadata: auth.RequireSession(auth.AccessUser),
		Errors:   []int{http.StatusUnauthorized, http.StatusForbidden},
	}, func(ctx context.Context, _ *struct{}) (*apiTokenListOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		list, err := tokens.List(ctx, user.ID)
		if err != nil {
			return nil, apiError(err, "no tokens")
		}
		return &apiTokenListOutput{Body: list}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "create-api-token",
		Method:      http.MethodPost,
		Path:        "/api/tokens",
		Summary:     "Create an API token",
		Description: "Creates a personal API token, for a script or another service to use the API " +
			"as you. The answer carries the token itself, which is shown this once.\n\n" +
			"A token has the access of its account, or only reads when it is read-only. It never " +
			"expires: it works until it is revoked, or until the admin resets the account's " +
			"password.\n\n" +
			"A token for an AI assistant only works with the MCP server at `/api/mcp`. It can read " +
			"there, and do what its permissions allow.\n\n" +
			"It needs the account's current password. Wrong ones count against the same limit as " +
			"failed logins.",
		Tags:          []string{apiTokensTag},
		Metadata:      auth.RequireSession(auth.AccessUser),
		DefaultStatus: http.StatusCreated,
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusConflict,
			http.StatusUnprocessableEntity, http.StatusTooManyRequests},
	}, func(ctx context.Context, input *createAPITokenInput) (*createAPITokenOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		permissions := models.TokenPermissions{
			CanAdd: input.Body.CanAdd, CanEdit: input.Body.CanEdit, CanDelete: input.Body.CanDelete,
		}
		if permissions != (models.TokenPermissions{}) && !input.Body.Assistant {
			return nil, huma.Error422UnprocessableEntity(onlyAssistants)
		}
		if err := checkPassword(service, user, input.Body.Password, input.address); err != nil {
			return nil, err
		}
		count, err := tokens.Count(ctx, user.ID)
		if err != nil {
			return nil, apiError(err, "no tokens")
		}
		if count >= maxAPITokens {
			return nil, huma.Error409Conflict("an account can have 50 API tokens: revoke one first")
		}

		secret, hash, err := auth.NewAPIToken()
		if err != nil {
			return nil, apiError(err, "")
		}
		token := models.APIToken{
			UserID:    user.ID,
			Name:      strings.TrimSpace(input.Body.Name),
			TokenHash: hash,
			// The whole API refuses an assistant's token already. Read-only
			// besides, so that an older version of the server, which knows
			// nothing of assistants, would not let it write either.
			ReadOnly:         input.Body.ReadOnly || input.Body.Assistant,
			Assistant:        input.Body.Assistant,
			TokenPermissions: permissions,
			CreatedAt:        time.Now().UTC(),
		}
		if err := tokens.Create(ctx, &token); err != nil {
			return nil, apiError(err, "")
		}
		return &createAPITokenOutput{Body: createdAPIToken{APIToken: token, Token: secret}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-api-token",
		Method:      http.MethodPut,
		Path:        "/api/tokens/{id}",
		Summary:     "Change what an assistant can do",
		Description: "Replaces the permissions of a token for an AI assistant. They apply from its next " +
			"request on.\n\n" +
			"It needs the account's current password. Wrong ones count against the same limit as " +
			"failed logins.",
		Tags:     []string{apiTokensTag},
		Metadata: auth.RequireSession(auth.AccessUser),
		Errors: []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound,
			http.StatusUnprocessableEntity, http.StatusTooManyRequests},
	}, func(ctx context.Context, input *updateAPITokenInput) (*apiTokenOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		token, err := tokens.Get(ctx, user.ID, input.ID)
		if err != nil {
			return nil, apiError(err, "no such token")
		}
		if !token.Assistant {
			return nil, huma.Error422UnprocessableEntity(onlyAssistants)
		}
		if err := checkPassword(service, user, input.Body.Password, input.address); err != nil {
			return nil, err
		}
		token.TokenPermissions = input.Body.TokenPermissions
		if err := tokens.SetPermissions(ctx, token); err != nil {
			return nil, apiError(err, "no such token")
		}
		return &apiTokenOutput{Body: token}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-api-token",
		Method:      http.MethodDelete,
		Path:        "/api/tokens/{id}",
		Summary:     "Revoke an API token",
		Description: "Revokes one of your API tokens: from then on, a request carrying it is answered " +
			"as one with no session.",
		Tags:          []string{apiTokensTag},
		Metadata:      auth.RequireSession(auth.AccessUser),
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound},
	}, func(ctx context.Context, input *apiTokenIDInput) (*struct{}, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		if err := tokens.Delete(ctx, user.ID, input.ID); err != nil {
			return nil, apiError(err, "no such token")
		}
		return nil, nil
	})
}
