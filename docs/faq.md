This page answers common questions about BookShelf.

## General

### What is BookShelf?

BookShelf is a self-hosted web application for managing your personal book library. It helps you organize books, track reading and listening, and read ebooks, all from your own server, for one person or a household.

### Why self-host instead of using Goodreads?

**Benefits of self-hosting:**

- **Privacy** - Your data stays on your server
- **Control** - You decide who has an account and what they can do
- **No ads** - Clean interface without distractions
- **Ebook reader** - Read books directly in app
- **E-reader sync** - KOReader, Kobo and OPDS
- **Audiobooks** - Pairs with your own Audiobookshelf server

You can still import from Goodreads and keep both!

### Is it free?

Yes! BookShelf is open source and released under the MIT License. You only pay for hosting (your own server or cloud provider).

### What's the difference between V1 and V2?

V2 is a complete rewrite with:

- Modern tech stack (SvelteKit, TypeScript)
- Better performance and UX
- Smart Shelves (Magic Shelves)
- Enhanced ebook reader
- Improved statistics and heatmap
- Multi-user libraries

A V1 database can be used: migrations run automatically on startup to update the schema.

## Installation & Setup

### What are the system requirements?

**Minimal:**

- 512MB RAM
- 1GB storage (plus space for ebooks)
- Docker support (recommended), or Node.js 22 for a manual install

**Recommended:**

- 1GB+ RAM
- 10GB+ storage
- Linux server

### Can I run it on a Raspberry Pi?

