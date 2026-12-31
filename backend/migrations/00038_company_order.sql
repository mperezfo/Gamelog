-- +goose Up
-- A game's developers and publishers go in the order they were picked in,
-- from 0, as its genres do (see migration 00037). It is only an order: the
-- first is no more than the first.

ALTER TABLE game_developers
    ADD COLUMN position SMALLINT UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE game_publishers
    ADD COLUMN position SMALLINT UNSIGNED NOT NULL DEFAULT 0;

-- Existing games start with the order they were read in until now, by name.
UPDATE game_developers
    JOIN (
        SELECT game_id, developer_id,
            ROW_NUMBER() OVER (PARTITION BY game_id ORDER BY name REGEXP '^\\p{L}' DESC, name) - 1 AS place
        FROM game_developers
            JOIN developers ON developers.id = game_developers.developer_id
    ) AS named USING (game_id, developer_id)
SET game_developers.position = named.place;

UPDATE game_publishers
    JOIN (
        SELECT game_id, publisher_id,
            ROW_NUMBER() OVER (PARTITION BY game_id ORDER BY name REGEXP '^\\p{L}' DESC, name) - 1 AS place
        FROM game_publishers
            JOIN publishers ON publishers.id = game_publishers.publisher_id
    ) AS named USING (game_id, publisher_id)
SET game_publishers.position = named.place;
