# Self-hosting

[`Dockerfile`](../Dockerfile) builds a single image with everything the app needs except a database. Inside it, Caddy serves the frontend's static build and passes `/api/*` on to the Go backend. [`entrypoint.sh`](../entrypoint.sh) starts both. The image listens on port 9999.

## Image

Images are published to `ghcr.io/mperezfo/gamelog` for `linux/amd64` and `linux/arm64`:

| Tag | What it is |
| --- | --- |
| `latest` | The most recent release |
| `1.2.3`, `1.2`, `1` | A release, or the most recent one in that minor or major line |
| `edge` | The current state of `main`, unreleased |

Pin a major version (`1`) to get fixes and features without breaking changes. Pin an exact version to upgrade by hand.

## Docker Compose

```yaml
services:
  gamelog:
    image: ghcr.io/mperezfo/gamelog:latest
    restart: unless-stopped
    init: true
    environment:
      GAMELOG_DB_HOST: db
      GAMELOG_DB_PASSWORD: change-me
      # GAMELOG_SECURE_COOKIE: "true" # if served over HTTPS
      # Optional, see "Game metadata" and "Cover image search" below.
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

The `db` healthcheck is needed here, not just for monitoring. Without `condition: service_healthy`, `depends_on` only waits for the container to start. MariaDB takes a few more seconds before it accepts connections. Until then, `gamelog` cannot connect and crashes on its first try.

The `gamelog-data` volume holds the uploaded covers and profile pictures (see `GAMELOG_IMAGES_DIR` below). Back it up along with the database.

To update a deployment:

```sh
docker compose pull && docker compose up -d
```

Pending database migrations run at startup. There is no extra step.

## Behind a reverse proxy

The common setup puts Gamelog behind a reverse proxy (Traefik, nginx-proxy-manager and so on) on its own Docker network. Drop the `ports:` mapping and put `gamelog` on that network instead. Then point the proxy at port 9999. A proxy on a private address is trusted to pass on the client's address, which is used to count failed logins. `GAMELOG_TRUSTED_PROXIES` names the proxy more precisely (see [Accounts](#accounts)).

### Traefik

With a `proxy` network that Traefik already watches:

```yaml
services:
  gamelog:
    image: ghcr.io/mperezfo/gamelog:latest
    restart: unless-stopped
    init: true
    environment:
      GAMELOG_DB_HOST: db
      GAMELOG_DB_PASSWORD: change-me
      GAMELOG_SECURE_COOKIE: "true"
    networks:
      - proxy
      - backend
    volumes:
      - gamelog-data:/data
    depends_on:
      db:
        condition: service_healthy
    labels:
      traefik.enable: "true"
      traefik.docker.network: proxy
      traefik.http.routers.gamelog.rule: Host(`gamelog.example.com`)
      traefik.http.routers.gamelog.entrypoints: websecure
      traefik.http.routers.gamelog.tls.certresolver: letsencrypt
      traefik.http.services.gamelog.loadbalancer.server.port: "9999"

  db:
    image: mariadb:11.4
    restart: unless-stopped
    environment:
      MARIADB_DATABASE: gamelog
      MARIADB_USER: gamelog
      MARIADB_PASSWORD: change-me
      MARIADB_RANDOM_ROOT_PASSWORD: "true"
    networks:
      - backend
    volumes:
      - db-data:/var/lib/mysql
    healthcheck:
      test: ["CMD", "healthcheck.sh", "--connect", "--innodb_initialized"]
      interval: 10s
      timeout: 5s
      retries: 5
      start_period: 30s

networks:
  proxy:
    external: true
  # Not published anywhere: only gamelog and db need to reach each other.
  backend:

volumes:
  gamelog-data:
  db-data:
