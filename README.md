<div align="center">

<h1>
  <img src="docs/images/logo.svg" alt="" width="80" height="80"><br>
  Gamelog
</h1>

A self-hosted web app to keep track of the games I've played, and the ones I want to play next.

[![Latest version](https://img.shields.io/github/v/release/mperezfo/gamelog?label=version&color=2383e2)](https://github.com/mperezfo/gamelog/releases/latest) [![Last commit](https://img.shields.io/github/last-commit/mperezfo/gamelog)](https://github.com/mperezfo/gamelog/commits/main)

[Features](#features) · [Install](#install) · [Screenshots](docs/screenshots.md) · [Documentation](docs/README.md)

</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.webp">
    <img src="docs/screenshots/hero-light.webp" alt="The Gamelog dashboard on a desktop browser, with the games grid open on a phone next to it">
  </picture>
</p>

Gamelog is a personal project. I built it to track my own games exactly the way I like to. Before Gamelog I used a Notion database, and before that, a plain Google Sheets spreadsheet.

## Features

- **Board**: Games in four columns: Wishlist, Pending, Playing and Played. Drag a game to another column to change its status.
- **Upcoming releases**: A countdown to the next games, and a calendar with every release date.
- **Stats**: Games played per year and their average score, with breakdowns by platform, genre, developer, publisher and country.
- **Game details and covers**: Fill in a game's details from [IGDB](https://www.igdb.com), and pick its cover from either IGDB or [SteamGridDB](https://www.steamgriddb.com). Both are [optional](docs/self-hosting.md#game-metadata-igdb).
- **On a phone**: Install Gamelog as an app. Without a connection it still opens, but in read-only mode.
- **Backups**: Download the whole library as a .zip file and restore it later. The server can also make backups on a schedule.
- **Self-hosted**: Runs as one Docker image next to a MariaDB database. Each account has its own private library. There is also a documented REST API.

On a computer, press <kbd>Ctrl</kbd> + <kbd>K</kbd> to find a command and run it. A guide inside the app explains how everything works.

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/desktop/games-grid-dark.webp">
        <img src="docs/screenshots/desktop/games-grid-light.webp" alt="The games list as a cover grid, sorted by score">
      </picture>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/desktop/stats-dark.webp">
        <img src="docs/screenshots/desktop/stats-light.webp" alt="The stats page, with a chart of the games played per year">
      </picture>
    </td>
  </tr>
</table>

There are [more screenshots](docs/screenshots.md), on desktop and on a phone.

## Install

Save the file below as `compose.yaml`, and replace both `change-me` values with the same password:

<details>
<summary><code>compose.yaml</code></summary>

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
      # Optional: to look up games on IGDB, and to search for cover images on
      # IGDB and SteamGridDB. See docs/self-hosting.md for how to get these keys.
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

</details>

Then start it:

```sh
docker compose up -d
```

Open <http://localhost:9999> and choose a password for `admin`, the account that creates all the others. Then create a regular account for yourself, and sign in with it.

## Documentation

The [`docs/`](docs/) folder covers [self-hosting](docs/self-hosting.md), [import and export](docs/import-export.md), the [REST API](docs/api.md) and [development](docs/development.md).

## Stack

- **Backend:** Go, [chi](https://github.com/go-chi/chi), [Huma](https://huma.rocks) (OpenAPI 3.1), [GORM](https://gorm.io) and [goose](https://github.com/pressly/goose)
- **Frontend:** React, TypeScript, Vite, TanStack Query and Tailwind CSS
- **Database:** MariaDB
- **Image:** Caddy serving the frontend and proxying `/api/*` to the backend

## Contributing

Everyone is welcome to [open an issue](https://github.com/mperezfo/gamelog/issues), for a bug or for an idea. If I like the idea, I will implement it.

Bug fixes are welcome as pull requests too. However, since Gamelog is built around my own way of tracking games, I may not accept pull requests for features I don't need myself.

So, if your way of tracking games is different from mine, or if you want a feature I don't accept, please fork the project! You are free to modify your fork and share it however you like.

The project's conventions are in [`AGENTS.md`](AGENTS.md).

Gamelog is under the [MIT license](LICENSE). The fonts and emoji it uses are listed in the [credits](docs/credits.md).
