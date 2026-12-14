-- +goose Up
-- Personal API tokens: a key to an account for a script or another service,
-- sent as "Authorization: Bearer <token>". Like a session's, the token itself
-- is never stored, only its SHA-256 (see the sessions table).

CREATE TABLE api_tokens (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id      BIGINT UNSIGNED NOT NULL,
    name         VARCHAR(64) NOT NULL,
    token_hash   BINARY(32) NOT NULL,
    -- Refused anything that writes.
    read_only    BOOLEAN NOT NULL,
    created_at   DATETIME(3) NOT NULL,
    -- Written as the token is used, at most every few minutes; null until
    -- then.
    last_used_at DATETIME(3) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_api_tokens_hash (token_hash),
    KEY idx_api_tokens_user (user_id),
    CONSTRAINT fk_api_tokens_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;