```

`gamelog` needs both networks. The reverse proxy reaches it through `proxy`, and it reaches `db` through `backend`. A service that lists `networks:` no longer joins Compose's default network. Without `backend`, `db` cannot be reached by name. The logs then show `lookup db: no such host`.

Replace `gamelog.example.com` with the real hostname. Replace `letsencrypt` with the certresolver your Traefik instance defines.

### Caddy

With your own Caddy and a static Caddyfile, `gamelog` needs no labels. Use the Compose file above without the `labels:` block, so that `gamelog` is on the same `proxy` network as Caddy. Then add a site block to the Caddyfile. It reaches `gamelog` by its service name:

```
gamelog.example.com {
	reverse_proxy gamelog:9999
}
```

## Installing as an app

Gamelog has a web app manifest. With it, Chrome on Android can install Gamelog on the home screen. The app then opens on its own, without the browser's address bar.

This only works over **HTTPS**. Browsers treat a plain `http://` page as insecure. For such a page, they only add a shortcut that still opens in a browser tab. So serve Gamelog over HTTPS (see the reverse proxy examples above). The one exception is `http://localhost`, which is what makes local development work.

To try it on a phone with an `http://` instance, before setting up HTTPS:

1. Open `chrome://flags/#unsafely-treat-insecure-origin-as-secure` in Chrome.
2. Add the instance's origin, for example `http://192.168.1.10:9999`.
3. Enable the flag and relaunch the browser.

Only do this for your own server.

## Offline mode

When the server cannot be reached, Gamelog keeps working in **read-only** mode. The app opens from a copy kept on the device. The games, their genres, developers, publishers, platforms and covers are as they were the last time the server answered. A strip at the top says the app is offline. Everything that would save a change is disabled: editing, creating, deleting, reordering, the account settings and signing out. The app checks every few seconds whether the server answers again. Nothing is queued to be sent later.

It works in a browser tab and in the installed app, on a phone or a computer. There are a few conditions:

- It needs HTTPS (or `localhost`), like installing the app.
- Each device and browser keeps its own copy. The copy only exists after signing in there at least once while online. Signing out deletes it.
- Browsers may clear site data they consider unused. Gamelog asks for persistent storage, which an installed app usually gets. Without it, Safari clears the data of a site that was not opened for a week.
- Private browsing windows keep nothing.

"Offline" is about the server, not the device. A phone with a working connection that cannot reach a server at home is offline too. The admin account has no library, so it has nothing to read offline.

## Configuration

