-- +goose Up
-- Whether the single-key shortcuts (N, F, /...) work for the account: on
-- unless turned off, for whoever sets them off by accident, with speech
-- input say (WCAG 2.1.4, Character Key Shortcuts).

ALTER TABLE users
    ADD COLUMN keyboard_shortcuts VARCHAR(3) NOT NULL DEFAULT 'on' AFTER search_hidden,
    ADD CONSTRAINT chk_users_keyboard_shortcuts CHECK (keyboard_shortcuts IN ('on', 'off'));
