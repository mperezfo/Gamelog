# Import and export

`GET /api/export` hands back every game, genre, developer, publisher and platform of your library as a single JSON document, and `POST /api/import` reads one back. The data is yours, and this is what makes that true rather than a slogan.

```json
{
  "version": 1,
  "exported_at": "2026-09-13T08:00:00Z",
  "platforms": [
    {
      "name": "Nintendo Switch",
      "icon": null,
      "color": "#e60012",
      "igdb_platform_ids": [130]
    }
  ],
  "genres": [
    { "name": "Metroidvania", "icon": "tabler:map", "color": "#4dab9a" },
    { "name": "Roguelike", "icon": "🎲" }
  ],
  "developers": [
    {
      "name": "Team Cherry",
      "icon": null,
      "country": "AU",
      "igdb_company_ids": [9346]
    }
  ],
  "publishers": [
    {
      "name": "Team Cherry",
      "icon": null,
      "country": "AU",
      "igdb_company_ids": [9346]
    }
  ],
  "games": [
    {
      "title": "Hollow Knight",
      "status": "played",
      "position": 3,
      "score": 9.2,
      "notes": "Lonely bug, big map",
      "cover_image_url": null,
      "release_date": "2017-02-24",
      "logged_date": "2026-01-15",
      "igdb_id": 14593,
      "platform": "Nintendo Switch",
      "genres": ["Metroidvania"],
      "developers": ["Team Cherry"],
      "publishers": ["Team Cherry"]
    }
  ]
}
```

Relations are written **by name, never by id**. An id belongs to one database, while a name is what you typed, so the file survives being imported into another copy of Gamelog, edited in a text editor, or kept as the backup of a database that no longer exists.

`igdb_company_ids` are the IGDB companies a developer or publisher has been linked to through the game form's Identify button, and `igdb_platform_ids` the IGDB platforms a platform has. They are left out of a record with none, and an import links them again on top of any the record already has; an older file without them imports as before. On an import they can also be a single number or a string (`"37, 1234"`), and anything that is not an id is left out with a warning rather than failing the import.

