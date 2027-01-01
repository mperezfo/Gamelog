package models

import "time"

// User is an account that can log in.
//
// There are no roles: IsAdmin is the whole permission system. An admin manages
// the other accounts and owns no games; everybody else owns a library and
// manages nothing but their own password.
type User struct {
	ID uint64 `gorm:"column:id;primaryKey" json:"id"`
	// Username is unique, compared ignoring case and accents like every other
	// name column in the schema, and is what signs an account in.
	Username string `gorm:"column:username" json:"username"`
	// Name is what the application shows instead, free to change without it
	// reading as a different account, unlike the username.
	Name string `gorm:"column:name" json:"name"`
	// AvatarURL points at an uploaded image the same way a game's
	// CoverImageURL does: the same upload endpoint, just a different owner.
	AvatarURL *string `gorm:"column:avatar_url" json:"avatar_url"`
	// Preferences are the display settings that travel with the account
	// across devices, and are what lets them be part of the backup along
	// with the rest of the profile. Their fields are the account's own in
	// the JSON, and columns of users in the database.
	Preferences `gorm:"embedded"`
	// PasswordHash is bcrypt output. The json:"-" tag is what keeps it out of
	// every response, since this struct is what the API returns.
	PasswordHash string `gorm:"column:password_hash" json:"-"`
	IsAdmin      bool   `gorm:"column:is_admin" json:"is_admin"`

	CreatedAt time.Time `gorm:"column:created_at" json:"created_at"`
	UpdatedAt time.Time `gorm:"column:updated_at" json:"updated_at"`
}

// Session is one logged-in browser.
//
// Sessions are rows rather than self-contained tokens so that they can be
// revoked: deleting a user ends their access now instead of whenever a
// long-lived token would have expired.
type Session struct {
	// TokenHash is the SHA-256 of the token held by the cookie. The token
	// itself is never stored.
	TokenHash []byte `gorm:"column:token_hash;primaryKey" json:"-"`
	UserID    uint64 `gorm:"column:user_id" json:"-"`

	CreatedAt time.Time `gorm:"column:created_at" json:"-"`
	// LastUsedAt is written as the session is used, which is what makes an
	// abandoned session recognisable.
	LastUsedAt time.Time `gorm:"column:last_used_at" json:"-"`
	// ExpiresAt is pushed back once more than half the lifetime has been
	// spent, so a session in regular use never ends.
	ExpiresAt time.Time `gorm:"column:expires_at" json:"-"`
}

// APIToken is a personal API token: a key to an account for a script or
// another service. See migration 00029.
type APIToken struct {
	ID     uint64 `gorm:"column:id;primaryKey" json:"id" doc:"Id of the token." example:"3"`
	UserID uint64 `gorm:"column:user_id" json:"-"`
	Name   string `gorm:"column:name" json:"name" doc:"What the token is for, as its owner named it." example:"Home Assistant"`
	// TokenHash is the SHA-256 of the token. The token itself is only ever
	// shown once, when it is created.
	TokenHash []byte `gorm:"column:token_hash" json:"-"`
	ReadOnly  bool   `gorm:"column:read_only" json:"read_only" doc:"Whether the token is without full access: besides reading, it can only do what its permissions allow."`
	// Assistant marks a token for an AI assistant, which only the MCP server
	// takes, and which never has full access.
	Assistant bool `gorm:"column:assistant" json:"assistant" doc:"Whether the token is for an AI assistant: it only works with the MCP server."`
	TokenPermissions
	CreatedAt  time.Time  `gorm:"column:created_at" json:"created_at" doc:"When the token was created." example:"2026-12-14T18:00:00Z"`
	LastUsedAt *time.Time `gorm:"column:last_used_at" json:"last_used_at" doc:"When the token was last used, to within a few minutes. Null if it has never been used." example:"2026-12-14T18:05:00Z"`
}

// TokenPermissions are what a token without full access may do besides
// reading: an assistant's through the MCP server, and any other through the
// rest of the API.
type TokenPermissions struct {
	CanAdd    bool `gorm:"column:can_add" json:"can_add" doc:"Whether the token can add games. It does not matter with full access."`
	CanEdit   bool `gorm:"column:can_edit" json:"can_edit" doc:"Whether the token can edit games. It does not matter with full access."`
	CanDelete bool `gorm:"column:can_delete" json:"can_delete" doc:"Whether the token can delete games, and restore them. It does not matter with full access."`
}

// TableName is the table APIToken is stored in.
func (APIToken) TableName() string { return "api_tokens" }

// Invite is the link an account was created with, for its owner to choose a
// password. See migration 00033.
type Invite struct {
	UserID uint64 `gorm:"column:user_id;primaryKey"`
	// TokenHash is the SHA-256 of the link's token, which is only ever shown
	// once, when the link is made.
	TokenHash []byte    `gorm:"column:token_hash"`
	ExpiresAt time.Time `gorm:"column:expires_at"`
	CreatedAt time.Time `gorm:"column:created_at"`
}

// TableName is the table Invite is stored in.
func (Invite) TableName() string { return "invites" }

// RecoveryCode is one of an account's single-use codes for getting back in
// without its password. See migration 00034.
type RecoveryCode struct {
	ID     uint64 `gorm:"column:id;primaryKey"`
	UserID uint64 `gorm:"column:user_id"`
	// CodeHash is the SHA-256 of the account and the code (see
	// auth.hashRecoveryCode). The code itself is only shown once.
	CodeHash  []byte    `gorm:"column:code_hash"`
	CreatedAt time.Time `gorm:"column:created_at"`
}

// TableName is the table RecoveryCode is stored in.
func (RecoveryCode) TableName() string { return "recovery_codes" }
