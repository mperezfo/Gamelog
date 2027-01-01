#!/bin/sh
# Runs the two processes the image bundles: the Go backend and Caddy, which
# serves the frontend and reverse-proxies /api/* to the backend (see
# Caddyfile). Both are expected to run forever, so if either one exits (a
# crash, a database that was not ready yet), the container exits too,
# rather than leaving the other running on its own (Caddy reverse-proxying to
# a backend that is no longer there, say). That way `restart: unless-stopped`
# brings the whole container back up instead of it limping along half-alive.
#
# Polling with kill -0 rather than `wait -n`: this shell reaps a finished
# background job on its own before a script line gets a chance to wait for it,
# and if that happens to the only job still running, `wait -n` blocks forever
# waiting for a SIGCHLD that already fired.
#
# On a stop signal, both are asked to stop and waited for before this script
# exits: once it is gone the container is, and every process still in it is
# killed outright, a backend finishing its in-flight requests included.
#
# The container starts as root, which only hands the folders of the data over
# to the user `gamelog` and starts this script again as that user. One started
# as another user already (`user:` in the compose file) skips it.
#
# With `cap_drop: ALL`, root has no special access to the folders of other
# users. Once a folder belongs to `gamelog`, only `gamelog` can write to it.

fail() {
	echo "gamelog: $1" >&2
	exit 1
}

# Tried for real: on a network folder, the permissions can say otherwise.
writable() {
	probe=$(su-exec gamelog mktemp "$1/.write-test-XXXXXX" 2>/dev/null) && su-exec gamelog rm "$probe"
}

if [ "$(id -u)" = 0 ]; then
	su-exec gamelog true ||
		fail 'cannot switch to the user gamelog. With cap_drop: ALL, allow the capabilities SETUID, SETGID, CHOWN and KILL (cap_add in the compose file).'

	for dir in /data "$GAMELOG_IMAGES_DIR" "$GAMELOG_BACKUP_DIR"; do
		[ -n "$dir" ] || continue
		su-exec gamelog mkdir -p "$dir" 2>/dev/null || mkdir -p "$dir"
		# What an older version wrote as root. Anything of another user stays
		# as it is, such as the files of a database kept in the same folder.
		# The contents of a folder change owner before the folder itself:
		# afterwards, root may not be able to open it.
		find "$dir/" -depth -user root -exec chown -h gamelog: {} + 2>/dev/null
		writable "$dir" || chown gamelog: "$dir" 2>/dev/null
		writable "$dir" ||
			fail "cannot write to $dir. It has to belong to the user 1000: change its owner with chown -R 1000:1000 on the host or, if it is a network folder, on the server that shares it."
	done

	exec su-exec gamelog "$0" "$@"
fi

/app/server &
server_pid=$!

caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
caddy_pid=$!

trap 'kill -TERM "$server_pid" "$caddy_pid" 2>/dev/null; wait "$server_pid" "$caddy_pid"; exit 143' INT TERM

while kill -0 "$server_pid" 2>/dev/null && kill -0 "$caddy_pid" 2>/dev/null; do
	sleep 1
done

kill -TERM "$server_pid" "$caddy_pid" 2>/dev/null
exit 1
