This page introduces BookShelf: what it is, its key features, a quick start and what it is built with.

BookShelf is a self-hosted web application for book lovers who want to track their reading, organize their digital library, and discover patterns in their reading habits.

## Key Features

### Organize Your Collection

Add books by hand, with Lookup, or import from Goodreads CSV, Audible, or a BookDrop folder. Organize with tags, genres, series, narrators and Smart Shelves.

[Adding books →](library.md#adding-books)

### Built-in Ebook Reader

Read EPUB, PDF, and CBZ comics directly in your browser with themes, bookmarks, and your own saved position.

[Ebook reader →](ebook-reader.md)

### Listening with Audiobookshelf

Link your Audiobookshelf server: play audiobooks from the book page, and let each member's own listening move books to Current and Done on their shelf.

[Listening →](listening.md)

### Sync with Hardcover

Connect your own Hardcover account: statuses, ratings and reading dates go both ways every hour, and books added on one side show up on the other.

[Hardcover →](hardcover.md)

### E-Reader Sync

KOReader progress sync, Kobo device sync, and a private OPDS catalog for apps like KOReader and Moon+ Reader.

[E-readers →](e-readers.md)

### Track Your Reading

Goals and six kinds of challenge, a reading and listening heatmap, streaks, and series that know what's next on Audible.

[Goals & stats →](goals.md)

### Public Library

Promote books to a shared shelf. Members add them to their own library with their own status, rating and notes.

[Public library →](sharing.md)

### Multi-User & Single Sign-On

Admin, librarian, member, viewer and guest roles. Local accounts or OpenID Connect through your identity provider.

[Signing in →](signing-in.md)

### Metadata & Recommendations

Pull details from Google Books, Open Library, Audible, Hardcover and ComicVine. Similar books and per-user widgets for your blog.

[Widgets →](notifications.md#widgets)

## Quick Start with Docker

Get BookShelf running in minutes.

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

!!! note "What's next?"
    Open **http://localhost:3000** and the setup wizard will guide you through creating your admin account. For the full compose file, environment variables and single sign-on, see [Getting Started](getting-started.md).

## Built With Modern Technology

- **SvelteKit 3**: Svelte 5 with runes
- **TailwindCSS**: Modern styling
- **SQLite**: with Drizzle ORM
- **Docker**: Easy deployment

To install BookShelf, go to [Getting started](getting-started.md).
