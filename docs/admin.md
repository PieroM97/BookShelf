This page covers the admin settings, the other admin pages and data cleanup.

## Admin Settings

Admins see four more headings in the **Settings** sidebar (user menu → **Settings**): **Users**, **Library**, **Services** and **System**. Each entry is a page of its own. On the pages below, **Save Changes** saves that page only, and leaving a page with unsaved changes asks first.

| Page | Heading | Settings and switches |
|---|---|---|
| **General** | Library | Library name, default status, **Enable Public Library**, books per page, default sort and view |
| **Storage** | Library | Cover and ebook paths and file naming, **Auto-Organize Files**, **Verify & Add Hashes** for KOReader |
| **Metadata** | Library | On/off for **Google Books** (optional API key), **Open Library**, **Audible** (with region), **Hardcover** and **Comic Vine** (API keys required). The Hardcover key also feeds the books you don't have yet in the book page's **You might also like**: if Hardcover's key form lets you pick scopes, choose only `read:catalog` (a key with every scope can delete the Hardcover account); either way, never share the key |
| **OPDS** | Services | **Enable OPDS**, items per page |
| **Import** | Library | **Auto-detect Series**, **Download Covers** |
| **Registration** | Users | **Allow Public Signup**, **Require Email Verification**, **Require Admin Approval**, **Require Invite Code**, default role |
| **Email** | Users | SMTP host, port, SSL/TLS, credentials, from address, test email (environment variables win if set) |
| **SSO** | Users | The single sign-on providers, and whether password sign-in is on (see [Single Sign-On](signing-in.md#single-sign-on-openid-connect)) |
| **Push notifications** | Services | **Enable ntfy Notifications**, server URL, admin topic |
| **Integrations** | Services | **Enable Audiobookshelf**, URL and key, **Sync library items**, sync owner, schedule, **New audiobooks from ABS sync join**, **Fill blank authors and narrators**, the unlinked-audiobooks list, and the Audible series check schedule |
| **Backups** | System | **Back up now**, **Upload a backup**, the saved backups (download, restore, delete) and **Automatic backups** (see [Backups and Restore](#backups-and-restore)) |
| **Interface** | System | **Show What's New Modal** |

### Other Admin Pages

The rest of the entries under the same headings:

- **Users** and **Invite Codes** - accounts, roles and approvals
- **Audiobookshelf Sync** - sync runs, Needs attention, Members
- **BookDrop** - the auto-import queue
- **Widgets** - widget and v1 API switches
- **Media Sources** - the shared "Owned On" list; a new source is for everyone unless you untick **Visible to all users**
- **Data Cleanup** and **Diagnostics** - see below
- **Console** - the log viewer; expected errors (a missing page, an e-reader polling for a removed book) stay out of the error log
- **Changelog** - what changed in each release

## Backups and Restore

**Settings → Backups** makes a whole-server backup in one file and restores one.

A backup is a `.tar.gz` holding:

- `database.sqlite`: every user, book, setting and reading record. It is a consistent snapshot taken while BookShelf runs (SQLite's online backup, safe in WAL mode), so there is no need to stop the server
- `covers/` and `photos/`: book covers, profile photos, author and narrator photos
- `ebooks/`: the uploaded ebook files, when you tick **Include ebooks**
- `manifest.json`: the BookShelf version that made it and what it holds

Audiobook files and your `.env` are not included. Keep the `.env` (above all `SESSION_SECRET`) with your backups: without it, stored Audiobookshelf keys can't be read after a restore. A backup holds everyone's accounts and password hashes, so keep it private.

Backups are saved in the `backups` folder next to the database (`/data/backups` in Docker) and listed on the tab, newest first, with **Download**, **Restore** and **Delete**. A backup on the same disk doesn't survive that disk: download one now and then, or copy the folder elsewhere. Any tar tool opens them (`tar -tzf bookshelf-backup-….tar.gz`).

### Automatic backups

Pick **Daily**, **Weekly**, or every 6 or 12 hours, how many automatic backups to keep (1 to 100, 7 by default) and whether they include the ebooks, then **Save schedule**. The first one runs within a few minutes, then each one an interval after the last automatic backup (a backup missed while the server was off runs soon after it starts). Older automatic backups beyond the number kept are deleted; manual, uploaded and pre-restore backups stay until you delete them. With ntfy set up, the admin topic gets a message after each automatic backup, and one if it fails (it tries again within the hour).

### Restoring

1. On the server the backup was made on, click **Restore** next to it. To bring one from elsewhere, use **Upload a backup…** (up to `BODY_SIZE_LIMIT`, 500 MB in the Compose file), or copy a larger file into the backups folder: it appears in the list.
2. BookShelf reads the whole archive first and refuses it, changing nothing, if:
    - a name would land outside its folder (`../`, an absolute path), or the entry is a link or a device file
    - it holds anything but the manifest, the database, `covers/`, `photos/` and `ebooks/`
    - it comes from a newer BookShelf than this server: update BookShelf first, then restore
    - the database is damaged or isn't a BookShelf database
3. It then backs up the library as it is now (a **Before restore** backup, with the ebooks if the restore replaces them) and unpacks the archive next to the live files.
4. A banner says the restore is ready. **Restart BookShelf** (`docker compose restart`) to apply it: at the start, before the database opens, the database, covers and photos (and ebooks, if the backup has them) are replaced, then the usual migrations bring an older database up to date. Ebooks stay as they are when the backup doesn't include them.

Until the restart nothing changes, and **Cancel the restore** throws the unpacked files away. Changes made between the restore and the restart are lost; the database as it was at the restart is kept in `backups/replaced-<time>/`. Accounts and sign-ins come from the backup, so you may need to sign in again. To undo a restore, restore its **Before restore** backup.

The restore needs free space for the **Before restore** backup and for the unpacked copy. On a new server, finish the setup wizard with a temporary admin account, then restore: your own accounts come back with the database.

## Data Cleanup

**Settings → Data Cleanup** finds duplicates and lets you merge them:

- **Authors and series** whose names differ only by case, punctuation or spacing (A.B. Author and A. B. Author)
- **Narrators**, the same way. Merging moves the duplicate's books and tags to the one you keep
- **Books**. Merging keeps the ebook format, KOReader hashes, sync entries and Audiobookshelf link on the surviving book
- **Not duplicates** hides a group you want to keep apart
- Merging keeps everyone's personal notes, joining the texts when both people wrote one

**Settings → Diagnostics** runs database health checks and can repair orphaned records.
