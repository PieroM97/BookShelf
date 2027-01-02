This page covers listening through Audiobookshelf.

BookShelf doesn't store or play audio files itself. It links books to an [Audiobookshelf](https://www.audiobookshelf.org) server, shows what that server knows, and keeps each person's listening in step with their own shelf.

## Linking the Server (Admin)

1. In **Admin → Settings → Integrations**, turn on **Enable Audiobookshelf**, enter the server URL and an API key, click **Test Connection**, then **Save Changes**. That gives you linking and the Listen button.
2. To keep BookShelf's library in step with Audiobookshelf, also turn on **Sync library items**, choose a **Sync owner** (an admin or librarian who owns the books the sync adds) and a **Sync schedule** (every 15 or 30 minutes, every 1, 6, 12 or 24 hours, or Off for **Sync Now** only).
3. Choose where new audiobooks go with **New audiobooks from ABS sync join**: **My library** (the sync owner's, the default) or **The public library** (owned by nobody, added by anyone who wants it).
4. A good first run is **Sync Now** with **Preview only** ticked: nothing changes, but you see what a real run would do.

## How the Sync Matches

- An Audiobookshelf item links to an existing book by ASIN, then ISBN, then title (ignoring punctuation, spacing and "(Unabridged)"). Title matches only link audio-format books.
- When several books could match, the sync doesn't guess: the item waits in **Needs attention** on **Admin → Audiobookshelf Sync** with **Link to this**, **Create new** and **Ignore item**.
- Items with no book are added, linked and tagged **Auto-Added**. Blank series, authors and narrators in Audiobookshelf can be filled in from BookShelf (**Fill blank authors and narrators**); values already set there are never changed.
- An item that disappears from Audiobookshelf gives the book a **Stale** badge with **Re-check**. Nothing is unlinked automatically.

## On a Book

- **Listen** opens the item in Audiobookshelf. **Play** opens the Audiobookshelf player in a frame over the book page, with an **Open in Audiobookshelf** link beside it. Play needs the Audiobookshelf server's "allow iframe" setting turned on.
- The **Media** tab shows the audiobook's narrator, duration, chapters, files and your listening progress.
- Admins link, re-link or unlink a book by hand from the Media tab (**Find on Audiobookshelf**, **Change link**, **Unlink**). An item can only be linked to one book.

## Your Own Listening Progress

Every role except guest can connect their own Audiobookshelf account:

1. In Audiobookshelf, create an API key for your account (Settings → API Keys).
2. In BookShelf, paste it on the **Audiobookshelf** card under **Account & settings → Connected services**. BookShelf checks it against the admin's server and shows which account it belongs to.
3. Turn on **Sync my listening** (it starts off).

From then on, each sync follows your listening, on your record only:

- A book you listen to for 5 minutes or more moves to **Current**; a finished one moves to **Done**.
- A public-library book you listen to is added to your library. A book that is only in someone else's personal library is left alone; the card shows how many items couldn't be placed, without naming them.
- Only listening after you connect counts. **Add what I've already listened to** brings in earlier listening once, after showing how many books it would add, and never changes a book you already have.
- A status never moves backwards from Done, and a DNF or On Hold you set stays until you listen to that book again.
- Nothing is ever written back to Audiobookshelf.

Listening sync runs inside the library sync, so it needs **Sync library items** on, a sync owner and a schedule other than Off. Your card says whether it is running. Admin keys from Audiobookshelf are refused for anyone who isn't a BookShelf admin, and one Audiobookshelf account can only be connected to one BookShelf user.

## Members Tab (Admin)

**Admin → Audiobookshelf Sync → Members** lists everyone's connection (Audiobookshelf username, whose key, sync on or off, last sync, last error). **Assign key** connects someone who won't make a key themselves; an assigned key never turns syncing on. **Re-bind** fixes the sync owner's connection after the server key was changed to another account. The same page lists every sync run with what it linked, created and changed.
