-- +goose Up
-- The order the Games page opens in when its URL carries none, alongside
-- games_view (see migration 00012): a field and a direction.

ALTER TABLE users
    ADD COLUMN games_sort VARCHAR(16) NOT NULL DEFAULT 'title' AFTER games_view,
    ADD COLUMN games_sort_dir VARCHAR(4) NOT NULL DEFAULT 'asc' AFTER games_sort,
    ADD CONSTRAINT chk_users_games_sort CHECK (games_sort IN (
        'title', 'status', 'score', 'platform', 'genres', 'developers', 'publishers', 'release_date', 'logged_date'
    )),
    ADD CONSTRAINT chk_users_games_sort_dir CHECK (games_sort_dir IN ('asc', 'desc'));

