# Development

## Requirements

- Go ≥ 1.26
- Node ≥ 22
- Docker with the Compose plugin (for the database and the tests)
- `air`: `go install github.com/air-verse/air@latest`. It installs the binary in `$(go env GOPATH)/bin`, which must be on your `PATH`

With [Nix](https://nixos.org/download) installed, Docker is the only one needed: `./dev` gets everything else by itself, in the versions pinned in `flake.nix`. `nix develop` opens a shell with the same tools.

Without Nix, `./dev` uses the tools that are installed. Its menu, and the commands that ask first, also need [`gum`](https://github.com/charmbracelet/gum).

## The `./dev` script

`./dev` opens a menu with the development commands. `./dev <command>` runs one directly:

| Command | What it does |
| --- | --- |
| `./dev backend` | Starts the backend, and the database if it is off |
| `./dev frontend` | Starts the frontend. With `--host`, other devices on the network can open it |
| `./dev setup` | Prepares a new clone |
| `./dev check` | Runs every check GitHub runs, all at once |
| `./dev format` | Formats the Go code and the documentation |
| `./dev db console` | Opens the database console |
| `./dev db save` | Saves a copy of the database |
| `./dev db restore [copy]` | Replaces the database with a saved copy |
| `./dev db empty` | Empties the database |
| `./dev screenshots [name...]` | Takes the [screenshots](#screenshots) of the documentation |
| `./dev screenshots edit` | Edits the library of the screenshots |
| `./dev notes [version]` | Previews the [notes of the next release](#ci-and-releases) |

It runs on Linux and macOS, and on Windows inside WSL.

## Running locally

The first time, prepare the clone:

```sh
./dev setup
```

This installs the npm packages and creates `.env` from `.env.example`. It also links `backend/.env` to it, since Docker Compose reads the `.env` at the root and the backend reads the one in `backend/`. A variable exported in the shell wins over the file.

The backend and frontend run natively. Only MariaDB runs in Docker. Each of the two has its own terminal, with its own clean logs.

**Terminal 1: backend**

```sh
./dev backend
```

This starts MariaDB on `127.0.0.1:3306` and Adminer on <http://localhost:8081>, unless they are running already. Then it starts the API on <http://localhost:8080> with `air`, which rebuilds and restarts it whenever a `.go` file is saved. `Ctrl+C` stops the backend. The database keeps running, and `docker compose stop` stops it.

**Terminal 2: frontend**

```sh
./dev frontend
```

The frontend is on <http://localhost:5173>, with HMR.

A quick check that everything can reach each other:

```sh
curl http://localhost:5173/api/health
# {"status":"ok","service":"gamelog","version":"dev","database":"ok","time":"..."}
```

The first time you open <http://localhost:5173>, the database has no accounts. The app asks you to choose a password for `admin`. See [Accounts](self-hosting.md#accounts).

### Testing from a phone

Views are designed mobile-first, so open them on a real phone early. The Vite dev server only listens on `localhost`. To expose it to the local network (or your tailnet):

```sh
./dev frontend --host
```

Vite prints the network URL. The Vite server itself proxies the API calls, so the backend does not need to be exposed.

### Trying the offline mode

The [offline mode](self-hosting.md#offline-mode) has two halves. The first is the copy of the data kept in IndexedDB, with the read-only UI on top of it. The second is the service worker, which lets the app open without the server. Only the first runs in development. The service worker is only registered in production builds.

In development, either:

- Stop the backend. The Vite proxy then answers 502, as Caddy does in production, and the app goes offline. Start it again, and the app notices within a few seconds.
- Or tick **Simulate offline** in Account → About (development builds only). Every request then fails as if the server were gone, without stopping anything. The setting survives a reload, so starting from the device copy can be tried too.

To try everything, service worker included, use a production build. `vite preview` also proxies `/api` to the backend:

```sh
cd frontend
npm run build && npm run preview
```

Open <http://localhost:4173> and sign in once. Then stop the preview server and reload. Ticking **Offline** in the Network tab of the browser's developer tools works too. The service worker and its caches can be inspected and cleared under **Application** in the developer tools.

### The browser console

The app writes to the browser console as it runs, in development and in production alike, one line per event: `18:26:56 INFO Moved a game title=Celeste from=pending to=playing`. The levels go through the console's own, so its level filter picks what shows:

- `ERRO` and `WARN`: a request the server failed or refused, a slow one, the server or the device going offline, a crash.
- `INFO`: what an action did (a game saved, a backup restored), and the connection coming back.
- `DEBU`: detail, such as what a page shows, the copy restored from the device and each command run. Chromium hides these until **Verbose** is on in the **Default levels** menu.

Passwords, tokens, recovery codes and invite links are never written. The lines are written in [`frontend/src/lib/console.ts`](../frontend/src/lib/console.ts).

`gamelog.help()` lists a few helpers:

- `gamelog.clearCache()` deletes the copy on the device and its covers, then reloads, to start as on a first visit.
- `gamelog.offline()` and `gamelog.offline(false)` do what **Simulate offline** does (development builds only).

Chromium also writes `[Violation]` lines at the Verbose level, such as a handler that took 150 ms. They come from React's development build and from the developer tools themselves, not from a fault in the app. Type `-Violation` in the console's filter to hide them.

## How it fits together

The backend serves `/api/*` and nothing else, never a static file. The frontend always calls relative `/api/...` paths. In development, the Vite dev server proxies them to the backend on `:8080` (see [`frontend/vite.config.ts`](../frontend/vite.config.ts)). In the published image, Caddy serves the frontend's static build and proxies `/api/*` to the backend, on the same origin. So the backend needs no CORS, and there are no URLs per environment.

## Database

The schema is in [`backend/migrations`](../backend/migrations) as goose migrations, embedded into the binary. They are the single source of truth. GORM's `AutoMigrate` is disabled, so the structs in `internal/models` never change the schema on their own.

Pending migrations run automatically at startup (unless `GAMELOG_MIGRATE=false`). To change the schema, add a file to `backend/migrations` named `<version>_<description>.sql`. Number it after the last one:

```sql
-- +goose Up
ALTER TABLE games ADD COLUMN notes TEXT NULL;
```

Migrations only go forward. Apart from the first two, none has a `Down` section, and a deployment is never migrated back. Never reuse a version, or add one below the latest, even one a branch reserved and never merged. Goose refuses to start on a database that is already past a migration it has not applied.

Adminer (<http://localhost:8081>) is the quickest way to inspect the data by hand. `./dev db console` opens the MariaDB console.

`./dev db save` saves a copy of the database in `backend/data/database/`, which Git ignores. `./dev db restore` puts one back, and `./dev db empty` starts over with no accounts. Both ask first and save a copy of what they replace. A backend started with `./dev` restarts by itself afterwards. The copies do not include the images, which stay in `backend/data/images/` either way.

These commands only touch the database in Docker on the same computer, even when `.env` names another one.

## Tests

`./dev check` runs everything CI does, all at once: `gofmt`, `go vet`, the backend tests, the frontend linter and build, and the check of the documentation's format. It shows the output of those that fail.

While working on one part, its own command is quicker:

```sh
cd backend && go test ./...
cd frontend && npm run lint && npm run build
```

The backend tests do not depend on the development environment. Each test package starts one throwaway MariaDB container with testcontainers, kept in memory. Each test gets its own empty database in it, freshly migrated. Nothing has to be running beforehand, but Docker must be available. A full run takes a few seconds once compiled.

To skip everything that needs Docker:

```sh
cd backend && go test -short ./...
```

## Documentation

`README.md` and everything under `docs/` follow one Markdown style, enforced with [Prettier](https://prettier.io). Each paragraph is a single line, and the editor or GitHub wraps it. So an edit never reflows the lines around it. After editing any of them, run `./dev format`, which formats the Go code too. It runs `scripts/format-docs.sh`, a pinned Prettier version through `npx`, with the rules in [`.prettierrc.json`](../.prettierrc.json). Editors that format with Prettier pick up the same file (Zed, or VS Code with its extension).

The user guide is not under `docs/`. It is in the app itself, at `/guide` (`frontend/src/pages/Guide.tsx`). It is written for whoever uses Gamelog rather than whoever runs it. A pull request that changes something a section describes changes that section too. The app links to sections by their ids (`/guide#backups`). Once something links to an id, the id stays.

Text in the app, the guide included, follows a few rules. They keep it easy to read on the first pass:

- Short sentences, one idea each. Two separate ideas get two sentences.
- Common words, in their usual order. No dropped nouns, and no words that can be read two ways.
- At most one parenthesis per sentence, for a side note.
- No "you" or "your": the text is impersonal. Imperatives are fine ("Drag a game to another column").
- Professional rather than chatty.
- Names of buttons and labels exactly as the app shows them.

The documentation under `docs/` follows the same rules, except that it may address the reader as "you".

The **Tips** group of the Account page (`frontend/src/pages/account/TipsGroup.tsx`) lists what is tucked away on purpose, one line each: shortcuts, gestures, menus and previews. A new shortcut, gesture or hidden behaviour comes with its tip in the same pull request. A tip goes when what it describes goes. The keys a tip or the guide names come from the command catalogue (see Conventions).

### Screenshots

One command takes every image in `docs/screenshots/`, the README's included, each in a light and a dark version:

```sh
./dev screenshots
```

It starts a temporary copy of the app from the working tree, with its own database in Docker, and never touches the development one. The library and the date are always the same, so an image only changes when the app does. Images that look the same as before are left alone. Add names to take only some of them, such as `./dev screenshots desktop/stats hero`.

Without Nix, `GAMELOG_BROWSER` can point to any Chromium. The images may then differ slightly.

- `scenes.mjs` lists the screenshots: the page of each one, and what to press there. A new one also needs its place in [`screenshots.md`](screenshots.md) and [`screenshots-all.md`](screenshots-all.md).
- `library.json` is the library, in the [export format](import-export.md). Its covers are downloaded from IGDB the first time and kept in `scripts/screenshots/.covers/`. A game without a cover shows the one the app draws.
- `mockups.mjs` draws the phone and puts the README's image together.

To change the library, open it in the app itself:

```sh
./dev screenshots edit
```

It starts the same temporary copy and says where to open it. Today is the day of the screenshots there too, so Coming up and the calendar look the same as in them. Anything can be changed there: games, covers and their crops, genres, the order of the board. Enter in the terminal keeps the changes in `library.json`, and `Ctrl+C` drops them. With the IGDB and SteamGridDB credentials in `.env`, covers can be searched for too. A cover that can no longer be loaded, because its address is gone or it is over 32 MiB, is listed with its game, and can be removed to pick another. A cover uploaded from the computer goes in `scripts/screenshots/covers/`, and is committed with the rest.

Take them before a release, and look at them before committing them: every new set stays in the git history.

## Building the image

```sh
docker buildx build -t gamelog .
```

The Dockerfile needs BuildKit (`docker buildx`). The build stages run on the builder's own platform and cross-compile for the target one. The legacy builder does not support that.

## Commits and pull requests

Changes reach `main` through pull requests, which are squash-merged. Each one lands as a single commit, and the pull request's title is its message.

Those titles, and commits in general, follow [Conventional Commits](https://www.conventionalcommits.org):

```
feat(games): redesign filters as Notion-style pills
fix(calendar): keep the last week inside the month
docs: describe the commit conventions
```

The scope is optional. It names an area of the app rather than a layer, since most changes touch both backend and frontend: `games`, `calendar`, `lookups`, `auth`, `import`, `api`.

A breaking change (`feat!:`, or a `BREAKING CHANGE:` footer) makes somebody self-hosting Gamelog act on their deployment or their data. Some examples:

- renaming or removing a `GAMELOG_*` variable
- changing the port or the `/data` volume
- an import or export format that older files no longer load into
- a removed or incompatible API endpoint
- a higher minimum MariaDB version

A new migration is not a breaking change, since it runs on its own at startup.

## CI and releases

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs these checks on every pull request and every push to `main`: `gofmt`, `go vet`, the backend tests, the frontend linter, the frontend build and the documentation check. A pull request only runs the checks for the areas it touches (`backend/`, `frontend/`, or the documentation). A skipped check counts as passing. A push to `main` always runs all of them. Pushing again to a pull request cancels the earlier run. A branch without a pull request gets no CI run. To get one while work is still in progress, open a draft pull request.

Once those pass, a push to `main` publishes the `edge` image. Pushing a tag `vX.Y.Z` publishes that release as `X.Y.Z`, `X.Y`, `X` and `latest`. It also creates its GitHub Release. Versions follow [Semantic Versioning](https://semver.org).

```sh
git tag v1.2.0
git push origin v1.2.0
```

[git-cliff](https://git-cliff.org) writes the release notes from the [Conventional Commits](https://www.conventionalcommits.org) merged since the previous tag. It is configured in [`cliff.toml`](../cliff.toml). This is why pull request titles matter: with squash merges, the title becomes the commit git-cliff reads. Before pushing a tag, preview its release notes:

```sh
./dev notes v1.2.0
```

## Layout

```
backend/
  cmd/server/        entry point
  internal/
    auth/            passwords, session tokens, the auth middleware
    backups/         scheduled backups and their retention
    config/          configuration from the environment
    database/        connection pool + migration runner
    models/          entities and the Status enum
    repository/      data access (GORM)
    service/         business logic, import/export and backups
    handlers/        HTTP controllers
    router/          routes and the API documentation page
    igdb/            IGDB client, for Identify and the image search
    steamgriddb/     SteamGridDB client, for the image search
    country/         country codes and names, for developers and publishers
    mcpserver/       the MCP server, for an AI assistant
    namematch/       matching IGDB companies and platforms to a library's own
    imagefile/       stored images: formats, conversion, pruning
    slug/            URL slugs for games and lookups
    testsupport/     throwaway databases for tests
  migrations/        goose SQL migrations, embedded
frontend/src/
  api/               typed HTTP client
  commands/          every command and key (catalogue.ts), and what binds them
  components/        reusable components
  pages/             one per view
  queries/           data hooks (TanStack Query) and their query keys
  hooks/             interface hooks
  lib/               formatting and other helpers, and the app-wide listeners
  theme/             light/dark choice
  types/             types shared with the API
docs/                this documentation
```

## Conventions

- **English only**: code, comments, commit messages, documentation and UI copy.
- **Mobile-first**: every view is designed for a small screen first and scaled up with Tailwind breakpoints.
- **Go**: standard library plus chi, Huma for the API, GORM for data access and goose for migrations. No global state: configuration is passed explicitly. `gofmt`, `go vet` and `go test ./...` stay clean.
- **Frontend**: server state goes through TanStack Query. Styling uses Tailwind utilities.
- **Commands and keys**: every command of the palette and every key are declared in `frontend/src/commands/catalogue.ts`, and only there. Each has its label, icon, keys and where it applies. A component binds one with `useCommand(COMMANDS.x, { run })`, where the action is done. The palette, the keys, the keys named in tooltips, the guide and the Tips all take them from the catalogue. So a new command or a changed key starts there. Text that names a key draws it with `<Keys of={COMMANDS.x} />` rather than writing it out.
- **Wording**: text in the app follows the rules under Documentation.
