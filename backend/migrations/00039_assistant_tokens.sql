-- +goose Up
-- A token for an AI assistant, which only works with the MCP server, and what
-- it may do there besides reading. None of it for the tokens there are: they
-- keep reading through the MCP server, and no more than that.

ALTER TABLE api_tokens
    ADD COLUMN assistant BOOLEAN NOT NULL DEFAULT FALSE AFTER read_only,
    ADD COLUMN can_add BOOLEAN NOT NULL DEFAULT FALSE AFTER assistant,
    ADD COLUMN can_edit BOOLEAN NOT NULL DEFAULT FALSE AFTER can_add,
    ADD COLUMN can_delete BOOLEAN NOT NULL DEFAULT FALSE AFTER can_edit;
