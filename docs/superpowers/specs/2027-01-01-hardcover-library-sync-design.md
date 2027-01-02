# Two-way library sync with Hardcover

Date: 2027-01-01
Status: approved. The user asked for the design to be approved without their review; the open
points raised by the builder check were settled by Claude and are marked "Claude's call".

## Intent

The user discovered Hardcover and likes it. They want their BookShelf library on Hardcover and their
Hardcover library in BookShelf, without entering books twice: reading status (read and unread
alike) and, above all, ratings. BookShelf stays the main library; Hardcover is where they share and
discover.

## Goals

- Each BookShelf user connects their own Hardcover account and turns syncing on. The sync runs on
  the server every hour and on demand ("Sync now"), also with no browser open.
- **Statuses** travel both ways, with "Unread" kept as "owned, no status" on Hardcover (below).
- **Ratings** travel both ways: both apps rate 0-5 in half stars, so values map one to one.
- **Reading dates** (started, finished) fill blanks on either side, never overwrite.
- A book only in BookShelf is added to Hardcover; a book only on Hardcover is added to BookShelf.
- Books that cannot be matched with confidence wait in a "To match" list where the user decides.

## Non-goals

- Reviews, private notes, reading progress (pages, percent), reading journal, tags, lists other
  than Owned, goals.
- Propagating deletions, either way (see Removals).
- OAuth. The user already has a Hardcover personal access token with every scope and chose
  to paste tokens (Hardcover's docs prefer OAuth for multi-user apps; this instance is the user's
  own and other members paste their own token).
- Syncing other Hardcover users' data (forbidden by Hardcover's terms, and not wanted).

## Anti-goals (a failure even if it technically works)

- A status or rating that flips back and forth between the two apps.
- Duplicate books in either library (the same book added twice, or created in BookShelf when the
  user already has it under another title, edition or language).
- Anything deleted on either side by the sync: a user_book on Hardcover, a book or a library row
  in BookShelf.
- A removed book coming back: something the user took out of one side must not be re-added from
  the other side at the next run.
- The token reaching the browser, a log line or an API response.
- BookShelf slowing down or breaking when Hardcover is slow, down, rate-limited or resets tokens.

## Constraints

From the Hardcover API docs (hardcoverapp/hardcover-docs on GitHub):

- GraphQL at `https://api.hardcover.app/v1/graphql`, `authorization: Bearer <token>`, descriptive
  User-Agent recommended. Queries must run server-side.
- Free plan: 5,000 requests a day (reset midnight UTC), 60 a minute, burst 10. Each top-level
  field, aliases included, costs one request; nested fields are free. `RateLimit` headers report
  what is left; a 429 carries `Retry-After`.
- Timeouts: 30 s per query, 2 s for `search`. `_like`, `_ilike`, `_regex` and kin are disabled.
- The API is in beta: tokens may be reset without notice, the schema may change.
- Status ids: 1 Want to Read, 2 Currently Reading, 3 Read, 4 Paused, 5 Did Not Finish, 6 Ignored.
  `user_books.status_id` is required: a user_book always has a status.
- Ownership lives in the user's list named "Owned" (`lists` / `list_books`), set with the
  `edition_owned(id: <edition id>)` mutation, not in `user_books.owned` (third-party syncs learned
  this the hard way). `owned` is not an input of `insert_user_book` / `update_user_book`.
- `rating` is numeric 0-5 with halves. Reads (dates) are `user_book_reads` (`started_at`,
  `finished_at`), written with `insert_user_book_read` / `update_user_book_read`.
- Scopes needed: `read:me`, `read:library`, `write:library`, `read:lists`, `read:catalog`.

From BookShelf:

- Statuses: UNREAD, NEXT, CURRENT, READ (shown as Done), ON_HOLD, DNF, and WISHLIST when the
  instance has it (`getRecommendationStatusId` uses it, else NEXT). A library row may also have no
  status (null).
- Ratings are 0-5 with half stars since 2.71.0 (`user_books.rating`).
- Status changes go through `applyStatusChange` (needs a new source, `hardcover_sync`); other
  personal fields through `personalState`.
