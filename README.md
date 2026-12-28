# <img src="docs/images/logo.svg" alt="" width="36" height="36" align="top"> Gamelog

A self-hosted tracker for the video games I want to play, the ones I'm playing and the ones I've finished.

I built it to track my own games exactly the way I like to, after using a spreadsheet and then a Notion database. It is open source in case it is useful to someone else too.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/hero-dark.webp">
    <img src="docs/screenshots/hero-light.webp" alt="The Gamelog dashboard on a desktop browser, with the games grid open on a phone next to it">
  </picture>
</p>

## Features

- **Board**: Games in four columns: Wishlist, Pending, Playing and Played. Drag a game to another column to change its status.
- **Upcoming releases**: A countdown to the next games, and a calendar with every release date.
- **Stats**: Games played per year and their average score, also by platform, genre, developer, publisher and country.
- **Game details and covers**: Fill in a game's details from [IGDB](https://www.igdb.com), and pick its cover from IGDB or [SteamGridDB](https://www.steamgriddb.com). Both are [optional](docs/self-hosting.md#game-metadata-igdb).
- **On the phone**: Install it as an app. Without a connection, the library can still be read.
- **Backups**: Download the whole library as a file and restore it later. The server can also make a backup every day.
- **Self-hosted**: One Docker image and a MariaDB database. Each account has its own private library.

There are keyboard shortcuts too, and a guide inside the app explains how everything works.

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

## Running it

Save the file below as `compose.yaml`, and replace both `change-me` with the same password:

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

Gamelog is built around my own way of tracking games. I may not accept pull requests for features I don't need myself. Bug reports and fixes are welcome, though. The project's conventions are in [`AGENTS.md`](AGENTS.md).

If you want it to work differently, please fork it! You are free to modify your fork and share it however you like.

## License

[MIT](LICENSE). The fonts and emoji have [their own licenses](docs/credits.md).
