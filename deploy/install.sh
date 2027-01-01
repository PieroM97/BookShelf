#!/usr/bin/env bash
# Installs BookShelf on the home server, or reinstalls its files after a change in deploy/ (see README.md).
# Run as root from a copy of this folder:
#   sudo bash install.sh --origin https://<machine>.<tailnet>.ts.net:8444 [--version X.Y.Z] [--tailscale-port 8444]
# Safe to run again: an existing .env and all the data are kept (--origin and --version only matter the first time).
set -euo pipefail

SRC=$(cd "$(dirname "$0")" && pwd)
CONFIG_DIR=/mnt/data/app-configs/bookshelf
LIB_DIR=/usr/local/lib/bookshelf
UNIT_DIR=/etc/systemd/system
REPO=PieroM97/BookShelf
ORIGIN=
VERSION=
TS_PORT=8444

usage() {
	echo "usage: sudo bash install.sh --origin https://<machine>.<tailnet>.ts.net:8444 [--version X.Y.Z] [--tailscale-port 8444]" >&2
	exit 2
}
die() {
	echo "install.sh: $*" >&2
	exit 1
}

while [[ $# -gt 0 ]]; do
	[[ $# -ge 2 ]] || usage
	case $1 in
		--origin) ORIGIN=$2 ;;
		--version) VERSION=$2 ;;
		--tailscale-port) TS_PORT=$2 ;;
		*) usage ;;
	esac
	shift 2
done

# --- Checks, before anything changes ---------------------------------------------------------------------------
[[ $EUID -eq 0 ]] || die "run it as root (sudo)"
for cmd in docker node tailscale curl openssl; do
	command -v "$cmd" >/dev/null || die "$cmd is missing"
done
docker compose version >/dev/null 2>&1 || die "docker compose (v2) is missing"
[[ $TS_PORT =~ ^[0-9]+$ ]] || die "--tailscale-port must be a number"
[[ -z $VERSION || $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "--version must be X.Y.Z (without the v)"
if [[ ! -f $CONFIG_DIR/.env ]]; then
	[[ -n $ORIGIN ]] || usage
	[[ $ORIGIN =~ ^https://[^/]+$ ]] || die "--origin must be https://<host>[:port], without a path"
fi

# Where port $TS_PORT of tailscale serve goes now: empty when free.
serve_target() {
	tailscale serve status --json 2>/dev/null | node -e '
		let s = "";
		process.stdin.on("data", (c) => (s += c)).on("end", () => {
			const web = (s.trim() ? JSON.parse(s) : {}).Web || {};
			for (const [hostPort, v] of Object.entries(web)) {
				if (hostPort.endsWith(":" + process.argv[1])) {
					console.log(((v.Handlers || {})["/"] || {}).Proxy || "something else");
					return;
				}
			}
		});' "$TS_PORT"
}

latest_release() {
	curl -fsSL -H 'Accept: application/vnd.github+json' -H 'User-Agent: bookshelf-install' \
		"https://api.github.com/repos/$REPO/releases/latest" |
		node -e '
			let s = "";
			process.stdin.on("data", (c) => (s += c)).on("end", () => {
				const m = /^v(\d+\.\d+\.\d+)$/.exec(JSON.parse(s).tag_name || "");
				if (!m) process.exit(1);
				console.log(m[1]);
			});'
}

env_value() { sed -n "s/^$1=//p" "$CONFIG_DIR/.env" | tail -n 1; }

# --- The user and .env ---------------------------------------------------------------------------------------
if ! id -u bookshelf >/dev/null 2>&1; then
	useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin bookshelf
	echo "created the system user bookshelf"
fi
BUID=$(id -u bookshelf)
BGID=$(id -g bookshelf)

install -d -m 755 "$CONFIG_DIR"
if [[ ! -f $CONFIG_DIR/.env ]]; then
	[[ -n $VERSION ]] || VERSION=$(latest_release) || die "could not read the latest release of $REPO"
	secret=$(openssl rand -hex 32)
	# Line by line with builtins only: the secret never shows up in a command line or in the output.
	(
		umask 077
		while IFS= read -r line || [[ -n $line ]]; do
			case $line in
				BOOKSHELF_VERSION=*) line="BOOKSHELF_VERSION=$VERSION" ;;
				SESSION_SECRET=*) line="SESSION_SECRET=$secret" ;;
				ORIGIN=*) line="ORIGIN=$ORIGIN" ;;
				PUID=*) line="PUID=$BUID" ;;
				PGID=*) line="PGID=$BGID" ;;
			esac
			printf '%s\n' "$line"
		done <"$SRC/env.example" >"$CONFIG_DIR/.env"
	)
	unset secret
	echo "created $CONFIG_DIR/.env"
