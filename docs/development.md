# Development

## Requirements

- Go ≥ 1.26
- Node ≥ 22
- Docker with the Compose plugin (for the database and the tests)
- `air`: `go install github.com/air-verse/air@latest`. The binary goes to `$(go env GOPATH)/bin`, which must be on your `PATH`

With [Nix](https://nixos.org/download) installed, you only need Docker. The [`./dev` script](#the-dev-script) gets everything else by itself, in the versions pinned in `flake.nix`. `nix develop` opens a shell with the same tools.

Without Nix, `./dev` uses the tools you have installed. The menu of `./dev`, and the commands that ask for confirmation, also need [`gum`](https://github.com/charmbracelet/gum).

## The `./dev` script

`./dev` opens a menu with the development commands. `./dev <command>` runs one directly:

| Command | What it does |
| --- | --- |
| `./dev backend` | Starts the backend, and the database if it is off |
| `./dev frontend` | Starts the frontend. With `--host`, other devices on the network can open it |
| `./dev setup` | Prepares a new clone |
| `./dev check` | Runs every check that CI runs, except the one for the image, all at once |
| `./dev format` | Formats the Go code and the documentation |
| `./dev db console` | Opens the database console |
| `./dev db save` | Saves a copy of the database |
| `./dev db restore [copy]` | Replaces the database with a saved copy |
| `./dev db empty` | Empties the database |
| `./dev screenshots [name...]` | Takes the [screenshots](#screenshots) for the documentation |
| `./dev screenshots edit` | Opens the game library shown in the screenshots, to edit it |
| `./dev notes [version]` | Previews the [release notes](#ci-and-releases) of the next version |

`./dev` runs on Linux and macOS, and on Windows inside WSL.

## Running locally

The first time, prepare the clone:

```sh
./dev setup
```

This command installs the npm packages and creates `.env` from `.env.example`. Docker Compose reads `.env`, and the backend reads `backend/.env`. The command makes `backend/.env` a link to `.env`, so there is only one file to edit. A variable exported in the shell is used instead of the one in the file.

Only the database runs in Docker. The backend and the frontend run directly on your computer, each in its own terminal.

**Terminal 1: backend**

```sh
./dev backend
```

This command starts MariaDB on `127.0.0.1:3306` and Adminer, a web page for looking at the database, on <http://localhost:8081>, unless they are already running. The command then starts the API on <http://localhost:8080> with `air`, which rebuilds and restarts it whenever a `.go` file is saved.

<kbd>Ctrl</kbd> + <kbd>C</kbd> stops the backend, but not the database. To stop the database, run `docker compose stop`.

**Terminal 2: frontend**

```sh
./dev frontend
```

The frontend is on <http://localhost:5173>. A saved change shows there at once, without a reload.

To check that the frontend, the backend and the database can reach each other:

```sh
curl http://localhost:5173/api/health
# {"status":"ok","service":"gamelog","version":"dev","database":"ok","time":"..."}
```

The first time you open <http://localhost:5173>, the database has no accounts. The app asks you to choose a password for `admin`. See [Accounts](self-hosting.md#accounts).

### Testing from a phone

Every view is designed for a phone first, so try each change on a real phone early. The Vite dev server only listens on `localhost`. To open it to the local network (or to your Tailscale network):

```sh
./dev frontend --host
```

Vite prints the address to open on the phone. The API calls go through Vite too, so the backend does not need to be open to the network.

### Trying offline mode

[Offline mode](self-hosting.md#offline-mode) has two parts. One is the copy of the data in IndexedDB, which the app shows in read-only mode. The other is the service worker, which lets the app open without the server. Development builds do not register the service worker, so there you can only try the first part.

There are two ways to go offline in development:

- Stop the backend. The Vite proxy then answers 502, as Caddy (the web server in the published image) does in production, and the app goes offline after 5 seconds. When the backend is back, the app notices within a few seconds.
- Turn on **Simulate offline mode** in Account → About. This switch only exists in development builds. While it is on, every request fails, as if the server were gone. The switch stays on after a reload, so you can also see the app start from its copy of the data.

To try the service worker too, use a production build. These commands build the frontend and serve it with `vite preview`, which also proxies `/api` to the backend:

```sh
cd frontend
npm run build && npm run preview
```

Open <http://localhost:4173> and sign in once. Then stop the preview server and reload the page. Ticking **Offline** in the Network tab of the browser's developer tools works too. The **Application** tab shows the service worker and its caches, and can clear them.

### The browser console

The app writes a line to the browser console for each event, in development and in production: `18:26:56 INFO Moved a game title=Celeste from=pending to=playing`. Each line has one of these levels, and the console can filter by them:

- `ERRO` and `WARN`: a crash, a slow request, a request that failed or was refused, or a server or device that goes offline.
- `INFO`: the result of an action, such as a game saved or a backup restored, or the connection coming back.
- `DEBU`: details, such as what a page shows, the copy of the library loaded from the device or a command that ran. Chromium hides these lines until **Verbose** is on in the **Default levels** menu.

When the server fails (500), the line ends with a code, such as `code=k3f9x2`. The console does not show the cause. It is in the server's log, on the line with the same code. In production: `docker compose logs gamelog | grep k3f9x2`.

The console never shows passwords, tokens, recovery codes or invite links. The code that writes these lines is in [`frontend/src/lib/console.ts`](../frontend/src/lib/console.ts).

The console also has functions that help to inspect the app. `gamelog.help()` lists them:

- `gamelog.hitboxes()` shows the click area of each control, including any part that extends beyond the visible control. An area is red when it is too small (under 44 px for touch, or 24 px for a mouse) or when another one covers part of it. The console lists the red areas. Phones have no console, so development builds also have the switch **Show the click areas** in Account → About, which does the same.
- `gamelog.overflow()` highlights and lists the elements that overflow the page to the right. These elements either make the page scroll sideways or are cut off.
- `gamelog.covers()` shows, on each cover, the dimensions and the size of the image file, and whether the file is stored on the device. A cover is marked in red when it looks blurry, which means that it is drawn more than 10% larger than the dimensions of its file. The console logs each blurry cover once, as a warning, including those that appear later while you use the app. Small covers, such as those in the table, have no room for the text, so it is not shown on them. Development builds do not store covers, so in them the text does not say whether the file is stored.
- `gamelog.focus()` numbers the elements that the Tab key stops at, in order, and draws a thicker outline around the one that has the focus. Firefox also stops at areas that scroll, which get no number.
- `gamelog.freeze(3)` pauses the page after 3 seconds, to inspect a menu or a notice that closes on its own. The developer tools have to be open, and you resume the page from there.
- `gamelog.requests()` lists the last 100 requests to the API, including those sent before the console was opened. The table shows the time, the status and the duration of each request and, for a server error, its code. Click the name of a column to sort by it. Requests for images are not listed.
- `gamelog.verbose()` logs every request to the API, not only those that are slow or fail. Each action of the app then appears next to the requests it sent. A line looks like this: `INFO Sent a request request="PATCH /api/games/12" status=200 duration=35ms`. The app checks the health of the server regularly, and those checks are only logged when their status changes. Requests for images and those of `gamelog.ping()` are not logged. The lines have the `INFO` level, so Chromium shows them even when its **Verbose** level is off.
- `gamelog.report()` returns a report on the version, the browser, the screen, the connection and the latest errors, to paste into an issue. `copy(gamelog.report())` copies it. The report leaves out titles, user names and the address of the server. Read the report before you paste it, because an unusual error message can still contain something private.
- `gamelog.games()` returns a copy of the library, to explore it with JavaScript: `gamelog.games().filter((game) => game.score > 9)`.
- `gamelog.check()` looks for two problems in the library, and changes nothing. The first is a cover that is missing from the server. This is easy to miss, because the browser may still show its own copy. That copy may be the only one left, so save it before you run `gamelog.clearCache()` or `gamelog.reset()`, which delete it. The second problem is a game that was logged before its release. One of the two dates may be wrong, but both can also be right: for example, when the game was played in early access.
- `gamelog.ping()` measures the response time of the server over five requests. It also shows whether the server can reach its database, the difference between its clock and this device's, and its version. If something fails, it says whether the server, its database or a proxy in front of it is the cause.
- `gamelog.perf()` shows how long the app took to load: when the page, the script and the library arrived, when the first content and the largest element appeared, and how long the page was blocked. It also counts the clicks and key presses since then that took the app more than 100 ms to respond to. The browser records all of this on its own, so you do not have to turn anything on first. The times change from one load to the next, so reload the page several times before you compare them, and keep its tab in front while it loads. Use a production build, because a development build loads more slowly. Firefox does not measure how long the page was blocked.
- `gamelog.refresh()` fetches the data from the server again without reloading the page, and says which lists changed, for example `changed=games`, or `changed=nothing` if none did. A game that is open for editing does not update until you close it and open it again.
- `gamelog.storage()` lists what the app stores on the device: the number of items, their size and when the last one was saved. It also says how many covers are not stored. The total size comes from the browser, and can be larger than the sum of the rows. Covers are only stored by the production build, and only when it is served over HTTPS or from `localhost`.
- `gamelog.clearCache()` deletes the copy of the library on the device, covers included, and reloads the page. The app then starts as on a first visit.
- `gamelog.reset()` deletes everything the app stores on the device, and reloads the page. That means the app's own files, the settings stored on the device (such as the size of the covers) and everything that `clearCache()` deletes. The account stays signed in. If the server does not respond, nothing is deleted, because the app would not load again without it.

The functions below only exist in development builds, and so do the controls in Account → About that do the same:

- `gamelog.offline()` starts or stops simulating offline mode, like the switch **Simulate offline mode**.
- `gamelog.delay()` starts or stops delaying every request to the API by 2 seconds, to see the loading states. `gamelog.delay(500)` sets another delay, in milliseconds, and `gamelog.delay(0)` turns it off. The duration of a request does not include the delay. Images and `gamelog.ping()` are not delayed. After a reload, the app still shows its copy of the library at once. To see it load everything from the server, run `gamelog.delay()` and then `gamelog.clearCache()`.
- `gamelog.date('2027-06-01')` simulates another day, for example to see the dashboard on the day a game is released. `gamelog.date()` goes back to the real day. Only the app simulates the day: the server still uses the real one, and so do the times shown in the console and in Account → Deleted.
- `gamelog.empty()` starts or stops simulating an empty library, to see what a new account sees. Nothing is deleted. A game added in the meantime is saved, but it is not shown until the simulation stops.
- `gamelog.crash()` simulates a crash of the current page, to see the screen that replaces it. The menu still works, and any other page opens as usual. `gamelog.crash('app')` crashes the whole app, until the page is reloaded. Before signing in, both crash the whole app. The buttons next to **Simulate a crash** do the same.

`hitboxes()`, `overflow()`, `covers()`, `focus()`, `verbose()`, `offline()`, `delay()` and `empty()` turn on with the first call and off with the next one. You can also pass `true` or `false`. For example, if the click areas are already shown, `gamelog.hitboxes(true)` keeps them on and lists the red ones on the current page again. A reload turns them all off, except `offline()` and `delay()`, and also goes back to the real day. `delay()` stays on only in the same tab, until you close it, and the console shows a warning on each reload while it is on.

Chromium also writes `[Violation]` lines at the Verbose level, for example about a handler that took 150 ms. They come from React's development build and from the developer tools, so they are not a fault of the app. To hide them, type `-Violation` in the console's filter.

## How it fits together

The backend only serves `/api/*`, never a static file. The frontend always calls relative `/api/...` paths. In development, the Vite dev server passes those calls to the backend on `:8080` (see [`frontend/vite.config.ts`](../frontend/vite.config.ts)). In the published image, Caddy does it, and also serves the static build of the frontend. In both cases the browser sees a single origin. That is why the backend needs no CORS and the frontend needs no URL per environment.

## Database

The goose migrations in [`backend/migrations`](../backend/migrations) define the database schema. They are embedded into the binary. GORM's `AutoMigrate` is not used, so a change to a struct in `internal/models` never changes the schema.

Pending migrations run at startup, unless `GAMELOG_MIGRATE=false`. To change the schema, add a file named `<version>_<description>.sql` to `backend/migrations`. Its version is one more than the version of the last migration:

```sql
-- +goose Up
ALTER TABLE games ADD COLUMN notes TEXT NULL;
```

Migrations only go forward: a database is never migrated back, so a new migration needs no `Down` section. Give each new migration a version higher than any version used before. Versions used in a branch that was never merged count too. If a database has already run a migration with a higher version, goose reports the new one as missing and the backend does not start.

To look at the data by hand, open Adminer (<http://localhost:8081>). `./dev db console` opens the MariaDB console.

These commands save, restore and empty the database:

- `./dev db save` saves a copy in `backend/data/database/`, which Git ignores.
- `./dev db restore` replaces the database with a saved copy.
- `./dev db empty` starts over, with no accounts.

`./dev db restore` and `./dev db empty` ask for confirmation, and save a copy of the database before they change it. A backend started with `./dev` then restarts by itself. The copies do not include the images in `backend/data/images/`, and no command changes those.

These commands only change the database in Docker on the same computer, even if `.env` names another one.

## Tests

`./dev check` runs every check that CI runs, except the one for the [image](#building-the-image), all at once: `gofmt`, `go vet`, the backend tests, the frontend linter, tests and build, and the format of the documentation. It only shows the output of the checks that fail.

When you are working on only the backend or only the frontend, it is quicker to run the commands for that part:

```sh
cd backend && go test ./...
cd frontend && npm run lint && npm test && npm run build
```

The backend tests need Docker, but no container has to be running beforehand. Each test package uses testcontainers to start a temporary MariaDB container, which keeps its data in memory. Each test gets an empty database of its own there, with every migration applied. Once the tests are compiled, a full run takes a few seconds.

To skip the tests that need Docker:

```sh
cd backend && go test -short ./...
```

The frontend only has tests for the layout of the genre map, which draws each genre as an island with covers of games on it. The tests check that no island, name or cover is drawn over another, and that the same games always give the same map. Each test file is next to the code it tests, and its name ends in `.test.ts`. The tests use the test runner built into Node.js, which runs the code directly, without Vite. That code cannot use the DOM, and the path of everything it imports, except types, needs the file extension.

## Documentation

`README.md` and everything under `docs/` follow one Markdown style, enforced with [Prettier](https://prettier.io). Each paragraph is a single line, which the editor or GitHub wraps. That way, the diff of an edit only shows the paragraphs that changed.

After editing any of these files, run `./dev format`. It also formats the Go code. The version of Prettier is pinned in `scripts/format-docs.sh`, and the rules are in [`.prettierrc.json`](../.prettierrc.json). An editor that formats with Prettier uses the same rules (Zed, or VS Code with its extension).

The user guide is part of the app, at `/account/guide` (`frontend/src/pages/account/GuideGroup.tsx`). The guide is for people who use Gamelog, and `docs/` is for people who run it or work on it. A pull request that changes something the guide describes also changes the guide. The app links to its sections by id (`/account/guide#backups`), so an id must not change once something links to it.

Text in the app, the guide included, has to be easy to read on the first pass:

- Start from what the reader wants to do, not from how the code works.
- Write short sentences, with one idea each. Two separate ideas get two sentences.
- Say in every sentence what it is about. Avoid several sentences in a row that start with "It", "Each one" or "The two": the reader has to go back to find what they mean.
- Use common words, in their usual order. Leave no noun out, and avoid words that can be read two ways.
- Explain a term that is specific to the app, such as "logged date", the first time it appears.
- Use at most one pair of parentheses per sentence, for a side note.
- Avoid "you" and "your": the text is impersonal. Imperatives are fine ("Drag a game to another column").
- Be professional, not chatty.
- Write the names of buttons and labels exactly as the app shows them.

The documentation under `docs/` follows the same rules, except that it may address the reader as "you".

When something changes, rewrite the whole paragraph instead of adding a sentence to it. Then read the page as somebody who does not know Gamelog. Rewrite anything that needs a second read. AI agents also have every text reviewed by another agent, which follows [Reviewing texts](text-review.md).

The **Tips** group of the Account page (`frontend/src/pages/account/TipsGroup.tsx`) lists what is hard to find without being told, such as shortcuts, gestures and menus. Each tip is one or two short sentences, in a group named after the part of the app where it is used. A tip only shows on the devices where it works. The list stays at about ten tips on each device, so a new tip often takes the place of another. What the screen already shows needs no tip. What needs explaining goes in the guide. A pull request that changes or removes something a tip describes also updates the tip.

### Screenshots

The images in `docs/screenshots/` include the one at the top of the README. This command takes all of them, each in a light and a dark version:

```sh
./dev screenshots
```

The command starts a temporary copy of the app from the working tree, with its own database in Docker. It never touches the development database. The library and the date are always the same, so an image only changes when the app does. An image that looks the same as before is not written again.

To take only some of the images, add their names: `./dev screenshots desktop/stats hero`.

Without Nix, set `GAMELOG_BROWSER` to the path of any Chromium. The images may then differ slightly.

The files that the command uses are in `scripts/screenshots/`:

- `scenes.mjs` lists the screenshots, with the page of each one and what to press there. On the desktop, the sidebar is collapsed in all of them except the dashboard. A new screenshot also needs a place in [`screenshots.md`](screenshots.md) and [`screenshots-all.md`](screenshots-all.md).
- `library.json` is the library, in the [export format](import-export.md). The first time, its covers are downloaded from SteamGridDB and IGDB, and kept in `.covers/`.
- `mockups.mjs` draws the phone around the mobile screenshots, including its status bar, and makes the image at the top of the README.

To change the library of the screenshots, open it in the app itself:

```sh
./dev screenshots edit
```

This command also starts a temporary copy of the app, and prints its address. The app there is set to 30 October 2026, the date of the screenshots. Change anything: games, covers, crops, genres or the order of the board. Then go back to the terminal. <kbd>Enter</kbd> saves the changes in `library.json`, and <kbd>Ctrl</kbd> + <kbd>C</kbd> discards them.

To search for covers, the app needs the IGDB and SteamGridDB credentials in `.env`. A cover uploaded from the computer is saved in `scripts/screenshots/covers/`. Commit it with `library.json`.

If a cover cannot be loaded, for example because its address no longer works, both commands name its game. `./dev screenshots` then stops. `./dev screenshots edit` asks whether to open the library without that cover, so that you can pick another one.

Take the screenshots [before a release](#before-a-release). Look at them before committing them, since every version of an image stays in the git history.

## Building the image

```sh
docker buildx build -t gamelog .
```

The Dockerfile needs BuildKit (`docker buildx`). It does not build with Docker's legacy builder.

An image can be built and still not start. This command starts it with an empty database and waits for it to answer:

```sh
scripts/check-image.sh gamelog
```

## Commits and pull requests

Changes reach `main` through pull requests, which are squash-merged. Each pull request becomes a single commit, with the title of the pull request as its message.

Those titles, and commits in general, follow [Conventional Commits](https://www.conventionalcommits.org):

```
feat(games): redesign filters as Notion-style pills
fix(calendar): keep the last week inside the month
docs: describe the commit conventions
```

The scope is optional. It names an area of the app rather than a layer, since most changes touch both the backend and the frontend. Some examples are `games`, `calendar`, `lookups` (genres, developers, publishers and platforms), `auth`, `import` and `api`.

A breaking change (`feat!:`, or a `BREAKING CHANGE:` footer) is one that makes people who host Gamelog change something on their server or in their data. Some examples:

- renaming or removing a `GAMELOG_*` variable
- changing the port or the `/data` volume
- changing the import or export format so that older files no longer load
- removing an API endpoint, or changing it in an incompatible way
- raising the minimum MariaDB version

A new migration is not a breaking change, since it runs on its own at startup.

## CI and releases

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs the same checks as `./dev check` on every pull request and every push to `main`:

- A pull request only runs the checks for the areas it changes (`backend/`, `frontend/` or the documentation). A skipped check counts as passing.
- A pull request that changes the image (`Dockerfile`, `entrypoint.sh`, `Caddyfile` or `.dockerignore`) also builds it for amd64 and arm64, and starts both. Nothing is published.
- A push to `main` always runs every check, and builds the image to publish it.
- A new push to a pull request cancels the earlier run.
- A branch without a pull request gets no CI run. To get one while the work is still in progress, open a draft pull request.

When the checks pass, a push to `main` publishes the `edge` image. Pushing a tag `vX.Y.Z` publishes the image as `X.Y.Z`, `X.Y`, `X` and `latest`, and creates the GitHub Release. Versions follow [Semantic Versioning](https://semver.org).

```sh
git tag v1.2.0
git push origin v1.2.0
```

[git-cliff](https://git-cliff.org) writes the release notes from the commits since the previous tag, as configured in [`cliff.toml`](../cliff.toml). This is why the titles of pull requests matter: each one becomes a line of the release notes. This command previews them:

```sh
./dev notes v1.2.0
```

### Before a release

Each pull request has already been checked on its own. These steps look at the release as a whole:

1. Read every change since the last version together. Look for leftovers, pages that disagree with each other and things with two names.
2. Read the README, `docs/`, the guide and the tips as somebody who does not know Gamelog. Check that everything they say is still true.
3. Try the update. Start the last version with a library in it, and then change its image to `edge`. Migrations only go forward, so a mistake in one is hard to undo once it is released.
4. Preview the release notes. Every line has to make sense to the people who use Gamelog or host it.
5. Take the [screenshots](#screenshots) last, when nothing visible is going to change.

The maintainer then decides whether to push the tag.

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
    imagefile/       stored images: formats, downloads, conversion, pruning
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
- **Commands and keys**: `frontend/src/commands/catalogue.ts` declares every command and every key, with its label, its icon and where it applies. No other file does, so a new command or a changed key starts there. The command palette, the tooltips, the guide and the tips all read the catalogue. A component sets what a command does with `useCommand(COMMANDS.x, { run })`, and the command works while the component is on the page. To show a key in a text, use `<Keys of={COMMANDS.x} />`.
- **Wording**: text in the app follows the rules under Documentation.