- `user_books.updatedAt` moves on every reader position save, so it cannot tell when the status or
  rating last changed.
- Secrets that must be sent back out are sealed with `secretBox` (needs a real SESSION_SECRET;
  refuses otherwise). The Audiobookshelf member connection (`absConnectionService.ts`, Account
  card, `PUT/PATCH/DELETE /api/account/abs`) is the pattern to follow.
- The user's token is also the Hardcover metadata key (Admin → Settings → Metadata), which the
  metadata search and the "Not in your library yet" strip (being built in another session, spec
  `2027-01-01-hardcover-similar-books-design.md`) use. All three spend the same daily quota.
- Another session is changing `schema.ts`, `db/index.ts` (drizzle 0016), `statusService.ts`,
  `seriesService.ts` and `bookService.ts` in this same checkout. This work touches the first three
  after that lands, with the next migration number.

## Approaches considered

1. **Personal token pasted in Account (chosen).** Same pattern as the Audiobookshelf connection.
   The user already has a full-scope token. Cost: the token expires when its owner decided and is
   renewed by hand; Hardcover's docs prefer OAuth for multi-user apps.
2. **OAuth ("Connect Hardcover").** The official way: consent screen, automatic renewal. Cost: the
   admin registers BookShelf as a Hardcover app once; rotating refresh tokens with replay
   detection to handle. Rejected by the user for now ("I already have a key").
3. **Reuse the metadata key directly for the sync.** No Account step, but only the admin could sync,
   and the metadata key should be able to go read-only (the similar-books spec recommends
   `read:catalog` only). Kept only as a convenience: an admin can copy that key into their own
   connection with one button.

## How it works

### Connection (Account → Hardcover)

- Not connected: a short explanation, a link that opens Hardcover's New API Key form with the five
  scopes pre-checked (PAT Link Builder: `?scope=` on the new-token URL), a token field and Connect.
  Admins also get "Use the metadata key", which copies the key saved in Admin → Settings →
  Metadata into their own connection (copied, not shared: changing one later leaves the other).
- Connect checks the token with `me { id username }` and the five scopes (a read per scope; a
  missing `write:library` shows up at the first write and is reported the same way), stores the
  Hardcover user id and username, and seals the token. One Hardcover account per BookShelf user
  and per Hardcover user.
- Connected: "Connected as @username", a "Sync" switch (off until the user turns it on), "Sync
  now", the last run (when, added to Hardcover, updated on Hardcover, added to BookShelf, updated
  in BookShelf, to match, errors), a progress line while a run is going, Disconnect.
- A rejected token (401) stops that user's sync, shows "Reconnect" on the card and sends one
  notification (like `notifyAbsConnectionProblem`), not one per run.

### What a BookShelf state is on Hardcover

| BookShelf | Hardcover |
|---|---|
| Unread, or no status | in the Owned list, no user_book (see First step) |
| Next | Want to Read (1) |
| Wishlist | Want to Read (1) |
| Current | Currently Reading (2) |
| Done | Read (3) |
| On Hold | Paused (4) |
| DNF | Did Not Finish (5) |

Back from Hardcover:

- Want to Read onto a book that is Next or Wishlist changes nothing. On a book that is Unread (or
  has no status) it becomes Next. A Want to Read book created in BookShelf gets Wishlist when the
  instance has it (the user does not have it yet), else Next.
- Owned with no user_book: Unread.
- Ignored (6): nothing happens in BookShelf, and the book is not created there.
- A user_book's status always wins over Owned.

Only Unread uses Owned: the sync never marks other books owned, and never removes a book from
Owned (starting a book you own keeps it owned). If Hardcover turns out not to allow "owned with no
status" (First step), Unread books are not sent to Hardcover at all, as the user asked.

### Matching a BookShelf book on Hardcover

Every book in the user's library (their `user_books` rows, whoever owns the book) is considered.

1. By identifier: ISBN-13, ISBN-10, ASIN against `editions` (`isbn_13`, `isbn_10`, `asin`, with
   `_in` lists of many identifiers per request). Gives the Hardcover book and the edition.
