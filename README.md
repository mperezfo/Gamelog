# <img src="docs/images/logo.svg" alt="" width="36" height="36" align="top"> Gamelog

A self-hosted tracker for the video games I play. It keeps what I want to play, what I'm playing and what I've finished. Each game has a score, a few notes, a platform, genres, developers, publishers and a cover.

Gamelog is a personal project. I built it to track my own games, exactly the way I like to. Before Gamelog I used a Notion database, and before that, a plain Google Sheets spreadsheet.

I open sourced it in case it is useful to someone else too.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.webp">
    <img src="docs/screenshots/hero-light.webp" alt="The Gamelog dashboard on a desktop browser, with the games grid open on a phone next to it">
  </picture>
</p>

There are [more screenshots](docs/screenshots.md) of the desktop and phone layouts, in light and dark.

## Features

- **Board**: Games in a column per status: Wishlist, Pending, Playing and Played. Drag a game to another column to change its status.

- **Upcoming releases and calendar**: The next games to be released, with the days left. A monthly calendar shows release dates or the days games were played.

- **Stats**: How many games were played each year, and their average score. The same figures for each platform, genre, developer, publisher and country.

- **Covers**: Upload a cover or pick one from IGDB or SteamGridDB. Then choose the part of it that the cover grid shows. A game without a cover gets a drawn one. See [Cover image search](docs/self-hosting.md#cover-image-search).

- **Identify from IGDB**: Fill in a game's release date, platform, developers and publishers from [IGDB](https://www.igdb.com). The game is also linked to its IGDB page. See [Game metadata](docs/self-hosting.md#game-metadata-igdb).

- **Search and filters**: Search from any page. Filter the games list by status, platform, genre, developer, publisher, country, year or a missing field. Download the list as a CSV file.

- **Keyboard**: Move through the games, search and run commands without the mouse. Vim-like keys are optional.

- **Installable and offline**: Add it to a phone's home screen as a PWA. Without a connection it still opens, in read-only mode.

- **Export and backups**: Download the whole library as a `.zip` file, images included. The games inside are plain JSON. Restore the file later to get everything back. The server can also create a backup every day.

- **Deleted, not gone**: Undo a deletion right away, or restore the deleted item within 30 days (by default).

- **Built-in guide**: A page inside the app explains how it works, including its shortcuts and gestures.

- **Multiple accounts**: Each account has its own private library and settings.

- **Self-hosted**: Runs as one Docker image next to a MariaDB database. It has a documented REST API and personal API tokens.

## Running it

Gamelog runs as a single Docker image, next to a MariaDB database:

```yaml
services:
  gamelog:
    image: ghcr.io/mperezfo/gamelog:latest
    restart: unless-stopped
    init: true
    environment:
      GAMELOG_DB_HOST: db
      GAMELOG_DB_PASSWORD: change-me
      # GAMELOG_SECURE_COOKIE: 'true' # if served over HTTPS
      # Optional: look games up on IGDB and search cover images on IGDB and
      # SteamGridDB. See docs/self-hosting.md for how to get these.
      # GAMELOG_IGDB_CLIENT_ID: your-twitch-client-id
      # GAMELOG_IGDB_CLIENT_SECRET: your-twitch-client-secret
      # GAMELOG_STEAMGRIDDB_API_KEY: your-steamgriddb-api-key
    ports:
      - "9999:9999"
    volumes:
      - gamelog-data:/data
    depends_on:
      db:
        condition: service_healthy

  db:
    image: mariadb:11.4
    restart: unless-stopped
    environment:
      MARIADB_DATABASE: gamelog
      MARIADB_USER: gamelog
      MARIADB_PASSWORD: change-me
      MARIADB_RANDOM_ROOT_PASSWORD: "true"
    volumes:
      - db-data:/var/lib/mysql
    healthcheck:
      test: ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 30s

volumes:
  gamelog-data:
  db-data:
```

Save the file as `compose.yaml`, and replace both `change-me` with the same password. Then start it:

```sh
docker compose up -d
```

Open <http://localhost:9999>. The first time, the app asks you to choose a password for `admin`, the account that creates all the others. Signed in as `admin`, create a regular account for yourself. Then sign in with that account.

## Stack

- **Backend:** Go, [chi](https://github.com/go-chi/chi), [Huma](https://huma.rocks) (OpenAPI 3.1), [GORM](https://gorm.io) and [goose](https://github.com/pressly/goose)
- **Frontend:** React, TypeScript, Vite, TanStack Query and Tailwind CSS
- **Database:** MariaDB
- **Image:** Caddy serving the frontend and proxying `/api/*` to the backend

## More

The [`docs/`](docs/) folder covers configuration, reverse proxies, import and export, the API and how to work on the code.

## Contributing

Gamelog is built around my own way of tracking games. I may not accept pull requests for features I don't need myself. Bug reports and fixes are welcome, though. The project's conventions are in [`AGENTS.md`](AGENTS.md).

If you want it to work differently, please fork it! You are free to modify your fork and share it however you like.

## License

[MIT](LICENSE)

The app uses these fonts, all under the SIL Open Font License:

- [Figtree](https://github.com/erikdkennedy/figtree) for the interface
- [Young Serif](https://github.com/noirblancrouge/YoungSerif) for the titles on the covers that the app draws
- [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) and [Noto Sans CJK](https://github.com/notofonts/noto-cjk) for other writing systems, such as Cyrillic and Japanese

The emoji are Google's [Noto Emoji](https://github.com/googlefonts/noto-emoji) images, under the Apache License 2.0.