else
	echo "keeping $CONFIG_DIR/.env"
	[[ -z $VERSION ]] || echo "note: --version ignored, the existing .env says which version runs"
fi
chown root:root "$CONFIG_DIR/.env"
chmod 600 "$CONFIG_DIR/.env"

VERSION=$(env_value BOOKSHELF_VERSION)
HOST_PORT=$(env_value HOST_PORT)
HOST_PORT=${HOST_PORT:-3030}
DATA_DIR=$(env_value DATA_DIR)
DATA_DIR=${DATA_DIR:-/mnt/data/bookshelf}

target=$(serve_target)
if [[ -n $target && $target != "http://127.0.0.1:$HOST_PORT" ]]; then
	die "port $TS_PORT of tailscale serve already goes to $target: pick another one with --tailscale-port"
fi

# --- Folders and files ---------------------------------------------------------------------------------------
install -d -m 755 -o "$BUID" -g "$BGID" "$DATA_DIR"
for dir in data covers ebooks photos audiobooks logs; do
	install -d -m 750 -o "$BUID" -g "$BGID" "$DATA_DIR/$dir"
done
install -d -m 700 -o root -g root "$DATA_DIR/pre-update"

install -m 644 "$SRC/docker-compose.yml" "$CONFIG_DIR/docker-compose.yml"
install -d -m 755 "$LIB_DIR"
install -m 644 "$SRC/bookshelf-update.mjs" "$LIB_DIR/bookshelf-update.mjs"
install -m 644 "$SRC/bookshelf-update.service" "$SRC/bookshelf-update.timer" "$UNIT_DIR/"
if [[ -f $UNIT_DIR/notify-failed@.service ]]; then
	install -d -m 755 "$UNIT_DIR/bookshelf-update.service.d"
	cat >"$UNIT_DIR/bookshelf-update.service.d/phone-alerts.conf" <<'EOF'
# Same drop-in as the photo backup's phone-alerts.conf: a failure sends a message to the phone, the next success
# after it sends "risolto".
[Unit]
OnFailure=notify-failed@%n.service
OnSuccess=notify-ok@%n.service
EOF
	echo "phone alerts on for bookshelf-update"
fi
systemctl daemon-reload

# --- Start ---------------------------------------------------------------------------------------------------
COMPOSE=(docker compose -f "$CONFIG_DIR/docker-compose.yml")
"${COMPOSE[@]}" pull -q
"${COMPOSE[@]}" up -d
echo "waiting for BookShelf $VERSION to answer (up to 5 minutes)..."
up=
for _ in $(seq 150); do
	body=$(curl -fsS --max-time 5 "http://127.0.0.1:$HOST_PORT/health" 2>/dev/null || true)
	if [[ $body == *'"status":"ok"'* && $body == *"\"version\":\"$VERSION\""* ]]; then
		up=1
		break
	fi
	sleep 2
done
[[ -n $up ]] || die "BookShelf $VERSION does not answer on 127.0.0.1:$HOST_PORT — look at: docker logs bookshelf"
echo "BookShelf $VERSION is running"

if [[ -z $target ]]; then
	tailscale serve --bg --https="$TS_PORT" "http://127.0.0.1:$HOST_PORT" >/dev/null
	echo "tailscale serve: port $TS_PORT → http://127.0.0.1:$HOST_PORT"
else
	echo "tailscale serve: port $TS_PORT already goes to BookShelf"
fi

systemctl enable --now bookshelf-update.timer >/dev/null 2>&1
echo "bookshelf-update.timer on: $(systemctl show -p NextElapseUSecRealtime --value bookshelf-update.timer)"

cat <<EOF

Done. Still to do, in the browser at $(env_value ORIGIN):
  1. create the admin account (setup page);
  2. Admin › Backup: turn on scheduled backups (they go to $DATA_DIR/data/backups).
EOF
