package handlers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/backups"
	"github.com/mperezfo/gamelog/internal/models"
	"github.com/mperezfo/gamelog/internal/repository"
)

// usersTag groups the admin's management operations.
const usersTag = "Users"

type createUserInput struct {
	Body struct {
		Username string `json:"username" minLength:"1" maxLength:"64" pattern:"\\S" patternDescription:"more than blank space" doc:"Username. Unique, and compared ignoring case and accents." example:"martin"`
		Password string `json:"password,omitempty" required:"false" maxLength:"72" doc:"Initial password. At least 8 characters, or the minimum the deployment sets (password_min_length in GET /api/setup), and at most 72 bytes: an accented letter takes two. The owner can change it afterwards. If it is omitted, the response contains an invite link, which the owner uses to choose a password."`
	}
}

// inviteBody is a new invite link, as the admin passes it on.
type inviteBody struct {
	Token     string    `json:"token" doc:"The link's token. It is only returned this once. The link is the app's address followed by /invite#token."`
	ExpiresAt time.Time `json:"expires_at" doc:"When the link stops working." example:"2026-12-29T18:00:00Z"`
}

type inviteOutput struct {
	Body inviteBody
}

// createdAccount is a new account, with its invite link if it was made with
// one.
type createdAccount struct {
	models.User
	InviteExpiresAt *time.Time  `json:"invite_expires_at,omitempty" doc:"When the account's invite link stops working. Only for an account created without a password." example:"2026-12-29T18:00:00Z"`
	Invite          *inviteBody `json:"invite,omitempty" doc:"The account's invite link. Only for an account created without a password."`
}

type createdAccountOutput struct {
	Body createdAccount
}

type userIDInput struct {
	ID uint64 `path:"id" doc:"Id of the account." example:"2"`
}

type renameUserInput struct {
	ID   uint64 `path:"id" doc:"Id of the account." example:"2"`
	Body struct {
		Username string `json:"username" minLength:"1" maxLength:"64" pattern:"\\S" patternDescription:"more than blank space" doc:"The new username. Unique, and compared ignoring case and accents." example:"martin"`
	}
}

type resetPasswordInput struct {
	ID   uint64 `path:"id" doc:"Id of the account." example:"2"`
	Body passwordBody
}

// account is an account as the admin's list shows it: with the lock that
// failed logins put on it, if any.
type account struct {
	models.User
	LockedUntil     *time.Time `json:"locked_until,omitempty" doc:"The time until which logins to the account are refused, from at least one address, because of too many failed attempts. Left out when no logins are being refused." example:"2026-11-13T18:42:00Z"`
	InviteExpiresAt *time.Time `json:"invite_expires_at,omitempty" doc:"For an account whose owner has not chosen a password yet: when its invite link stops working, or stopped. Left out for any other." example:"2026-12-29T18:00:00Z"`
}

type userListOutput struct {
	Body []account
}

