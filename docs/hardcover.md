This page covers syncing your library with [Hardcover](https://hardcover.app).

Each member can connect their own Hardcover account. BookShelf and Hardcover then trade statuses, ratings and reading dates every hour, and a book added on one side shows up on the other. Nothing is ever deleted on either side.

## Connecting

Every role except guest can connect:

1. On the **Hardcover** card under **Account & settings → Connected services**, click **Create a token on Hardcover**. It opens Hardcover's new API key form with the permissions the sync needs already ticked: `read:me`, `read:library`, `write:library`, `read:lists`, `read:catalog`, and the optional `read:social` and `write:social`.
2. Create the token on Hardcover, copy it, paste it on the card and click **Test & connect**. BookShelf checks the token and shows which Hardcover account it belongs to.
3. Admins also see **Use the metadata key**: it copies the Hardcover key saved in **Admin → Settings → Metadata** into their own connection. It is a copy, so changing one later leaves the other alone.

The token is stored encrypted on the server and never sent back to the browser. One Hardcover account can be connected to one BookShelf user only.

## The First Sync

Syncing stays off after you connect.

1. Click **Preview**. It reads both libraries and works out everything a sync would do, but changes nothing. The card then shows the counts and the first changes.
2. When the preview looks right, turn on **Sync my library**. The first run starts within a minute. After that, BookShelf syncs every hour. **Sync now** runs one straight away.

The first sync adds books quietly: books it adds to your Hardcover reading list are marked as imported, so they don't fill your followers' feeds. Unread books are added to your **Owned** list on Hardcover. That creates feed posts, which BookShelf removes after the first sync if the token has the two social permissions. Without them, the card says how many posts stayed.

## What Syncs

| BookShelf | Hardcover |
|---|---|
| Unread | Owned list, no reading status |
| Next, Wishlist | Want to Read |
| Currently Reading | Currently Reading |
| On Hold | Paused |
| Done | Read |
| DNF | Did Not Finish |

- A book that is Want to Read on Hardcover arrives in BookShelf as **Wishlist** when your server has that status, otherwise as **Next**.
- Books you mark **Ignored** on Hardcover are left out.
- **Ratings** go both ways, in half stars. Hardcover keeps ratings on reading statuses only, so a rating on an Unread book stays in BookShelf.
- **Reading dates** fill in blanks on the other side: the start date, and for Done books the finish date. A date that is already set is never changed.
- When only one side changed since the last sync, that side wins. When both changed, the most recent change wins.
- The first time a pair is linked, a side with a status gives it to the side without one. When both have one, Done wins, then the most recent change.

## What Does Not Sync

- Reviews, reading progress (pages and percentages), reading sessions, tags, shelves and Hardcover lists other than Owned.
- Removals. Removing a book from your library on one side never removes it from the other, and the sync does not add it back either. Setting a book back to Unread in BookShelf leaves its Hardcover status as it is, because clearing it would delete its rating and reads there.

## How Books Are Matched

- A BookShelf book is found on Hardcover by ISBN or ASIN, then by title and author.
- A Hardcover book is matched to a book you have, or to one you can reach (the public library, a shared library), which is then added to your library. When nothing matches, the book is created in BookShelf with its cover, authors and series. Accounts that can't add books (viewers) get these in To match instead.
- Hardcover keeps one entry per book. If you have two copies of the same book, the one you rated, or the one furthest along, is linked. The others wait in **Other copies**.
- When BookShelf isn't sure, it doesn't guess: the book waits in **To match**.

## To Match

The card shows how many books are waiting, with a link to **Account & settings → Connected services → Hardcover: To match**:

- **Not found on Hardcover**: pick one of the Hardcover books offered, paste a Hardcover book link (`hardcover.app/books/…`), or choose **Not on Hardcover**. That book is never searched for again, unless its ISBN, ASIN, title or authors change.
- **On Hardcover, not sure which book**: pick the BookShelf book it is (from the ones offered or by searching your library), **Add as a new book** (created at the next sync), or **Skip**. A skipped book is never asked about again.
- **Other copies**: **Sync this copy instead** makes this copy the linked one.
- **Removed**: pairs removed on one side. **Link again** puts one back.

Every choice is synced at the next run.

## Limits

Hardcover allows 5,000 requests a day per token, shared with metadata lookups that use the same key. The sync keeps a reserve: it stops when the day's allowance runs low and carries on at the next run. Writes go at about 50 books a minute, so the first sync of a large library can span several runs. Every book done is saved as it goes.

A run also stops, and the card says why, when:

- five books in a row fail on Hardcover: the next run tries them again, without searching for them again;
- Hardcover sends back an empty library while five or more of your books were linked there: nothing is changed, in case Hardcover answered wrongly. If you emptied your Hardcover library on purpose, disconnect and connect again.

## When the Token Stops Working

If Hardcover rejects the token, or it lacks a permission, syncing stops. The card asks for a new token and you get one notification (**Hardcover Sync Stopped** under **Account & settings → Notifications**), not one per run. Paste a new token on the card to carry on: the links already made are kept.

## Disconnecting

**Disconnect** stops syncing and forgets which books are linked. Nothing is deleted from either library. Connecting a different Hardcover account later starts from scratch, with Sync off.
