package handlers

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/mperezfo/gamelog/internal/auth"
	"github.com/mperezfo/gamelog/internal/imagefile"
	"github.com/mperezfo/gamelog/internal/models"
)

// authTag groups the operations about the session itself.
const authTag = "Authentication"

// passwordBody is a request body that carries nothing but a new password. The
// bounds are auth's: below the minimum nothing is worth hashing, and past the
// maximum bcrypt would silently ignore the rest.
type passwordBody struct {
	Password string `json:"password" minLength:"8" maxLength:"72" doc:"The new password. At least 8 characters, or the minimum the deployment sets (password_min_length in GET /api/setup), and at most 72 bytes: an accented letter takes two."`
}

type loginInput struct {
	Body struct {
		Username string `json:"username" minLength:"1" maxLength:"64" doc:"Username. Compared ignoring case and accents." example:"martin"`
		Password string `json:"password" minLength:"1" maxLength:"72" doc:"Account password."`
	}
	clientAddress
}

// clientAddress is the address of the client, which failed password checks
// are counted against, for the inputs that check one.
type clientAddress struct {
	address string
}

// Resolve reads the client's address, which Huma only hands to a resolver:
// the one the router worked out behind the bundled reverse proxy (see
// router.New), or else the request's own peer.
func (c *clientAddress) Resolve(ctx huma.Context) []error {
	if client := middleware.GetClientIP(ctx.Context()); client != "" {
		c.address = client
		return nil
	}
	c.address = ctx.RemoteAddr()
	if host, _, err := net.SplitHostPort(c.address); err == nil {
		c.address = host
	}
	return nil
}

// checkPassword reports whether password is the account's own, counted
// against the same limit as signing in: a stolen session must not be a way
// to guess the password without one. It fails with 429 while the account is
// held back from address, and with 401 for a wrong password.
func checkPassword(service *auth.Service, user *models.User, password, address string) error {
	limiter := service.Limiter()
	if wait := limiter.Attempt(user.Username, address); wait > 0 {
		return tooManyAttempts(wait)
	}
	if !service.Verify(user, password) {
		return huma.Error401Unauthorized("incorrect password")
	}
	limiter.Succeeded(user.Username, address)
	return nil
}

// sessionOutput is the answer to anything that opens a session: the account,
// and the cookie that will carry it from now on.
type sessionOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
	Body      *models.User
}

type userOutput struct {
	Body *models.User
}

// logoutInput reads the cookie directly rather than taking it from the
// middleware, because ending a session needs the token and not the account.
//
// The name has to be spelled out here (a struct tag cannot hold a constant),
// so it is auth.CookieName written twice. A divergence does not go unnoticed:
// logging out would then find no token to delete and the session would survive
// it, which is what the test around logging out checks.
type logoutInput struct {
	Session http.Cookie `cookie:"gamelog_session"`
}

type clearedSessionOutput struct {
	SetCookie http.Cookie `header:"Set-Cookie"`
}

type changePasswordInput struct {
	Body struct {
		CurrentPassword string `json:"current_password" minLength:"1" maxLength:"72" doc:"The password being replaced."`
		NewPassword     string `json:"new_password" minLength:"8" maxLength:"72" doc:"The new password. At least 8 characters, or the minimum the deployment sets (password_min_length in GET /api/setup), and at most 72 bytes: an accented letter takes two."`
	}
	clientAddress
}

type updateProfileInput struct {
	Body struct {
		Name string `json:"name" minLength:"1" maxLength:"100" pattern:"\\S" patternDescription:"more than blank space" doc:"Name shown in the application. The username used to sign in is unaffected." example:"Martín"`
		// uri-reference rather than uri: an avatar almost always points at
		// this deployment's own /api/images/{name} (see the Images tag),
		// which has no scheme of its own to be absolute with.
		AvatarURL *string `json:"avatar_url,omitempty" format:"uri-reference" maxLength:"2048" doc:"URL or path of the profile picture. Omitted or null clears it."`
	}
}

type updatePreferencesInput struct {
	Body preferencesBody
}

// preferencesBody is models.Preferences as PUT /api/auth/preferences takes
// it: every field optional, since only the ones sent change, and each one
// taking the values models.PreferenceDefinitions gives it. It lives here
// for the reason statusSchema gives.
type preferencesBody models.Preferences

// TransformSchema implements huma.SchemaTransformer.
func (preferencesBody) TransformSchema(_ huma.Registry, s *huma.Schema) *huma.Schema {
	s.Required = nil
	for _, preference := range models.PreferenceDefinitions() {
		property, ok := s.Properties[preference.Key]
		if !ok {
			panic("no field for the preference " + preference.Key)
		}
		values := make([]any, 0, len(preference.Values))
		for _, value := range preference.Values {
			values = append(values, value)
		}
		if preference.List {
			property.Items.Enum = values
			property.UniqueItems = true
			property.MaxItems = &preference.MaxItems
			continue
		}
		property.Enum = values
	}
	return s
}