Only a genre has an `icon`: an emoji, or `tabler:<name>`, `lucide:<name>` or `uix:<name>` for one of the [Tabler](https://tabler.io/icons), [Lucide](https://lucide.dev/icons) or [UIX](https://github.com/mdrakibshekh/uix-icons) icons the app draws (`tabler:map`, `lucide:anvil`). A name the app does not know shows no icon. A genre's `color` (`#rrggbb`) is that of one of those icons, left out when it has none, and does nothing for an emoji. A platform has a `color` and no icon, and a developer or publisher a `country` and neither, so their `icon` is always `null`, and an icon on one in a file is ignored (older exports carry one on platforms, and still import).

A developer's or publisher's `country` is where it is from, as an ISO 3166-1 two-letter code (`"AU"`), left out when it has none; genres and platforms have no country. An import reads the code in either case, and anything that is not a country is left out with a warning.

A game's `position` is its manual order on the dashboard board, among the games of its column logged on the same date (or with none), lower first. A file without it imports as before: a game already in the library keeps its own, and a new one gets 0.

A game's `igdb_id` is the IGDB game it was identified as, and `null` when it was not. An import reads it as a number or a string; an empty value unlinks the game, and anything that is not a single id is left out with a warning.

The export is served with a `Content-Disposition` header, so opening `/api/export` in a browser saves a `gamelog-YYYY-MM-DD.json` file instead of painting JSON on the screen.

## What the import accepts

The reader is deliberately forgiving, because the files worth importing were written by something else: a Notion export, a spreadsheet, another tracker.

- **Any subset of the sections.** A file holding only genres imports only genres. The `games` section on its own is a complete import: the platforms, genres, developers and publishers a game names are created as they come up.
- **A bare array of games** as the whole body, which is what a single database exported on its own looks like.
- **Field names matched loosely**, ignoring case, spaces and punctuation, with the common alternatives understood: `name` for `title`, `rating` for `score`, `cover` or `image` for `cover_image_url`, `tags` for `genres`, and the Spanish equivalents (`nombre`, `nota`, `portada`, `plataforma`, `fecha`...). Fields the format knows nothing about are ignored rather than rejected.
- **A tagline** (`tagline`, `four words`, `short description`, `cuatro palabras`), from files written before games lost that field, becomes the first line of the notes, unless the notes start with it already.
- **Statuses read the same way**: `backlog`, `to play`, `in progress`, `finished`, `completed`, `pendiente`, `jugando`, `terminado` and the like all land on one of `wishlist`, `pending`, `playing`, `played`.
- **Dates in several spellings**: `2017-02-24`, `24/02/2017` (day first), `24-02-2017`, `24 February 2017`, `February 24, 2017` or a full RFC 3339 instant.
- **Numbers as numbers or as strings**, where a comma is the decimal separator, so `"9,2"` is 9.2.
- **Lists in any shape**: `["Action", "RPG"]`, `"Action, RPG"` or `[{"name": "Action"}]`.

## What it does with them

Records are matched by name (by title, for a game), ignoring case and accents, which is how the database compares them. Importing the same file twice updates the same records instead of duplicating them.

| Query | Default | What it does |
| --- | --- | --- |
| `mode=merge` | yes | Writes the document over the library and leaves the rest alone |
| `mode=replace` |  | Deletes every game first, which is how a backup is restored. Platforms, genres, developers and publishers stay, at worst unused |
| `dry_run=true` |  | Runs the import, rolls it back and answers with the report it would have produced |

Within a game, a field the document leaves out keeps whatever the library holds, and a field sent empty (`""`, or `[]` for a relation) clears it. So a spreadsheet of nothing but titles and new scores is an update of two columns, not a wipe of everything else.

The whole import is one transaction: a document either lands completely or not at all. Entries it cannot read do not fail it, though: they are skipped, and the answer says exactly which and why, along with everything the importer had to interpret:

```json
{
  "mode": "merge",
  "dry_run": false,
  "created": {
    "platforms": 1,
    "genres": 3,
    "developers": 1,
    "publishers": 0,
    "games": 2
  },
  "updated": {
    "platforms": 0,
    "genres": 0,
    "developers": 0,
    "publishers": 0,
    "games": 0
  },
  "deleted": {
    "platforms": 0,
    "genres": 0,
    "developers": 0,
    "publishers": 0,
    "games": 0
  },
  "skipped": [
    {
      "section": "games",
      "index": 4,
      "entry": "",
      "message": "an entry with no title cannot be imported"
    }
  ],
  "warnings": [
    {
      "section": "games",
      "index": 1,
      "entry": "Celeste",
      "message": "\"no idea\" is not a status this import knows, so the game was filed as \"pending\" instead"
    }
  ]
}
```

A value longer than Gamelog takes is left out the same way, with a note: a title over 255 characters skips its game, and so is a name over 100 characters or a platform's or a genre's colour not written as `#rrggbb`. The document can be up to 64 MiB.

A round trip from the command line, logging in first for a session cookie:

```sh
curl -s -c cookies.txt https://gamelog.example.com/api/auth/login \
     -H 'Content-Type: application/json' -d '{"username": "me", "password": "..."}'
curl -s -b cookies.txt https://gamelog.example.com/api/export > gamelog.json
curl -s -b cookies.txt -X POST "https://gamelog.example.com/api/import?mode=replace&dry_run=true" \
     -H 'Content-Type: application/json' --data-binary @gamelog.json
```

## Full backups

The JSON document is the library alone. `GET /api/backup` (the download on the **Account** page) wraps that same document, your profile and every cover and avatar image it names into a `.zip`, and `POST /api/backup` restores one, replacing your library the way `mode=replace` does. It is meant for moving to a new deployment or recovering from a lost one, not for combining two libraries.
