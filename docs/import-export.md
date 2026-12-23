# Import and export

`GET /api/export` returns every game, genre, developer, publisher and platform of your library as a single JSON document. `POST /api/import` reads such a document back in. This is what makes the data truly yours.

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
      "cover_focal_x": null,
      "cover_focal_y": null,
      "cover_zoom": null,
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

Relations are written **by name, never by id**. An id only means something in one database, while a name is what you typed. So the file still works when imported into another copy of Gamelog, edited in a text editor, or kept after its database is gone.

`igdb_company_ids` are the IGDB companies a developer or publisher is linked to, through the game form's Identify button. `igdb_platform_ids` are the IGDB platforms a platform is linked to. A developer, publisher or platform with no links leaves them out. An import adds them to the links it already has. An older file without them imports as before. On import, they can also be a single number or a string (`"37, 1234"`). Anything that is not an id is left out with a warning, and the import goes on.

Only a genre has an `icon`. It is an emoji, or one of the [Tabler](https://tabler.io/icons), [Lucide](https://lucide.dev/icons) or [UIX](https://github.com/mdrakibshekh/uix-icons) icons the app draws, written as `tabler:<name>`, `lucide:<name>` or `uix:<name>` (`tabler:map`, `lucide:anvil`). A name the app does not know shows no icon. A genre's `color` (`#rrggbb`) is the colour of its icon. It is left out when there is none, and does nothing for an emoji. A platform has a `color` and no icon. A developer or publisher has a `country`, with no icon and no colour. Their `icon` is always `null`, and an icon on one of them in a file is ignored. Older exports have an icon on platforms, and they still import.

A developer's or publisher's `country` is where it is from, as an ISO 3166-1 two-letter code (`"AU"`). It is left out when there is none. Genres and platforms have no country. An import reads the code in upper or lower case. Anything that is not a country is left out with a warning.

A game's `position` is its manual order on the dashboard board, lowest first. It orders the games of a column that have the same logged date (or none). A file without it imports as before. A game already in the library keeps its position, and a new one gets 0.

`cover_focal_x` and `cover_focal_y` go from 0 to 1. They mark the point of the cover that stays in view when it is cropped to a portrait. `cover_zoom` goes from 1 to 3. `null` centres the cover with no zoom.

`release_date_tbd` is `true` for a game announced without a date. It is left out when false.

A game's `igdb_id` is the IGDB game it was identified as, or `null`. An import reads it as a number or a string. An empty value removes the game's link. Anything that is not a single id is left out with a warning.

The export is sent with a `Content-Disposition` header. Opening `/api/export` in a browser saves a `gamelog-YYYY-MM-DD.json` file instead of showing the JSON.

## What the import accepts

The import is forgiving on purpose. The files worth importing were written by something else: a Notion export, a spreadsheet, another tracker.

- **Any subset of the sections.** A file with only genres imports only genres. The `games` section on its own is a complete import. The platforms, genres, developers and publishers a game names are created as they come up.
- **A bare array of games** as the whole body. This is what a single exported database looks like.
- **Loosely matched field names.** Case, spaces and punctuation are ignored. Common alternatives are understood: `name` for `title`, `rating` for `score`, `cover` or `image` for `cover_image_url`, `tags` for `genres`, and the Spanish words (`nombre`, `nota`, `portada`, `plataforma`, `fecha` and so on). Unknown fields are ignored, not rejected.
- **A tagline** (`tagline`, `four words`, `short description`, `cuatro palabras`) from files written before games lost that field. It becomes the first line of the notes, unless the notes already start with it.
- **Statuses read the same way.** `backlog`, `to play`, `in progress`, `finished`, `completed`, `pendiente`, `jugando`, `terminado` and similar words all become one of `wishlist`, `pending`, `playing` or `played`.
- **Dates in several spellings**: `2017-02-24`, `24/02/2017` (day first), `24-02-2017`, `24 February 2017`, `February 24, 2017` or a full RFC 3339 instant.
- **Numbers as numbers or as strings.** In a string, a comma can be the decimal separator: `"9,2"` is 9.2.
- **Lists in any shape**: `["Action", "RPG"]`, `"Action, RPG"` or `[{"name": "Action"}]`.

## What it does with them

Genres, developers, publishers and platforms are matched by name, and games by title, ignoring case and accents, as the database compares them. Importing the same file twice updates them instead of making copies.

| Query | Default | What it does |
| --- | --- | --- |
| `mode=merge` | yes | Writes the document over the library. Everything else stays as it is |
| `mode=replace` |  | Deletes every game first. Platforms, genres, developers and publishers stay, even if unused, since a document may carry only games |
| `dry_run=true` |  | Runs the import, then rolls it back. The answer is the report the import would have produced |

Within a game, a field the document leaves out keeps its current value. A field sent empty (`""`, or `[]` for a relation) is cleared. So a spreadsheet with only titles and new scores updates those two columns, and nothing else.

The whole import is one transaction: a document is imported completely or not at all. Entries that cannot be read do not make it fail, though. They are skipped, and the answer says which and why. It also lists everything the import had to interpret:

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

A value Gamelog cannot take is handled the same way, with a note. A title over 255 characters skips its game. A name over 100 characters is left out. So is a platform's or genre's colour not written as `#rrggbb`. The document can be up to 64 MiB.

A round trip from the command line, after logging in for a session cookie:

```sh
curl -s -c cookies.txt https://gamelog.example.com/api/auth/login \
     -H 'Content-Type: application/json' -d '{"username": "me", "password": "..."}'
curl -s -b cookies.txt https://gamelog.example.com/api/export > gamelog.json
curl -s -b cookies.txt -X POST "https://gamelog.example.com/api/import?mode=replace&dry_run=true" \
     -H 'Content-Type: application/json' --data-binary @gamelog.json
```

## Full backups

The JSON document holds only the library. `GET /api/backup` (the download in **Account → Backups**) puts that same document in a `.zip`. The `.zip` also holds your profile, your preferences and every cover and profile picture the document names. It does not hold your password. `POST /api/backup` restores such a file. It replaces the games as `mode=replace` does, and the platforms, genres, developers and publishers too, since a backup carries all of them. The account keeps its current password, recovery codes and API tokens, and Deleted stays as it was. A copy of the account is saved first, and `GET /api/backup/before-restore` downloads it: restoring it undoes the restore. A backup is meant for moving to a new deployment or recovering from a lost one. It is not meant for combining two libraries.
