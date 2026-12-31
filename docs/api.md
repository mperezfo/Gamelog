# API

The frontend talks to the backend through a REST API under `/api`. Other programs can use it too, with a few limits (see [Access](#access)).

[Huma](https://huma.rocks) writes an OpenAPI 3.1 document of the API while the server runs. The document comes from the code itself, so it is always up to date.

| Path | What it is |
| --- | --- |
| `/api/docs` | Interactive documentation. It lists the operations and sends real requests to the API |
| `/api/openapi.json`, `/api/openapi.yaml` | The OpenAPI document, for client generators, linters and editors |
| `/api/schemas/{schema}.json` | One JSON Schema per type, for editors and validators |

The document has no `servers` list on purpose. Without one, a client uses the address it read the document from. The same document is then correct in development, in a test server and in production.

## The documentation page

`/api/docs` shows the OpenAPI document with [Stoplight Elements](https://stoplight.io/open-source/elements). The page is the one Huma has by default, except that it hides the Stoplight mark in the footer.

The page is made for a computer: it is awkward on a phone, and has no dark theme. On a phone, read `/api/openapi.yaml` instead.

The browser loads the component from unpkg, so the server needs no outbound access for it. If the browser cannot reach unpkg, the page stays blank. `/api/openapi.yaml` still works then.

The page can also send requests, which reach the real library. They use the session of your browser, so after signing in to the app they are sent as you. Set `GAMELOG_DOCS=false` to remove the page. The OpenAPI document stays, since it describes the API without giving access to it.

## Endpoints

```
GET    /api/health

POST   /api/auth/login                      opens a session and sets the cookie
POST   /api/auth/logout
GET    /api/auth/me                         the current account, or 401
PUT    /api/auth/password                   change your own
GET    /api/auth/recovery-codes             how many recovery codes are left
POST   /api/auth/recovery-codes             new codes in place of the old ones, shown only once
DELETE /api/auth/recovery-codes             deletes every recovery code
POST   /api/auth/recover                    a recovery code and a new password, opens a session
PUT    /api/auth/profile                    display name and profile picture
PUT    /api/auth/preferences                theme and view settings
GET    /api/tokens                          your API tokens, never the tokens themselves
POST   /api/tokens                          creates one, shown only once
PUT    /api/tokens/{id}                     changes what one can do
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
PATCH  /api/games/{id}               changes only the fields in the body
PUT    /api/games/{id}               replaces the whole game
DELETE /api/games/{id}               answers with deleted_id, its copy in Deleted

GET/POST            /api/genres        (same for developers, publishers, platforms)
GET/PUT/DELETE      /api/genres/{id}   (DELETE answers with deleted_id, like a game's)
DELETE              /api/developers/{id}/igdb/{igdb_id}   (same for publishers, platforms)

GET    /api/deleted                         deleted games and items, newest first
POST   /api/deleted/{id}/restore            puts one back in the library
DELETE /api/deleted/{id}                    deletes one for good
DELETE /api/deleted                         deletes them all for good

POST   /api/images                          uploads a cover or a profile picture
POST   /api/images/import                   copies an image from the image search
GET    /api/images/{name}?size=             sm, md or lg for a smaller copy

GET    /api/export                          the library as one JSON document
POST   /api/import?mode=&dry_run=           imports a JSON document
GET    /api/backup                          the whole account as a .zip
POST   /api/backup                          restores one
GET    /api/backup/scheduled                whether scheduled backups are on, and the list of yours
GET    /api/backup/scheduled/{date}         downloads one of them
GET    /api/backup/by-admin/{id}            downloads one the admin made of your account
GET    /api/backup/before-restore           the account as it was before its last restore

GET    /api/metadata/capabilities           which searches this server has credentials for
GET    /api/metadata/games?title=           looks a game up on IGDB
GET    /api/metadata/companies?ids=         names IGDB companies by id
GET    /api/metadata/companies/{id}/page    redirects to a company's page on IGDB
GET    /api/metadata/platforms?ids=         names IGDB platforms by id
GET    /api/metadata/platforms/{id}/page    redirects to a platform's page on IGDB
GET    /api/metadata/release-dates?ids=     reads the release dates IGDB has now for games
GET    /api/metadata/games/{id}/page        redirects to a game's page on IGDB
GET    /api/metadata/images?source=&title=&game_id=   a game's images on IGDB or SteamGridDB
```

`/api/docs` always has the full list, with every parameter and schema.

To list the games of a genre, developer, publisher or platform, filter `GET /api/games`.

A genre has an `icon`: an emoji, or one of the icons of the app. Those are written as `tabler:<name>`, `lucide:<name>` or `uix:<name>` (`tabler:swords`, `lucide:anvil`), from [Tabler](https://tabler.io/icons), [Lucide](https://lucide.dev/icons) and [UIX](https://github.com/mdrakibshekh/uix-icons). A genre also has a `color`, for its icon. A platform has a `color` and no icon. A developer or a publisher has a `country`, as an ISO 3166-1 two-letter code (`"JP"`), which the app shows as a flag.

When you read a game, the API answers with its full genres, developers, publishers and platform. When you write a game, send only their ids (`genre_ids`, `developer_ids`, `publisher_ids`, `platform_id`). That way, saving a game never renames a genre by accident.

There are two ways to change a game:

- `PATCH` changes only the fields in the body. A field left out stays as it is, and `null` clears a field that can be empty. A list, such as `genre_ids`, replaces the one the game has. The app saves games this way.
- `PUT` replaces the whole game. A field left out is cleared.

Use `PATCH` unless you mean to replace everything. If a game changes after you read it, a `PUT` with the values you read undoes that change. A `PATCH` can only undo changes to the fields it contains: if two requests change the same field, the last one wins.

The genres, developers and publishers of a game are in order. The API answers with them in the order of `genre_ids`, `developer_ids` and `publisher_ids`. The first genre is the main genre of the game. The first developer and the first publisher have no special meaning.

The same request can also create genres, developers, publishers and platforms, or link them to IGDB, with these fields:

- `new_genres`, `new_developers` and `new_publishers` name items to add to the game. The ones the library does not have are created. A new item goes after the ones given by id, or at its `position` among them. With the position `0` it goes first, which makes a genre the main one.
- `developer_links` and `publisher_links` link existing developers and publishers to their IGDB company.
- `new_platform` and `platform_link` do the same for the platform.

All of this is written together with the game. If the request fails, nothing is created.

The API answers with the `igdb_company_ids` of a developer or a publisher, and with the `igdb_platform_ids` of a platform. Developers, publishers and platforms also have `igdb_names`, the names IGDB gives those companies or platforms. A name can be missing until Gamelog has read it from IGDB. `GET /api/metadata/companies` and `GET /api/metadata/platforms` read the names from IGDB again.

The entries of `new_developers`, `new_publishers`, `developer_links` and `publisher_links` can also have a `country`. Send the one that `GET /api/metadata/games` returns. It is only saved if the developer or the publisher has no country yet, so a country set by hand is never replaced.

An IGDB company is linked to one developer and one publisher at most. Linking the company to another developer moves the link. An IGDB platform can be linked to several platforms, since a "PC" and a "Steam Deck" are both IGDB's PC. Linking the IGDB platform to another of your platforms adds a link. `DELETE /api/developers/{id}/igdb/{igdb_id}` removes one link, and publishers and platforms have the same route.

A game has the `igdb_id` of the IGDB game it is linked to. To remove the link, send `null` in a `PATCH`. The API also answers with `igdb_name`, the title IGDB gives that game, which is read-only. `igdb_name` is `null` until Gamelog has read the title from IGDB. `GET /api/metadata/release-dates` reads the title again, since the title of an unreleased game may still change.

Deleting a game, genre, developer, publisher or platform keeps a copy of it in Deleted. The answer to the delete has a `deleted_id`. To bring it back, use `POST /api/deleted/{id}/restore` with that id. The copy uses the export format (see [Import and export](import-export.md)).

A restored game has its cover, crop, platform, genres, developers and publishers again. If its genre was deleted too, the genre is restored with the game. If the library now has another genre with the same name, the game uses that genre. The same goes for its platform, developers and publishers.

Restoring from Deleted never replaces anything. A game is not restored while the library has another game with its title. A genre, developer, publisher or platform is not restored while the library has another one with its name. In both cases the API answers `409` and says which one is in the way.

Deleted games and items are deleted for good after `GAMELOG_DELETED_DAYS` days (30 by default). With `0`, they stay until they are deleted by hand. `GET /api/deleted` answers with that number as `keep_days`, and with the `expires_at` of each item.

Deleted is not part of an export or a backup, and restoring a backup does not change it. Restoring a backup, or importing with `mode=replace`, does not put the old library in Deleted. The cover of a deleted game counts as in use, so it is not removed with the unused images.

`GET /api/metadata/games` searches IGDB by title. It answers with the games found, and their release date, platforms, developers and publishers.

Each platform, developer and publisher comes with the item of your library that matches it. An item already linked to it comes first. If there is none, the match is a guess from the name, which the app shows as a suggestion to confirm. The guess for a platform tries IGDB's abbreviation ("PS5") before the full name. If several platforms are linked, the match is the one with the most games.

The search needs IGDB credentials (see [Self-hosting](self-hosting.md#game-metadata-igdb)). Without them, it answers `501`, and `GET /api/metadata/capabilities` has `identify: false`. If IGDB itself fails, the answer is `424`.

`GET /api/metadata/images` returns the images of a game on IGDB or SteamGridDB (`source`), grouped by kind. SteamGridDB has heroes (wide banners) and grids (covers). IGDB has the cover and artworks. The search uses the best match for the `title`, and also lists the other matches. To get the images of one game, use its id on that source as `game_id`, for example a game's `igdb_id`. `GET /api/metadata/capabilities` lists the sources with credentials as `image_sources`. The others answer `501`.

`POST /api/images/import` stores one of those images. Send its `url`, which has to be on IGDB's or SteamGridDB's image hosts. The answer has the address to use as the `cover_image_url` of a game. The image is reduced like an upload, to 3840 pixels on its longer side by default. The image can be up to 32 MiB when the server downloads it. Once reduced, it has to fit the limit for uploads (8 MiB, or `GAMELOG_IMAGE_MAX_SIZE`).

`POST /api/images` accepts PNG, JPEG, WebP, GIF and AVIF. It goes by the contents of the file, not by its name. An AVIF image is converted to PNG if it has transparency, and to JPEG if not. So the address in the answer can have a different extension from the file you sent.

See [Import and export](import-export.md) for the export document and what the import accepts.

## Access

These requests need no session: `/api/health`, `/api/setup`, the invite links, signing in, signing out and using a recovery code. Every other request needs a session or an API token. The admin account can only manage accounts and itself, since it has no library. The other accounts can do everything else.

Every game and every item belongs to one account. For any other account, it is as if they did not exist.

A script, or any other program, uses a personal API token instead of a session. Create one in **Account → API tokens** (or with `POST /api/tokens`), which asks for the password. The token starts with `glt_` and is shown only once, since the server only stores its hash. Send it as `Authorization: Bearer <token>`:

```sh
curl -H "Authorization: Bearer glt_..." https://gamelog.example/api/games?status=playing
```

A token works until it is revoked. Changing the password keeps the tokens, and a reset by the admin revokes them.

A token can always read. What else it can do is chosen when it is created, and can be changed later with the password:

| Permission   | What it allows                                          |
| ------------ | ------------------------------------------------------- |
| Add games    | `POST /api/games`, and storing an image                 |
| Edit games   | `PATCH` and `PUT /api/games/{id}`, and storing an image |
| Delete games | `DELETE /api/games/{id}`, and restoring a deleted game  |
| Full access  | Everything the account can do, except what is below     |

Adding or editing a game can also create its genres, developers, publishers and platform, or link them to IGDB, in the same request. Doing that on its own needs full access, and so does everything else that writes, such as an import.

No token can change the password, manage the recovery codes or the tokens, or restore a backup. Those need a signed-in browser.

In the API, a token without full access is `read_only`, and its permissions are `can_add`, `can_edit` and `can_delete`. When a token cannot do something, the API answers `403` and says which permission it needs.

A token for an AI assistant is different: it only works with the [MCP server](#mcp). The rest of the API answers `403`.

The admin account has no tokens. A wrong or revoked token gets the same answer as no session. The limits on failed logins do not apply to tokens, since a token is too random to guess.

A page from another origin cannot write, even with a session. Gamelog reads the `Sec-Fetch-Site` and `Origin` headers, which every browser sends, and answers `403` when they name another origin. Another port of the same host is another origin too. Scripts send neither header, so this does not affect them.

Failures come back as [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details:

- `401`: no session.
- `403`: the account is the wrong kind, or a token cannot do what was asked.
- `404`: a missing game or item, including one that belongs to somebody else.
- `409`: something in the way. For example, a name that is already in use, an item that a game still uses, a server that is already set up, or an invite for an account that already has a password.
- `410`: an invite link that has expired.
- `413`: an image or a file too large to take.
- `422`: a body or parameter the schema rejects, or ids that do not exist.
- `424`: IGDB or SteamGridDB failed to answer.
- `429`: too many failed logins. `Retry-After` gives the seconds to wait.
- `500`: the server failed. The answer does not say why: `instance` is a code, and the line of the server's log with that `code` has the cause.
- `501`: a search this server has no credentials for.

## MCP

`/api/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server. It lets an AI assistant answer questions about a library, such as "which platformers did I score highest?". It can also change the library, if its token allows it: "I finished Hades yesterday, give it a 9".

Create a token for each assistant in **Account → API tokens → AI assistants**. It can always read. Adding, editing and deleting games are three separate permissions, and all of them are off at first. Changing them later asks for the password, and applies from the next request of the assistant.

The server also accepts the other API tokens of the account, but they can only read here, whatever they can do in the rest of the API. It does not accept a session cookie. The transport is MCP's Streamable HTTP, without state and in plain JSON.

Every token has these tools:

- `library_overview`: the number of games in each status, the average score, and the first and last logged dates. It also lists every platform, genre, developer and publisher, with how many games each one has.
- `list_games`: a tab-separated table of games. It can filter them by status, platform, genre, developer, publisher or part of the title, and sort them. It can also list only the games without a cover, or the ones not linked to IGDB. One answer is enough for a whole library.
- `get_game`: one game in full, notes included, by its title or by its slug (the last part of the address of its page).
- `average_scores`: the average score of each genre, platform, developer, publisher or year, with the number of scored games behind it. It can be limited to the games logged in one year. Like the Stats page, it only counts played games with a logged date.

The others need a permission. An assistant without it does not see the tool:

| Tool | Permission | What it does |
| --- | --- | --- |
| `search_igdb` | Add games or Edit games | Looks a title up on IGDB, and changes nothing. It needs [IGDB credentials](self-hosting.md#game-metadata-igdb) on the server |
| `search_covers` | Add games or Edit games | Shows images that could be the cover of a game, and changes nothing. It needs [credentials](self-hosting.md#cover-image-search) for IGDB, SteamGridDB or both |
| `add_game` | Add games | Adds a game. A title that is already in the library is refused |
| `edit_game` | Edit games | Changes only the fields it is given, and answers with the values before and after |
| `delete_game` | Delete games | Moves a game to Deleted, and answers with the date until which it can be restored |
| `restore_game` | Delete games | Puts a deleted game back, as long as no other game has its title |

`add_game` and `edit_game` accept the `igdb_id` of a result of `search_igdb`. The game is then linked to that IGDB game, and gets its release date, developers and publishers:

- Only the empty fields are filled in. What the game has, or what the assistant sends, stays.
- A developer or publisher is the one of the library that is linked to that IGDB company, or that has its name ("Capcom" and "Capcom Co., Ltd." are the same). Any other is created, and the answer names it.
- A game still to come that IGDB cannot date to the day gets **TBD**.
- If IGDB does not answer, nothing changes, and the assistant is told so.

They also accept the address of an image of `search_covers` as `cover_url`. The assistant has to be able to see images, to choose one that looks like the covers of the library:

- `search_covers` answers with 6 covers from all over the library, from the first games added to the last, and up to 16 images of the game. The images are small copies, with the ones closest in shape to those covers first.
- If those covers are landscape, portrait or square, so are the images. A library without covers gets every shape.
- `cover_focus` says where the main subject of the image is, for the portrait crop of the lists. A cover without it is refused.
- An assistant that cannot see images, or finds none that fits, is told to leave the game without a cover and say so. The server cannot check whether it does.

An assistant asked to complete many games, such as "give a cover to the games without one", is told to do 10 at most and then ask whether to go on. Looking for covers takes time and many tokens. The server does not enforce this limit.

Some rules keep a misunderstanding from doing harm:

- Each call changes one game.
- The game has to be named by its exact title or its slug. Otherwise nothing changes.
- A platform, genre, developer or publisher that the library does not have is refused, and the answer names the closest one there is. To create a new one, the assistant has to say so with `create_missing`.
- The manual order cannot be changed. Neither can the cover or the link to IGDB of a game that has one.
- Two games cannot be linked to the same IGDB game.

An edit cannot be undone. The old values are only in the answer to the assistant.

**Account → API tokens** shows the address of the MCP server. A client that can send its own header needs that address and a token. Its configuration usually looks like this:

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

Some assistants connect to MCP servers through connectors, which are set up in the assistant's own app. The connection comes from the Internet, so the server has to be reachable from there. Gamelog has no OAuth, so the connector has to be able to send a fixed token in a header. Claude's connectors can do this, and they work with Gamelog.

The tools are in `backend/internal/mcpserver`. They do not use Huma, so they are not in the OpenAPI document.

## Adding an operation

Write the input and output types, then register the operation. The documentation comes from them, so there is nothing else to update:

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

Huma checks the validation tags (`minimum`, `maxLength`, `enum`, `format` and so on) before the handler runs, and the documentation shows them. When Go already has a rule, use it instead of writing it again. For example, the `status` enum comes from `models.Statuses()`, and a test checks that the `sort` values match `repository.SortFields()`.

By default, an operation needs the session of a regular account. That way, a route added without thinking about access is protected. To change this:

- `Metadata: auth.Require(auth.AccessPublic)` needs no session.
- `auth.AccessAdmin` is for the admin, and `auth.AccessAny` is for any account.
- `auth.RequireSession(...)` refuses API tokens.

An operation that writes only accepts an API token with full access. `auth.AllowTokens(auth.EditGames)` also accepts one with that permission.

`currentUser(ctx)` gives the account that sent the request.
