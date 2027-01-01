This page covers the admin settings, the other admin pages and data cleanup.

## Admin Settings

**Admin → Settings** is admin-only and is split into tabs:

| Tab | Settings and switches |
|---|---|
| **General** | Library name, default status, **Enable Public Library**, books per page, default sort and view |
| **Storage** | Cover and ebook paths and file naming, **Auto-Organize Files**, **Verify & Add Hashes** for KOReader |
| **Metadata** | On/off for **Google Books** (optional API key), **Open Library**, **Audible** (with region), **Hardcover** and **Comic Vine** (API keys required) |
| **OPDS** | **Enable OPDS**, items per page |
| **Import** | **Auto-detect Series**, **Download Covers** |
| **Users** | **Allow Public Signup**, **Require Email Verification**, **Require Admin Approval**, **Require Invite Code**, default role |
| **Email** | SMTP host, port, SSL/TLS, credentials, from address, test email (environment variables win if set) |
| **SSO** | Whether password sign-in is on, and **Manage SSO Providers** (see [Single Sign-On](signing-in.md#single-sign-on-openid-connect)) |
| **Notifications** | **Enable ntfy Notifications**, server URL, admin topic |
| **Integrations** | **Enable Audiobookshelf**, URL and key, **Sync library items**, sync owner, schedule, **New audiobooks from ABS sync join**, **Fill blank authors and narrators**, the unlinked-audiobooks list, and the Audible series check schedule |
| **UI** | **Show What's New Modal** |

### Other Admin Pages

- **Users** and **Invite Codes** - accounts, roles and approvals
- **Audiobookshelf Sync** - sync runs, Needs attention, Members
- **BookDrop** - the auto-import queue
- **Widgets & API** - widget and v1 API switches
- **Media Sources** - the shared "Owned On" list; a new source is for everyone unless you untick **Visible to all users**
- **Data Cleanup** and **Diagnostics** - see below
- **Console** - the log viewer; expected errors (a missing page, an e-reader polling for a removed book) stay out of the error log
- **Changelog** - what changed in each release

## Data Cleanup

**Admin → Data Cleanup** finds duplicates and lets you merge them:

- **Authors and series** whose names differ only by case, punctuation or spacing (A.B. Author and A. B. Author)
- **Narrators**, the same way. Merging moves the duplicate's books and tags to the one you keep
- **Books**. Merging keeps the ebook format, KOReader hashes, sync entries and Audiobookshelf link on the surviving book
- **Not duplicates** hides a group you want to keep apart
- Merging keeps everyone's personal notes, joining the texts when both people wrote one

**Admin → Diagnostics** runs database health checks and can repair orphaned records.