type setupStatusOutput struct {
	Body struct {
		Pending bool `json:"pending" doc:"Whether the deployment still has no accounts, and the admin account is waiting to be created."`
		// The name is reported rather than chosen, so that the setup screen
		// can show what the account about to be created is called.
		AdminUsername string `json:"admin_username" doc:"Name of the admin account." example:"admin"`
		// Reported here, where no session is needed, because the first-run
		// screen is shown before there is one.
		PasswordMinLength int `json:"password_min_length" doc:"The shortest a new password can be, on this deployment. Never below 8." example:"8"`
	}
}

type setupInput struct {
	Body passwordBody
}

// tooManyAttempts refuses a login held back for wait, saying when to try
// again in words and, for a client that reads it, in Retry-After.
func tooManyAttempts(wait time.Duration) error {
	seconds := int(math.Ceil(wait.Seconds()))
	var when string
	switch minutes := int(math.Ceil(wait.Minutes())); {
	case seconds < 60:
		when = fmt.Sprintf("%d seconds", seconds)
	case minutes == 1:
		when = "a minute"
	default:
		when = fmt.Sprintf("%d minutes", minutes)
	}
	return huma.ErrorWithHeaders(
		huma.Error429TooManyRequests("Too many failed attempts. Try again in "+when+"."),
		http.Header{"Retry-After": {strconv.Itoa(seconds)}},
	)
}

