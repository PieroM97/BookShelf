# Hardcover Library Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each BookShelf user connects their Hardcover account with a personal token; statuses (Unread as "owned, no status"), ratings and reading dates sync both ways every hour, books missing on one side are added, doubtful ones wait in a To match list.

**Architecture:** A Hardcover GraphQL layer (`hardcoverApi.ts` transport with server-wide pacing, `hardcoverLibrary.ts` typed queries/mutations behind an injectable interface), pure rules (`hardcoverSyncRules.ts` mapping and per-field change decisions, `hardcoverMatch.ts` matching), two tables (connections, links with last-seen state per pair), a per-user run plus a minute-tick scheduler (`hardcoverSyncService.ts`, modelled on `absSyncService.ts`), account routes and a card modelled on the Audiobookshelf connection.

**Tech Stack:** SvelteKit 2 / Svelte 5 runes, TypeScript strict, SQLite + Drizzle, Vitest (`npm test`, one fresh DB per test file via `test/setup/db.ts`), Hardcover GraphQL API.

**Spec:** `docs/superpowers/specs/2027-01-01-hardcover-library-sync-design.md`

## Global Constraints

- Endpoint `https://api.hardcover.app/v1/graphql`, header `authorization: Bearer <token>`, User-Agent `BookShelf/<APP_CONFIG version> (self-hosted; Hardcover sync)`.
- Free plan: 5,000 requests a day, 60 a minute, burst 10; every top-level field (aliases included) costs one request. Sync stops for the day when the `daily` remaining drops to `DAILY_RESERVE = 1000`.
- `search` times out at 2 s, other queries at 30 s. Never use `_like`, `_ilike`, `_regex` or kin.
- Hardcover status ids: 1 Want to Read, 2 Currently Reading, 3 Read, 4 Paused, 5 Did Not Finish, 6 Ignored. Ownership = the user's list named "Owned", set with `edition_owned(id: <edition id>)`; `owned` is not an input of `insert_user_book` / `update_user_book`.
- Scopes checked at connect: `read:me`, `read:library`, `write:library`, `read:lists`, `read:catalog` (required); `read:social`, `write:social` (optional: first-sync activity cleanup). Task 1 results are in the spec's "First step results" sections: `UNREAD_AS_OWNED = true`, `edition_owned` is idempotent and creates a `ListActivity`, `insert_user_book` with `imported: true` creates no activity.
- The token never reaches the browser, a log line, an error message or an API response (fingerprint only, via `secretFingerprint`). Sealed with `sealSecret`/`openSecret`.
- The sync never deletes anything: no `delete_user_book`, no BookShelf book or `user_books` deletion.
- BookShelf status changes only through `applyStatusChange(..., { source: 'hardcover_sync', userId, dates, notify })`; ratings through `writePersonal`.
- Every user-facing string in `src/lib/i18n/messages/account.ts`, English and Italian (`en` and `it` objects; `it` is typed `Record<keyof typeof en, string>`).
- Shared checkout: several sessions edit this working tree. Execute in a git worktree (superpowers:using-git-worktrees) created from `main` **after** the similar-books session (`hardcover_similar`, drizzle 0016) has committed; its `hcTitleKey`, `findOrCreateSeriesByTitle` and `hardcoverSimilarClient.ts` are then on `main`. This plan's migration is `0017_hardcover_sync`.
- One commit for the whole feature at the end (CLAUDE.md: version bump in the same commit; Conventional Commit; no Anthropic branding). Tasks end with a green checkpoint, not a commit.

## Review Focus

- A Hardcover token expired or reset mid-run (401 after some writes): the run stops, writes already made stay recorded, the card says Reconnect, one notification only. Test in Task 9.
- A large first sync (hundreds of books) crossing the daily reserve or a 429: the run stops as `partial`, every synced pair is saved, the next run continues without duplicating a user_book. Test in Task 9.
- The same book twice in BookShelf (Italian and English copies, or ebook and paperback) matching one Hardcover book: exactly one link, the other copy in To match, no status flip between runs. Test in Task 9.
- A BookShelf book deleted or merged after it was linked: no recreation from Hardcover at the next run; a merge moves the link to the kept book. Tests in Tasks 5 and 9.
- Year-only completed dates (another session adds them): never sent to Hardcover, never overwritten by a Hardcover date. Test in Task 2.

---

### Task 1: Check the API against the real account (gate) — DONE 2027-01-01, results in the spec

**Files:**
- Create: `dev_only/hardcover-sync-spike.mjs` (gitignored, throwaway; reads the token from `metadata.hardcover_api_key` in `data/database.sqlite`, prints statuses and ids, never the token)
- Modify: `docs/superpowers/specs/2027-01-01-hardcover-library-sync-design.md` (append a "First step results" section)

