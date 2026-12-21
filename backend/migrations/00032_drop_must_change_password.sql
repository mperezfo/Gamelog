-- +goose Up
-- Restoring a backup no longer writes a password, so no account is ever made
-- to change one first. An account caught halfway, restored but not changed
-- yet, keeps the password the backup gave it.

ALTER TABLE users DROP COLUMN must_change_password;