2. Otherwise by search (`search`, title plus first author, one request per book): accepted only when
   the title or one of the Hardcover book's alternative titles matches once normalized (a
   translation counts as the same book) and one author matches with the 2.70.0 author matching
   (accents, initials, surname-first order). The similar-books work writes the same rule; use one
   shared helper.
3. Otherwise the book goes to "To match".

### Matching a Hardcover book in BookShelf

For each book in the user's Hardcover library (user_books, plus Owned books with no user_book) that
is not linked yet:

1. The identifiers of its user_book edition (and of the book's other editions when cheap: nested
   fields cost nothing) against every book the user can reach (their own, public, shared with
   them), then the same title-and-author rule.
2. A confident match on a book already in their library: link it. A confident match on a book they
   can reach but have not added: add it to their library (a `user_books` row), no new book.
3. A doubtful match (same author, close title, or two candidates): "To match". Never create it.
4. No match at all: create a personal book owned by the user with Hardcover's title, authors
   (found or created with the 2.70.0 matching), description, year, ISBN, series and position, and
   the cover stored locally. The similar-books "add" builds the same book; use one shared function.

### One copy per book (Claude's call)

Links are strictly one to one: a Hardcover book is linked to at most one BookShelf book and the
other way round. Hardcover keeps one user_book per book, and merging several copies' statuses and
ratings into one would make values flip between the apps.

- Several BookShelf books match one Hardcover book (an Italian and an English copy, an ebook and a
  paperback): the one linked is the one with a rating, else the most advanced status (Done, DNF,
  On Hold, Current, Next, Wishlist, Unread), else the oldest in the library. The others go to To
  match as "another copy of a linked book", where the user can make one of them the linked copy
  instead, or mark it "Not on Hardcover".
- A Hardcover user_book whose only match is a BookShelf book already linked to another Hardcover
  book (Hardcover sometimes keeps a translation as its own book): To match, never linked
  automatically and never created as a new book.

### To match

- A page under Account → Hardcover listing both kinds: BookShelf books not found on Hardcover, and
  Hardcover books with doubtful BookShelf candidates.
- For a BookShelf book: pick one of the top Hardcover search hits, paste a Hardcover book link, or
  "Not on Hardcover" (never asked again).
- For a Hardcover book: pick the BookShelf book it is, "Add as a new book", or "Skip" (never asked
  again).
- Choosing links the pair; the next run syncs it.

### Deciding what changes (no flip-flop)

For every linked pair the sync keeps the last state it saw on each side after the previous run:
BookShelf status and rating, Hardcover status, owned and rating. At each run, field by field
(status apart from rating):

- Neither side changed since last time: nothing.
- Only BookShelf changed: write BookShelf's value to Hardcover.
- Only Hardcover changed: write Hardcover's value to BookShelf.
- Both changed, to values that map to the same thing: nothing to write.
- Both changed, differently: Hardcover's `updated_at` against BookShelf's
  `user_books.updatedAt`; the later one wins. The BookShelf stamp is loose (reader saves move it),
  so a tie-ish case favours BookShelf; this only happens when both sides were edited within the
  same hour.
- When a value cannot be written (below), the sync records what each side now holds, so the
  difference does not trigger again at every run.

First link of a pair (no previous state):

- Status: a side with no real status (Unread, no status, Owned only, not there) takes the other
  side's status. Two different real statuses: Done / Read wins over everything; otherwise the later
  change wins as above.
- Rating: one side empty takes the other's. Two different ratings: BookShelf wins (the main
  library).
- Dates: fill blanks only.

Cases that cannot be written, and what happens instead:

- Book back to Unread in BookShelf while it has a status on Hardcover: a status can only be removed
  by deleting the user_book, which also deletes its rating, review and reads. The sync does not
  delete: Hardcover keeps its status, the book is listed as "left as is" in the run summary.
- A rating on an Unread book: Hardcover keeps ratings on user_books only, so it would need a
  status. Not sent; listed the same way.
