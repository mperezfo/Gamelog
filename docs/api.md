# API

The frontend is a client of a REST API under `/api`. Any other client can do everything the frontend does.

The API describes itself. Every operation is registered with [Huma](https://huma.rocks). Huma builds an OpenAPI 3.1 document from the Go types that validate the requests and serialise the responses. There are no annotations to keep in sync, no generated file in the repository and no codegen step in the build.

| Path | What it is |
| --- | --- |
| `/api/docs` | Interactive documentation. It lists the operations and sends real requests to the API |
| `/api/openapi.json`, `/api/openapi.yaml` | The OpenAPI document, for client generators, linters and editors |
| `/api/schemas/{schema}.json` | One JSON Schema per type, which responses link to through their `$schema` field |

The document has no `servers` list on purpose. A client resolves the paths against the origin it read the document from. So one document is correct in development, in a test deployment and in production, without a base URL per environment.

## The documentation page

The backend serves the page itself, but it is the same page Huma would serve. It uses the same [Stoplight Elements](https://stoplight.io/open-source/elements) component, at the same pinned version, with the same integrity hashes and content security policy. The only difference is a one-rule stylesheet. It hides the renderer's mark in the footer, since the page belongs to this deployment.

It is a desktop page. Elements is awkward on a phone, and has no dark theme. On a phone, read `/api/openapi.yaml` instead, which is readable anywhere.

The browser showing the page loads its assets from unpkg, not the server. A deployment with no outbound internet access serves it fine. A browser that cannot reach unpkg shows a blank page, though (an air-gapped client or a blocked CDN, for example). The document at `/api/openapi.yaml` stays readable either way.

The console writes to the real database of the deployment that serves it. It uses the session of the browser showing it. After logging in through the app, its requests are sent as you, exactly like the frontend's. Set `GAMELOG_DOCS=false` to remove the page. The OpenAPI document is still served, since it describes the API without giving access to it.

## Endpoints

```
GET    /api/health

POST   /api/auth/login                      opens a session and sets the cookie
POST   /api/auth/logout
GET    /api/auth/me                         the current account, or 401
PUT    /api/auth/password                   change your own
GET    /api/auth/recovery-codes             how many recovery codes are left
POST   /api/auth/recovery-codes             new codes in place of the old ones, shown this once
DELETE /api/auth/recovery-codes             deletes every recovery code
POST   /api/auth/recover                    a recovery code and a new password, opens a session
PUT    /api/auth/profile                    display name and profile picture
PUT    /api/auth/preferences                theme and view settings
GET    /api/tokens                          your API tokens, never the tokens themselves
POST   /api/tokens                          creates one, shown this once
DELETE /api/tokens/{id}                     revokes one
POST   /api/mcp                             the MCP server, for an AI assistant (see MCP)

GET    /api/setup                           is the first run still pending?
POST   /api/setup                           creates the admin, once

POST   /api/invites/read                    whom an invite link is for
POST   /api/invites/accept                  chooses the password and opens a session

GET    /api/users                           admin only
POST   /api/users                           admin only, without a password gives an invite link
POST   /api/users/{id}/invite               admin only, a new invite link in place of the old one
DELETE /api/users/{id}                      admin only
PUT    /api/users/{id}/username             admin only, renames an account
PUT    /api/users/{id}/password             admin only, also lifts a login lock
DELETE /api/users/{id}/lock                 admin only, lifts a login lock

GET    /api/games?status=&platform_id=&genre_id=&developer_id=&publisher_id=&sort=&order=
GET    /api/games/stats      same filters, returns count, average score and date range
POST   /api/games
GET    /api/games/{id}
PUT    /api/games/{id}
DELETE /api/games/{id}               answers with deleted_id, its copy in Deleted

GET/POST            /api/genres        (same for developers, publishers, platforms)
GET/PUT/DELETE      /api/genres/{id}   (DELETE answers with deleted_id, like a game's)
DELETE              /api/developers/{id}/igdb/{igdb_id}   (same for publishers, platforms)

GET    /api/deleted                         deleted games and records, newest first
POST   /api/deleted/{id}/restore            puts one back in the library
DELETE /api/deleted/{id}                    deletes one for good
DELETE /api/deleted                         deletes them all for good

POST   /api/images                          uploads a cover or a profile picture
POST   /api/images/import                   copies an image from the image search
GET    /api/images/{name}?size=             sm, md or lg for a smaller copy, made once

GET    /api/export                          the library as one JSON document
POST   /api/import?mode=&dry_run=           loads one back in
GET    /api/backup                          the whole account as a .zip
POST   /api/backup                          restores one
GET    /api/backup/scheduled                whether the server takes backups, and yours it keeps
GET    /api/backup/scheduled/{date}         downloads one of them
GET    /api/backup/by-admin/{id}            downloads one the admin made of your account
GET    /api/backup/before-restore           the account as it was before its last restore

GET    /api/metadata/capabilities           which metadata lookups this deployment offers
GET    /api/metadata/games?title=           looks a game up on IGDB
GET    /api/metadata/companies?ids=         names IGDB companies by id
GET    /api/metadata/companies/{id}/page    redirects to a company's page on IGDB
GET    /api/metadata/platforms?ids=         names IGDB platforms by id
GET    /api/metadata/platforms/{id}/page    redirects to a platform's page on IGDB
GET    /api/metadata/release-dates?ids=     reads the release dates IGDB has now for games
GET    /api/metadata/games/{id}/page        redirects to a game's page on IGDB
GET    /api/metadata/images?source=&title=&game_id=   a game's images on IGDB or SteamGridDB
```

`/api/docs` is the authoritative list, with every parameter and schema.

To list the games of a genre, developer, publisher or platform, filter `GET /api/games`. There is no nested route, since the listing already supports the same joins.

Genres have an `icon`. It is an emoji, or one of the [Tabler](https://tabler.io/icons), [Lucide](https://lucide.dev/icons) or [UIX](https://github.com/mdrakibshekh/uix-icons) icons the app draws, written as `tabler:<name>`, `lucide:<name>` or `uix:<name>` (`tabler:swords`, `lucide:anvil`). Genres also have a `color` for those icons. Platforms have a `color` and no icon. Developers and publishers have a `country`: an ISO 3166-1 two-letter code (`"JP"`), shown as its flag.

A game is written with its relations as ids (`platform_id`, `genre_ids`, `developer_ids`, `publisher_ids`). It is read back with the full relations. So saving a game can never create or rename a genre by accident. `PUT` replaces the whole record: anything left out of the body is cleared.

A game write only creates records when asked to. `new_genres`, `new_developers` and `new_publishers` name genres, developers and publishers to attach. Those the library does not have yet are created. `developer_links` and `publisher_links` tie existing ones to the IGDB company each stands for. `new_platform` and `platform_link` do the same for the game's platform. All of it is written in the same transaction as the game. A write that fails, or a form that is abandoned, leaves nothing behind.

Developers and publishers are read back with the `igdb_company_ids` they are linked to. Platforms are read back with their `igdb_platform_ids`. Both also have `igdb_names`: the IGDB names of the linked records, from the server's own copy. The server keeps the names that a search or `GET /api/metadata/companies` (or `/platforms`) returns. The latter also brings them up to date. When IGDB is configured, the server looks up the remaining names at startup. A link with no copy yet is left out of `igdb_names`.

A company link, or a new developer or publisher, can carry the `country` IGDB gives the company (as `GET /api/metadata/games` returns it). The record takes it when it has no country yet. A country set by hand is never overwritten.

An IGDB company stands for one developer (or publisher) at most, so linking it again moves the link. An IGDB platform can stand for several platforms: a library's "PC" and "Steam Deck" are both IGDB's PC. So a new platform link is added to the existing ones. `DELETE /api/developers/{id}/igdb/{igdb_id}` removes one link. Publishers and platforms have the same route.

A game has the `igdb_id` of the IGDB game it was identified as. Like every other field of a write, leaving it out removes the link. The game is read back with `igdb_name`, the name IGDB gives that game, from the same copy. The name is kept from a search, and brought up to date by `GET /api/metadata/release-dates` (the name of an unreleased game may still change). Otherwise, it is looked up at startup. It is `null` while there is no copy yet. A request never writes it.

Deleting a game, genre, developer, publisher or platform keeps a copy of it in Deleted. The copy uses the export format (see [Import and export](import-export.md)), with relations named rather than numbered. Every delete answers with a `deleted_id`. `POST /api/deleted/{id}/restore` with that id brings the item back as it was. A game comes back with its cover and crop, platform, genres, developers and publishers. A related record deleted after the game comes back too. A related record that is in the library again is linked to.

A restore never writes over anything. While a game with the same title, or a record with the same name, is in the library, the restore answers `409` saying which one. The item then stays in Deleted. Each item is deleted for good after `GAMELOG_DELETED_DAYS` days (30 by default). `0` keeps items until they are deleted by hand. The list answers with `keep_days` and each item's `expires_at`.

Deleted is not part of an export or a backup. Restoring a backup leaves it alone. A library replaced by a restore or a `replace` import is not copied into it either. The cover of a deleted game counts as in use, so pruning stored images keeps it.

`GET /api/metadata/games` searches IGDB by title. It answers with the matching games and their release date, platforms, developers and publishers. Each platform, developer and publisher comes with the record of your library it most likely is. That is the record already linked to it, or a guess from the name. For an IGDB platform linked to several records, it is the one with the most games. The game form shows a guess as a suggestion to confirm. A platform is guessed from IGDB's abbreviation ("PS5") before its full name. The search needs IGDB credentials (see [Self-hosting](self-hosting.md#game-metadata-igdb)). Without them, it answers `501`, and `GET /api/metadata/capabilities` reports `identify: false`. When IGDB itself fails, the answer is `424`.

`GET /api/metadata/images` looks a game up on IGDB or SteamGridDB (`source`). It answers with the game's images, grouped by kind: heroes before grids on SteamGridDB, and the cover before the artworks on IGDB. It also lists the other games the title may refer to. `game_id` asks for one game's images by the source's own id, such as a game's `igdb_id`. Without it, the first match for the title is used. `GET /api/metadata/capabilities` lists the configured sources as `image_sources`. A source that is not configured answers `501`.

The images stay on the source. `POST /api/images/import` takes the `url` of one and downloads it, only from IGDB's and SteamGridDB's image hosts. It stores the image as an upload would, at most 3840 pixels on its longer side. The upload cap (8 MiB, or `GAMELOG_IMAGE_MAX_SIZE`) only applies after the image is reduced. The answer is the URL to use as a game's `cover_image_url`.

An uploaded image is stored in the format its bytes show, whatever the file was called. `POST /api/images` accepts PNG, JPEG, WebP, GIF and AVIF. It converts AVIF to JPEG (or to PNG, when the image has transparency). So the URL in the answer can end in a different extension from the file sent.

See [Import and export](import-export.md) for the export document and what the import accepts.

## Access

Everything except `/api/health`, `/api/setup`, the invite links, logging in and recovering an account needs a session. Everything except account management needs a regular account's session. The admin is refused from the games, the genres, developers, publishers and platforms, and the import and export. Every record belongs to one account. Another account's records behave as if they did not exist.

A script, a shortcut on a phone or another service uses a personal API token instead. Tokens are created on the Account page (or with `POST /api/tokens`), with the account's password. A token is sent as `Authorization: Bearer <token>`. It starts with `glt_`, is shown once and is stored hashed. It never expires, and works until it is revoked. Changing the password keeps the tokens. A reset by the admin revokes them. A token acts as its account, with two limits:

- A read-only token is refused anything but `GET` and `HEAD`.
- No token can change the password, restore a backup or manage tokens. Those need a signed-in browser.

The admin account has no tokens. A wrong or revoked token is answered like a missing session. The failed-login limits do not apply to tokens, since a token is far too random to guess.

A browser on another origin cannot write, even with a session: requests whose `Sec-Fetch-Site` or `Origin` header names another origin are refused with 403, another port of the same host included. Scripts send neither header and are not affected.

```sh
curl -H "Authorization: Bearer glt_..." https://gamelog.example/api/games?status=playing
```

Failures come back as [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details:

- `401`: no session.
- `403`: the account is the wrong kind, or a token cannot do what was asked.
- `404`: a missing record, including one that belongs to somebody else.
- `409`: a name already taken, deleting a record that a game still uses, restoring from Deleted over an item with the same name, setting up a server that is set up already, or an invite for an account that has a password.
- `410`: an invite link that has expired.
- `413`: an image or a file too large to take.
- `422`: a body or parameter the schema rejects, or ids of rows that do not exist.
- `424`: IGDB or SteamGridDB failed to answer.
- `429`: too many failed logins. `Retry-After` gives the seconds to wait.
- `501`: a lookup this server has no credentials for.

## MCP

`/api/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server. Through it, an AI assistant can answer questions about a library ("which platformers did I score highest?"). It only reads. It takes any of the account's API tokens, read-only or not. It does not take a session cookie. It uses MCP's Streamable HTTP transport, without state and in plain JSON. It has three tools:

- `library_overview`: how many games there are in each status, the average score, the first and last logged dates, and every platform, genre, developer and publisher with how many games it has.
- `list_games`: the games as a tab-separated table, filtered by status, platform, genre, developer, publisher or part of the title, and sorted. A whole library fits in the answer to one call.
- `get_game`: one game in full, notes included, by its slug or its title.

The Account page shows its address. Clients that connect to a remote server with their own header take the address and a token. The configuration usually looks like this:

```json
{
  "mcpServers": {
    "gamelog": {
      "type": "http",
      "url": "https://gamelog.example/api/mcp",
      "headers": { "Authorization": "Bearer glt_..." }
    }
  }
}
```

The connectors in assistants' own apps sign in with OAuth instead of a token. Gamelog does not offer OAuth.

The tools are in `backend/internal/mcpserver`, outside Huma. They are not part of the OpenAPI document.

## Adding an operation

Write the input and output types, then register the operation. The documentation follows from them, with nothing else to update:

```go
type listGamesInput struct {
	Status models.Status `query:"status" doc:"Keep only games in this status."`
}

huma.Register(api, huma.Operation{
	OperationID: "list-games",
	Method:      http.MethodGet,
	Path:        "/api/games",
	Summary:     "List games",
	Tags:        []string{"Games"},
}, func(ctx context.Context, input *listGamesInput) (*gameListOutput, error) {
	...
})
```

Validation tags (`minimum`, `maxLength`, `enum`, `format` and so on) are checked before the handler runs. The documentation shows them too. A rule that already exists in Go is reused, not repeated. For example, the `status` enum is built from `models.Statuses()`. A test checks that the `sort` values match `repository.SortFields()`.

An operation that says nothing about authentication needs a regular account's session. This default is on purpose: a route added without thinking about access ends up protected, not open. To change it, use `Metadata: auth.Require(auth.AccessPublic)`. `AccessAdmin` and `AccessAny` also exist (the latter for something about the session itself). Use `auth.RequireSession(...)` for what an API token must not do. `currentUser(ctx)` gives the account the request was authenticated as.
