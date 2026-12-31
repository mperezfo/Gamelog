#!/bin/sh
# Starts an image of Gamelog with an empty database and waits for it to
# answer. An image can be built and still not start: a mistake in
# entrypoint.sh or in the Caddyfile only shows here.
#
# Usage: scripts/check-image.sh IMAGE

set -eu

image=$1
name=gamelog-check-$$

cleanup() {
	docker rm -fv "$name" "$name-db" >/dev/null 2>&1 || true
	docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# Tries a command once a second, for as long as the container it needs runs.
wait_for() {
	container=$1 seconds=$2
	shift 2
	while [ "$seconds" -gt 0 ]; do
		if docker exec "$container" "$@" >/dev/null 2>&1; then
			return
		fi
		if [ "$(docker inspect -f '{{.State.Running}}' "$container")" = false ]; then
			break
		fi
		sleep 1
		seconds=$((seconds - 1))
	done
	docker logs "$container" >&2
	# Once more, for what it says.
	docker exec "$container" "$@" >/dev/null || true
	echo "$image: no answer from $container, whose log is above" >&2
	exit 1
}

docker network create "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" \
	-e MARIADB_DATABASE=gamelog -e MARIADB_USER=gamelog -e MARIADB_PASSWORD=gamelog \
	-e MARIADB_RANDOM_ROOT_PASSWORD=true mariadb:11.4 >/dev/null
wait_for "$name-db" 60 healthcheck.sh --connect --innodb_initialized

# Named, for one built for another platform to start without a warning.
platform=$(docker image inspect -f '{{.Os}}/{{.Architecture}}' "$image")
docker run -d --name "$name" --network "$name" --platform "$platform" \
	-e GAMELOG_DB_HOST="$name-db" -e GAMELOG_DB_PASSWORD=gamelog "$image" >/dev/null
# Both through Caddy: the backend, and the frontend it serves itself. An
# emulated platform takes its time.
wait_for "$name" 120 curl -fsS --fail-early http://127.0.0.1:9999/api/health http://127.0.0.1:9999/

echo "$image ($platform) starts and answers"
