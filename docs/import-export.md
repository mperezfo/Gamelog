# Import and export

Gamelog can export your whole library to a single JSON file, with every game, genre, developer, publisher and platform. It can also import such a file. This is what makes the data truly yours. Both are done through the [REST API](api.md): `GET /api/export` returns the file, and `POST /api/import` reads it back in.

The app has no button for these two: use them [from the command line](#from-the-command-line). To save or restore the whole account from the app, use **Account → Backups** (see [Full backups](#full-backups)).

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

The file refers to genres, developers, publishers and platforms **by name, never by id**. An id only means something in one database, while a name is what you typed. That way, the file still works if you edit it by hand, or import it into another copy of Gamelog.

An import keeps the order that a game's genres, developers and publishers have in the file. The first genre is the main one.

[IGDB](https://www.igdb.com) is an online database of video games. `igdb_company_ids` has the ids of the IGDB companies that a developer or a publisher is linked to. `igdb_platform_ids` has the ids of the IGDB platforms that a platform is linked to. The Identify button in the app makes these links. Each field is left out when there are no links.

An import adds the links in the file to the ones the item already has. The ids can also be a single number or a string (`"37, 1234"`). Anything that is not an id is left out with a warning.

Only a genre can have an `icon`. For platforms, developers and publishers, the field is always `null`. The icon is an emoji, or one of the icons included in the app. The included icons come from [Tabler](https://tabler.io/icons), [Lucide](https://lucide.dev/icons) and [UIX](https://github.com/mdrakibshekh/uix-icons), and are written as `tabler:<name>`, `lucide:<name>` or `uix:<name>` (for example, `tabler:map` or `lucide:anvil`). If the app has no icon with that name, the genre is shown without an icon. An import ignores the icons of platforms, developers and publishers, which older exports may have.

The `color` (`#rrggbb`) of a genre is the colour of its icon, and does nothing for an emoji. A platform can have a `color` too. The field is left out when there is no colour.

Only a developer or a publisher has a `country`, as an ISO 3166-1 two-letter code (`"AU"`), in upper or lower case. The field is left out when there is no country. An import leaves out anything that is not a country, with a warning.

A game's `position` is its place in its column of the board, among the games with the same logged date (`logged_date`, usually the day the game was finished). The lowest position goes first. When a file does not have the field, a game already in the library keeps its position, and a new one gets 0.

`cover_focal_x`, `cover_focal_y` and `cover_zoom` are the portrait crop of the cover. The first two go from 0 to 1, and mark the point of the image that stays in view. The zoom goes from 1 to 3. With all three as `null`, the cover is centred with no zoom.

`release_date_tbd` is `true` for a game announced without a date. It is left out when false.

A game's `igdb_id` is the IGDB game it is linked to, or `null`. An import reads a number or a string. An empty value removes the link. Anything that is not a single id is left out with a warning.

Opening `/api/export` in a browser (for example, `https://gamelog.example.com/api/export`) downloads a `gamelog-YYYY-MM-DD.json` file instead of showing the JSON.

## What the import accepts

The import is forgiving on purpose, since most files come from somewhere else: a Notion export, a spreadsheet or another tracker. The file has to be JSON, but it does not have to look exactly like the example. The import accepts:

- **Only some of the sections.** The sections are the lists in the file: `platforms`, `genres`, `developers`, `publishers` and `games`. A file with only genres imports only genres. A file with only games works too: the import creates the platforms, genres, developers and publishers that the games mention.
- **A list of games** as the whole file, without the sections around it. A single Notion database looks like this when it is exported.
- **Field names written in other ways.** Case, spaces and punctuation do not matter. The import also knows common alternatives, such as `name` for `title`, `rating` for `score`, `cover` or `image` for `cover_image_url`, and `tags` for `genres`. Spanish words work too (`nombre`, `nota`, `portada`, `plataforma`, `fecha` and so on). Any other field is ignored.
- **A tagline** (`tagline`, `four words`, `short description`, `cuatro palabras`). Games had this field in older versions. The import adds it as the first line of the notes, unless the notes already start with it.
- **Statuses written in other ways.** The four statuses are `wishlist`, `pending`, `playing` and `played`. The import also understands `backlog`, `to play`, `in progress`, `finished`, `completed`, `pendiente`, `jugando`, `terminado` and similar words.
- **Dates in several formats**: `2017-02-24`, `24/02/2017` (day first), `24-02-2017`, `24 February 2017`, `February 24, 2017` or a full RFC 3339 timestamp (`2017-02-24T00:00:00Z`).
- **Numbers as numbers or as strings.** In a string, a comma can be the decimal separator: `"9,2"` is 9.2.
- **Lists in several formats**: `["Action", "RPG"]`, `"Action, RPG"` or `[{"name": "Action"}]`.

## How the import updates the library

The import looks for each genre, developer, publisher and platform in the library by its name, and for each game by its title. Case and accents do not matter. What is already there is updated, so importing the same file twice makes no copies.

A library can have several games with the same title, such as an original and its remake. The import has two modes, explained in the second table below. With `mode=replace`, and when you restore a [full backup](#full-backups), all the games with the same title are imported. With `mode=merge`, the default, the result depends on how many games have that title:

| In the library | In the file | What the import does |
| --- | --- | --- |
| None | One or more | Creates a game for each entry |
| One | One | Updates the game |
| One | Several | Skips those entries, because it cannot tell which one is the game in the library |
| Several | One or more | Skips those entries, because it cannot tell which game each one is |

If the file has the same game twice, with exactly the same data, the import uses the first entry and skips the other. If anything is different, such as the release date, they count as two games.

A skipped entry changes nothing in the library. The response lists it, with the reason. If games were skipped because they have the same title, give each one its own title, in the library and in the file, and import the file again.

Add these parameters to the address, as in `/api/import?mode=replace`:

| Query parameter | Default | What it does |
| --- | --- | --- |
| `mode=merge` | yes | Adds the contents of the file to the library, and updates what is already there. Everything else stays as it is |
| `mode=replace` |  | Deletes every game first. Platforms, genres, developers and publishers stay, even if no game uses them |
| `dry_run=true` |  | Changes nothing. The response says what the import would do |

When a game is updated, a field that is not in the file, or is `null`, keeps its current value. For example, a file with only titles and new scores changes the scores, and nothing else. A field sent empty (`""`, or `[]` for a list) is cleared.

A game also keeps its cover when the file points to a stored image that no longer exists. This happens with a file exported before you [shrank the images](self-hosting.md#stored-images), because shrinking gives each image a new name.

A file is imported completely or not at all. Entries that cannot be imported, such as a game with no title, are the exception: they are skipped, and the import goes on. The response lists them, with the reason. It also has a warning for each value that the import changed or left out:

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

Values that are too long or not valid are not imported. A game with a title over 255 characters is skipped. A genre, developer, publisher or platform with a name over 100 characters is left out, and so is a colour not written as `#rrggbb`. The response says so in each case. The file can be up to 64 MiB.

## From the command line

Create an API token in **Account → API tokens**, with **Full access** on. In the commands below, replace `glt_...` with the token, and `https://gamelog.example.com` with the address of your Gamelog:

```sh
# Export the library
curl -H "Authorization: Bearer glt_..." https://gamelog.example.com/api/export > gamelog.json

# Say what the import would do, without changing anything
curl -H "Authorization: Bearer glt_..." -H 'Content-Type: application/json' \
     --data-binary @gamelog.json "https://gamelog.example.com/api/import?dry_run=true"
```

To import for real, run the second command again without `?dry_run=true`.

## Full backups

The JSON file only has the library. `GET /api/backup` puts that same file in a `.zip`, with your profile, your preferences, your covers and your profile picture. The download in **Account → Backups** is this same `.zip`. Your password is not in it.

`POST /api/backup` restores such a file. The games, platforms, genres, developers and publishers of the backup replace those of the account. The password, the recovery codes, the API tokens and everything in **Deleted**, the app's list of deleted games and items, stay as they are.

Before a restore, Gamelog saves a copy of the account. `GET /api/backup/before-restore` downloads that copy, and restoring it undoes the restore.

A backup is meant for moving to a new server, or for recovering from a lost one. It is not meant for combining two libraries.
