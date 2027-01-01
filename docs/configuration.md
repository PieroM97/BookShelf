This page covers environment variables, volumes, running behind a reverse proxy and installing without Docker.

## Environment Variables

These are the variables in the compose file and `.env.example`. Everything else (email, providers, sign-up, Audiobookshelf, single sign-on) is configured inside the app.

| Variable | Required | Default | Description |
|---|---|---|---|
| `SESSION_SECRET` | Yes | - | Random string for session encryption, at least 32 characters. Also encrypts stored Audiobookshelf keys. Generate with `openssl rand -hex 32` |
| `ORIGIN` | Yes | http://localhost:3000 | Your server's public URL, exactly as people type it, e.g. `https://bookshelf.example.com`. Decides whether cookies are marked secure (https) and is used for links BookShelf shows, such as the emergency sign-in URL |
| `TRUSTED_ORIGINS` | No | - | Extra addresses allowed to send changes with a signed-in session, comma-separated, e.g. `https://books.example.org,http://nas:3000`. Needed only when a browser reaches BookShelf through an address that is neither `ORIGIN` nor the host name it sees in the request (for example a proxy that rewrites the host). Changes from any other site, port or subdomain are refused with "Cross-site request refused" |
| `PORT` | No | 3000 | Server port (in Compose, the host port that maps to 3000) |
| `DATABASE_PATH` | No | /data/bookshelf.sqlite | SQLite database location |
| `PUID` / `PGID` | No | 1000 | User/group ID for file permissions |
| `APP_TIMEZONE` | No | America/Toronto | IANA timezone for calendar days: automatic reading dates, streaks, heatmap days and year/month roll-over. Set this, not `TZ`. An invalid value logs a warning and falls back to the default |
| `NODE_ENV` | No | production | Leave as `production` for a real install |
| `BODY_SIZE_LIMIT` | No | 500M (in the compose file) | Largest upload accepted. The framework default (512KB) is too small for ebooks |
| `LOG_DIR` | No | /logs | Where application logs are written |
| `COVERS_PATH` / `EBOOKS_PATH` | No | ./data/covers, ./data/ebooks | Cover and ebook folders for a manual install (the Docker image uses the volume paths below) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | No | - | Email for password resets and verification. You can set these in **Admin → Settings → Email** instead; when they are set here, the environment wins |
| `DISABLE_WHATS_NEW` | No | - | Set to `true` to never show admins the "What's New" popup after an update |
| `UMAMI_SNIPPET` | No | - | An analytics script tag, e.g. `<script defer src="https://cloud.umami.is/script.js" data-website-id="…"></script>`, added to every page. It gets the page's script nonce, and the addresses in its `src` and `data-host-url` may receive its data. Leave unset for no analytics |

!!! note "Configured in the app, not here"
    Audiobookshelf is set up in **Admin → Settings → Integrations** (the old `ABS_URL` variable is no longer used). Single sign-on providers are set up in **Admin → Settings → SSO**.

### Finding Your UID/GID

```bash
id -u  # Shows your UID
id -g  # Shows your GID
```

## Volume Mappings

BookShelf keeps its data in these container paths:

| Container Path | Purpose | Compose Volume |
|---|---|---|
| `/data` | SQLite database, plus backups in `/data/backups`: the automatic pre-upgrade copies and the archives from **Admin → Settings → Backups** | bookshelf_data |
| `/logs` | Application logs | bookshelf_logs |
| `/app/static/covers` | Book cover images | bookshelf_covers |
| `/app/static/ebooks` | Uploaded ebook files | bookshelf_ebooks |
| `/app/static/photos` | Author and narrator photos | bookshelf_photos |
| `/app/bookdrop` | BookDrop auto-import folder (optional) | a host folder, e.g. `./bookdrop` |

Audiobooks are not stored by BookShelf. They live in [Audiobookshelf](listening.md), which BookShelf links to.

## Reverse Proxy & HTTPS

Put BookShelf behind a reverse proxy for HTTPS, then set `ORIGIN` to the https address. With an `https://` origin, session cookies are marked secure; with `http://` (for example a LAN IP) they are not, so plain-HTTP access on your home network still works.

Pages are sent with a Content-Security-Policy: scripts run only from BookShelf itself (or the analytics snippet above), and pages can only be framed by BookShelf. A proxy that injects its own scripts into pages (some "optimisers" and login portals do) will see them blocked.

Sign-in limits count failed attempts per visitor address. A proxy on the same machine or network (a private or loopback address) is recognised by itself: BookShelf takes the visitor's address from the last `X-Forwarded-For` entry, the one your proxy adds. `X-Forwarded-For` sent by anyone else is ignored. If your proxy reaches BookShelf from a public address, or sits behind another proxy, set the adapter's `ADDRESS_HEADER=X-Forwarded-For` and `XFF_DEPTH` (the number of proxies) instead.

### Nginx

```nginx
server {
    listen 443 ssl;
    server_name bookshelf.example.com;

    # ssl_certificate / ssl_certificate_key here

    client_max_body_size 500M;

    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

!!! warning "Important"
    Update `ORIGIN` in your .env to match your domain: `ORIGIN=https://bookshelf.example.com`. A mismatch breaks single sign-on callbacks. If saving anything fails with "Cross-site request refused", your proxy passes on a different host name than the one in the browser: forward the original `Host` header, or add the address to `TRUSTED_ORIGINS`.

### Traefik

```yaml
labels:
  - "traefik.enable=true"
  - "traefik.http.routers.bookshelf.rule=Host(`bookshelf.example.com`)"
  - "traefik.http.routers.bookshelf.entrypoints=websecure"
  - "traefik.http.routers.bookshelf.tls.certresolver=letsencrypt"
  - "traefik.http.services.bookshelf.loadbalancer.server.port=3000"
```

Pass `X-Forwarded-For` through: BookShelf uses it to rate limit sign-in attempts per address.

## Manual Installation

For local development or custom deployments:

### Prerequisites

- Node.js 22 and npm
- Git

### Steps

```bash
# 1. Clone repository
git clone https://github.com/iamernie/BookShelf.git
cd BookShelf

# 2. Install dependencies
npm install

# 3. Create environment file
cp .env.example .env
# Edit .env with your settings

# 4. Build the application
npm run build

# 5. Start the server
npm start
```

For development with hot-reload:

```bash
npm run dev
```

Access at **http://localhost:5173** (Vite dev server)