The published image is built for 64-bit x86 (amd64). On an ARM board such as a Raspberry Pi, build the image yourself (in `docker-compose.yml`, replace the `image:` line with `build: .` inside a clone of the repository) or use the [manual installation](configuration.md#manual-installation).

### Do I need a domain name?

No, you can access via:

- `http://localhost:3000` (local machine)
- `http://<server-address>:3000` (LAN IP)

Set `ORIGIN` to the address you actually use. With an `http://` origin, sign-in works over plain HTTP on your network. Single sign-on providers usually require a real https address for the callback.

### How do I enable HTTPS / use a reverse proxy?

Use a reverse proxy like:

- **Nginx Proxy Manager** (easiest, GUI-based)
- **Traefik** (Docker-native)
- **Caddy** (auto HTTPS with Let's Encrypt)

Then set `ORIGIN=https://bookshelf.example.com` and restart. Three things matter:

- `ORIGIN` must match the browser address exactly, or forms and single sign-on fail
- Allow large uploads (e.g. `client_max_body_size 500M;` in Nginx) for ebooks
- Pass `X-Forwarded-For`, which BookShelf uses to rate limit sign-in attempts

See [Reverse proxy and HTTPS](configuration.md#reverse-proxy-https) for examples.

### Can I access it from outside my home?

Yes, options include:

1. **Reverse proxy with HTTPS** and port forwarding
2. **VPN** (Tailscale, WireGuard) - more secure
3. **Cloudflare Tunnel** - no port forwarding needed
4. **Cloud hosting** (DigitalOcean, AWS, etc.)

!!! danger ""
    **Don't expose port 3000 directly to internet without HTTPS!**

### How do I update, and is it safe?

```bash
docker compose pull
docker compose up -d
```

Migrations run on startup, and BookShelf copies the database to `/data/backups` before changing the schema. Admins see a banner in the app when a new release is out, and a "What's New" popup after updating.

Before a big jump, read the [changelog](https://github.com/PieroM97/BookShelf/blob/main/CHANGELOG.md): some releases have an "Upgrading" note with a one-time step, for example running **Verify & Add Hashes** for KOReader, or turning the Audiobookshelf sync back on. Take your own backup first (see [Data, Backups & Privacy](#data-backups-privacy)).

### Which timezone does BookShelf use for "today"?

The one in `APP_TIMEZONE` (an IANA name such as `Europe/London`; default `America/Toronto`). It decides automatic start and finish dates, streaks, heatmap days and when the year rolls over. Set `APP_TIMEZONE`, not `TZ`.

## Signing In

### Can I sign in with Authentik, Keycloak, Google or GitHub?

Yes, through OpenID Connect. Add a provider in **Admin → Settings → SSO → Manage SSO Providers** with its issuer URL, client ID and client secret, and register `https://bookshelf.example.com/auth/oidc/callback` as the redirect URI in the provider. There are no environment variables for it; `ORIGIN` just has to be your real address. Full steps are in [Signing in](signing-in.md#single-sign-on-openid-connect).

### What happens to my existing account when I add single sign-on?

Nothing changes until you use it. The first time you sign in through a provider whose email matches your account, BookShelf asks for your BookShelf password once to link them. You can also link it yourself from **Account & settings → Security → Connected Accounts**. Accounts are never merged automatically, and your password keeps working unless an admin turns password sign-in off.

### Can new people get an account just by signing in with the provider?

Only if the provider has **Auto-create users** on. Then the first sign-in creates the account with the provider's default role; admin approval still applies if it's on. You can limit a provider to one group with **Required group**.

### Can I turn off passwords entirely?

Yes, once at least one provider is enabled and your own account is linked to it. Save the **emergency sign-in URL** from the Password sign-in panel somewhere safe: it brings the password form back for 15 minutes if your identity provider is down. E-reader OPDS catalogs keep using email and password either way.

## Using BookShelf

### How do I add books?

Multiple ways:

1. **Add Book with Lookup** - fetch metadata from Google Books, Open Library, Audible, Hardcover or ComicVine
2. **Scan barcode** - read the ISBN on the back cover with a phone or webcam camera (live over HTTPS, from a photo over http)
3. **Manual entry** - fill out the form
4. **CSV import** - from Goodreads or a spreadsheet
5. **Audible import** - from your library page saved as HTML
6. **BookDrop** - drop ebook files in a folder
7. **Public library** - add a book someone already shared
8. **Audiobookshelf sync** - audiobooks arrive on their own

### What happened to the Goodreads and Amazon metadata providers?

They were removed because both sites block requests from servers. Goodreads CSV import still works. The providers today are Google Books, Open Library, Audible, Hardcover and ComicVine.

### What ebook formats are supported?

- **EPUB** - Reflowable ebooks (best supported)
- **PDF** - Documents and fixed-layout books
- **CBZ** - Comic books and manga

### Can I read books on my e-reader?

Yes, three ways. KOReader and Kobo sync are set up under **Account & settings → Devices**:

- **KOReader sync** - progress syncs between KOReader and BookShelf
- **OPDS** - browse and download at `/opds` from KOReader, Moon+ Reader, Calibre and similar apps
- **Kobo sync** - BookShelf acts as your Kobo's sync server; tag books **kobo** to send them

Devices only see books that are in your own library. See [E-Readers](e-readers.md).

### Does KOReader change my reading status?

No. A KOReader push updates your progress and last-read date, never your status. Mark the book Done yourself when you finish.

### Can I read on my phone?

Yes. The web interface is responsive, and the reader supports tapping the page edges and swiping. Use your browser's "Add to Home Screen" to install BookShelf as an app. There is no separate native app; for an app experience on a phone or tablet, KOReader or another OPDS reader works too. Reading and editing need a connection to your server.

### How do Smart Shelves work?

Smart Shelves (Magic Shelves) are dynamic - they auto-update based on rules you set.

**Example:** "5-Star Sci-Fi"

- Genre = Science Fiction
- Rating = 5 stars
- Sort by: Date Read

Any book you can see that matches appears automatically. Date rules can use "Today", so "release date after Today" makes an upcoming-books shelf.

### Can multiple people use one instance?

Yes. Each person has their own library and their own status, rating, notes and progress, even on a book they share with others. Roles (admin, librarian, member, viewer, guest) decide what each person can do. See [Members and Roles](sharing.md#members-and-roles).

### How are "similar books" determined?

The book page lists the rest of the series and more by the same author in strips of their own. **You might also like** covers the rest of your library: books sharing the genre or tags, ranked by the genre first and then the number of shared tags, with the ones you haven't read first.

After them, the same strip adds up to 8 books you don't have yet, marked *Not in your library*, when an admin has switched on Hardcover with an API key (Admin → Settings → Metadata). BookShelf finds the book on Hardcover (by ISBN, else by title and author, translations included) and picks books whose genres and moods, as Hardcover readers tagged them, are closest to it, a little ahead when more people read them. Books you can already open, other books in the same series or by the same authors, and further volumes of another series (you get its first volume) are left out. Tap a cover to open it on Hardcover, or **+** to add it to your library with the status Next (or Wishlist, if your library has it). The list is saved for 30 days per book; changing a book's title, ISBN or authors looks again.

## Listening

### Can I track audiobooks?

Yes, through [Audiobookshelf](https://www.audiobookshelf.org). BookShelf no longer stores or plays audio files itself. An admin links the Audiobookshelf server in **Admin → Settings → Integrations**; linked books get Listen and Play buttons, audiobook details, and your listening progress. You can still track any audiobook by hand with an audio format and a narrator.

### Does listening progress count as reading progress?

For your status, yes, once you connect your own Audiobookshelf account and turn on **Sync my listening**: 5 minutes or more of listening moves the book to Current, and finishing it moves it to Done, which then counts toward goals and stats like any finished book. Listening time shows on the heatmap under **Listening** (or **All**). Without your own connection, nothing you listen to changes your shelf.

### Why didn't a book I listened to show up on my shelf?

- Only listening after you connected counts. Use **Add what I've already listened to** for earlier listening.
- Listening sync runs inside the library sync, so an admin needs **Sync library items** on with a schedule other than Off.
- A book that is only in someone else's personal library is left alone; your Audiobookshelf card counts these without naming them. If the owner promotes it to the public library, the next sync delivers your listening.
- A DNF or On Hold you set stays until you listen to the book again.

### Does BookShelf change anything in Audiobookshelf?

Never your progress or finished flags. The only thing it writes is blank metadata: if a linked item has no series (and, with **Fill blank authors and narrators**, no author or narrator), BookShelf fills it in. Anything already set in Audiobookshelf is left alone.

### The Play button shows a blank frame

Play embeds the Audiobookshelf player, which needs the Audiobookshelf server's "allow iframe" setting turned on. Until then, use **Open in Audiobookshelf**.

## Public Library & Sharing

### What happens when a book is removed from the public library?

Un-sharing (admins only) makes the book personal to its owner again, but everyone who already added it keeps it in their library, with their notes, status and progress. The book only disappears from someone's library if it is deleted, or if they remove it themselves. The same goes for a public book the listening sync added for you.

### If I add a public book, do I see other people's ratings and notes?

No. Your status, rating, notes, dates and position are yours alone, and so are theirs. Notes on series, authors and narrators are personal too.

### Can others see my library?

Your personal books are private unless you:

1. Promote a book to the public library
2. Share your library with someone under **Account & settings → Sharing → Library Sharing**
3. Create a widget (it shows only what that widget is for, and only while an admin has widgets turned on)

Admins can manage every book on the server. Member email addresses are visible only to admins.

## Troubleshooting

### I forgot my admin password

If email is set up, use "Forgot password?" on the sign-in page. Otherwise reset it from the command line (passwords need at least 8 characters):

```bash
# Docker Compose
docker compose exec bookshelf node scripts/reset-password.js admin@example.com 'new-password'

# Manual installation
node scripts/reset-password.js admin@example.com 'new-password'
```

If password sign-in is turned off, use your saved emergency sign-in URL to reach the password form.

### Books aren't showing up after import

**Check:**

1. Import completed successfully (check notifications)
2. No filters applied (clear all filters)
3. You're on the right tab: your own library or the public library
4. Check Admin → Data Cleanup for duplicates

### I can see a book but can't open it

Reading needs the book in your own library. Click **Add and read**. If the book was shared with you and the share was removed, your notes stay but the file won't open until it is shared again. Guests can't open ebook files at all.

### Covers not downloading

**Possible causes:**

- Network issue (check internet connection)
- API rate limits (Google Books' shared quota runs out often; add your own Google Books API key)
- Provider is down (try a different provider)
- Invalid ISBN (verify ISBN is correct)

**Solution:** Admin → Settings → Metadata - enable several providers. Upload a cover by hand as a fallback.

### KOReader doesn't sync a book

1. The book must be in your library (or be public, in which case the first push adds it)
2. Sync must be on in **Account & settings → Devices → KOReader Sync**, and the device must use **Login**, not Register
3. An admin should run **Verify & Add Hashes** (Admin → Settings → Storage) after upgrading
4. If the file on the device differs from the one in BookShelf, link the entry by hand from the KOReader Sync card

### Ebook won't open in reader

**Check:**

1. File format is supported (EPUB, PDF, CBZ)
2. File isn't corrupted (try opening in another app)
3. File uploaded completely (check file size, and `BODY_SIZE_LIMIT` / your proxy's upload limit)
4. Browser JavaScript is enabled

**Try:** Re-upload the file, try different browser, check browser console for errors.

### Permission errors in Docker

**Issue:** Can't write files, database locked, etc.

**Solution:** Set PUID/PGID to match your user:

```bash
id -u  # Your UID
id -g  # Your GID
```

Update `.env` file:

```env
PUID=1000
PGID=1000
```

Apply it: `docker compose up -d`

### Database error after update

Migrations run automatically on every start. Check the logs for the specific error:

```bash
docker compose logs bookshelf
```

**If it won't start:**

1. Go back to the previous image tag
2. Restore the database from your backup, or from the automatic one in `/data/backups` (see below)
3. Report the issue with the log output

## Data, Backups & Privacy

### Where is my data stored?

Everything is stored locally on your server:

- **Database:** SQLite file in `/data` (`bookshelf.sqlite`), with automatic pre-upgrade copies in `/data/backups`
- **Covers:** `/app/static/covers`
- **Ebooks:** `/app/static/ebooks`
- **Logs:** `/logs`

BookShelf contacts other servers only for:

- Metadata lookups and covers (when you fetch them), and the Audible series check if an admin schedules it
- Your Audiobookshelf server, if linked
- ntfy notifications (if turned on)
- Checking GitHub for a newer release (once a day)

### How do I back up my data?

**Admin → Settings → Backups** writes one `.tar.gz` with the database, covers, photos and, if you want them, the ebooks, while BookShelf keeps running. It can also back up on a schedule and keep the last few. Download the archives or copy `/data/backups` somewhere else. See [Backups and Restore](admin.md#backups-and-restore).

To do it by hand instead, a full backup is the `/data` folder (the SQLite database) plus the covers, photos and ebooks folders. The database runs in WAL mode, so copy it while BookShelf is stopped, or copy `bookshelf.sqlite` together with any `bookshelf.sqlite-wal` and `-shm` files.

```bash
# Stop, copy everything out, start again
docker compose stop bookshelf
mkdir -p backup-$(date +%F)
docker compose cp bookshelf:/data backup-$(date +%F)/data
docker compose cp bookshelf:/app/static/covers backup-$(date +%F)/covers
docker compose cp bookshelf:/app/static/ebooks backup-$(date +%F)/ebooks
docker compose start bookshelf
```

Run it from cron for scheduled backups. The CSV and JSON exports are handy for spreadsheets but are not a full backup: they hold one person's view, not users, settings or other people's data.

Keep your `.env` file with the backup. Without the same `SESSION_SECRET`, stored Audiobookshelf keys can't be read and everyone has to reconnect.

### How do I restore a backup?

For an archive from **Admin → Settings → Backups**: click **Restore** next to it (or upload it first), then restart BookShelf when the banner asks. BookShelf checks the archive and backs up the current library before anything changes. See [Restoring](admin.md#restoring).

For a backup copied by hand:

1. Stop BookShelf: `docker compose stop bookshelf`
2. Copy the backed-up folders back in:

        docker compose cp backup-2026-01-01/data/. bookshelf:/data/
        docker compose cp backup-2026-01-01/covers/. bookshelf:/app/static/covers/
        docker compose cp backup-2026-01-01/ebooks/. bookshelf:/app/static/ebooks/

3. Start it again: `docker compose start bookshelf`. File ownership is fixed from `PUID`/`PGID` on start.

To roll back a failed upgrade with the automatic copy instead, use the newest `bookshelf-pre-migration-….sqlite` file in `/data/backups` as `bookshelf.sqlite`, together with the image tag you were on before. Some upgrades don't roll back cleanly; the changelog says when.

### Can I migrate to another server?

Yes. Take a full backup as above, install BookShelf on the new server with the same `.env` (same `SESSION_SECRET`; update `ORIGIN` if the address changes), restore the folders, and start it. If the address changed, update the redirect URI in your single sign-on provider and the server URL on your e-readers.

## Development & Contributing

### Can I contribute?

Yes! BookShelf is open source. Contributions welcome:

- Report bugs
- Suggest features
- Submit pull requests
- Improve documentation

The GitHub repository is a mirror used for builds. The [README](https://github.com/iamernie/BookShelf#readme) says where pull requests and issues are handled, and `CONTRIBUTING.md` in the repository has the details.

### How do I report a bug?

[Open an issue on GitHub](https://github.com/iamernie/BookShelf/issues) with:

- BookShelf version (shown in the sidebar)
- Environment (Docker, manual, OS)
- Steps to reproduce
- Expected vs actual behavior
- Screenshots or log lines if applicable

### Where can I get help?

- **Documentation:** You're reading it!
- **Changelog:** [what changed in each release](https://github.com/PieroM97/BookShelf/blob/main/CHANGELOG.md)
- **GitHub Issues:** For bugs and feature requests
- **GitHub Discussions:** For questions and community help

### Can I use this commercially?

Yes, MIT License allows commercial use. Attribution appreciated but not required.

Still have questions? [Ask on GitHub Discussions](https://github.com/iamernie/BookShelf/discussions), [Report an Issue](https://github.com/iamernie/BookShelf/issues) or [Your library](library.md).
