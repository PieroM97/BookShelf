# BookShelf on a home server, updated by itself

This folder runs BookShelf on a Linux home server with Docker, reached only through Tailscale, and installs every
new release of this fork by itself.

- **Where it runs:**
  - the container `bookshelf`, from `ghcr.io/pierom97/bookshelf:<version>`;
  - listening on `127.0.0.1:3030`;
  - published to the tailnet by `tailscale serve` at `https://<machine>.<tailnet>.ts.net:8444`.
- **Configuration:** `/mnt/data/app-configs/bookshelf/`, holding `docker-compose.yml`, `.env` (root, 600), `failed`
  and, only while an update is under way, `updating`.
- **Data:** `/mnt/data/bookshelf/`:
  - `data/`: the database, and the app's own backups in `data/backups/`;
  - `covers/`, `ebooks/`, `photos/`, `audiobooks/`, `logs/`;
  - `pre-update/`: the updater's database copies.
- **Updates:**
  - `bookshelf-update.timer` runs `bookshelf-update.service` every 10 minutes (:07, :17, …) and catches up after the
    server was off;
  - the updater itself is `/usr/local/lib/bookshelf/bookshelf-update.mjs`.

## Install

Needs Docker with compose v2, Node 22 or newer at `/usr/bin/node`, and Tailscale. From the laptop:

```bash
scp -r deploy <user>@<server>:bookshelf-deploy
```

```bash
ssh -t <user>@<server> 'sudo bash ~/bookshelf-deploy/install.sh --origin https://<machine>.<tailnet>.ts.net:8444'
```

**What `install.sh` does:**
1. creates the system user `bookshelf` and the folders;
2. writes `.env`, with a fresh `SESSION_SECRET` that is never printed and the latest release, or the one given
   with `--version X.Y.Z`;
3. installs the updater and its units;
4. starts the container and waits for `/health`;
5. publishes it with `tailscale serve` (port 8444, or `--tailscale-port N`);
6. turns the timer on.

When `notify-failed@.service` exists (the photo backup's phone alerts), a failed update also reaches the phone.

**Then, in the browser:**
1. create the admin account;
2. turn on scheduled backups in Admin › Backup.

## How an update goes

1. A release `vX.Y.Z` of `PieroM97/BookShelf` is newer than `BOOKSHELF_VERSION` in `.env`.
2. `docker pull` of that image. The Docker workflow builds it a couple of minutes after the release; until then
   the updater simply tries again next time. An hour after the release it fails instead, and the phone alert
   follows: the build probably failed.
3. The container stops cleanly, and the database (`bookshelf.sqlite`, plus `-wal`/`-shm` if any) is copied to
   `pre-update/<time>-<old version>/`. The 3 newest copies are kept. From here until the verdict, `updating`
   names both versions and the copy.
4. `BOOKSHELF_VERSION=X.Y.Z`, `docker compose up -d`, then up to 5 minutes for `/health` to answer with `X.Y.Z`.
   The app applies its database changes while starting.
5. **It answers:** the old images are removed and the phone gets "BookShelf aggiornato".
6. **It does not:**
   - the previous version comes back with the database copy;
   - `X.Y.Z` goes into `failed` and is never tried again (a newer release is);
   - the service ends in failure, and the phone alert follows.

It never goes to an older version, even when the latest release on GitHub is older than the running one.

**When a run stops halfway** (the server was switched off, or systemd stopped it), the next run finds `updating`
and deals with it first:
- when the switch had not happened yet, it starts the old version again and carries on;
- otherwise it checks the new version: it finishes the update if that version answers, and rolls it back if not.

**Logs:**

```bash
journalctl -u bookshelf-update -n 50 --no-pager
```

```bash
sudo docker logs bookshelf --tail 100
```

**Check now, without waiting for the timer:**

```bash
sudo systemctl start bookshelf-update.service
```

## By hand

- **Try a failed release again:** remove its line from `/mnt/data/app-configs/bookshelf/failed`.
- **Go back to a version:**
  1. `cd /mnt/data/app-configs/bookshelf && sudo docker compose stop`;
  2. if the newer version changed the database, copy the files of the right `pre-update/` folder into
     `/mnt/data/bookshelf/data/`, removing any `bookshelf.sqlite-wal`/`-shm` first;
  3. set `BOOKSHELF_VERSION` in `.env`, add the newer version to `failed`, and run `sudo docker compose up -d`.
- **After a change in `deploy/`:** copy the folder again and rerun `install.sh`. `.env` and the data stay as they
  are.
- **Another port:** set `HOST_PORT` in `.env`, then give the updater the same port:

  ```bash
  sudo systemctl edit bookshelf-update.service
  ```

  In the editor, add:

  ```ini
  [Service]
  Environment=HEALTH_URL=http://127.0.0.1:<port>/health
  ```

  Then point `tailscale serve` at the new port.