- The mirror case (Claude's call): a user_book deleted on Hardcover while the book stays in Owned.
  Read literally that is "Unread", but deleting the user_book is the only way to remove a status
  on Hardcover, and the sync never turns a deletion into a loss of data: BookShelf keeps its
  status, rating and dates, and the book is listed as "left as is". A later change made in
  BookShelf on that book sends its whole state again (which recreates the user_book).

### Dates

- Sending Current, Done or DNF to a user_book with no read: one `user_book_read` with
  `started_at` = BookShelf's start date and, for Done, `finished_at` = its completed date.
- Taking Current, Read or DNF from Hardcover: BookShelf's empty start and completed dates are
  filled from the latest read (or `first_started_reading_date` / `last_read_date`); filled dates
  are passed to `applyStatusChange` instead of today's stamp. Completion notifications only for a
  finish dated today, as the Audiobookshelf sync does.
- A date present on both sides is never changed.
- Status changes taken from Hardcover keep BookShelf's dates (Claude's call). `applyStatusChange`
  clears the completed date on any status but Done, and both dates on Next, Wishlist and Unread,
  as a manual change does. The sync passes the book's current dates explicitly instead, so a Read
  → Want to Read or a re-read (Read → Currently Reading) on Hardcover never erases reading history
  in BookShelf. A Next book may then keep a completed date; stats count Done books only.
- A Read pulled with no date on Hardcover gets no completed date, not today's.
- A year-only or otherwise partial BookShelf date is not sent.

### Removals

- A linked book removed from the user's BookShelf library: nothing happens on Hardcover. The pair
  is kept as "removed in BookShelf", so the next run does not add it back to BookShelf.
- A linked book that disappears from Hardcover (no user_book, not owned): nothing happens in
  BookShelf. The pair is kept as "removed on Hardcover", so it is not pushed back.
- The account card can list these and let the user re-link one.

### Running

- A background loop, like `startAbsSyncScheduler`: every minute it looks for connected users with
  Sync on whose last run is an hour old, and runs them one at a time. "Sync now" queues one right
  away. One run per user at a time; a run is not started again while one is going.
- Each run: read the whole Hardcover library (paged `user_books` and the Owned list), read the
  user's BookShelf library, match what is new, then write changes one book at a time.
- A run stops cleanly when the quota gets low and carries on at the next run: every pair is saved
  as soon as it is synced, so a first sync of a large library can span several runs (writes cost
  one request per book, about 60 a minute).