- [ ] **Step 1: Read-only checks.** `me { id username }`; one page of `user_books(where: {user_id: {_eq: <me>}})` with `id status_id rating updated_at book_id edition_id`; `lists(where: {user_id: {_eq: <me>}, name: {_eq: "Owned"}}) { id list_books { book_id edition_id } }`; `editions(where: {isbn_13: {_in: [...]}})` with 3 ISBNs from the local DB; `search(query: "<title> <author>", query_type: "Book", per_page: 5)` for one Italian book. Record each response's shape (field names actually returned, the `RateLimit` header).
- [ ] **Step 2: Ask the user** for one book not in their Hardcover library to use as a test, and for their OK to write to their real account (mark owned, add, then undo). Do not run Step 3 without that OK.
- [ ] **Step 3: Owned with no status.** `edition_owned(id: <edition>)`; read back `user_books(where: {book_id: {_eq: <book>}})` and the Owned list. Then call `edition_owned` again and read back: record whether it toggles. Undo whatever remains (a second call, or removing the list_book).
- [ ] **Step 4: Activity on add.** `insert_user_book(object: {book_id, status_id: 1})`, read `activities(where: {user_id: {_eq: <me>}}, order_by: {created_at: desc}, limit: 3) { event created_at }`, record whether an activity appeared; then `delete_user_book(id: <the test user_book only>)` (the one deletion allowed: the spike's own test row).
- [ ] **Step 5: Record results** in the spec: `UNREAD_AS_OWNED` = true when Step 3 left the book owned with no user_book, else false; whether `edition_owned` toggles; whether adds publish activities; exact mutation return shapes. If adds publish activities, tell the user before Task 12's first full run.

### Task 2: Mapping and change rules (pure)

**Files:**
- Create: `src/lib/server/services/hardcoverSyncRules.ts`
- Test: `test/hardcover/syncRules.test.ts`

**Interfaces:**
- Produces:
  - `type BsStatus = 'UNREAD' | 'NEXT' | 'WISHLIST' | 'CURRENT' | 'READ' | 'ON_HOLD' | 'DNF' | null` (null = in library, no status)
  - `type HcStatusId = 1 | 2 | 3 | 4 | 5 | 6`
  - `interface BsSide { status: BsStatus; rating: number | null; startDate: string | null; completedDate: string | null; updatedAt: string }`
  - `interface HcSide { statusId: HcStatusId | null; owned: boolean; rating: number | null; startedAt: string | null; finishedAt: string | null; updatedAt: string | null }` (`statusId` null = no user_book)
  - `interface LastSeen { bsStatus: BsStatus; bsRating: number | null; hcStatusId: HcStatusId | null; hcOwned: boolean; hcRating: number | null }`
  - `type HcTarget = { kind: 'status'; statusId: 1 | 2 | 3 | 4 | 5 } | { kind: 'owned' } | { kind: 'skip' }`
  - `hcTargetFor(status: BsStatus, unreadAsOwned: boolean): HcTarget` (UNREAD/null → owned, or skip when `unreadAsOwned` is false)
  - `bsStatusFromHc(hc: HcSide, current: BsStatus | undefined, hasWishlist: boolean): BsStatus | 'keep' | 'ignore'` (`current` undefined = book being created)
  - `interface PairDecision { toHc: { status?: HcTarget; rating?: number | null; read?: { startedAt: string | null; finishedAt: string | null } }; toBs: { status?: BsStatus; rating?: number | null; dates?: { startReadingDate: string | null; completedDate: string | null } }; notes: PairNote[]; nextLast: LastSeen }`
  - `type PairNote = 'left_as_is_unread' | 'rating_on_unread' | 'hc_status_removed'`
  - `decidePair(input: { bs: BsSide; hc: HcSide; last: LastSeen | null; hasWishlist: boolean; unreadAsOwned: boolean; hcHasRead: boolean }): PairDecision`
  - `isFullDate(value: string | null): value is string` (`/^\d{4}-\d{2}-\d{2}$/`)

- [ ] **Step 1: Write the failing tests** (one `it` per line, values from the spec):

```ts
// hcTargetFor
expect(hcTargetFor('NEXT', true)).toEqual({ kind: 'status', statusId: 1 });
expect(hcTargetFor('WISHLIST', true)).toEqual({ kind: 'status', statusId: 1 });
expect(hcTargetFor('CURRENT', true)).toEqual({ kind: 'status', statusId: 2 });
expect(hcTargetFor('READ', true)).toEqual({ kind: 'status', statusId: 3 });
expect(hcTargetFor('ON_HOLD', true)).toEqual({ kind: 'status', statusId: 4 });
expect(hcTargetFor('DNF', true)).toEqual({ kind: 'status', statusId: 5 });
expect(hcTargetFor('UNREAD', true)).toEqual({ kind: 'owned' });
expect(hcTargetFor(null, true)).toEqual({ kind: 'owned' });
expect(hcTargetFor('UNREAD', false)).toEqual({ kind: 'skip' });
// bsStatusFromHc
expect(bsStatusFromHc(hc({ statusId: 1 }), 'NEXT', true)).toBe('keep');
expect(bsStatusFromHc(hc({ statusId: 1 }), 'WISHLIST', true)).toBe('keep');
expect(bsStatusFromHc(hc({ statusId: 1 }), 'UNREAD', true)).toBe('NEXT');
expect(bsStatusFromHc(hc({ statusId: 1 }), undefined, true)).toBe('WISHLIST');
expect(bsStatusFromHc(hc({ statusId: 1 }), undefined, false)).toBe('NEXT');
expect(bsStatusFromHc(hc({ statusId: null, owned: true }), undefined, true)).toBe('UNREAD');
expect(bsStatusFromHc(hc({ statusId: 6 }), 'READ', true)).toBe('ignore');
expect(bsStatusFromHc(hc({ statusId: 3, owned: true }), 'UNREAD', true)).toBe('READ');
```

`decidePair` cases (assert `toHc`, `toBs`, `notes`, and that `nextLast` equals what each side now holds):
  - `unchanged both sides → nothing written`
  - `only BookShelf status changed (NEXT→READ) → toHc.status {status 3}`
  - `only Hardcover rating changed (4→4.5) → toBs.rating 4.5`
  - `status changed in BookShelf and rating on Hardcover → both applied`
  - `both changed to same meaning (BS WISHLIST, HC 1) → nothing written`
  - `both changed differently → later updatedAt wins; equal timestamps → BookShelf wins`
  - `first link: BookShelf UNREAD, Hardcover 2 → toBs.status CURRENT`
  - `first link: BookShelf READ, Hardcover 2 (HC later) → toHc.status {status 3}`
  - `first link: both real statuses differ, neither READ → later wins`
  - `first link: ratings 3 and 4 → BookShelf wins (toHc.rating 3)`; `first link: only Hardcover rated → toBs.rating`
  - `BookShelf back to UNREAD while Hardcover has status → nothing to Hardcover, note left_as_is_unread, nextLast records both`
  - `rating on an UNREAD book with no user_book → not sent, note rating_on_unread`
  - `user_book deleted on Hardcover, still owned, BookShelf READ → BookShelf untouched, note hc_status_removed`
  - `pull READ keeps BookShelf dates: BS start 2026-03-01 completed null, HC finished 2026-04-02 → toBs.dates {startReadingDate: '2026-03-01', completedDate: '2026-04-02'}`
  - `pull Want to Read onto a READ book keeps completedDate (toBs.dates carries the existing dates)`
  - `pull READ with no Hardcover date → completedDate null, never today`
  - `push READ with no Hardcover read → toHc.read {startedAt: BS start, finishedAt: BS completed}`; `hcHasRead true → no toHc.read`
  - `year-only completedDate '2026' → toHc.read.finishedAt null`
  - `second call with the first call's nextLast and no changes → nothing written (no flip-flop)`

- [ ] **Step 2: Run** `npx vitest run test/hardcover/syncRules.test.ts` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `hardcoverSyncRules.ts`. Status and rating are decided independently. "Changed" means differs from `last` (for `bs`: `bsStatus`/`bsRating`; for `hc`: `hcStatusId`, `hcOwned`, `hcRating`). Two BookShelf statuses count as the same when `hcTargetFor` gives the same target. Status ordering for "more advanced" is only READ-wins-all (spec); other first-link conflicts go by `updatedAt`. Dates on pull: `startReadingDate = bs.startDate ?? hc.startedAt ?? null`, `completedDate = bs.completedDate ?? (status READ ? hc.finishedAt : null) ?? null`, then keep BookShelf's value whenever it is non-null.
- [ ] **Step 4: Run** the test file — Expected: PASS.

### Task 3: Transport with shared pacing

**Files:**
- Create: `src/lib/server/services/hardcoverApi.ts`
- Modify: `src/lib/server/services/hardcoverSimilarClient.ts` (replace its private `pace`, `API_URL`, 429 retry with `hcPace` / `hcPost` from the new module; behaviour unchanged)
- Test: `test/hardcover/api.test.ts`; regression `test/recommendations/hardcoverClient.test.ts`

**Interfaces:**
- Produces:
  - `class HardcoverTokenRejected extends Error` (401), `class HardcoverScopeMissing extends Error { scopes: string[] }` (403 `insufficient_scope`), `class HardcoverQuotaLow extends Error { resetInSec: number }`, `class HardcoverUnavailable extends Error` (network, timeout, 5xx, GraphQL `errors`) — re-export the last from here and make `hardcoverSimilarClient.ts` import it, so both features share one class.
  - `interface HcCallOptions { fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; timeoutMs?: number; reserve?: number }`
  - `hcPost<T>(token: string, query: string, variables: Record<string, unknown>, opts?: HcCallOptions): Promise<{ data: T; dailyRemaining: number | null }>`
  - `hcPace(sleep?: (ms: number) => Promise<void>): Promise<void>` (one request at a time server-wide, 1,100 ms apart, on `globalThis.__hardcoverPace`)
  - `parseDailyRemaining(header: string | null): number | null`

- [ ] **Step 1: Write the failing tests:** `401 → HardcoverTokenRejected`; `403 {error: 'insufficient_scope', scope: 'write:library'} → HardcoverScopeMissing with scopes ['write:library']`; `429 with Retry-After 2 → sleeps 2000 ms then retries once; second 429 → HardcoverUnavailable`; `GraphQL errors array → HardcoverUnavailable`; `parseDailyRemaining('"Free";r=8;t=0, "daily";r=4231;t=51234') === 4231`; `after a response reporting daily r=1000, the next call with the default reserve throws HardcoverQuotaLow without sending` (`hcPost` keeps the last seen remaining per token fingerprint and checks it before sending; `reserve: 0` still sends); `no thrown message or error property contains the token`; `two concurrent calls are spaced ≥1100 ms (fake sleep records)`.
- [ ] **Step 2: Run** `npx vitest run test/hardcover/api.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `hardcoverApi.ts`; then switch `hardcoverSimilarClient.ts` to it (its metadata and suggestion calls pass `reserve: 0`, the sync passes the default).
- [ ] **Step 4: Run** `npx vitest run test/hardcover/api.test.ts test/recommendations/` — Expected: PASS, similar-books tests unchanged.

### Task 4: Library queries and mutations

**Files:**
- Create: `src/lib/server/services/hardcoverLibrary.ts`
- Test: `test/hardcover/library.test.ts`

**Interfaces:**
- Consumes: `hcPost`, error classes (Task 3).
- Produces:
  - `interface HcLibraryEntry { hcBookId: number; editionId: number | null; userBookId: number | null; side: HcSide; title: string; altTitles: string[]; authors: string[]; identifiers: { isbn13: string[]; isbn10: string[]; asin: string[] } }` (Owned-only books: `userBookId` null, `side.statusId` null, `side.owned` true)
  - `interface HcBookDetails { hcBookId: number; editionId: number | null; title: string; altTitles: string[]; authors: string[]; description: string | null; year: number | null; isbn13: string | null; isbn10: string | null; asin: string | null; coverUrl: string | null; series: { name: string; position: number | null } | null; slug: string }`
  - `interface HardcoverLibraryApi { me(): Promise<{ id: number; username: string }>; checkScopes(): Promise<string[]> /* missing read scopes */; library(hcUserId: number): Promise<HcLibraryEntry[]>; editionsByIdentifiers(ids: { isbn13: string[]; isbn10: string[]; asin: string[] }): Promise<{ editionId: number; hcBookId: number; isbn13: string | null; isbn10: string | null; asin: string | null }[]>; search(title: string, author: string | null): Promise<{ hcBookId: number; title: string; altTitles: string[]; authors: string[] }[]>; books(ids: number[]): Promise<HcBookDetails[]>; insertUserBook(o: { hcBookId: number; editionId: number | null; statusId: 1|2|3|4|5; rating: number | null; imported: boolean; firstStartedReadingDate?: string | null; lastReadDate?: string | null }): Promise<{ userBookId: number; updatedAt: string | null }>; updateUserBook(userBookId: number, o: { statusId?: 1|2|3|4|5; rating?: number | null }): Promise<{ updatedAt: string | null }>; insertRead(userBookId: number, r: { startedAt: string | null; finishedAt: string | null; editionId: number | null }): Promise<void>; markOwned(editionId: number): Promise<void>; ownedActivitiesSince(bookIds: number[], sinceIso: string): Promise<number[]> /* ListActivity ids, ≤100 book ids per call */; deleteActivities(ids: number[]): Promise<void> /* delete_activities(where: {id: {_in}}), ≤100 per call */; readonly dailyRemaining: number | null }`
  - `createHardcoverLibrary(token: string, opts?: HcCallOptions): HardcoverLibraryApi`

- [ ] **Step 1: Write the failing tests** with a fake `fetchImpl` that records request bodies: `library pages user_books 100 at a time until a short page`; `library adds Owned list books that have no user_book as statusId null, owned true`; `a user_book whose book is in Owned gets owned true`; `editionsByIdentifiers sends at most 100 identifiers per request and one request per chunk`; `search sends "<title> <author>" with query_type Book and per_page 5`; `insertUserBook sends book_id, edition_id, status_id, rating, imported and never owned`; `an insert_user_book response with a non-null error → HardcoverUnavailable carrying that error text`; `ownedActivitiesSince filters event ListActivity, the book ids and created_at >= since`; `markOwned calls edition_owned(id)`; `the mutation shapes match Task 1's recorded results`.
- [ ] **Step 2: Run** `npx vitest run test/hardcover/library.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with the field names recorded in Task 1. `editionId` for a book found by title: its `default_physical_edition_id`, else `default_ebook_edition_id`, else `default_audio_edition_id`, else null (then `markOwned` is not possible: the caller notes it).
- [ ] **Step 4: Run** — Expected: PASS.

### Task 5: Tables, migration, merge, notification

**Files:**
- Modify: `src/lib/server/db/schema.ts` (tables `hardcoverConnections`, `hardcoverLinks`; `userPreferences.notifyHardcoverConnection` boolean default true)
- Create: `drizzle/0017_hardcover_sync.sql` via `npm run db:generate` (rename to this tag, journal updated)
- Modify: `src/lib/server/db/index.ts` (`safeCreateTable` blocks with a "Same as drizzle/0017_hardcover_sync.sql" comment, the preference column added for existing DBs the way `notifyAbsConnection` was, a `completeStep` line)
- Modify: `src/lib/server/services/statusService.ts` (`StatusChangeSource` gains `'hardcover_sync'`)
- Modify: `src/lib/server/services/bookService.ts` (`mergeBooks` moves the source's links to the target; when the target already has a link for that user the source's link becomes `removed_bs` with `bookId` null)
- Modify: `src/lib/server/services/notificationService.ts` (type `'hardcover_connection_problem'` → pref `notifyHardcoverConnection`; `notifyHardcoverConnectionProblem(userId: number, code: 'token_rejected' | 'scope_missing' | 'decrypt_failed', baseUrl?: string)`, click `/account/settings#hardcover`)
- Modify: `src/lib/server/services/userPreferencesService.ts` (the new preference, like `notifyAbsConnection`)
- Test: `test/hardcover/tables.test.ts`

**Interfaces:**
- Produces (schema):
  - `hardcover_connections`: `id`, `userId` unique FK cascade, `hcUserId` integer unique not null, `hcUsername`, `tokenCiphertext` not null, `tokenFingerprint` not null, `syncEnabled` 0/1 default 0, `connectedAt`, `lastRunAt`, `lastRunKind` (`sync` | `preview`), `lastRunOutcome` (`ok` | `partial` | `failed`), `lastRunSummary` (JSON text), `initialSyncDoneAt` (set when a non-preview run first ends `ok`), `lastError`, `lastErrorAt`, `notifiedError`, `createdAt`, `updatedAt`.
  - `hardcover_links`: `id`, `userId` FK cascade, `bookId` FK books `set null`, `hcBookId`, `hcEditionId`, `hcUserBookId`, `state` CHECK in (`linked`, `removed_bs`, `removed_hc`, `unmatched_bs`, `unmatched_hc`, `other_copy`, `ignored_bs`, `ignored_hc`), `matchedBy` (`isbn` | `asin` | `title` | `manual` | `created` | `reach`), `lastBsStatus`, `lastBsRating`, `lastHcStatusId`, `lastHcOwned` 0/1, `lastHcRating`, `lastSyncedAt`, `note`, `candidates` (JSON text), `searchKey` (identifiers + title + authors at the last failed search), `createdAt`, `updatedAt`; partial unique indexes on (`userId`, `bookId`) where `bookId` not null and (`userId`, `hcBookId`) where `hcBookId` not null.
  - `type HardcoverLinkState`, `type HardcoverConnection = typeof hardcoverConnections.$inferSelect`, `type HardcoverLink = typeof hardcoverLinks.$inferSelect`.

- [ ] **Step 1: Write the failing tests:** `a fresh DB has both tables and the preference column`; `a second link for the same user and book is refused`; `deleting a linked book leaves the link with bookId null`; `mergeBooks(target, source) moves the source's link to target`; `mergeBooks when both are linked for the same user → source link removed_bs, bookId null`; `applyStatusChange accepts source hardcover_sync`; `notifyHardcoverConnectionProblem respects notifyHardcoverConnection false`.
- [ ] **Step 2: Run** `npx vitest run test/hardcover/tables.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the schema, migration, boot DDL and the service edits listed above.
- [ ] **Step 4: Run** `npm test` — Expected: PASS (whole suite: boot DDL changes touch every test file).

### Task 6: Connection service and account route

**Files:**
- Create: `src/lib/server/services/hardcoverConnectionService.ts`
- Create: `src/lib/server/services/hardcoverConnectLimiter.ts` (same numbers as `absConnectLimiter.ts`: 10 attempts per 15 minutes per acting user, key `hardcover-connect:user:<id>`)
- Create: `src/lib/server/services/hardcoverRunState.ts` (in-process run registry on a `globalThis` key, so the view can show progress without importing the sync service)
- Create: `src/routes/api/account/hardcover/+server.ts`
- Test: `test/hardcover/connection.test.ts`

**Interfaces:**
- Consumes: `createHardcoverLibrary` (Task 4), tables (Task 5), `sealSecret`, `openSecret`, `secretFingerprint`, `secretBoxRefusal`, `getSetting` for `metadata.hardcover_api_key`, `isAdmin`.
- Produces:
  - `interface RunSummary { kind: 'sync' | 'preview'; outcome: 'ok' | 'partial' | 'failed'; addedToHc: number; updatedOnHc: number; addedToBs: number; createdInBs: number; updatedInBs: number; toMatch: number; leftAsIs: number; errors: number; stoppedFor: 'quota' | 'token' | 'network' | null; activitiesLeft: number; samples: { action: string; bookId: number | null; hcBookId: number | null }[] }` (exported from `hardcoverConnectionService.ts`; `samples`: first 20 planned actions, ids only, for the preview)
  - `hardcoverRunState.ts`: `markRunStart(userId: number, total: number): void`, `markRunProgress(userId: number, done: number): void`, `markRunEnd(userId: number): void`, `getRunProgress(userId: number): { done: number; total: number } | null`, `isRunActive(userId: number): boolean`
  - `interface HardcoverConnectionView { connected: boolean; hcUsername: string | null; tokenFingerprint: string | null; syncEnabled: boolean; connectedAt: string | null; lastRunAt: string | null; lastRunKind: 'sync' | 'preview' | null; lastRunOutcome: 'ok' | 'partial' | 'failed' | null; lastRunSummary: RunSummary | null; lastError: string | null; running: { done: number; total: number } | null; toMatch: number; canUseMetadataKey: boolean; newTokenUrl: string }`
  - `connectHardcover(input: { userId: number; actorRole: string; token?: unknown; useMetadataKey?: boolean }, deps?: { lib?: (token: string) => HardcoverLibraryApi }): Promise<{ ok: true; view: HardcoverConnectionView } | { ok: false; status: number; code: 'invalid_token' | 'token_rejected' | 'scope_missing' | 'already_linked' | 'no_metadata_key' | 'forbidden' | 'secret_unavailable' | 'unavailable'; message: string; scopes?: string[] }>`
  - `disconnectHardcover(userId: number): Promise<void>` (deletes the connection and the user's links; never touches either library)
  - `setHardcoverSyncEnabled(userId: number, enabled: boolean): Promise<HardcoverConnectionView>`
  - `getHardcoverConnectionView(userId: number, role: string): Promise<HardcoverConnectionView>`
  - `openHardcoverToken(conn: HardcoverConnection): string` (throws `SecretBoxUnavailable` / Error like `openSecret`)
  - `NEW_TOKEN_URL`: Hardcover's New API Key URL (from the docs' `URLS.API_NEW_TOKEN_URL`, checked in Task 1) + `?scope=read:me+read:library+write:library+read:lists+read:catalog`
  - Route: `GET` → view; `PUT { token } | { useMetadataKey: true }` → connect (limiter first, 429 with `Retry-After`); `PATCH { syncEnabled: boolean }`; `DELETE`. Guests 403, signed-out 401, `cache-control: no-store` on GET.

- [ ] **Step 1: Write the failing tests** (fake `lib`): `connect stores the token sealed (ciphertext !== token) with a fingerprint and the Hardcover id and username`; `the view and every result never contain the token`; `a 401 from me() → 400 token_rejected`; `missing scopes → 400 scope_missing with the scope list`; `a Hardcover account already connected to another BookShelf user → 409 already_linked`; `reconnecting the same user with a new token replaces it and keeps links`; `useMetadataKey by a non-admin → 403 forbidden`; `useMetadataKey by an admin copies the key (changing the metadata setting afterwards leaves the connection's token unchanged)`; `useMetadataKey with no key saved → 400 no_metadata_key`; `secret box refusing → 503 secret_unavailable`; `sync starts off after connect`; `disconnect removes connection and links, user_books untouched`.
- [ ] **Step 2: Run** `npx vitest run test/hardcover/connection.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the service and route, following `absConnectionService.ts` / `api/account/abs/+server.ts` for gates, body parsing and limiter use.
- [ ] **Step 4: Run** — Expected: PASS.

### Task 7: Matching

**Files:**
- Create: `src/lib/server/services/hardcoverMatch.ts`
- Test: `test/hardcover/match.test.ts`

**Interfaces:**
- Consumes: `hcTitleKey` (`hardcoverSimilarClient.ts`), `personNameKey` (`#lib/utils/nameNormalization.ts`), `reachableBookCond` (`libraryShareService.ts`), `normalizeIsbn` (`bookLookupService.ts`), `normalizeAsin` (`absMatch.ts`).
- Produces:
  - `interface BsBookRef { bookId: number; title: string; authors: string[]; isbn13: string | null; isbn10: string | null; asin: string | null; inLibrary: boolean; status: BsStatus; rating: number | null; addedAt: string | null }`
  - `titleAuthorMatch(bs: { title: string; authors: string[] }, hc: { title: string; altTitles: string[]; authors: string[] }): 'confident' | 'doubtful' | 'none'` (confident: title or an alt title equal by `hcTitleKey` AND an author equal by `personNameKey`; doubtful: an author matches and one title key starts with the other, or titles equal with no author match)
  - `identifierKeys(b: { isbn13: string | null; isbn10: string | null; asin: string | null }): string[]` (`isbn13:…`, `isbn10:…`, `asin:…`, normalized)
  - `pickLinkedCopy(copies: BsBookRef[]): { linked: BsBookRef; others: BsBookRef[] }` (rating first, then status order READ, DNF, ON_HOLD, CURRENT, NEXT, WISHLIST, UNREAD/null, then oldest `addedAt`, then lowest id)
  - `loadLibraryRefs(userId: number): Promise<BsBookRef[]>` (the user's `user_books` rows with book fields and status key)
  - `loadReachableRefs(userId: number): Promise<BsBookRef[]>` (books the user can reach, `inLibrary` set from their rows)
  - `matchHcEntry(entry: HcLibraryEntry, refs: BsBookRef[], linkedBookIds: Set<number>): { kind: 'link'; ref: BsBookRef; by: 'isbn' | 'asin' | 'title' | 'reach' } | { kind: 'doubtful'; candidates: number[] } | { kind: 'none' }`

- [ ] **Step 1: Write the failing tests:** `Il nome della rosa matches The Name of the Rose through an alternative title and Umberto Eco`; `"Eco, Umberto" matches "Umberto Eco"`; `same title, different author → doubtful`; `two confident candidates → doubtful with both ids`; `a confident match already linked to another Hardcover book → doubtful` (spec: never linked automatically); `ISBN-10 on one side and ISBN-13 on the other of the same edition do not match by themselves (no conversion) but title+author still links`; `a reachable public book not in the library → link with by 'reach'`; `pickLinkedCopy prefers the rated copy, then READ over NEXT, then the older one`.
- [ ] **Step 2: Run** `npx vitest run test/hardcover/match.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.

### Task 8: Creating a book from Hardcover

**Files:**
- Create: `src/lib/server/services/hardcoverBookFactory.ts`
- Test: `test/hardcover/bookFactory.test.ts`

**Interfaces:**
- Consumes: `HcBookDetails` (Task 4), `createBook`, `findOrCreateAuthorByName`, `findOrCreateSeriesByTitle`, `downloadCoverImage`.
- Produces: `createBookFromHardcover(userId: number, hc: HcBookDetails): Promise<number>` (a personal book owned by `userId`, in their library with no status; the caller sets status and rating)

- [ ] **Step 1: Check first:** if `hardcoverSimilarService.ts` on `main` exports a function that builds the same book from Hardcover data, make `createBookFromHardcover` a thin adapter over it and keep only the tests below.
- [ ] **Step 2: Write the failing tests:** `creates a personal book owned by the user with title, authors in order, isbn13, summary from description, publishYear from year`; `an existing author spelled surname-first is reused, not duplicated`; `series name and position are set, an existing series found by title`; `a failing cover download still creates the book with no cover`; `the user has a user_books row for it`.
- [ ] **Step 3: Run** `npx vitest run test/hardcover/bookFactory.test.ts` — Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** — Expected: PASS.

### Task 9: The sync run

**Files:**
- Create: `src/lib/server/services/hardcoverSyncService.ts`
- Test: `test/hardcover/syncRun.test.ts` (a fake `HardcoverLibraryApi` holding an in-memory Hardcover library and counting requests; `UNREAD_AS_OWNED` injected both ways)

**Interfaces:**
- Consumes: everything above; `applyStatusChange`, `writePersonal`, `hasPermission(user, Permission.ADD_BOOKS)`, `todayInAppTz`, `getStatusByKey('WISHLIST')`, `notifyHardcoverConnectionProblem`.
- Consumes also: `RunSummary`, `openHardcoverToken`, `hardcoverRunState.ts` (Task 6).
- Produces:
  - `runHardcoverSync(userId: number, opts: { preview: boolean }, deps?: { lib?: (token: string) => HardcoverLibraryApi; unreadAsOwned?: boolean }): Promise<RunSummary>` (refuses with `outcome 'failed'` when `isRunActive(userId)`; calls `markRunStart` / `markRunProgress` / `markRunEnd`)
  - `UNREAD_AS_OWNED: boolean` (constant set from Task 1's result)

Run order: load connection and open token (decrypt failure → `failed`, `lastError decrypt_failed`, notify once) → `library()` → `loadLibraryRefs` / `loadReachableRefs` → refresh states of existing links (linked with `bookId` null or no `user_books` row → `removed_bs`; linked whose Hardcover book is gone from the library → `removed_hc`) → match unlinked BookShelf books (identifiers in one batched call, then `search` only for books whose `searchKey` changed) → match unlinked Hardcover entries (`matchHcEntry`; none + ADD_BOOKS → `books([id])` + `createBookFromHardcover`; none without ADD_BOOKS → `unmatched_hc`; `reach` → add to library) → several BookShelf copies for one Hardcover book → `pickLinkedCopy`, others `other_copy` → for each linked pair `decidePair`, apply writes, save `last*` and `lastSyncedAt` per pair immediately → summary on the connection. Preview runs every read and decision, writes nothing to either library or to links, stores the summary with `lastRunKind 'preview'`. `HardcoverQuotaLow` / 429 twice → `partial`, `stoppedFor 'quota'`; `HardcoverTokenRejected` → `failed`, `lastError token_rejected`, sync switch left on, notification only when `notifiedError` differs; one book's write error → `errors += 1`, pair left as before, run goes on.

- [ ] **Step 1: Write the failing tests:**
  - `first sync pushes a READ book with rating 4.5 as status 3 rating 4.5 and a read with its dates`
  - `first sync marks an UNREAD book owned and creates no user_book (unreadAsOwned true)`; `... sends nothing for it (unreadAsOwned false)`
  - `a Hardcover-only Read book with rating is created in BookShelf as READ with that rating and completedDate from the read`
  - `a Hardcover-only book for a user without ADD_BOOKS goes to unmatched_hc`
  - `a Hardcover-only book matching a reachable public book adds it to the library, no new book`
  - `second run with no changes makes zero write requests`
  - `rating changed on Hardcover → BookShelf rating updated, nothing written to Hardcover`
  - `status changed in BookShelf → one updateUserBook, nothing written to BookShelf`
  - `book removed from the BookShelf library → removed_bs, not re-added at the next two runs`
  - `linked book deleted from BookShelf → removed_bs, Hardcover untouched, not recreated`
  - `book gone from Hardcover → removed_hc, BookShelf untouched, not pushed back`
  - `user_book deleted on Hardcover but still owned → BookShelf keeps READ, note hc_status_removed`
  - `two BookShelf copies of one Hardcover book → one link (the rated copy), the other other_copy; statuses stable over two runs`
  - `quota reserve reached after 3 writes → partial; next run continues and creates no duplicate user_book`
  - `401 mid-run → failed, token_rejected, one notification across two runs`
  - `preview writes nothing (fake records zero mutations, links table unchanged, user_books unchanged) and reports the counts`
  - `a failed search is not repeated at the next run unless the book's title changed`
  - `completion notification only when the pulled finish date is today`
  - `runs before initialSyncDoneAt is set insert with imported true (a partial first sync continued by the next run too); runs after insert with imported false`
  - `runs before initialSyncDoneAt delete the ListActivities of the books it marked owned (one query and one delete per 100 books); without social scopes (fake throws HardcoverScopeMissing) the run still ends ok and the summary has activitiesLeft > 0`
- [ ] **Step 2: Run** `npx vitest run test/hardcover/syncRun.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `hardcoverSyncService.ts` (run part).
- [ ] **Step 4: Run** — Expected: PASS.

### Task 10: Scheduler, Sync now, To match API

**Files:**
- Modify: `src/lib/server/services/hardcoverSyncService.ts` (scheduler)
- Modify: `src/hooks.server.ts` (start it in `init`, in its own try/catch like `startAbsSyncScheduler`)
- Create: `src/routes/api/account/hardcover/sync/+server.ts` (`POST { preview?: boolean }` → 202 and starts the run in the background; 409 `already_running`; 400 `not_connected`)
- Create: `src/routes/api/account/hardcover/matches/+server.ts` (`GET` → the user's `unmatched_bs`, `unmatched_hc`, `other_copy`, `removed_bs`, `removed_hc` links with titles for display; `POST { linkId, action, hcBookId?, bookId?, hcUrl? }`)
- Create: `src/lib/server/services/hardcoverMatchActions.ts`
- Test: `test/hardcover/scheduler.test.ts`, `test/hardcover/matchActions.test.ts`

**Interfaces:**
- Produces:
  - `startHardcoverSyncScheduler(): void` (idempotent, `globalThis` key, 60 s tick, `unref`)
  - `hardcoverSchedulerTick(now?: number): Promise<number[]>` (exported for tests: user ids started; due = `syncEnabled` and (`lastRunAt` null or ≥ 60 min ago, preview runs not counted) and `lastError` not `token_rejected`/`decrypt_failed` and not `isRunActive`; users run one after another, never two at once)
  - `requestHardcoverSync(userId: number, preview: boolean): 'started' | 'already_running' | 'not_connected'`
  - `resolveHardcoverMatch(userId: number, input: { linkId: number; action: 'link_hc' | 'not_on_hc' | 'link_bs' | 'add_new' | 'skip' | 'make_linked_copy' | 'relink'; hcBookId?: number; bookId?: number; hcUrl?: string }): Promise<{ ok: true } | { ok: false; status: number; message: string }>` (`hcUrl`: a `hardcover.app/books/<slug>` link, resolved to a book id with one `books(where: {slug: {_eq}})` call; `link_bs` only to a book the user can reach; `add_new` needs ADD_BOOKS; every action only on the caller's own links)

- [ ] **Step 1: Write the failing tests:** `tick starts only due users (sync on, last sync run ≥60 min ago, no token error)`; `tick does not start a user whose run is going`; `a preview does not count as the last run`; `requestHardcoverSync twice → started then already_running`; `link_hc links the pair and the next run syncs it`; `not_on_hc → ignored_bs and never searched again`; `make_linked_copy swaps the link between two copies and resets last-seen state`; `link_bs to a book the user cannot reach → 404`; `another user's linkId → 404`; `hcUrl with a slug resolves to the book id`.
- [ ] **Step 2: Run** `npx vitest run test/hardcover/scheduler.test.ts test/hardcover/matchActions.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: PASS.

### Task 11: Account card, To match page, notification toggle, docs

**Files:**
- Create: `src/lib/components/account/HardcoverAccountCard.svelte` (props `{ initial: HardcoverConnectionView }`; states per spec "Connection": not connected → explanation, link to `newTokenUrl` (new tab), token field, Connect, "Use the metadata key" when `canUseMetadataKey`; connected → "Connected as @username", Sync switch, Sync now, Preview (shown while no sync run has happened), last run line with the `RunSummary` counts, progress `done/total` while running (poll GET every 3 s while running), To match count linking to `/account/hardcover`, Reconnect on `token_rejected`, Disconnect with confirm)
- Modify: `src/routes/account/settings/+page.server.ts` (load `hardcoverCard` for every role but guest) and `+page.svelte` (render the card with `id="hardcover"`, next to `AbsAccountCard`; notification toggle "Hardcover sync stopped" next to "Audiobookshelf Sync Stopped")
- Create: `src/routes/account/hardcover/+page.server.ts`, `+page.svelte` (To match page: sections "Not found on Hardcover", "On Hardcover, not sure which book", "Other copies", "Removed"; each row with the actions of Task 10)
- Modify: `src/lib/i18n/messages/account.ts` (keys `hardcoverAccount.*` and `accountSettings.hardcoverStopped*`, `en` and `it`)
- Create: `docs/hardcover.md`; Modify: `docs/index.md` (link) — how to create the token (the pre-filled link), what syncs (table of statuses, ratings, dates), what does not (reviews, progress, deletions), To match, the daily quota shared with metadata search.

- [ ] **Step 1: Implement** the card, page, strings and docs, following `AbsAccountCard.svelte` for structure, toasts and styles.
- [ ] **Step 2: Run** `npm run check` — Expected: 0 errors.
- [ ] **Step 3: Run** `npx vitest run test/i18n` — Expected: PASS (every `en` key has an `it` value).
- [ ] **Step 4: Check in the app:** `DATABASE_PATH=./testing/databases/current.sqlite npm run dev`, with a fake token: connect error shows token_rejected text; no token in the page source or network responses (built-in browser, `read_network_requests`).

### Task 12: Real run, then commit

- [ ] **Step 1:** In the dev app on a copy of the user's database, connect with "Use the metadata key", run Preview, show the user the counts and samples; if Task 1 found activity flooding, say it now.
- [ ] **Step 2:** With the user's go-ahead, turn Sync on, run Sync now, check on hardcover.app a few books (one Read with rating, one Unread in Owned, one Italian title) and the BookShelf side of a Hardcover-only book.
- [ ] **Step 3: Run** `npm test && npm run check` — Expected: all PASS, 0 errors.
- [ ] **Step 4: Commit** on the worktree branch, `package.json` to the next free minor version (2.72.0 unless taken), spec and plan included; message `feat(hardcover): two-way library sync of statuses, ratings and reading dates (<version>)` with a body; then merge into `main` with the shared-checkout procedure (merge-file per overlapping file, verify the commit alone before any push).
