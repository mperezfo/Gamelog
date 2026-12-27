-- +goose Up
-- The Games page's third layout, the covers in sections, can be the one it
-- opens in too (see migration 00012).

ALTER TABLE users
    DROP CONSTRAINT chk_users_games_view,
    ADD CONSTRAINT chk_users_games_view CHECK (games_view IN ('table', 'grid', 'sections'));
