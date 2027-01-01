# API

The frontend talks to the backend through a REST API under `/api`. Other programs can use it too, with a few limits (see [Access](#access)).

The backend uses [Huma](https://huma.rocks), a Go framework that generates an OpenAPI 3.1 document from the code of the API. That way, the document is always up to date.

| Path | What it is |
| --- | --- |
| `/api/docs` | Interactive documentation. It lists the operations, and you can send real requests to the API from it |
| `/api/openapi.json`, `/api/openapi.yaml` | The OpenAPI document, for client generators, linters and editors |
| `/api/schemas/{schema}.json` | One JSON Schema per type, for editors and validators |

The OpenAPI document has no `servers` list on purpose. Without one, a client uses the address it read the document from. The same document is then correct in development, on a test server and in production.

## The documentation page

`/api/docs` shows the OpenAPI document with [Stoplight Elements](https://stoplight.io/open-source/elements). It is Huma's default page, except that it hides the Stoplight branding in the footer.

The page is designed for a computer and is awkward on a phone. On a phone, read `/api/openapi.yaml` instead. The page has no dark theme.

The browser loads Stoplight Elements from unpkg, a public CDN, so the server needs no outbound access for it. If the browser cannot reach unpkg, the page stays blank, but `/api/openapi.yaml` still works.

The page can also send requests, which reach the real library. They use the session of your browser, so if you are signed in to the app, they are sent as you. To remove the page, set the environment variable `GAMELOG_DOCS=false` on the server. The OpenAPI document stays, since it describes the API without giving access to it.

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

GET    /api/export                          the library as one JSON file
POST   /api/import?mode=&dry_run=           imports a JSON file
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

A genre has an `icon`: an emoji, or one of the icons included in the app. The included icons come from [Tabler](https://tabler.io/icons), [Lucide](https://lucide.dev/icons) and [UIX](https://github.com/mdrakibshekh/uix-icons), and are written as `tabler:<name>`, `lucide:<name>` or `uix:<name>` (for example, `tabler:swords` or `lucide:anvil`). A genre also has a `color`, for its icon. A platform has a `color` and no icon. A developer or a publisher has a `country`, as an ISO 3166-1 two-letter code (`"JP"`), which the app shows as a flag.

When you read a game, the API answers with the complete genres, developers, publishers and platform, not only their ids. When you write a game, send only the ids (`genre_ids`, `developer_ids`, `publisher_ids`, `platform_id`). That way, saving a game never renames a genre by accident.

There are two ways to change a game:

- `PATCH` changes only the fields in the body. A field left out stays as it is, and `null` clears a field that can be empty. A list, such as `genre_ids`, replaces the one the game has. The app saves games this way.
- `PUT` replaces the whole game. A field left out is cleared.

Use `PATCH` unless you mean to replace everything. If a game changes after you read it, a `PUT` with the values you read undoes that change. A `PATCH` can only undo changes to the fields it contains: if two requests change the same field, the last one wins.

The genres, developers and publishers of a game have an order. The API answers with them in the order of `genre_ids`, `developer_ids` and `publisher_ids`. The first genre is the main genre of the game. The first developer and the first publisher have no special meaning.

The request that creates or changes a game can also create genres, developers, publishers and platforms. It can also link developers, publishers and platforms to [IGDB](https://www.igdb.com), an online database of video games. These are the fields:

- `new_genres`, `new_developers` and `new_publishers` are lists of genres, developers and publishers to add to the game by name. The ones the library does not have are created. Each entry goes after the ones given by id, or at its `position` among them. With the position `0`, it goes first, which makes a genre the main one.
- `developer_links` and `publisher_links` link existing developers and publishers to their IGDB company.
- `new_platform` and `platform_link` do the same for the platform.

All of this is written together with the game. If the request fails, nothing is created.

A developer or a publisher has `igdb_company_ids`, the ids of the IGDB companies it is linked to. A platform has `igdb_platform_ids`, the ids of the IGDB platforms it is linked to. Developers, publishers and platforms also have `igdb_names`, the names IGDB gives those companies or platforms. A name can be missing until Gamelog has read it from IGDB. `GET /api/metadata/companies` and `GET /api/metadata/platforms` read the names from IGDB again.

The entries of `new_developers`, `new_publishers`, `developer_links` and `publisher_links` can also have a `country`. Send the one that `GET /api/metadata/games` returns. It is only saved if the developer or the publisher has no country yet, so a country set by hand is never replaced.

An IGDB company is linked to one developer and one publisher at most. Linking the company to another developer moves the link. An IGDB platform can be linked to several of your platforms. For example, your "PC" and your "Steam Deck" can both be linked to PC on IGDB. Linking the IGDB platform to another of your platforms adds a link. `DELETE /api/developers/{id}/igdb/{igdb_id}` removes one link, and publishers and platforms have the same route.

A game has the `igdb_id` of the IGDB game it is linked to. To remove the link, send `null` in a `PATCH`. The API also answers with `igdb_name`, the title IGDB gives that game, which is read-only. `igdb_name` is `null` until Gamelog has read the title from IGDB. `GET /api/metadata/release-dates` reads the title again, since the title of an unreleased game may still change.

Deleting a game or an item (a genre, developer, publisher or platform) keeps a copy in **Deleted**, the list of deleted games and items in the app. The response to the `DELETE` request has a `deleted_id`. To restore the game or item, use `POST /api/deleted/{id}/restore` with that id. The copy uses the export format (see [Import and export](import-export.md)).

A restored game has its cover, the crop of the cover, and its platform, genres, developers and publishers again. If one of its genres was deleted too, that genre is restored with the game. If the library now has another genre with the same name, the game uses that one instead. The same goes for its platform, developers and publishers.

Restoring from Deleted never replaces anything. A game is not restored while the library has another game with its title. A genre, developer, publisher or platform is not restored while the library has another one with its name. In both cases the API answers `409` and says which one is in the way.

Deleted games and items are deleted for good after `GAMELOG_DELETED_DAYS` days (30 by default). With `0`, they stay until they are deleted by hand. `GET /api/deleted` answers with that number as `keep_days`, and with the `expires_at` of each item.

The **Deleted** list is not part of an export or a backup, and restoring a backup does not change it. Restoring a backup, or importing with `mode=replace`, does not put the old library in **Deleted**. The cover of a deleted game counts as in use, so [deleting the unused images](self-hosting.md#unused-images) keeps it.

`GET /api/metadata/games` searches IGDB by title. It answers with the games found, and their release date, platforms, developers and publishers.

Each platform, developer and publisher comes with the item of your library that matches it. If an item is already linked to it, that item is the match. If not, the match is a guess from the name, which the app shows as a suggestion to confirm. For a platform, the API tries IGDB's abbreviation ("PS5") before the full name. If several of your platforms are linked to the same IGDB platform, the match is the one with the most games.

The search needs IGDB credentials (see [Self-hosting](self-hosting.md#game-metadata-igdb)). Without them, the API answers `501`, and `GET /api/metadata/capabilities` has `identify: false`. If IGDB itself fails, the API answers `424`.

`GET /api/metadata/images` returns the images of a game, grouped by kind. They come from IGDB or from [SteamGridDB](https://www.steamgriddb.com), a site with artwork for games: choose one with `source`. SteamGridDB has heroes (wide banners) and grids (covers). IGDB has the cover and artworks. The search uses the best match for the `title`, and also lists the other matches. To get the images of a specific game, send its id on that source as `game_id`. For IGDB, this is the `igdb_id` of the game. In `GET /api/metadata/capabilities`, `image_sources` lists the sources that the server has credentials for. With any other source, the API answers `501`.

`POST /api/images/import` stores one of those images. Send its `url`, which has to be on IGDB's or SteamGridDB's image hosts. The response has the address to use as the `cover_image_url` of a game. The image that the server downloads can be up to 32 MiB. The server then scales it down, as it does with uploaded images, to 3840 pixels on its longer side by default. After that, the image has to be within the size limit for uploads (8 MiB, or `GAMELOG_IMAGE_MAX_SIZE`).

`POST /api/images` accepts PNG, JPEG, WebP, GIF and AVIF. It goes by the contents of the file, not by its name. An AVIF image is converted to PNG if it has transparency, and to JPEG if not. So the address in the response can have a different extension from the file you sent.

See [Import and export](import-export.md) for the export file and what the import accepts.

## Access

These requests need no session: `/api/health`, `/api/setup`, the invite links, signing in, signing out and using a recovery code. Every other request needs a session or an API token. The admin account has no library, so it can only manage the accounts, including its own. The other accounts can do everything except manage other accounts.

Every game, genre, developer, publisher and platform belongs to one account. For any other account, it is as if they did not exist.

A script, or any other program, uses a personal API token instead of a session. Create one in **Account → API tokens** (or with `POST /api/tokens`), which asks for the password. The token starts with `glt_` and is shown only once, since the server only stores its hash. Send it as `Authorization: Bearer <token>`:

```sh
curl -H "Authorization: Bearer glt_..." https://gamelog.example/api/games?status=playing
```

A token works until it is revoked. When you change your password, your tokens keep working. When the admin resets your password, all of them are revoked.

A token can always read. You choose what else it can do when you create it. You can change that later, but you need to enter your password. These are the permissions:

| Permission | What it allows |
| --- | --- |
| Add games | `POST /api/games`, and storing an image |
| Edit games | `PATCH` and `PUT /api/games/{id}`, and storing an image |
| Delete games | `DELETE /api/games/{id}`, and restoring a deleted game |
| Full access | Everything the account can do, except the actions that no token can do (see below) |

A request that adds or edits a game can also create its genres, developers, publishers and platform, and link its developers, publishers and platform to IGDB. Doing that in a separate request needs full access. So does any other change that is not in the table, such as an import.

No token can change the password, manage the recovery codes or the tokens, or restore a backup. Those need a signed-in browser.

In the API, a token without full access has `read_only` set to `true`, even if it can also add, edit or delete games. Those three permissions are `can_add`, `can_edit` and `can_delete`. When a token cannot do something, the API answers `403` and says which permission it needs.

A token for an AI assistant is different: it only works with the [MCP server](#mcp). The rest of the API answers `403`.

The admin account has no tokens. A request with a wrong or revoked token gets the same response as a request without a session. The limits on failed logins do not apply to tokens, since a token is too random to guess.

A page from another origin cannot write, even with a session. Gamelog reads the `Sec-Fetch-Site` and `Origin` headers, which every browser sends, and answers `403` when they name another origin. Another port of the same host is another origin too. Scripts send neither header, so this does not affect them.

Failures come back as [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details:

- `401`: no session.
- `403`: the operation is not for this kind of account (admin or regular), the token does not have the permission it needs, or the request comes from another origin.
- `404`: a missing game or item, including one that belongs to somebody else.
- `409`: a conflict. For example, a name that is already in use, an item that a game still uses, a server that is already set up, or an invite for an account that already has a password.
- `410`: an invite link that has expired.
- `413`: an image or a file that is too large.
- `422`: a body or parameter the schema rejects, or ids that do not exist.
- `424`: IGDB or SteamGridDB failed to answer.
- `429`: too many failed logins. `Retry-After` gives the seconds to wait.
- `500`: a server error. The response does not give the cause, but its `instance` field has a code. To find the cause, look for the line of the server's log with the same `code`.
- `501`: a search this server has no credentials for.

## MCP

`/api/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server. It lets an AI assistant answer questions about a library, such as "which platformers did I score highest?". It can also change the library, if its token allows it: "I finished Hades yesterday, give it a 9".

Create a token for each assistant in **Account → API tokens → AI assistants**. It can always read. Adding, editing and deleting games are three separate permissions, and all of them are off at first. Changing them later asks for the password, and applies from the next request of the assistant.

The server also accepts the other API tokens of the account, but they can only read here, whatever they can do in the rest of the API. It does not accept a session cookie. The transport is MCP's Streamable HTTP: it is stateless, and the responses are plain JSON.

Every token has these tools:

- `library_overview`: the number of games in each status, the average score, and the first and last logged dates. The logged date of a game is usually the day it was finished. It also lists every platform, genre, developer and publisher, with how many games each one has.
- `list_games`: a tab-separated table of games. It can filter them by status, platform, genre, developer, publisher or part of the title, and sort them. It can also list only the games without a cover, or the ones not linked to IGDB. It can search the notes of every game too: it then lists only the games that match, each with the matching part of its notes. There are no pages: one call can return the whole library.
- `get_game`: one game in full, notes included, by its title or by its slug (the last part of the address of its page).
- `average_scores`: the average score of each genre, platform, developer, publisher or year, with the number of scored games behind it. It can be limited to the games logged in one year. Like the Stats page, it only counts played games with a logged date.
- `view_covers`: the covers of up to 4 games, as small images, for an assistant that can see them. The app's lists show only a portrait crop of each cover, so each image comes with the coordinates of the centre of that crop, and with its zoom. The part outside the crop can also be darkened in the image.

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

- Only the empty fields are filled in. Values that the game already has, or that the assistant sends, are kept.
- For each company of the IGDB game, Gamelog uses the developer or publisher of the library that is linked to that company, or that has its name ("Capcom" and "Capcom Co., Ltd." count as the same). If there is none, Gamelog creates one, and the answer names it.
- If a game is not released yet and IGDB does not have an exact release date for it, its release date is set to **TBD**.
- If IGDB does not answer, nothing changes, and the assistant is told so.

`add_game` and `edit_game` also accept a `cover_url`: the address of an image returned by `search_covers`. The assistant has to be able to see images, to choose one that looks like the covers of the library:

- `search_covers` answers with up to 6 covers of the library as examples, taken at even intervals from the first game added to the last. It also answers with up to 16 images of the game. The images are small copies, and those closest in shape to the examples come first.
- The images of the game are all landscape, all portrait or all square. To choose the shape, Gamelog sorts the examples of the library from the narrowest to the widest, and uses the shape of the one in the middle. If the library has no covers, the images can have any shape.
- `cover_crop` says which part of the image the lists show. That part is a portrait crop: `x` and `y` are the coordinates of its centre, from 0 to 1, and `zoom` goes from 1 to 3. A new cover without `x` and `y` is refused.
- An assistant that cannot see images, or finds none that fits, is told to leave the game without a cover and say so. The server cannot check whether it does.

`edit_game` also accepts `cover_crop` without `cover_url`, to correct the crop of the cover that a game has. The answer gives the `x`, `y` and `zoom` of the crop before and after, so the change can be undone.

An assistant asked to fill in the missing data of many games, for example with "give a cover to the games without one", is told to do 10 at most and then ask whether to go on. Looking for covers takes time and uses many of the AI model's tokens. The server does not enforce this limit.

Some rules keep a misunderstanding from doing harm:

- Each call changes one game.
- The game has to be named by its exact title or its slug. Otherwise nothing changes. If several games have that title, nothing changes either, and the answer gives the slug of each one.
- A platform, genre, developer or publisher that the library does not have is refused, and the answer names the closest one there is. To create a new one, the assistant has to say so with `create_missing`.
- The assistant cannot change the manual order of the games. It also cannot replace the cover image or the link to IGDB that a game already has.
- Two games cannot be linked to the same IGDB game.

An edit cannot be undone. The old values are only in the answer to the assistant.

**Account → API tokens** shows the address of the MCP server. An MCP client that can send a custom header needs that address and a token. Its configuration usually looks like this:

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

Huma enforces the validation tags (`minimum`, `maxLength`, `enum`, `format` and so on) before the handler runs, and the documentation shows them. When the Go code already defines a rule, use it instead of writing it again. For example, the `status` enum comes from `models.Statuses()`. If the values have to be repeated in a tag, add a test that checks that they match the code, like the one that compares the `sort` values with `repository.SortFields()`.

By default, an operation needs a session or an API token of a regular account (any account except the admin). That way, an operation added without thinking about access is protected. To change this:

- With `Metadata: auth.Require(auth.AccessPublic)`, the operation needs no session.
- `auth.AccessAdmin` is for the admin, and `auth.AccessAny` is for any account.
- `auth.RequireSession(...)` refuses API tokens.

If an operation writes, it accepts an API token only when the token has full access. With `auth.AllowTokens(auth.EditGames)`, it also accepts a token with the **Edit games** permission.

`currentUser(ctx)` gives the account that sent the request.
