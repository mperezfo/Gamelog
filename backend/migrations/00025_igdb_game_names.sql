-- +goose Up
-- igdb_names (see 00021) names IGDB games too: the one each game was
-- identified as (see 00017), so that a game reads with the name of its IGDB
-- game straight away, offline and without IGDB credentials too. It is
-- filled in the same ways as for companies and platforms: from what a
-- search answers, and at startup for the links it has no name for yet.

ALTER TABLE igdb_names
    MODIFY kind ENUM('company', 'platform', 'game') NOT NULL;
