This page covers installing BookShelf, creating the first admin account, updating and fixing common problems.

## Installation Methods

BookShelf can be installed in several ways:

### Docker Compose

- Recommended. Persistent volumes, a `.env` file, and one command to update.

### Docker

- A single `docker run` command if you don't use Compose.

### Manual

- For development or custom deployments with Node.js 22.

### Home server, updated by itself

- A Linux server with Docker, reached through Tailscale: the [`deploy/` folder](https://github.com/PieroM97/BookShelf/tree/main/deploy) installs BookShelf and then every new release by itself, going back to the previous version (and its database) if the new one does not start.

## Docker Compose Setup

The image is published as `ghcr.io/pierom97/bookshelf:latest`. This is the quickest way to a permanent install.

### 1. Create a Directory and Download the Compose File

```bash
mkdir bookshelf && cd bookshelf
curl -O https://raw.githubusercontent.com/PieroM97/BookShelf/main/docker-compose.yml
```

Or write `docker-compose.yml` yourself. This is the same file, trimmed to what BookShelf uses today:

```yaml
services:
  bookshelf:
    image: ghcr.io/pierom97/bookshelf:latest
    container_name: bookshelf
    restart: unless-stopped
    ports:
      - "${PORT:-3000}:3000"
    environment:
      - SESSION_SECRET=${SESSION_SECRET:?SESSION_SECRET is required}
      - NODE_ENV=${NODE_ENV:-production}
      - PORT=3000
      - ORIGIN=${ORIGIN:-http://localhost:3000}
      # - APP_TIMEZONE=America/Toronto
      - BODY_SIZE_LIMIT=500M
      - PUID=${PUID:-1000}
      - PGID=${PGID:-1000}
      - DATABASE_PATH=/data/bookshelf.sqlite
      - LOG_DIR=/logs
    volumes:
      - bookshelf_data:/data
      - bookshelf_logs:/logs
      - bookshelf_covers:/app/static/covers
      - bookshelf_ebooks:/app/static/ebooks
      - bookshelf_photos:/app/static/photos
      # Optional: a host folder for BookDrop auto-import
      # - ./bookdrop:/app/bookdrop
    healthcheck:
      test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://localhost:3000/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s

volumes:
  bookshelf_data:
  bookshelf_logs:
  bookshelf_covers:
  bookshelf_ebooks:
  bookshelf_photos:
```

### 2. Create the Environment File

```bash
cat > .env << EOF
SESSION_SECRET=$(openssl rand -hex 32)
ORIGIN=http://localhost:3000
PUID=$(id -u)
PGID=$(id -g)
EOF
```

!!! warning "Keep SESSION_SECRET long and stable"
    It must be at least 32 characters and not an example value; `openssl rand -hex 32` gives you 64. BookShelf also uses it to encrypt each member's Audiobookshelf key, so if you change it later everyone has to reconnect their Audiobookshelf account.

### 3. Start BookShelf

```bash
docker compose up -d
```

### 4. View Logs

```bash
docker compose logs -f
```

!!! success "That's it!"
    Open **http://localhost:3000** and the setup wizard will guide you through creating your account.

## Docker Run (One Command)

If you don't use Compose:

```bash
docker run -d \
  --name bookshelf \
  --restart unless-stopped \
  -p 3000:3000 \
  -v bookshelf_data:/data \
  -v bookshelf_logs:/logs \
  -v bookshelf_covers:/app/static/covers \
  -v bookshelf_ebooks:/app/static/ebooks \
  -v bookshelf_photos:/app/static/photos \
  -e SESSION_SECRET=$(openssl rand -hex 32) \
  -e ORIGIN=http://localhost:3000 \
  -e DATABASE_PATH=/data/bookshelf.sqlite \
  -e LOG_DIR=/logs \
  -e BODY_SIZE_LIMIT=500M \
  ghcr.io/pierom97/bookshelf:latest
```

!!! note "Write the secret down"
    The command above generates a new `SESSION_SECRET` every time you run it. When you recreate the container to update, pass the same value again, or signed-in sessions end and Audiobookshelf connections have to be made again.

## First Admin Account

The first time you open BookShelf, the setup wizard runs:

1. **Welcome and Database Check**

    The wizard checks the database. Migrations run automatically on startup, and BookShelf writes a backup of the database before any schema change.

2. **Create the Admin Account**

    - Username, email and password (first and last name are optional)
    - This account is an admin and is marked as email-verified, so you can sign in straight away even before email is set up

3. **Configure the Rest in the App**

    Library name, sign-up rules, email, metadata providers, Audiobookshelf and the rest live in **Settings**, under the admin headings (Users, Library, Services, System). See the [Administration](admin.md) for every page.

New installs start with six reading statuses (**Unread, Done, Current, Next, On Hold, DNF**) and four series statuses (**Ongoing, Finished, Parked, DNF**).

## Updating BookShelf

### Docker Compose

```bash
docker compose pull
docker compose up -d
```

### Docker

```bash
docker pull ghcr.io/pierom97/bookshelf:latest
docker stop bookshelf
docker rm bookshelf
# Run your docker run command again, with the same SESSION_SECRET
```

!!! note "Data Safety"
    Your data is kept in volumes. Database migrations run automatically on startup, and BookShelf writes a copy of the database to `/data/backups` before changing the schema. Read the [changelog](https://github.com/PieroM97/BookShelf/blob/main/CHANGELOG.md) before a big jump: some releases have an "Upgrading" note with a one-time step. Admins also see a banner in the app when a new release is out.

## Troubleshooting

### Can't Access BookShelf

**Check if container is running:**

```bash
docker ps
```

**Check logs:**

```bash
docker logs bookshelf
```

Compose refuses to start without `SESSION_SECRET`; check that your `.env` file is in the same folder as `docker-compose.yml`.

### Sign-in works on localhost but not through my domain

`ORIGIN` must match the address in the browser exactly, including `https://` and any port. Update `.env` and run `docker compose up -d`.

### Permission Issues

Make sure PUID/PGID match your user:

```bash
id -u && id -g
```

Update your `.env` file and restart.

### Database Errors

Look at the logs first (`docker compose logs`). Migrations run on every start, so a restart is often enough:

```bash
docker compose restart
```

If you need to go back, the automatic backup taken before the upgrade is in `/data/backups`. See [How do I restore a backup?](faq.md#data-backups-privacy)

## Next Steps

Now that BookShelf is running:

- [Add your first books](library.md#adding-books)
- [Connect Audiobookshelf](listening.md)
- [Set up your e-reader](e-readers.md)
- [Check the FAQ](faq.md)
