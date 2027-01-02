<div align="center">

<img src="docs/assets/logo.png" alt="BookShelf logo" width="112" />

# BookShelf

**Your personal book library, beautifully organized.**

A self-hosted web app for book lovers who want to track their reading, organize their digital library,<br/>
and discover patterns in their reading habits. Think of it as your cozy digital bookshelf that lives on your own server.

[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](LICENSE)
[![Self-hosted](https://img.shields.io/badge/Self--hosted-Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](#-quick-start-docker)
[![Docs](https://img.shields.io/badge/Docs-online-8b5cf6?style=for-the-badge&logo=materialformkdocs&logoColor=white)](https://pierom97.github.io/BookShelf/)

![SvelteKit](https://img.shields.io/badge/SvelteKit_2-FF3E00?style=flat-square&logo=svelte&logoColor=white)
![Svelte 5](https://img.shields.io/badge/Svelte_5_runes-FF3E00?style=flat-square&logo=svelte&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Drizzle_ORM-003B57?style=flat-square&logo=sqlite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Node.js 22](https://img.shields.io/badge/Node.js-22-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)

[✨ Features](#-what-can-it-do) ·
[📸 Screenshots](#-screenshots) ·
[🚀 Quick Start](#-quick-start-docker) ·
[🧪 Examples](#-examples) ·
[⚙️ Configuration](#%EF%B8%8F-configuration) ·
[📚 Docs](https://pierom97.github.io/BookShelf/) ·
[🗺️ Roadmap](ROADMAP.md) ·
[📝 Changelog](CHANGELOG.md)

<br/>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/shelf-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/screenshots/shelf-light.webp" />
  <img src="docs/assets/screenshots/shelf-dark.webp" alt="BookShelf shelf view: book covers standing on shelves with a coloured status ribbon" width="100%" />
</picture>

<sub>The Shelf view in My Books. The image follows your GitHub theme: light or dark.</sub>

</div>

---

> **A word from the author**
>
> *I created this project to organize My book collection, it's morphed over the years to where it is today. It started off with me generating all of the code, and now it's a mix of me and AI with the coding. I don't advertise this project, feel free to use it, and if you have issues I'll try to resolve them.*

> [!NOTE]
> **Design update.** I've made the decision to streamline BookShelf. Beginning in version 2.11 I'll be removing the Audiobook features, and instead create an integration with Audiobook Shelf. It has a much more robust environment, and being everything in one was driving me insane. Even if this project is AI assisted. I'll be looking for other optimizations over the next few releases.

---

## ✨ What Can It Do?

<table>
<tr>
<td width="50%" valign="top">

### 📖 Organize Your Collection
- Add books manually, by **scanning the ISBN barcode** with a phone or webcam, or import from **Goodreads**, **Audible**, or **CSV**
- Organize with **tags**, **genres**, and **series** tracking
- Browse by **language**: a page per language, and a list of books whose EPUB or ISBN points to another language to fix in one go
- Create **Smart Collections** (Magic Shelves) that auto-populate based on rules
- **Collapsible sidebar** for a cleaner, focused interface

</td>
<td width="50%" valign="top">

### 📱 Read Your Ebooks
- Built-in reader for **EPUB**, **PDF**, and **CBZ/comics**
- Themes (light, dark, sepia), zoom, and bookmarks
- **Reading progress sync** - your position is always saved
- Reading sessions tracked for statistics

</td>
</tr>
<tr>
<td valign="top">

### 🎯 Track Your Reading
- Set **reading goals**: books per year, pages per month, genres to explore
- 6 challenge types: total books, genre-specific, author challenges, format goals, page counts, monthly targets
- **Reading heatmap** (like GitHub's contribution graph, but for books!)
- Watch your reading streaks grow
- **Finish dates you choose** - marking a book Done asks when you finished it, down to the day or just the year

</td>
<td valign="top">

### 🔎 Fetch Metadata Automatically
- Pull book details from **6 providers**: Google Books, Open Library, Goodreads, Hardcover, Amazon, ComicVine
- **Similar books from Hardcover** on each book page, for the ones you don't have yet - one click adds them to your Wishlist
- Grab author bios from **Wikipedia** and Speculative Fiction Fandom
- Cover images, descriptions, page counts, ISBNs - all fetched for you
- **Metadata search modal** with provider tabs and field selection

</td>
</tr>
<tr>
<td valign="top">

### 💡 Discover New Books
- **What to read next** on every book page: the rest of the series (with the volumes you're missing), more by the author, and books sharing the genre or tags
- Browse by author, series, or genre to find your next read

</td>
<td valign="top">

### 🎨 Modern Interface
- **Shelf view** - your books standing on shelves, with title, author and a status ribbon
- **BookCard hover actions** - quick access to read, view details, or open menu
- **Book detail tabs** - Details (summary, notes, what to read next, book details) and Media
- **Quick edit overlay** - change rating (in half stars) and status without leaving the page
- **Edit from the list** - rate and change status, format, genre and series right in the list view
- **Dark mode** with system preference detection
- **English, Italian, French and German** interface, following the browser's language (a few pages, such as shelves, search, import and export and the reader, are still in English)
- Responsive design for desktop and mobile

</td>
</tr>
<tr>
<td valign="top">

### 🔄 Sync With Your E-Reader
- **Kobo Device Sync** - your Kobo e-reader syncs directly with BookShelf
- Tag books with "kobo" to send them to your device
- Reading progress syncs bidirectionally
- Still access your purchased Kobo Store books
- **OPDS catalog** for other e-reader apps (Calibre, KOReader, Moon+ Reader)
- **Hardcover library sync** - statuses, ratings and reading dates go both ways with your Hardcover account, every hour

</td>
<td valign="top">

### 🎁 More Goodies
- **BookDrop** folder watching - drop files in, they appear in your library
- **Public Library** for bulk imports and shared collections (Optional)
- **Per-user embeddable widgets** for blogs and websites, each showing only its creator's reading
- **Multi-user** with admin/member roles
- **Statistics dashboard** with charts, timelines, and reading analytics
- **Home map and timeline** - where your authors come from (click a country to see its books), and a zoomable timeline of publication years
- **Admin console** with log viewer and diagnostics

</td>
</tr>
</table>

Every book carries a reading status, shown as a coloured ribbon on its cover:

![Unread](https://img.shields.io/badge/Unread-6c757d?style=flat-square)
![Done](https://img.shields.io/badge/Done-198754?style=flat-square)
![Current](https://img.shields.io/badge/Current-0d6efd?style=flat-square)
![Next](https://img.shields.io/badge/Next-ffc107?style=flat-square)
![On Hold](https://img.shields.io/badge/On_Hold-fd7e14?style=flat-square)
![DNF](https://img.shields.io/badge/DNF-dc3545?style=flat-square)

---

## 📸 Screenshots

<table>
<tr>
<td width="50%" align="center">
<img src="docs/assets/screenshots/dashboard.webp" alt="Dashboard with counters, yearly goal, currently reading and format breakdown" /><br/>
<b>🏠 Dashboard</b><br/><sub>Counters, yearly goal, currently reading, up next in series</sub>
</td>
<td width="50%" align="center">
<img src="docs/assets/screenshots/grid-light.webp" alt="Grid view of the library in the light theme" /><br/>
<b>📚 Grid view (light theme)</b><br/><sub>Series number, status band, tags on every card</sub>
</td>
</tr>
<tr>
<td align="center">
<img src="docs/assets/screenshots/book-detail.webp" alt="Book page with cover, rating, status, summary and notes" /><br/>
<b>📕 Book page</b><br/><sub>Rating, status, dates, summary, personal and series notes</sub>
</td>
<td align="center">
<img src="docs/assets/screenshots/series.webp" alt="Series list with progress bars and next book to read" /><br/>
<b>🔢 Series</b><br/><sub>Progress per series and the next book to read</sub>
</td>
</tr>
<tr>
<td align="center">
<img src="docs/assets/screenshots/goals.webp" alt="Reading goals page with yearly challenge and monthly breakdown" /><br/>
<b>🎯 Reading goals</b><br/><sub>Yearly challenge, monthly breakdown, extra challenges</sub>
</td>
<td align="center">
<img src="docs/assets/screenshots/mobile-shelf.webp" alt="Shelf view on a phone" width="46%" /><br/>
<b>📱 On your phone</b><br/><sub>Three books per shelf, no hover needed</sub>
</td>
</tr>
</table>

<details>
<summary><b>📊 Statistics and reading heatmap</b> (click to expand)</summary>
<br/>
<img src="docs/assets/screenshots/stats.webp" alt="Statistics page with reading heatmap, status breakdown, ratings, top authors and genres" />
</details>

<sub>Screenshots use a demo library: public-domain classics with generated covers and made-up reading history.</sub>

---

## 📚 Documentation

**[View Full Documentation →](https://pierom97.github.io/BookShelf/)**

Complete user guides, installation instructions, and API reference available on our documentation site.

| Guide | What's inside |
|-------|---------------|
| [Getting started](docs/getting-started.md) | First run, setup wizard, adding books |
| [Library](docs/library.md) · [Series](docs/series.md) | Organizing books, authors and series |
| [Smart shelves](docs/smart-shelves.md) | Rule-based collections |
| [Ebook reader](docs/ebook-reader.md) · [E-readers](docs/e-readers.md) | Reading in the browser, KOReader, OPDS, Kobo |
| [Goals](docs/goals.md) | Reading goals and challenges |
| [Import / export](docs/import-export.md) | Goodreads, Audible, CSV |
| [Hardcover](docs/hardcover.md) | Two-way sync of statuses, ratings and dates with Hardcover |
| [Admin](docs/admin.md) · [Signing in](docs/signing-in.md) | Users, roles, SSO |
| [API.md](API.md) | REST API with token authentication |

---

## 🚀 Quick Start (Docker)

The easiest way to run BookShelf:

```bash
# 1. Create a directory for BookShelf
mkdir bookshelf && cd bookshelf

# 2. Download the compose file
curl -O https://raw.githubusercontent.com/PieroM97/BookShelf/main/docker-compose.yml

# 3. Create your .env file
cat > .env << EOF
SESSION_SECRET=$(openssl rand -hex 32)
ORIGIN=http://localhost:3000
PUID=$(id -u)
PGID=$(id -g)
EOF

# 4. Start it up!
docker compose up -d
```

Open **http://localhost:3000** and the setup wizard will guide you through creating your account. 🎉

**A home server that updates itself:** the [`deploy/`](deploy/README.md) folder installs BookShelf on a Linux server with Docker, reached through Tailscale, and installs every new release by itself, going back to the previous version (and its database) if the new one does not start.

---

## 🧪 Examples

<details open>
<summary><b>🔑 Use the REST API with a token</b></summary>

Create a token in **Account & settings → Security → API Tokens**, then:

```bash
# Your 10 most recently finished books
curl -H "Authorization: Bearer bks_your_token_here" \
  "https://bookshelf.example.com/api/books?sort=completedDate&order=desc&limit=10"

# Add a book
curl -X POST \
  -H "Authorization: Bearer bks_your_token_here" \
  -H "Content-Type: application/json" \
  -d '{"title": "Frankenstein", "authorIds": [1], "pageCount": 280}' \
  https://bookshelf.example.com/api/books
```

Every endpoint is listed in [API.md](API.md).
</details>

<details>
<summary><b>📡 Browse your library from an e-reader (OPDS)</b></summary>

1. An admin turns on **Enable OPDS** in **Admin → Settings → OPDS**
2. In KOReader, Moon+ Reader or Calibre, add a catalog with this URL:

   ```text
   https://bookshelf.example.com/opds
   ```
3. Sign in with your BookShelf email and password. The feed only lists ebooks in your own library
</details>

<details>
<summary><b>📘 Send books to a Kobo</b></summary>

1. Open **Account & settings → Devices → Kobo Sync** and follow the device instructions
2. Tag any book **kobo** ![kobo](https://img.shields.io/badge/kobo-0ea5e9?style=flat-square)
3. Sync the Kobo: the book arrives, and reading progress flows both ways
</details>

<details>
<summary><b>🔁 Keep KOReader progress in sync</b></summary>

1. In **Account & settings → Devices → KOReader Sync**, create your KOReader login and turn sync on
2. Copy the **Sync Server URL** (it looks like `https://bookshelf.example.com/api/koreader`)
3. In KOReader, open **Progress sync**, set a custom sync server to that URL and use **Login**
</details>

<details>
<summary><b>🪄 Build a smart shelf</b></summary>

A "Quick Reads" shelf that fills itself:

| Field | Operator | Value |
|-------|----------|-------|
| Page count | ≤ | `300` |
| Status | is | ![Next](https://img.shields.io/badge/Next-ffc107?style=flat-square) |

More recipes in [docs/smart-shelves.md](docs/smart-shelves.md).
</details>

<details>
<summary><b>📥 Import by dropping files (BookDrop)</b></summary>

Mount a folder on `/app/bookdrop` and drop ebooks into it:

```yaml
services:
  bookshelf:
    volumes:
      - ./bookdrop:/app/bookdrop
```

```bash
cp ~/Downloads/*.epub ./bookdrop/
```

The files appear in your library, ready for metadata lookup.
</details>

---

## ⚙️ Configuration

### Environment Variables

| Variable | Required | Default | Description |
|----------|:--------:|---------|-------------|
| `SESSION_SECRET` | ✅ | - | Random string for session encryption |
| `ORIGIN` | ✅ | `http://localhost:3000` | Your server URL |
| `TRUSTED_ORIGINS` | ➖ | - | Extra addresses allowed to send changes, comma-separated (only for proxies that rewrite the host) |
| `PORT` | ➖ | `3000` | Server port |
| `DATABASE_PATH` | ➖ | `/data/bookshelf.sqlite` | SQLite database location |
| `PUID` / `PGID` | ➖ | `1000` | User/group ID for file permissions |
| `APP_TIMEZONE` | ➖ | `America/Toronto` | IANA timezone for reading dates, streaks and heatmap days |

> [!TIP]
> Run `id` to find your UID/GID for proper file permissions.

### Volumes

BookShelf stores data in these locations:

| Volume | Purpose |
|--------|---------|
| 🗄️ `/data` | SQLite database |
| 📜 `/logs` | Application logs |
| 🖼️ `/app/static/covers` | Book cover images |
| 📚 `/app/static/ebooks` | Uploaded ebook files |
| 📥 `/app/bookdrop` | BookDrop auto-import folder |

### 🎧 Audiobookshelf Integration

Connect BookShelf to an [Audiobookshelf](https://www.audiobookshelf.org) server from **Admin → Settings → Integrations**: turn on **Enable Audiobookshelf**, enter the server URL and an API key, click **Test Connection**, then **Save Changes**. That gives you linking and the Listen button. To have BookShelf keep its library in step with Audiobookshelf, also turn on **Sync library items**, pick a **Sync owner** (an admin or librarian who owns the books the sync adds) and a **Sync schedule** (every 15 or 30 minutes, every 1, 6, 12 or 24 hours, or Off for **Sync Now** only).

<details>
<summary><b>How each sync works</b> (click to expand)</summary>

Each sync reads the whole audiobook library:

- **Matching:** an Audiobookshelf item is linked to an existing book by ASIN, then ISBN, then title. Titles are compared without punctuation, spacing or an "(Unabridged)" suffix, and also by the part before a subtitle ("Into the War: Book 1") or without a trailing book number ("Soldier 1"); those two need the author to agree too. Title matches only link audio-format books. Only the sync owner's books, books in their library and public-library books are considered
- **Never guesses:** when several books could be the item, or the match is only partial, the item waits in the **Needs attention** list on **Admin → Audiobookshelf Sync**, with **Link to this**, **Create new** and **Ignore item** buttons. An item already linked to a book is never added again, whatever its title says
- **New audiobooks:** items with no book are added, linked, owned by the sync owner, with each author as a separate author (the first is primary), the narrator, an audio format and the **Audiobook Shelf** and **Auto-Added** tags. The owner gets a "Book Added" notification for each (or one summary when a run adds more than 10)
- **Filling blanks in Audiobookshelf:** when a linked item has no series, BookShelf sends the book's series and number. With **Fill blank authors and narrators** (on by default) it does the same for an empty author or narrator. Values already in Audiobookshelf are never changed
- **Stale links:** when a linked item is gone (Audiobookshelf answers "not found"), the book shows a **Stale** badge with a **Re-check** button. Nothing is unlinked automatically
- **Listening status, per person:** each person connects their own Audiobookshelf account on **Account & settings → Connected services → Audiobookshelf** (paste an Audiobookshelf API key; an admin can also assign one from the **Members** tab) and turns **Sync my listening** on themselves. With each sync, books they listen to for 5 minutes or more move to Currently Reading and finished ones to Done, on their own record only. A listened book from the public library is added to their library; a book only in someone else's personal library is left alone. Only listening after connecting counts (**Add what I've already listened to** imports the rest on request), a status never moves backwards from Done, and a DNF or On Hold you set stays until you listen again. It only reads from Audiobookshelf; nothing is ever written back. Keys are stored encrypted with `SESSION_SECRET` (at least 32 characters; changing it means everyone reconnects)
- **Preview:** a Preview run changes no books and sends nothing to Audiobookshelf, but fills the Needs attention list and shows what a real run would do
- **Admin → Audiobookshelf Sync** lists every run (manual or scheduled, with what it linked, created, pushed, queued and any errors) and the attention list. After three scheduled runs fail in a row, the admin ntfy topic gets one alert and the schedule backs off (up to once a day) until a run succeeds

</details>

Linked books get a **Listen on Audiobookshelf** button, and their **Media** tab shows the audiobook's details and your listening progress. Admins can link, re-link or unlink a book by hand from its book page (**Find on Audiobookshelf**, **Change link**, **Unlink**); an item can only be linked to one book. The Integrations tab lists every audiobook that isn't linked yet with a **Find match** button.

### 🔐 Turning Off Password Sign-In

Once single sign-on works for you, you can make it the only way in: **Admin → Settings → SSO → Manage SSO Providers → Password sign-in → Turn off password sign-in**. It can't be turned off until at least one provider is enabled and your own account is linked to one. The confirm step lists any accounts with no single sign-on link; they can't sign in until they link one, or until you turn password sign-in back on. Existing sessions are not ended.

<details>
<summary><b>While it is off</b> (click to expand)</summary>

- The sign-in page shows only the single sign-on buttons. The email and password form and the "Forgot password?" link are hidden. Password reset emails still work, but a reset password only signs someone in through the emergency URL.
- **Emergency sign-in URL:** the panel shows a URL (`/login?local=1&t=…`) that brings the password form back for 15 minutes on that browser, for one sign-in. Save it somewhere outside BookShelf, such as a password manager. Every use is logged and shown as "Last used". **Rotate URL** replaces it and ends any windows already open. The secret never appears in BookShelf's own logs, but a reverse proxy in front of BookShelf probably logs full URLs, query string included, so rotate after each use. Repeated wrong URLs are rate limited by the `X-Forwarded-For` address; the secret's length is the real protection.
- The last enabled provider can't be disabled or deleted, and users can't remove their only single sign-on link.
- **OPDS** catalogs for e-readers still sign in with an email and password, because they can't use single sign-on.
- Public signup, if on, still creates accounts, but those accounts can only sign in through single sign-on or after linking.

</details>

> [!IMPORTANT]
> The displayed URL uses the `ORIGIN` environment variable, so set it to your public address.

---

## 🛠️ Running Locally (Development)

```bash
# Clone and install
git clone https://github.com/PieroM97/BookShelf.git
cd BookShelf
npm install

# Set up environment
cp .env.example .env
# Edit .env with your settings

# Start development server
npm run dev
```

Visit **http://localhost:5173** (Vite's default port).

| Command | What it does |
|---------|--------------|
| `npm run dev` | Start the dev server |
| `npm run check` | TypeScript / Svelte type checking |
| `npm test` | Run the test suite (Vitest) |
| `npm run build` | Production build |
| `npm run db:studio` | Browse the database in Drizzle Studio |

---

## ✅ Features at a Glance

| Feature | Status | Feature | Status |
|---------|:------:|---------|:------:|
| 📱 Ebook Reader (EPUB/PDF/CBZ) | ✅ | 📘 Kobo Device Sync | ✅ |
| 📈 Reading Progress Tracking | ✅ | 📡 OPDS Catalog | ✅ |
| 🎯 Reading Goals (6 types) | ✅ | 📥 BookDrop Auto-Import | ✅ |
| 🟩 Reading Heatmap | ✅ | 🏛️ Public Library | ✅ |
| 🪄 Smart Collections | ✅ | 🧩 Per-user Embeddable Widgets | ✅ |
| 🔎 Metadata Providers (6 sources) | ✅ | 👥 Multi-user | ✅ |
| 🌐 Author Wikipedia Fetch | ✅ | 🌙 Dark Theme | ✅ |
| 💡 Similar Books | ✅ | ↔️ Collapsible Sidebar | ✅ |
| 🐳 Docker Support | ✅ | | |

---

## 🧱 Tech Stack

| Layer | Tech |
|-------|------|
| Frontend | ![SvelteKit](https://img.shields.io/badge/SvelteKit_2-FF3E00?style=flat-square&logo=svelte&logoColor=white) ![Svelte](https://img.shields.io/badge/Svelte_5_(runes)-FF3E00?style=flat-square&logo=svelte&logoColor=white) ![Tailwind](https://img.shields.io/badge/TailwindCSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white) |
| Backend | ![SvelteKit](https://img.shields.io/badge/SvelteKit_API_routes-FF3E00?style=flat-square&logo=svelte&logoColor=white) |
| Database | ![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white) ![Drizzle](https://img.shields.io/badge/Drizzle_ORM-C5F74F?style=flat-square&logo=drizzle&logoColor=black) |
| Ebook Reader | epub.js, PDF.js, JSZip |
| Deployment | ![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white) ![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=flat-square&logo=githubactions&logoColor=white) |

---

## 🔄 Migrating from V1?

V2 is a complete rewrite with a fresh database schema. Your V1 database can be used - migrations run automatically on startup to update the schema.

---

## 🗺️ Roadmap

Check out [ROADMAP.md](ROADMAP.md) for:
- Planned features and in-progress work
- Feature comparison with BookLore
- Implementation details

---

## 🤝 Contributing

Found a bug? Have a feature idea? Open an issue or PR!

> [!NOTE]
> **Development & Contributions.** The GitHub copy of this repository (github.com/iamernie/BookShelf) is a **read-only mirror used for CI/CD builds only** (Docker images via GitHub Actions + Dependabot scanning).
>
> **All pull requests, issues, and bug reports should go to the primary repo on Forgejo:** [https://git.ernieverse.net/ernie/BookShelf](https://git.ernieverse.net/ernie/BookShelf)

---

## 📄 License

[MIT](LICENSE) - Do what you want, just don't blame me if it eats your homework.

Copyright (c) 2026 Ernie. You may use, copy, modify, merge, publish, distribute, sublicense and/or sell copies of BookShelf, provided the copyright notice and the permission notice in [LICENSE](LICENSE) are included in all copies or substantial portions of the software. The software is provided "as is", without warranty of any kind.

---

<div align="center">

### 📚 Happy reading!

<sub>Made with ☕ and a lot of books.</sub>

</div>