Everything is configured through environment variables. Each one has a default meant for local development. Only the ones that differ need to be set. See also [`.env.example`](../.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `GAMELOG_DB_HOST` | `127.0.0.1` | MariaDB host |
| `GAMELOG_DB_PORT` | `3306` | MariaDB port |
| `GAMELOG_DB_NAME` | `gamelog` | Database name |
| `GAMELOG_DB_USER` | `gamelog` | User |
| `GAMELOG_DB_PASSWORD` | `gamelog` | Password |
| `GAMELOG_SECURE_COOKIE` | `false` | Mark the session cookie `Secure`. Turn on when served over HTTPS |
| `GAMELOG_SESSION_LIFETIME` | `8760h` | How long a session lasts unused. It renews itself while in use |
| `GAMELOG_ADMIN_PASSWORD` | None | Creates the admin at startup, only on a deployment with no accounts |
| `GAMELOG_PASSWORD_MIN_LENGTH` | `8` | The shortest a new password can be, from 8 to 72. See [Accounts](#accounts) |
| `GAMELOG_IMAGES_DIR` | `/data/images` in the image | Where uploaded images are stored. Each file is named by the sha256 of its bytes |
| `GAMELOG_DELETED_DAYS` | `30` | Days a deleted game, genre, developer, publisher or platform stays in Deleted, on the Account page, before it is deleted for good. `0` keeps it until it is deleted by hand |
| `GAMELOG_IMAGE_MAX_SIDE` | `3840` | Longest side of a stored image, in pixels. A larger image is scaled down. `0` keeps every image at its own size. Any other value must be at least `1200`. See [Stored images](#stored-images) |
| `GAMELOG_IMAGE_MAX_SIZE` | `8` | Largest image upload, in MiB, up to 64 |
| `GAMELOG_MIGRATE` | `true` | Apply pending migrations at startup. Set to `false` to control when the schema changes yourself |
| `GAMELOG_DOCS` | `true` | Serve the interactive API documentation at `/api/docs` |
| `GAMELOG_IGDB_CLIENT_ID` | None | Client ID of a Twitch application, for looking games up on IGDB. See [Game metadata](#game-metadata-igdb) |
| `GAMELOG_IGDB_CLIENT_SECRET` | None | Its client secret. Set both or neither |
| `GAMELOG_IGDB_SEARCH_LIMIT` | `10` | The most games the Identify button offers, from 1 to 500 |
| `GAMELOG_STEAMGRIDDB_API_KEY` | None | A SteamGridDB API key, to search cover images there too. See [Cover image search](#cover-image-search) |
| `GAMELOG_BACKUP_DAILY`, `_WEEKLY`, `_MONTHLY` | `0` | How many scheduled backups of each kind to keep. See [Scheduled backups](#scheduled-backups) |
| `GAMELOG_BACKUP_DIR` | `/data/backups` in the image | Where scheduled backups are stored, in a directory per account |
| `GAMELOG_BACKUP_MAX_SIZE` | `4096` | Largest backup a restore takes, in MiB. `0` takes any size. See [Backups](#backups) |
| `GAMELOG_TRUSTED_PROXIES` | `private_ranges` | The reverse proxies trusted to pass on the client's address in `X-Forwarded-For`, which is used to count failed logins. Addresses or CIDR ranges separated by spaces, or `private_ranges`. See [Accounts](#accounts) |
| `GAMELOG_PORT` | `8080` | Backend port. Inside the image, only Caddy uses it. The container's public port is always 9999 |

The defaults are local development credentials. Change them before deploying anywhere, even behind Tailscale.

## Game metadata (IGDB)

The game form's **Identify** button looks the title up on [IGDB](https://www.igdb.com). It fills in the title, release date, platform, developers and publishers. Empty fields are filled in by default. A field that is already set is only replaced if you choose so. Applying a result also links the game to that IGDB game. A "Linked to IGDB" line under the title opens its IGDB page, and can remove the link. The feature is optional and off by default. Until the deployment has IGDB credentials, the button is disabled and its tooltip says why.

IGDB is run by Twitch. It signs in through a Twitch application:

1. Sign in to the [Twitch developer console](https://dev.twitch.tv/console) with a Twitch account. Twitch first asks for two-factor authentication to be turned on.
2. Register an application. Any name will do. Use `http://localhost` as the OAuth redirect URL, since it is never used. Pick the _Confidential_ client type.
3. Copy its **Client ID** and generate a **Client Secret**. Set them as `GAMELOG_IGDB_CLIENT_ID` and `GAMELOG_IGDB_CLIENT_SECRET`.

The backend trades them for an access token, and renews it when it expires. There is nothing else to maintain. One application serves every account of the deployment. The server needs outbound access to `id.twitch.tv` and `api.igdb.com`. The browser loads the covers next to each result straight from `images.igdb.com`, only to tell the results apart. Nothing from IGDB is stored except the fields you apply and the cover you pick in the [image search](#cover-image-search).

When a developer or publisher is applied, Gamelog remembers which IGDB company it stands for. The next game from the same company is then recognised directly, not guessed from its name. Several IGDB companies can point at the same developer or publisher. For example, "Sony Computer Entertainment" and "Sony Interactive Entertainment" can both be your "Sony". Platforms are remembered the same way, with one difference: one IGDB platform can stand for several of yours. IGDB's PC can be both your "PC" and your "Steam Deck". The one with the most games is suggested. A wrong link can be removed in the developer's, publisher's or platform's edit form. These links are kept in an [export](import-export.md) and in a backup.

A developer or publisher also takes the country IGDB has for its company, shown as a flag. A country set by hand in the edit form is never overwritten. Some developers and publishers may have been linked before Gamelog stored countries. The first time the server starts with IGDB credentials, it looks up their countries once, in the background. None of their games has to be identified again.

## Cover image search

The cover's **Search an image** button looks up the game's title and shows images to pick a cover from. [SteamGridDB](https://www.steamgriddb.com) offers heroes and grids (portrait and landscape). IGDB offers covers and artworks. Each configured source has its own tab. SteamGridDB's tab comes first and is open by default. The button stays disabled until at least one source is configured. For a game identified on IGDB, the images of that game come first. Otherwise, the top match for the title is shown. The other matches are one click away.

- **IGDB** needs nothing beyond the credentials of [Game metadata](#game-metadata-igdb).
- **SteamGridDB** needs an API key. Sign in to SteamGridDB with a Steam account, and open the [API page of your preferences](https://www.steamgriddb.com/profile/preferences/api). Generate a key and set it as `GAMELOG_STEAMGRIDDB_API_KEY`. Animated images and images marked NSFW are left out.

The browser loads the thumbnails straight from IGDB and SteamGridDB, only to choose from. The backend downloads the picked image and stores it like an upload. The library keeps its own copy and never depends on either site afterwards. Uploads are capped at 8 MiB (`GAMELOG_IMAGE_MAX_SIZE`), but a picked image can be up to 32 MiB (some SteamGridDB banners are that large). Every image is reduced the same way as an upload (see [Stored images](#stored-images)). For SteamGridDB, the server needs outbound access to `www.steamgriddb.com` and its image CDN, `cdn2.steamgriddb.com`. For IGDB, it needs `images.igdb.com`. Images are only downloaded from those hosts.

## Accounts

Each account has its own library. Two people on one deployment have two separate libraries in the same process and database. Neither sees the other's games, genres, developers, publishers or platforms.

There are no roles. One account, named `admin`, creates and removes the others. It owns no library. Every other account owns a library, and manages only its own profile and password. There is no self-registration: only the admin creates accounts.

**Invite links.** The admin can create an account without a password. Gamelog then shows a link, only once. The account's owner opens it and chooses a password. The link works for 7 days, and only once. Until then, nobody can sign in to the account, and its username is taken. The Accounts page marks the account as invited. There, New link replaces the link, and the old one stops working. Cancel deletes the account. The token comes after a `#` in the link. Browsers never send that part, so it stays out of server and proxy logs. Only a hash of the token is stored.

**The first run.** While the database has no accounts, the app shows a form to choose the admin password instead of a login screen. The form goes away as soon as any account exists. For an unattended install, set `GAMELOG_ADMIN_PASSWORD` to create the admin at startup instead. The downside is a password stored in a file.

**Passwords** are between 8 and 72 characters. `GAMELOG_PASSWORD_MIN_LENGTH` raises the minimum, up to 72, bcrypt's own limit. The most common passwords are refused too, whatever their case: about 4,000 of them, from a list built into the server, so a password is never sent anywhere. There are no other rules. They apply whenever a password is set, `GAMELOG_ADMIN_PASSWORD` and `-reset-admin-password` included. Existing passwords are not checked.

**Sessions** are a random token in an `HttpOnly` cookie, stored hashed. They last a year by default (`GAMELOG_SESSION_LIFETIME`). They renew themselves while in use, so in practice nobody is ever signed out. Sessions are database rows rather than self-contained tokens, so that they can be revoked. Deleting an account ends its sessions at once. Changing a password ends every session except the one that changed it, and keeps the API tokens. A reset by the admin, or with `-reset-admin-password`, ends every session and revokes the API tokens too. Creating a token asks for the password.

**Failed logins** are slowed down. After five failed attempts for the same username from the same address, the next ones are refused for 30 seconds. The wait doubles with each further failure, up to 15 minutes. A successful login clears the count. A wrong current password, when changing the password or creating an API token, counts as a failed login too. Counts are kept in memory. They are forgotten half an hour after the last failure, or when the container restarts. Failures count against the account, however its name is written: ignoring case, accents and letter widths, the same way accounts are told apart. Renaming an account carries its counts over to the new name.

The admin's **Accounts** page shows which accounts are locked, and until when. Its **Unlock** button lifts the lock from every address. Setting a new password there lifts it too. An admin who is locked out with no open session can wait, sign in from another address, or restart the container.

The address is the one the client connected from, as seen by the Caddy inside the image. Behind another reverse proxy, that is the proxy's own address. The exception is a trusted proxy: Caddy then reads the client's address from its `X-Forwarded-For` header. By default, any private address is trusted, since that is where such a proxy usually is (on the same Docker network, for example). `GAMELOG_TRUSTED_PROXIES` narrows this down to the proxy's own addresses or ranges. Without a trusted proxy, everybody behind it shares one address. The limit then applies per username.

Set `GAMELOG_SECURE_COOKIE=true` on any deployment served over HTTPS. It is off by default because browsers never send a `Secure` cookie over plain `http://`. A Tailscale address is usually reached over plain `http://`, and nobody could log in there.

**Recovery codes.** Every account can generate ten recovery codes in Account → Security. The admin does it on the Accounts page. Generating them asks for the password, and new codes replace the old ones. Delete codes removes them all, for an account that has another way back in, and asks for the password too. On the login screen, "Use a recovery code" asks for the username, a code and a new password, then signs in. Each code works once. Every other session of the account ends. A wrong, used or replaced code, or an unknown username, gets the same answer. It counts against the same failed-login limits as a wrong password. A new password that is too short or too common is refused before the code is checked, and does not count. Codes are stored hashed and are not part of a backup. Without codes, only the admin can set a new password for an account.

**If the admin password is lost**, and there is no recovery code, set a new one from the [server menu](#server-menu). Every session and API token the account had is ended.

## Backups

**Account → Backups** downloads a full backup of your account as a `.zip`. It holds every game, genre, developer, publisher and platform, your profile and preferences, and the covers and profile picture they use. It does not hold the password. The same page restores a backup, replacing what is there, after saving a copy of the account that undoes it. The account keeps its current password, recovery codes and API tokens. A backup covers one account. See [Import and export](import-export.md) for the details.

Before each restore, the account as it was is kept as a backup of its own, under `GAMELOG_BACKUP_DIR` with the scheduled ones, whether or not those are on. The Backups section lists it, ready to download and restore to undo the restore. Only the last one is kept.

A restore takes a backup of up to 4 GiB. A library of a few hundred games with their covers makes backups of about 130 MiB. `GAMELOG_BACKUP_MAX_SIZE` changes the limit, in MiB, and `0` removes it. The list of scheduled backups marks the ones over the limit. A reverse proxy in front of Gamelog may have an upload limit of its own: nginx refuses anything over 1 MB unless `client_max_body_size` is raised. The image's own Caddy has no limit.

To back up a whole deployment, back up both volumes. One is the database (`db-data`, or a `mariadb-dump`). The other is `gamelog-data`, which holds the images.

### Backing up every account by hand

**Back up every account**, in the [server menu](#server-menu), creates the same `.zip` for each account, for example before an update. It works whether or not scheduled backups are on.

Each one is a new file next to the scheduled ones, with the time in its name: `/data/backups/7-martin/gamelog-admin-backup-2026-12-28_10-15-07.zip`. It never replaces another backup. Each account finds its own in **Account → Backups**, under **Made by the admin**.

With scheduled backups off, these files stay until somebody deletes them. With them on, old ones are removed by the same rules as the scheduled ones, but counted apart. So when there are several from one day, only the last one stays.

These backups do not hold the accounts themselves, their passwords or their API tokens. To be able to go back to how a whole deployment was, back up both volumes too.

### Scheduled backups

Gamelog can also create the same `.zip` for every account on its own, once a day. It keeps a history of them. This is off by default. It turns on when any of these is above zero:

| Variable | Default | Meaning |
| --- | --- | --- |
| `GAMELOG_BACKUP_DAILY` | `0` | How many daily backups to keep |
| `GAMELOG_BACKUP_WEEKLY` | `0` | How many weekly backups to keep (ISO weeks, Monday to Sunday) |
| `GAMELOG_BACKUP_MONTHLY` | `0` | How many monthly backups to keep |
| `GAMELOG_BACKUP_DIR` | `/data/backups` in the image | Where they are stored |

For example, to keep the last 7 daily, 4 weekly and 12 monthly backups:

```yaml
environment:
  GAMELOG_BACKUP_DAILY: 7
  GAMELOG_BACKUP_WEEKLY: 4
  GAMELOG_BACKUP_MONTHLY: 12
```

A backup is created when the server starts. After that, the server checks every hour. There is at most one backup per account and day, named by its date: `/data/backups/7-martin/gamelog-backup-2026-10-24.zip`. Each account's directory is its id, followed by its username in lowercase letters and digits (`Martín` becomes `martin`). When nothing of the username is left, the directory is just the id. When the admin renames an account, its directory is renamed too. A failed backup is logged and tried again an hour later. It never stops the server. The admin owns no library, so nothing is backed up for it.

After each backup, old ones are removed. Nothing is stored besides the files themselves. With the example above, a file stays if it is the newest backup of one of these: the last 7 days that have a backup, the last 4 weeks, or the last 12 months. Every other backup is deleted. A server that was down for a while still keeps as many as asked for. Files that are not named like a backup are never touched.

Deleting an account leaves its backups where they are. They are no longer removed. That way, an account deleted by mistake can still be restored onto a new account. Remove its directory once it is no longer needed.

Each file is the same `.zip` the Account page downloads. It is restored the same way, from that account's Account page.

Backups are stored on the `gamelog-data` volume, on the same disk as everything else. To copy them off the machine, sync the directory elsewhere on a schedule of your own. For example, with `rsync` from the host:

```sh
docker compose cp gamelog:/data/backups/. ./gamelog-backups
rsync -a ./gamelog-backups/ backup-host:/srv/gamelog-backups/
```

Any backup tool can also read the volume's directory on the host (restic, Borg, a NAS's own sync and so on).

## Server menu

The image has a menu for the tasks that are done now and then:

```sh
docker compose exec gamelog manage
```

- **Delete unused images** frees the space of the [images nothing uses](#unused-images).
- **Shrink large images** makes the [stored images](#stored-images) lighter. Delete the unused ones first, so that they are not converted for nothing.
- **Back up every account** saves a [backup of each one](#backing-up-every-account-by-hand), next to the scheduled ones.
- **Reset the admin password** is for when it is [lost](#accounts).

The first three say what they are about to do, and ask. The server can keep running meanwhile.

For a script, the two about images are also commands that do not ask:

```sh
docker compose exec -T gamelog /app/server -prune-images
docker compose exec -T gamelog /app/server -normalize-images
```

They log every image they change. With `-dry-run`, they only log what they would do. `-reset-admin-password` reads the new password from stdin.

## Stored images

Covers and profile pictures are stored as JPEG, PNG, WebP or GIF. The format is read from the file's bytes, not from its name. Any other format the backend can read is converted on upload: to JPEG, or to PNG when the image has transparency. In practice, that other format is AVIF. Many websites serve it, even when the saved file ends in `.png`. Restoring a backup converts its images the same way.

An image is also stored no larger than it needs to be:

- An image over 3840 pixels on its longer side is scaled down to that size, a 4K screen's width. `GAMELOG_IMAGE_MAX_SIDE` changes the limit, and `0` removes it.
- A PNG over 1 MiB with no visible transparency becomes a JPEG. It is usually a screenshot or a banner saved losslessly. A PNG drawn in a palette stays a PNG, since a JPEG would blur its flat colours.

Neither happens when the result would be heavier than the original. Anything else is kept byte for byte. An image over 100 million pixels is refused. The server decodes a few images at a time, to scale them down or to make thumbnails. It never holds more than 100 million decoded pixels at once, about 400 MiB.

Images uploaded before these rules existed may still be AVIF under another name. They may also be far larger than any view shows, which makes every backup heavier. **Shrink large images**, in the [server menu](#server-menu), brings them in line with the limit `GAMELOG_IMAGE_MAX_SIDE` sets.

Each converted image gets a new name. The games and accounts that used it switch to the new file. The old file and its thumbnails are deleted. A JPEG, PNG, WebP or GIF that only had the wrong name is renamed, never re-encoded. Running it again with nothing left to convert changes nothing. Older backups keep the images as they were, so only the next backups are lighter.

### Unused images

An image is stored as soon as it is uploaded, before its game or account is saved. Nothing deletes it afterwards. Replacing or removing a cover leaves the file behind. So does discarding a form after an upload. **Delete unused images**, in the [server menu](#server-menu), deletes the images that no game or account uses.

Each image is checked against the game covers and account pictures of every account. The same bytes are one file, whoever uploaded them. A deleted game's cover counts as used until the game is deleted for good. An unused image is deleted with its thumbnails. Thumbnails of images that are already gone are deleted too. Images from the last hour are kept, used or not. One of them may be in a form that is still open, or in a backup being restored. Running it again with nothing left to delete changes nothing.

A backup only holds the images its games and account use. Pruning never removes an image a backup would need.
