-- +goose Up
-- The view the Games page opens in on a phone, next to games_view (see
-- migration 00012), which is for any wider screen: never the table, which
-- has no room there.

ALTER TABLE users
    ADD COLUMN games_view_phone VARCHAR(8) NOT NULL DEFAULT 'grid' AFTER games_view,
    ADD CONSTRAINT chk_users_games_view_phone CHECK (games_view_phone IN ('grid', 'sections'));

-- Existing accounts keep what a phone showed them until now: their own view,
-- or the grid in place of the table.
UPDATE users SET games_view_phone = games_view, updated_at = updated_at WHERE games_view = 'sections';
