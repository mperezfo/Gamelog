-- +goose Up
-- An account can be created without a password, with a link for its owner to
-- choose one: the account exists from the start, so that its username is
-- taken, and its password_hash stays empty until then. One link per account.
-- Like a session's token, the link's own token is never stored, only its
-- SHA-256 (see the sessions table).

CREATE TABLE invites (
    user_id    BIGINT UNSIGNED NOT NULL,
    token_hash BINARY(32) NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (user_id),
    UNIQUE KEY uk_invites_hash (token_hash),
    CONSTRAINT fk_invites_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;