// registerUsers registers the account management the admin does. backupDir
// is where scheduled backups are kept, a directory per account named after
// its username, which a rename moves.
//
// Every operation here is admin-only. There is no self-registration anywhere in
// the API: accounts exist because the admin created them.
func registerUsers(api huma.API, service *auth.Service, backupDir string) {
	users := service.Users()

	// forget clears the failed logins of an account, from every address.
	forget := func(ctx context.Context, id uint64) error {
		user, err := users.Get(ctx, id)
		if err != nil {
			return err
		}
		service.Limiter().Forget(user.Username)
		return nil
	}

	huma.Register(api, huma.Operation{
		OperationID: "list-users",
		Method:      http.MethodGet,
		Path:        "/api/users",
		Summary:     "List accounts",
		Description: "Returns every account, the admin first. If an account is locked because of too many " +
			"failed logins, the lock is included. Password hashes are never part of the response.",
		Tags:     []string{usersTag},
		Metadata: auth.Require(auth.AccessAdmin),
		Errors:   []int{http.StatusUnauthorized, http.StatusForbidden},
	}, func(ctx context.Context, _ *struct{}) (*userListOutput, error) {
		list, err := users.List(ctx)
		if err != nil {
			return nil, apiError(err, "no accounts")
		}
		invites, err := service.Invites().Expiries(ctx)
		if err != nil {
			return nil, apiError(err, "no accounts")
		}
		accounts := make([]account, len(list))
		for i, user := range list {
			accounts[i] = account{User: user}
			if until := service.Limiter().LockedUntil(user.Username); !until.IsZero() {
				accounts[i].LockedUntil = &until
			}
			if expiry, ok := invites[user.ID]; ok {
				accounts[i].InviteExpiresAt = &expiry
			}
		}
		return &userListOutput{Body: accounts}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "create-user",
		Method:      http.MethodPost,
		Path:        "/api/users",
		Summary:     "Create an account",
		Description: "Creates a regular account with an initial password, which its owner can change " +
			"afterwards. Without a password, the account is created with an invite link instead, " +
			"which lets its owner choose a password once: see `accept-invite`. The link works for " +
			"a week. The account's username is reserved from the moment it is created, even if " +
			"the link has not been used.\n\n" +
			"The new account starts with an empty library. It sees none of the games of any other " +
			"account, and no other account can see its games.",
		Tags:          []string{usersTag},
		Metadata:      auth.Require(auth.AccessAdmin),
		DefaultStatus: http.StatusCreated,
		Errors:        []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusConflict, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *createUserInput) (*createdAccountOutput, error) {
		// No password leaves the hash empty, which nothing signs in with,
		// until the owner chooses one through the invite link.
		var hash string
		if input.Body.Password != "" {
			var err error
			if hash, err = service.HashPassword(input.Body.Password); err != nil {
				return nil, apiError(err, "no such account")
			}
		}

		user := &models.User{Username: input.Body.Username, PasswordHash: hash}
		var invite *inviteBody
		var err error
		if hash == "" {
			// The account and its link in one go: never an account nobody
			// can sign in to and no link for it.
			invite = &inviteBody{}
			invite.Token, invite.ExpiresAt, err = service.CreateInvited(ctx, user)
		} else {
			err = users.Create(ctx, user)
		}
		if err != nil {
			if errors.Is(err, repository.ErrDuplicate) {
				return nil, huma.Error409Conflict("the username is taken")
			}
			return nil, apiError(err, "no such account")
		}
		output := &createdAccountOutput{Body: createdAccount{User: *user}}
		if invite != nil {
			output.Body.Invite = invite
			output.Body.InviteExpiresAt = &invite.ExpiresAt
		}

		slog.Info("account created", "username", user.Username, "id", user.ID, "invited", hash == "")
		return output, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "new-invite-link",
		Method:      http.MethodPost,
		Path:        "/api/users/{id}/invite",
		Summary:     "Make a new invite link",
		Description: "Makes a new invite link for an account that has no password yet. The old link stops " +
			"working. The new one works for 7 days.",
		Tags:     []string{usersTag},
		Metadata: auth.Require(auth.AccessAdmin),
		Errors:   []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict},
	}, func(ctx context.Context, input *userIDInput) (*inviteOutput, error) {
		user, err := users.Get(ctx, input.ID)
		if err != nil {
			return nil, apiError(err, "no account with that id")
		}
		token, expiry, err := service.Invite(ctx, user)
		if err != nil {
			return nil, apiError(err, "no account with that id")
		}
		slog.Info("invite link created", "id", user.ID)
		return &inviteOutput{Body: inviteBody{Token: token, ExpiresAt: expiry}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "delete-user",
		Method:      http.MethodDelete,
		Path:        "/api/users/{id}",
		Summary:     "Delete an account",
		Description: "Deletes an account and everything that belongs to it: its games, genres, developers, " +
			"publishers and platforms, its deleted items (see GET /api/deleted), its sessions, " +
			"its API tokens and its recovery codes.\n\n" +
			"This cannot be undone. The admin cannot delete their own account. The account's " +
			"backups stay on the server, in the account's own folder under the backup directory.",
		Tags:          []string{usersTag},
		Metadata:      auth.Require(auth.AccessAdmin),
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict},
	}, func(ctx context.Context, input *userIDInput) (*struct{}, error) {
		admin, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		if admin.ID == input.ID {
			// Otherwise a deployment can be left with no way to manage it,
			// and with regular accounts nobody can reach.
			return nil, huma.Error409Conflict("the admin account cannot delete itself")
		}

		if err := users.Delete(ctx, input.ID); err != nil {
			return nil, apiError(err, "no account with that id")
		}

		slog.Info("account deleted", "id", input.ID)
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "rename-user",
		Method:      http.MethodPut,
		Path:        "/api/users/{id}/username",
		Summary:     "Rename an account",
		Description: "Changes the username an account signs in with. Its sessions stay open, and its " +
			"scheduled backups move to the directory for the new username. The failed logins " +
			"counted against the old username, and any lock they caused, carry over to the new " +
			"one.\n\n" +
			"The display name, which is shown throughout the application, does not change: only " +
			"the account itself can change it. The admin account cannot be renamed.",
		Tags:     []string{usersTag},
		Metadata: auth.Require(auth.AccessAdmin),
		Errors: []int{
			http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusConflict,
			http.StatusUnprocessableEntity,
		},
	}, func(ctx context.Context, input *renameUserInput) (*userOutput, error) {
		old, err := users.Get(ctx, input.ID)
		if err != nil {
			return nil, apiError(err, "no account with that id")
		}
		if old.IsAdmin {
			// Setup and the documentation both name it.
			return nil, huma.Error409Conflict("the admin account cannot be renamed")
		}
		username := repository.NormaliseUsername(input.Body.Username)
		if username == old.Username {
			return &userOutput{Body: old}, nil
		}

		renamed := *old
		renamed.Username = username
		moved, err := backups.RenameAccount(backupDir, old, &renamed)
		if err != nil {
			return nil, apiError(fmt.Errorf("moving the scheduled backups: %w", err), "")
		}
		updated, err := users.Rename(ctx, old.ID, username)
		if err != nil {
			if moved {
				if _, back := backups.RenameAccount(backupDir, &renamed, old); back != nil {
					slog.Error("could not move the scheduled backups of an account back after a failed rename",
						"id", old.ID, "error", back)
				}
			}
			if errors.Is(err, repository.ErrDuplicate) {
				return nil, huma.Error409Conflict("the username is taken")
			}
			return nil, apiError(err, "no account with that id")
		}
		service.Limiter().Rename(old.Username, updated.Username)

		slog.Info("account renamed", "id", old.ID, "from", old.Username, "to", updated.Username)
		return &userOutput{Body: updated}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "reset-user-password",
		Method:      http.MethodPut,
		Path:        "/api/users/{id}/password",
		Summary:     "Reset an account's password",
		Description: "Sets a new password for an account without needing the old one, ends all its " +
			"sessions and revokes its API tokens. If the account is locked because of failed " +
			"logins, it is unlocked. This is the recovery path for somebody who forgot their " +
			"password, or lost control of the account.",
		Tags:          []string{usersTag},
		Metadata:      auth.Require(auth.AccessAdmin),
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *resetPasswordInput) (*struct{}, error) {
		admin, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		if err := service.ResetPassword(ctx, input.ID, input.Body.Password); err != nil {
			return nil, apiError(err, "no account with that id")
		}
		if err := forget(ctx, input.ID); err != nil {
			return nil, apiError(err, "no account with that id")
		}

		// Resetting the admin's own password ends the session doing the
		// resetting too, which is correct but worth saying out loud in the
		// log rather than leaving as a surprise.
		if admin.ID == input.ID {
			slog.Info("the admin reset their own password and will have to sign in again")
		} else {
			slog.Info("account password reset", "id", input.ID)
		}
		return nil, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "unlock-user",
		Method:      http.MethodDelete,
		Path:        "/api/users/{id}/lock",
		Summary:     "Unlock an account",
		Description: "Unlocks an account that was locked because of too many failed logins. The lock is " +
			"lifted for every address, and the failures counted so far are forgotten. Unlocking " +
			"an account that is not locked is not an error.",
		Tags:          []string{usersTag},
		Metadata:      auth.Require(auth.AccessAdmin),
		DefaultStatus: http.StatusNoContent,
		Errors:        []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound},
	}, func(ctx context.Context, input *userIDInput) (*struct{}, error) {
		if err := forget(ctx, input.ID); err != nil {
			return nil, apiError(err, "no account with that id")
		}
		slog.Info("account unlocked", "id", input.ID)
		return nil, nil
	})
}