- Quota: one limiter per token, process-wide, that follows the `RateLimit` headers and
  `Retry-After` and keeps the burst under 10. The sync is the lowest priority: it stops for the day
  while a reserve remains for metadata searches and suggestions (builder's call on the numbers).
  The metadata provider and the similar-books client should use the same limiter; moving them
  onto it is a separate change in their own files.
- Errors on one book are recorded against that book and the run goes on; network errors, 5xx and
  timeouts end the run and the next one retries.

## First step: a check against the real API

Before any table or page, a throwaway script in `dev_only/` runs with the user's token:

1. Reads `me`, a page of the user's library, and the Owned list.
2. **Owned with no status**, on one book the user names, with their OK since it writes to their
   real account: `edition_owned` on a book not in their library, then read back whether a
   user_book appeared (and with which status) and whether the book is in Owned; then undo it
   (check whether calling `edition_owned` again toggles it off, else remove it from the list).
3. Whether `insert_user_book` publishes an activity to followers for each book (a first sync of
   hundreds of books should not flood their feed), and whether anything (such as the `imported`
   flag) prevents that.
4. ISBN lookup with an `_in` list, and the search rule, on a few of the user's books, including an
   Italian one.

If step 2 shows a status is forced, Unread books are not sent (the user's fallback). If step 3
shows feed flooding that cannot be avoided, the user is told before the first full sync.

## Testing

- Vitest with mocked Hardcover responses: mapping both ways, the change rules (one side changed,
  both, same meaning, first link), cases that cannot be written, removals not coming back,
  matching (identifier, search, doubtful, created, added from reach), quota stop and resume, token
  rejected, token never in responses or logs.
- A real run with the user's token on their library before release, starting with Sync off and a
  preview of what the first run would do (counts and the first items of each kind), then on.

## Settled by the builder check

- A user without the ADD_BOOKS permission never gets books created in BookShelf: such Hardcover
  books go to To match (they can still be linked to a book the user can reach).
- Books left in To match are not searched again at every run; a new search happens only when the
  book's ISBN, ASIN, title or authors change, or the user asks.
- Links survive book merges (they move to the kept book, like the Audiobookshelf links) and
  deletions (kept as "removed in BookShelf"), so a removed book cannot come back.
- The shared matching and book-creation helpers are extracted once the similar-books work has
  landed; until then this work does not touch that session's files.

## Left to the builder

- Table and column names, the migration, the exact GraphQL queries.
- Limiter numbers and the daily reserve.
- Page layout of the Account card and the To match page, within the app's existing styles.
- Whether the first-run preview is a dry-run of the same code path (preferred) or a count only.
- Italian and English strings in the i18n messages; a section in `docs/` for members (how to get a
  token, what syncs, what does not).

## First step results (read-only part, 2027-01-01)

- The token works with a nested `me { user_books { ... } }` as well as `user_books(where: {user_id})`.
  The user's Hardcover library today: 2 user_books (both Read, one rated); the Owned list exists
  and is empty.
- `editions(where: {isbn_13: {_in: [...]}})` works in one request; an Italian edition (ISBN
  9788845278655) and an English one (9780156001311) both belong to the same Hardcover book
  (365331, The Name of the Rose), so identifiers also bridge translations.
- `search` returns junk titles next to the real book ("By Umberto Eco - Il Nome Della Rosa", study
  guides, graphic novels): the strict title-or-alternative-title rule is needed.
- Adding or changing a user_book creates a `UserBookActivity` (seen in the user's activities).
  `UserBookCreateInput` has an `imported` field, to test as a way to keep a bulk first sync out of
  followers' feeds.
- Mutation shapes: `insert_user_book(object: UserBookCreateInput) -> { id error user_book }`,
  `update_user_book(id, object: UserBookUpdateInput) -> { id error user_book }`,
  `insert_user_book_read(user_book_id, user_book_read: DatesReadInput) -> { id error user_book_read }`,
  `edition_owned(id) -> { id list_book }`, `delete_user_book(id) -> { id book_id user_id user_book }`.
- `UserBookCreateInput` also takes `first_started_reading_date`, `last_read_date`, `date_added`;
  `DatesReadInput` takes `started_at`, `finished_at`, `finished_at_precision`.
- Rate limit headers arrive as documented; the burst (10) empties after about 8 quick requests, so
  the 1.1 s pacing is needed.
- New API key URL: `https://hardcover.app/account/api/keys/new`.

## First step results (write test on "Il nome della rosa", with the user's OK, 2027-01-01)

- **Owned with no status works**: `edition_owned` put the edition in the Owned list and created no
  user_book. So Unread books are sent as owned (`UNREAD_AS_OWNED = true`).
- `edition_owned` is idempotent, not a toggle: a second call changes nothing. Removing a book from
  Owned is `delete_list_book(id)` (`write:lists`); the sync never needs it.
- `edition_owned` creates a `ListActivity` (visible to followers).
- `insert_user_book` with `imported: true` created **no** activity.
- The test left nothing behind: the test user_book was deleted, the list_book removed with
  `delete_list_book`, the test ListActivity removed with `delete_activities_by_pk`; the Owned count
  is back to 0 and the latest activities are the user's own from before.

Consequences for the build (Claude's calls):

- The first sync run of a connection (the first that is not a preview) inserts user_books with
  `imported: true`, so a bulk first sync does not flood followers' feeds. Later runs insert without
  it: a book finished in BookShelf then shows on Hardcover as it would if marked there.
- The first sync also removes the ListActivities its own `edition_owned` calls created: at the end
  of the run, one `activities(where: {user_id, event: {_eq: "ListActivity"}, book_id: {_in: [...]},
  created_at: {_gte: <run start>}})` query and one `delete_activities(where: {id: {_in: [...]}})`
  per batch of up to 100 books. This needs the `read:social` and `write:social` scopes: they are
  pre-checked in the new-token link but optional; without them the activities stay and the run
  summary says so.
