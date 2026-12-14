-- +goose Up
-- A game whose release has not been dated yet, told apart from one whose
-- date has simply not been entered: both have no release_date.

ALTER TABLE games
    ADD COLUMN release_date_tbd BOOLEAN NOT NULL DEFAULT FALSE AFTER release_date,
    ADD CONSTRAINT chk_games_release_date_tbd CHECK (NOT release_date_tbd OR release_date IS NULL);
