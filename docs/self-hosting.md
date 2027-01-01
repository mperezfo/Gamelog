# Self-hosting

[`Dockerfile`](../Dockerfile) builds a single image with everything the app needs except a database. Inside it, Caddy serves the frontend's static build and passes `/api/*` on to the Go backend. [`entrypoint.sh`](../entrypoint.sh) starts both. The image listens on port 9999.

## Image

Images are published to `ghcr.io/mperezfo/gamelog` for `linux/amd64` and `linux/arm64`:

| Tag | What it is |
| --- | --- |
| `latest` | The most recent release |
| `1.2.3`, `1.2`, `1` | A release, or the most recent one in that minor or major line |
| `edge` | The current state of `main`, unreleased |

Use a major version (`1`) to get fixes and features without breaking changes. Use an exact version to decide yourself when to update.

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

Save the file as `compose.yaml`, replace both `change-me` values with the same password, and start Gamelog with `docker compose up -d`.

The `db` healthcheck is not only for monitoring: Gamelog needs it to start. MariaDB takes a few seconds before it accepts connections. With `condition: service_healthy`, `gamelog` waits for that. Without it, `gamelog` starts too early, cannot connect and crashes.

The `gamelog-data` volume holds the covers, the profile pictures and the [backups](#backups) made by the server. Back it up along with the database.

In the container, Gamelog runs as the user `gamelog` (UID 1000), not as root. When the container starts, it makes this user the owner of the files that belong to root in `/data`, such as those from an older version. It does the same in `GAMELOG_IMAGES_DIR` and `GAMELOG_BACKUP_DIR`, if they are other folders. There are three cases to take into account:

- **Files copied in by hand** may belong to another user. The container does not change their owner, and Gamelog may not be able to read or replace them. Change it yourself: `docker compose exec gamelog chown -R gamelog: /data/images`.
- **A network folder** may not allow the container to change the owner of its files. Mount an SMB folder with `uid=1000,gid=1000`. For an NFS folder, change the owner of the files to `1000:1000` on the NFS server. If Gamelog cannot write to a folder, the container stops, and its log names the folder.
- **With `cap_drop: ALL`** in the compose file, the container needs four capabilities to change the owner of the files, switch to the user `gamelog` and stop cleanly:

  ```yaml
  cap_drop:
    - ALL
  cap_add:
    - CHOWN
    - KILL
    - SETGID
    - SETUID
  ```

To update a deployment:

```sh
docker compose pull && docker compose up -d
```

Pending database migrations run at startup. There is no extra step.

## Behind a reverse proxy

Gamelog usually runs behind a reverse proxy, such as Traefik or nginx-proxy-manager. Remove the `ports:` mapping and add `gamelog` to the Docker network of the proxy. Then point the proxy at port 9999.

Gamelog counts failed logins for each username and client IP address, and it gets that address from the proxy. By default, Gamelog trusts any proxy with a private address. `GAMELOG_TRUSTED_PROXIES` limits this to the proxies you list (see [Accounts](#accounts)).

### Traefik

This example assumes that Traefik is already connected to a Docker network called `proxy`:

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
  # Private: only gamelog and db use it, to reach each other.
  backend:

volumes:
  gamelog-data:
  db-data:
```

`gamelog` needs both networks. The reverse proxy reaches `gamelog` through `proxy`, and `gamelog` reaches `db` through `backend`. A service that lists `networks:` no longer joins Compose's default network. Without `backend`, `gamelog` cannot find `db`, and the logs show `lookup db: no such host`.

Replace `gamelog.example.com` with the real hostname. Replace `letsencrypt` with the certresolver your Traefik instance defines.

### Caddy

With your own Caddy and a static Caddyfile, `gamelog` needs no labels. Use the Compose file of the Traefik example without the `labels:` block, and put Caddy on the same `proxy` network. Then add a site block to the Caddyfile that forwards requests to the `gamelog` service:

```
gamelog.example.com {
	reverse_proxy gamelog:9999
}
```

## Installing as an app

Gamelog can be installed as an app. On a phone, use the browser's **Add to Home Screen** option. Some browsers call it **Install app**. The app then opens in its own window, without the browser's address bar.

Serve Gamelog over **HTTPS** for this (see the reverse proxy examples above). From a plain `http://` page, Chrome only adds a shortcut that opens in a browser tab. The one exception is `http://localhost`, for local development.

To try it on a phone with an `http://` instance, before setting up HTTPS:

1. Open `chrome://flags/#unsafely-treat-insecure-origin-as-secure` in Chrome.
2. Add the instance's origin, for example `http://192.168.1.10:9999`.
3. Enable the flag and relaunch the browser.

Only do this for your own server.

## Offline mode

When the server cannot be reached, Gamelog still opens, in **read-only** mode. Each device keeps a copy of the library: the games, their covers, and the genres, developers, publishers and platforms. The copy is from the last time the server answered. A strip at the top says that the app is offline.

The app goes offline when the connection keeps failing for 5 seconds, or when the server does not respond for 30 seconds. A slow connection or a short interruption is not enough.

Games and the rest of the library cannot be edited, created, deleted or reordered. The account settings and signing out are disabled too. Changes cannot be made offline and sent later. The app checks every few seconds whether the server answers again. Press the strip to check at once.

Offline mode works in a browser tab and in the installed app, on a phone or a computer. There are a few conditions:

- Offline mode needs HTTPS (or `localhost`), like installing the app.
- Each browser on each device keeps its own copy. To have one, sign in there once while the server can be reached. Signing out deletes the copy.
- A browser may delete the data of a site it considers unused. Gamelog asks the browser to keep the data, and browsers usually agree to this for an installed app. If the browser refuses, the data can be lost. For example, Safari deletes the data of a site that has not been opened for a week.
- Private browsing windows keep nothing.

"Offline" is about the server, not the device. For example, a phone with a good connection is offline too when it cannot reach a server at home. The admin account has no library, so it has nothing to read offline.

## Editing in several places

An account can be open in several tabs and on several devices at once. An [AI assistant](api.md#mcp) can edit the library too. When a game is saved, only the fields that were changed are saved. For example, if the score is changed on a phone and the notes on a computer, both changes are kept.

If the same field is changed in two places, the last save wins. Gamelog does not warn about it, and the earlier value is lost.

Changes made elsewhere do not appear in an open game at once. They appear the next time the app loads the library from the server, for example when the connection comes back. The fields being edited keep what was typed.

Genres, developers, publishers and platforms work differently: saving one saves all of its fields, including those that were not changed.

## Configuration

Everything is configured through environment variables. The defaults are meant for local development, so check which variables need a different value on your server, and set only those. See also [`.env.example`](../.env.example).

| Variable | Default | Purpose |
| --- | --- | --- |
| `GAMELOG_DB_HOST` | `127.0.0.1` | MariaDB host |
| `GAMELOG_DB_PORT` | `3306` | MariaDB port |
| `GAMELOG_DB_NAME` | `gamelog` | Database name |
| `GAMELOG_DB_USER` | `gamelog` | User |
| `GAMELOG_DB_PASSWORD` | `gamelog` | Password |
| `GAMELOG_SECURE_COOKIE` | `false` | Mark the session cookie `Secure`. Turn on when served over HTTPS |
| `GAMELOG_SESSION_LIFETIME` | `8760h` | How long a session lasts. When less than half of this time is left, the next visit renews it |
| `GAMELOG_ADMIN_PASSWORD` | None | Creates the admin at startup, only on a deployment with no accounts |
| `GAMELOG_PASSWORD_MIN_LENGTH` | `8` | Minimum length of a new password, in characters. It can be from 8 to 72. See [Accounts](#accounts) |
| `GAMELOG_IMAGES_DIR` | `/data/images` in the Docker image | Where uploaded images are stored. Each file is named after the SHA-256 hash of its contents |
| `GAMELOG_DELETED_DAYS` | `30` | Days a deleted game, genre, developer, publisher or platform stays in Deleted, on the Account page, before it is deleted for good. `0` keeps it until it is deleted by hand |
| `GAMELOG_IMAGE_MAX_SIDE` | `3840` | Longest side of a stored image, in pixels. A larger image is scaled down. `0` turns this off. Any other value must be at least `1200`. See [Stored images](#stored-images) |
| `GAMELOG_IMAGE_MAX_SIZE` | `8` | Largest image upload, in MiB, up to 64 |
| `GAMELOG_MIGRATE` | `true` | Apply pending database migrations at startup. With `false`, they wait until you start the server with `true` |
| `GAMELOG_DOCS` | `true` | Serve the interactive API documentation at `/api/docs` |
| `GAMELOG_IGDB_CLIENT_ID` | None | Client ID of a Twitch application, for looking games up on IGDB. See [Game metadata](#game-metadata-igdb) |
| `GAMELOG_IGDB_CLIENT_SECRET` | None | Its client secret. Set both or neither |
| `GAMELOG_IGDB_SEARCH_LIMIT` | `10` | Maximum number of games that a search on IGDB returns, from 1 to 500, both for the **Identify** button and for AI assistants. See [Game metadata](#game-metadata-igdb) |
| `GAMELOG_STEAMGRIDDB_API_KEY` | None | A SteamGridDB API key, to search cover images there too. See [Cover image search](#cover-image-search) |
| `GAMELOG_BACKUP_DAILY`, `_WEEKLY`, `_MONTHLY` | `0` | How many scheduled backups of each kind to keep. See [Scheduled backups](#scheduled-backups) |
| `GAMELOG_BACKUP_DIR` | `/data/backups` in the Docker image | Where scheduled backups are stored, in a directory per account |
| `GAMELOG_BACKUP_MAX_SIZE` | `4096` | Largest backup that can be restored, in MiB. `0` means no limit. See [Backups](#backups) |
| `GAMELOG_TRUSTED_PROXIES` | `private_ranges` | The reverse proxies trusted to pass on the client's address in `X-Forwarded-For`, which is used to count failed logins. Addresses or CIDR ranges separated by spaces, or `private_ranges`. See [Accounts](#accounts) |
| `GAMELOG_PORT` | `8080` | Backend port. Inside the image, only Caddy and the health check use it. The container's public port is always 9999 |

The default database password is for local development. Change it before deploying anywhere, even behind Tailscale.

## Game metadata (IGDB)

The **Identify** button in a game's panel looks up the title on [IGDB](https://www.igdb.com), an online database of video games, and shows the games it finds. When you apply one of these results, Gamelog fills in the title, the release date, the platform, the developers and the publishers. By default, it only fills in the empty fields. You choose whether to replace the others.

When you apply a result and save the game, the game is also linked to that IGDB game. From the line "Linked to IGDB" under the title, you can open the IGDB page or remove the link.

Identify is optional and off by default. The button stays disabled until the server has IGDB credentials.

IGDB belongs to Twitch, so its credentials are those of a Twitch application:

1. Sign in to the [Twitch developer console](https://dev.twitch.tv/console) with a Twitch account. Twitch first asks for two-factor authentication to be turned on.
2. Register an application, with any name. Use `http://localhost` as the OAuth redirect URL, since Gamelog never uses it. Pick the _Confidential_ client type.
3. Copy its **Client ID** and generate a **Client Secret**. Set them as `GAMELOG_IGDB_CLIENT_ID` and `GAMELOG_IGDB_CLIENT_SECRET`.

There is nothing else to maintain: the server gets its access tokens with these credentials and renews them. One Twitch application serves every account on the server. The server needs outbound access to `id.twitch.tv` and `api.igdb.com`.

Each result shows a small cover, to tell the games apart. The browser loads those covers straight from `images.igdb.com`, and Gamelog does not store them. It stores the fields you apply, the cover you pick in the [image search](#cover-image-search), and which game, platforms and companies of IGDB they are linked to. It also stores the names of the games, companies and platforms that each search returns.

When you apply the developers or the publishers of a result, Gamelog links each one to its IGDB company. From then on, Gamelog recognises them in other results by that link, instead of guessing from the name. Several IGDB companies can be linked to the same developer or publisher. For example, "Sony Computer Entertainment" and "Sony Interactive Entertainment" can both be your "Sony".

Gamelog links platforms the same way, with one difference: one IGDB platform can be linked to several of yours. For example, IGDB's PC can be both your "PC" and your "Steam Deck". Gamelog then suggests the one with the most games.

To remove a wrong link, edit the developer, the publisher or the platform. The links are part of an [export](import-export.md) and of a backup.

A developer or a publisher also gets the country of its IGDB company, shown as a flag. A country you set by hand is never replaced. Developers and publishers linked before Gamelog stored countries get theirs too: the server looks them up once, the first time it starts with IGDB credentials.

## Cover image search

The cover's **Search for an image** button looks up the game's title and shows images to pick a cover from. [SteamGridDB](https://www.steamgriddb.com) has wide banners (it calls them heroes) and covers (it calls them grids). IGDB has covers and artworks. Each source has its own tab, and SteamGridDB's opens first. The button stays disabled until the server has credentials for at least one of the two.

For a game linked to IGDB, the IGDB tab shows the images of that game. In any other case, a tab shows those of the best match for the title. The other matches are one click away.

- **IGDB** uses the same credentials as [Game metadata](#game-metadata-igdb).
- **SteamGridDB** needs an API key. Sign in to SteamGridDB with a Steam account, and open the [API page of your preferences](https://www.steamgriddb.com/profile/preferences/api). Generate a key and set it as `GAMELOG_STEAMGRIDDB_API_KEY`. Animated images and images marked NSFW are left out.

The browser loads the previews in the search straight from IGDB and SteamGridDB. When you pick an image, the server downloads the full image and stores it like an upload. The library then has its own copy, and does not depend on either site. An [AI assistant](api.md#mcp) can choose a cover too. The server then downloads the previews as well, to show them to the assistant.

The server can download a picked image of up to 32 MiB, even if the limit for uploads (`GAMELOG_IMAGE_MAX_SIZE`) is lower, because some SteamGridDB banners are over that limit. If the limit for uploads is higher than 32 MiB, it applies to these downloads too. After the download, the server reduces large images, as explained in [Stored images](#stored-images). A file over the limit for uploads is scaled down to 3840 pixels even with `GAMELOG_IMAGE_MAX_SIDE` set to `0`. The reduced file has to be within the limit for uploads.

The server only downloads images over HTTPS from `images.igdb.com` and from the subdomains of `steamgriddb.com`. It needs outbound access to `images.igdb.com` for IGDB, and to `www.steamgriddb.com` and `cdn2.steamgriddb.com` for SteamGridDB.

## Accounts

Each account has its own library. Two people can share one server, and neither sees the other's games, genres, developers, publishers or platforms.

The `admin` account creates and deletes the others. It has no library of its own. Every other account has a library, and cannot see or change any other account. Nobody can create an account without the admin.

**Invite links.** The admin can create an account without a password. Gamelog then shows a link, only once. The owner of the account opens the link and chooses a password. The link works only once, and expires after 7 days. Until it is used, nobody can sign in to the account.

The Accounts page marks such an account as invited. **New link** makes a new link, and the old one stops working. **Cancel invite** deletes the account.

The secret part of the link comes after a `#`. Browsers never send that part to a server, so it does not appear in the logs of the server or the proxy. The server only stores its hash.

**The first run.** While the database has no accounts, the app shows a form to choose the admin password instead of the sign-in page. For an unattended install, set `GAMELOG_ADMIN_PASSWORD` instead: the server then creates the admin when it starts. The downside is a password stored in a file.

**Passwords** must have at least 8 characters. `GAMELOG_PASSWORD_MIN_LENGTH` raises the minimum. The maximum is 72 bytes: a plain letter, digit or symbol takes one byte, and an accented letter takes two. Gamelog also refuses about 4,000 very common passwords, in upper or lower case. The list is part of the server, so no password is sent anywhere. These rules apply every time a password is set, including with `GAMELOG_ADMIN_PASSWORD` and from the [server menu](#server-menu). When these rules change, passwords that already exist are not checked again.

**Sessions** last a year by default (`GAMELOG_SESSION_LIFETIME`). When less than half of that time is left, the next visit renews the session for the full time. With the default, a browser that opens Gamelog every few months stays signed in. A session is a random token in an `HttpOnly` cookie, and the server only stores its hash.

These actions end the sessions of an account:

- Deleting the account ends all of them.
- Changing the password ends all of them except the current one. The account's API tokens, which let other programs use the account, keep working.
- Signing in with a recovery code (explained below) ends all of them except the session it starts.
- A new password set by the admin ends all of them, and revokes the API tokens.
- Resetting the admin password from the [server menu](#server-menu) ends all the sessions of the admin account.

**Failed logins** are limited. After five failed attempts for the same username from the same IP address, Gamelog refuses the next ones for 30 seconds. The wait doubles with each new failure, up to 15 minutes. A successful login resets the count. A wrong password also counts when the app asks for the password again, for example to create an API token.

The counts are kept in memory. They are forgotten half an hour after the last failure, or when the container restarts. A username written with different capital letters or accents counts as the same account. Renaming an account keeps its count.

The admin's **Accounts** page shows which accounts are locked, and until when. **Unlock** lifts the lock for every address. Setting a new password for the account lifts it too. If the admin account itself is locked, wait, sign in from another address, or restart the container.

Behind a reverse proxy, every connection comes from the proxy. Gamelog then reads the client's address from the `X-Forwarded-For` header, but only if it trusts the proxy.

By default, Gamelog trusts any proxy with a private address, such as one on the same Docker network. `GAMELOG_TRUSTED_PROXIES` limits this to the addresses or ranges you list. When the proxy is not trusted, everybody behind it has the same address, so the count is only per username.

Set `GAMELOG_SECURE_COOKIE=true` on any server used over HTTPS. The setting is off by default because browsers do not send a `Secure` cookie over plain `http://`. With it on, nobody could sign in at a plain `http://` address, such as a Tailscale one.

**Recovery codes.** A recovery code gives access to an account when its password is lost. Every regular account can generate ten codes in **Account → Security**. The admin account generates its own codes on the Accounts page. New codes replace the old ones, and **Delete codes** deletes them all. Generating and deleting codes both ask for the password.

On the sign-in page, **Use a recovery code** asks for the username, a code and a new password. Gamelog then signs you in, and ends every other session of the account. Each code works once.

A wrong code and an unknown username get the same answer, and both count as a failed login. A new password that is too short or too common does not count, because it is refused before the code is checked. The server only stores the hash of each code. Codes are not part of a backup. Without a code, only the admin can set a new password for an account.

**If the admin password is lost** and there is no recovery code, set a new one from the [server menu](#server-menu). This ends every session of the admin account.

## Backups

**Account → Backups** downloads a full backup of your account as a `.zip`. The file has every game, genre, developer, publisher and platform. It also has your profile, your preferences, your covers and your profile picture. The password, the recovery codes and the API tokens are not included. See [Import and export](import-export.md) for the details.

The same page restores a backup, which replaces what the account has. The password, the recovery codes, the API tokens and everything in **Account → Deleted** stay as they are.

Before each restore, Gamelog saves a copy of the account in `GAMELOG_BACKUP_DIR`, even with scheduled backups off. The page lists the copy as **Before the last restore**. Restore that copy to undo the restore. Only the last copy is kept.

The largest backup that can be restored is 4 GiB. A few hundred games with their covers make a backup of about 130 MiB. `GAMELOG_BACKUP_MAX_SIZE` changes the limit, in MiB, and `0` removes it. The list of scheduled backups marks the ones over the limit. A reverse proxy in front of Gamelog may have its own limit for uploads. For example, nginx refuses anything over 1 MB until you raise `client_max_body_size`. The Caddy inside the image has no limit.

To back up a whole server, back up both volumes: `db-data` for the database (or a `mariadb-dump`), and `gamelog-data` for the images.

### Backing up every account by hand

The [server menu](#server-menu) has an option to back up every account, for example before an update. It creates the same `.zip` for each account. This works with scheduled backups on or off.

The files go next to the scheduled backups, with the time in their name: `/data/backups/7-martin/gamelog-admin-backup-2026-12-28_10-15-07.zip`. Making a backup never replaces a file that is already there. Each user finds theirs in **Account → Backups**, under **Made by the admin**.

With scheduled backups off, these files stay until somebody deletes them. With scheduled backups on, Gamelog deletes the old files, following the settings in [Scheduled backups](#scheduled-backups). It counts these files and the scheduled backups separately. It also keeps only the last file of each day, if you back up several times on the same day.

These files do not include the accounts themselves, with their passwords and API tokens. To be able to restore a whole server, back up both volumes as well.

### Scheduled backups

Gamelog can also back up every account once a day, and keep a history of those backups. This is off by default. To turn it on, give at least one of the first three variables of this table a value greater than zero:

| Variable | Default | Meaning |
| --- | --- | --- |
| `GAMELOG_BACKUP_DAILY` | `0` | How many daily backups to keep |
| `GAMELOG_BACKUP_WEEKLY` | `0` | How many weekly backups to keep (ISO weeks, Monday to Sunday) |
| `GAMELOG_BACKUP_MONTHLY` | `0` | How many monthly backups to keep |
| `GAMELOG_BACKUP_DIR` | `/data/backups` in the Docker image | Where they are stored |

For example, to keep the last 7 daily, 4 weekly and 12 monthly backups:

```yaml
environment:
  GAMELOG_BACKUP_DAILY: 7
  GAMELOG_BACKUP_WEEKLY: 4
  GAMELOG_BACKUP_MONTHLY: 12
```

The server makes a backup when it starts. After that, it checks every hour whether today's backup is missing. There is at most one backup per account per day, with the date in its name: `/data/backups/7-martin/gamelog-backup-2026-10-24.zip`.

Each account has its own directory. The name of the directory is the account's id, followed by its username in lowercase letters and digits. For example, `Martín` with the id 7 becomes `7-martin`. If the username has no letters or digits that can be used, the name is only the id. When the admin renames an account, Gamelog renames its directory too.

If a backup fails, the server logs it, keeps running and tries again an hour later. The admin account has no library, so it has no backups.

After each backup, Gamelog deletes the old ones. With the example above, it keeps the newest backup of each of the last 7 days, the last 4 weeks and the last 12 months. Days, weeks and months without a backup do not count. That way, a server that was off for a while still keeps as many backups as you asked for. Gamelog never touches a file whose name is not that of a backup.

Deleting an account does not delete its backups. That way, an account deleted by mistake can be brought back. Copy the newest `.zip` from the directory of the old account to your computer, and create a new account. Then sign in to the new account and restore the file in **Account → Backups**. Delete the directory yourself when you no longer need it.

To restore a scheduled backup, download it from **Account → Backups** and restore it on the same page.

Backups are stored on the `gamelog-data` volume, on the same disk as everything else. To keep a copy on another machine, copy the directory on a schedule of your own. For example, with `rsync` from the host:

```sh
docker compose cp gamelog:/data/backups/. ./gamelog-backups
rsync -a ./gamelog-backups/ backup-host:/srv/gamelog-backups/
```

A backup tool such as restic or Borg can also read the directory of the volume on the host.

## Server menu

The image has a menu for occasional tasks:

```sh
docker compose exec gamelog manage
```

- **Delete unused images** frees the space of the [images that nothing uses](#unused-images).
- **Shrink large images** reduces the size of the [stored images](#stored-images). Delete the unused ones first, so that Gamelog does not convert them for nothing.
- **Back up every account** makes a [backup of each account](#backing-up-every-account-by-hand).
- **Reset the admin password** sets a new password for the admin account. Use it [if the current one is lost](#accounts).

Each of the first three options says what it is going to do, and asks before doing it. The server can keep running meanwhile. After images are shrunk, a browser tab that was already open may not show some covers until you [reload it](#stored-images).

The two image tasks can also run from a script, without any questions:

```sh
docker compose exec -T gamelog /app/server -prune-images
docker compose exec -T gamelog /app/server -normalize-images
```

These commands log every image they change. Add `-dry-run` to only log what they would change. A script can also set a new admin password with `-reset-admin-password`, which reads the password from stdin.

## Stored images

Covers and profile pictures are stored as JPEG, PNG, WebP or GIF. An AVIF image is converted when it is uploaded: to PNG if it has transparency, and to JPEG if not. Many websites serve AVIF images, even when the saved file ends in `.png`. Gamelog looks at the contents of the file, not at its name. Restoring a backup converts its images the same way.

Large images are also reduced:

- An image over 3840 pixels on its longer side is scaled down to that size, the width of a 4K screen. The result is a JPEG, or a PNG if the image has visible transparency. `GAMELOG_IMAGE_MAX_SIDE` changes the limit, and `0` removes it.
- A PNG over 1 MiB that does not need to be scaled down becomes a JPEG if it has no visible transparency. Such a file is usually a screenshot or a banner. A PNG with a palette (a fixed list of up to 256 colours) stays a PNG, since a JPEG would blur its flat colours.

If the result would be a larger file than the original, Gamelog keeps the original. AVIF images are the exception: they are always converted. An image that does not need to be converted or reduced is stored exactly as it was uploaded. An image over 100 million pixels is refused.

Reducing images and making thumbnails takes memory. The server only works on a few images at a time, which takes up to about 400 MiB. A single image near the limit of 100 million pixels can take up to four times that. The server then works on that image alone.

Images uploaded to an older version of Gamelog may still be AVIF, or much larger than needed. They make every backup larger. **Shrink large images**, in the [server menu](#server-menu), applies the rules above to them.

Each converted image gets a new name. Gamelog updates the games and accounts that use the image, and deletes the old file and its thumbnails. An image that only had the wrong extension is renamed, not converted. The backups you already have keep the old images, so only the next ones are smaller.

A browser tab opened before the conversion still has the old names, so it may not show some covers until you reload it. You can still change games and your profile in that tab: every game keeps its cover, and your account keeps its picture.

### Unused images

An image is stored as soon as it is uploaded, before its game or account is saved. The file stays when you replace or remove the cover, or when you close the form without saving. **Delete unused images**, in the [server menu](#server-menu), deletes the images that no game or account uses.

Gamelog checks the games and the profile pictures of every account, since two accounts may use the same file. The cover of a deleted game counts as used until the game is deleted for good. The thumbnails of a deleted image are deleted too.

Images from the last hour are kept, used or not. One of them may be in a form that is still open, or in a backup that is being restored.

Backups are not affected: they only include images in use.
