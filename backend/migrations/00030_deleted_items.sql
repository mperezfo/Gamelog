-- +goose Up
-- Deleted games, genres, developers, publishers and platforms, kept so that
-- they can be restored from the Account page. Each row is a copy of what was
-- deleted in the interchange format of the export (see
-- internal/service/document.go), which names relations rather than numbering
-- them and so still holds once the ids are gone.
--
-- Not a deleted_at column on every table: every query would have to leave
-- deleted rows out, and they would still hold on to their unique names and
-- slugs, and count as using a record.

CREATE TABLE deleted_items (
    id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id    BIGINT UNSIGNED NOT NULL,
    -- game, platform, genre, developer or publisher.
    kind       VARCHAR(16) NOT NULL,
    -- The title or name, for the list.
    name       VARCHAR(255) NOT NULL,
    -- A deleted game's cover, out of the snapshot so that the stored images
    -- it keeps in use can be found and moved like any other (see
    -- internal/imagefile).
    image_url  VARCHAR(2048) NULL,
    deleted_at DATETIME(3) NOT NULL,
    snapshot   JSON NOT NULL,
    PRIMARY KEY (id),
    KEY idx_deleted_items_user (user_id, deleted_at),
    CONSTRAINT fk_deleted_items_user FOREIGN KEY (user_id)
        REFERENCES users (id) ON DELETE CASCADE
) ENGINE = InnoDB;
