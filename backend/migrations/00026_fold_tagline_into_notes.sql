-- +goose Up
-- The tagline, the old "Four words" field, was a second free-text field next
-- to the notes with nothing to tell the two apart, and nothing showed it
-- outside the game form. Each game's tagline becomes the first line of its
-- notes, with a blank line before any notes it already had, so nothing is
-- lost. An import still reads a tagline the same way (see foldTagline in
-- internal/service/import.go).

UPDATE games
SET notes = CASE
        WHEN notes IS NULL OR TRIM(notes) = '' THEN TRIM(tagline)
        ELSE CONCAT(TRIM(tagline), '\n\n', notes)
    END
WHERE tagline IS NOT NULL AND TRIM(tagline) <> '';

ALTER TABLE games
    DROP COLUMN tagline;
