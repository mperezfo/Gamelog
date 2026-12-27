-- +goose Up
-- Whether keys borrowed from Vim (H, J, K, L...) work for the account, next
-- to the arrow keys: off unless turned on, for whoever knows them already.

ALTER TABLE users
    ADD COLUMN vim_keys VARCHAR(3) NOT NULL DEFAULT 'off' AFTER keyboard_shortcuts,
    ADD CONSTRAINT chk_users_vim_keys CHECK (vim_keys IN ('on', 'off'));