// registerAuth registers logging in, logging out, and the first run.
func registerAuth(api huma.API, service *auth.Service, imagesDir string) {
	huma.Register(api, huma.Operation{
		OperationID: "login",
		Method:      http.MethodPost,
		Path:        "/api/auth/login",
		Summary:     "Log in",
		Description: "Verifies a username and a password and opens a session.\n\n" +
			"The session is kept in an `HttpOnly` cookie, so all a browser has to do with the " +
			"response is read the account in it. Sessions are long-lived on purpose and renew " +
			"themselves while they are used.\n\n" +
			"An unknown username and a wrong password give the same response, and take the same " +
			"time.\n\n" +
			"After a few failed attempts for the same username from the same address, further " +
			"attempts are refused with 429 for a while. The wait gets longer with every further " +
			"failure, and `Retry-After` gives it in seconds. A successful login clears the count.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessPublic),
		Errors:   []int{http.StatusUnauthorized, http.StatusTooManyRequests},
	}, func(ctx context.Context, input *loginInput) (*sessionOutput, error) {
		limiter := service.Limiter()
		username := service.AccountName(ctx, input.Body.Username)
		if wait := limiter.Attempt(username, input.address); wait > 0 {
			return nil, tooManyAttempts(wait)
		}

		user, session, err := service.Login(ctx, input.Body.Username, input.Body.Password)
		if err != nil {
			if errors.Is(err, auth.ErrInvalidCredentials) {
				return nil, huma.Error401Unauthorized("incorrect username or password")
			}
			return nil, apiError(err, "no such account")
		}
		limiter.Succeeded(username, input.address)

		return &sessionOutput{SetCookie: service.Cookie(session), Body: user}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "logout",
		Method:        http.MethodPost,
		Path:          "/api/auth/logout",
		Summary:       "Log out",
		Description:   "Ends the current session and clears the cookie. Logging out twice is not an error.",
		Tags:          []string{authTag},
		Metadata:      auth.Require(auth.AccessPublic),
		DefaultStatus: http.StatusNoContent,
	}, func(ctx context.Context, input *logoutInput) (*clearedSessionOutput, error) {
		if err := service.Logout(ctx, input.Session.Value); err != nil {
			return nil, apiError(err, "no session")
		}
		return &clearedSessionOutput{SetCookie: service.ClearCookie()}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-current-user",
		Method:      http.MethodGet,
		Path:        "/api/auth/me",
		Summary:     "Who am I",
		Description: "Returns the account the session belongs to, or 401 when there is no session. A " +
			"frontend calls it first, to decide whether to show the login screen or the " +
			"application.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessAny),
		Errors:   []int{http.StatusUnauthorized},
	}, func(ctx context.Context, _ *struct{}) (*userOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}
		return &userOutput{Body: user}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "change-own-password",
		Method:      http.MethodPut,
		Path:        "/api/auth/password",
		Summary:     "Change your own password",
		Description: "Replaces your password and ends every other session of the account. The session " +
			"making the request is replaced by a new one, so the browser that makes the change " +
			"stays logged in and the others do not. API tokens keep working.\n\n" +
			"Wrong current passwords count against the same limit as failed logins. Past that " +
			"limit, the change is refused with 429 for a while.\n\n" +
			"An API token cannot be used for this: only a signed-in browser can change the " +
			"password.",
		Tags:     []string{authTag},
		Metadata: auth.RequireSession(auth.AccessAny),
		Errors:   []int{http.StatusUnauthorized, http.StatusUnprocessableEntity, http.StatusTooManyRequests},
	}, func(ctx context.Context, input *changePasswordInput) (*sessionOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		// Knowing the current password is what makes this a password change
		// rather than a way for an unattended browser to lock its owner out.
		if err := checkPassword(service, user, input.Body.CurrentPassword, input.address); err != nil {
			return nil, err
		}

		if err := service.SetPassword(ctx, user.ID, input.Body.NewPassword); err != nil {
			return nil, apiError(err, "no such account")
		}
		session, err := service.Open(ctx, user.ID)
		if err != nil {
			return nil, apiError(err, "no such account")
		}
		return &sessionOutput{SetCookie: service.Cookie(session), Body: user}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-own-profile",
		Method:      http.MethodPut,
		Path:        "/api/auth/profile",
		Summary:     "Update your own profile",
		Description: "Changes the name and profile picture shown in the application. " +
			"The username used to sign in is unaffected: there is no self-service way to " +
			"change it. If avatar_url names a stored image that no longer exists, the account " +
			"keeps the picture it has.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessAny),
		Errors:   []int{http.StatusUnauthorized, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *updateProfileInput) (*userOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		// A tab opened before the images were shrunk sends the picture's old
		// name. The account already has the new one, so that is kept.
		avatarURL := input.Body.AvatarURL
		if imagefile.Missing(imagesDir, avatarURL) {
			avatarURL = user.AvatarURL
		}

		updated, err := service.Users().UpdateProfile(ctx, user.ID, strings.TrimSpace(input.Body.Name), avatarURL)
		if err != nil {
			return nil, apiError(err, "no such account")
		}
		return &userOutput{Body: updated}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-own-preferences",
		Method:      http.MethodPut,
		Path:        "/api/auth/preferences",
		Summary:     "Update your own display preferences",
		Description: "Changes the display preferences included in the request body. The others stay as " +
			"they are. Preferences are stored with the account rather than in the browser, so the " +
			"account's backup includes them too.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessAny),
		Errors:   []int{http.StatusUnauthorized, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *updatePreferencesInput) (*userOutput, error) {
		user, err := currentUser(ctx)
		if err != nil {
			return nil, err
		}

		preferences := models.Preferences(input.Body)
		if err := preferences.Validate(); err != nil {
			return nil, huma.Error422UnprocessableEntity(err.Error())
		}
		updated, err := service.Users().UpdatePreferences(ctx, user.ID, preferences)
		if err != nil {
			return nil, apiError(err, "no such account")
		}
		return &userOutput{Body: updated}, nil
	})

	registerSetup(api, service)
}

// registerSetup registers the first-run bootstrap.
func registerSetup(api huma.API, service *auth.Service) {
	huma.Register(api, huma.Operation{
		OperationID: "get-setup-status",
		Method:      http.MethodGet,
		Path:        "/api/setup",
		Summary:     "Check whether the first-run setup is still pending",
		Description: "Reports whether the deployment has no accounts yet. While that is the case, " +
			"the admin account can be created without authenticating; once any account exists " +
			"the window is closed for good.",
		Tags:     []string{authTag},
		Metadata: auth.Require(auth.AccessPublic),
	}, func(ctx context.Context, _ *struct{}) (*setupStatusOutput, error) {
		pending, err := service.Pending(ctx)
		if err != nil {
			return nil, apiError(err, "no accounts")
		}

		out := &setupStatusOutput{}
		out.Body.Pending = pending
		out.Body.AdminUsername = auth.AdminUsername
		out.Body.PasswordMinLength = service.MinPasswordLength()
		return out, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "run-setup",
		Method:      http.MethodPost,
		Path:        "/api/setup",
		Summary:     "Create the admin account",
		Description: "Creates the admin account and logs in as it. Refused with 409 once any " +
			"account exists.\n\n" +
			"The admin manages the other accounts and owns no library: it cannot reach the " +
			"games, the genres or the import and export.",
		Tags:          []string{authTag},
		Metadata:      auth.Require(auth.AccessPublic),
		DefaultStatus: http.StatusCreated,
		Errors:        []int{http.StatusConflict, http.StatusUnprocessableEntity},
	}, func(ctx context.Context, input *setupInput) (*sessionOutput, error) {
		user, err := service.Bootstrap(ctx, input.Body.Password)
		if err != nil {
			return nil, apiError(err, "no such account")
		}

		session, err := service.Open(ctx, user.ID)
		if err != nil {
			return nil, apiError(err, "no such account")
		}
		return &sessionOutput{SetCookie: service.Cookie(session), Body: user}, nil
	})
}

// currentUser returns the account a request was authenticated as.
//
// The middleware makes the failure unreachable: an operation either declares
// itself public, in which case no handler asks this, or it has an account by
// the time the handler runs. Reaching it means an operation was registered
// with the wrong access level, which is a bug rather than a bad request.
func currentUser(ctx context.Context) (*models.User, error) {
	user, ok := auth.UserFrom(ctx)
	if !ok {
		return nil, ServerFailure(errors.New("a handler that needs an account ran without one"))
	}
	return user, nil
}
