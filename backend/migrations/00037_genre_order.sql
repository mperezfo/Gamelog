-- +goose Up
-- A game's genres go in the order they were picked in, from 0, and the first
-- is its main one. Its developers and publishers have no order: they are read
-- by name.

ALTER TABLE game_genres
    ADD COLUMN position SMALLINT UNSIGNED NOT NULL DEFAULT 0;

-- Existing games start with the order they were read in until now, by name,
-- so that none of them shows another genre than it did.
UPDATE game_genres
    JOIN (
        SELECT game_id, genre_id,
            ROW_NUMBER() OVER (PARTITION BY game_id ORDER BY name REGEXP '^\\p{L}' DESC, name) - 1 AS place
        FROM game_genres
            JOIN genres ON genres.id = game_genres.genre_id
    ) AS named USING (game_id, genre_id)
SET game_genres.position = named.place;
