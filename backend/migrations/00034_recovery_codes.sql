-- +goose Up
-- Single-use codes an account gets back in with when its password is lost,
-- without the admin. Only a hash of each is kept, as for sessions. A spent
-- code is deleted.
CREATE TABLE recovery_codes (
    id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id    BIGINT UNSIGNED NOT NULL,
    code_hash  BINARY(32) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uk_recovery_codes_hash (code_hash),
    CONSTRAINT fk_recovery_codes_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;
