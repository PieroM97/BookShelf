# Home map: a country's books — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clicking a country on the home map "Where your authors come from" shows up to 10 of the viewer's books by an author from that country under the map, with a "⋯ +N" tile to a page listing all of them.

**Architecture:** One server function decides which books belong to a country, with the same author rule the map's counts use (shared helper in `libraryOverviewService.ts`). A thin API endpoint serves the row (total + first 10 as `StripBook`s) on click; a new `/countries/[code]` page serves the whole list as book cards. The map component keeps the selection and a per-code cache.

**Tech Stack:** SvelteKit 2 + Svelte 5 runes, TypeScript strict, Drizzle/SQLite, Vitest.

**Spec:** `docs/superpowers/specs/2027-01-02-map-country-books-design.md`

## Global Constraints

- The books of a country are exactly the ones the map counts for it: the viewer's `user_books`; authors from `bookauthors` except roles Translator, Illustrator, Editor, Foreword By, Afterword By (case-insensitive, the existing `NOT_AUTHOR_ROLES`); the legacy `books.authorId` only for a book without author links; a book with two authors from the country appears once.
- Order: surname of the book's author from that country (last word of the name; with several, the one that sorts first), then title; `localeCompare` on both.
- Row: at most 10 books; a "⋯" tile with "+N more" only when the country has more than 10.
- Read books are not dimmed or moved to the end (`isDone: false`).
- Strings in English and Italian, in `src/lib/i18n/messages/dashboard.ts` (the i18n test checks parity).
- Shared checkout: other sessions have uncommitted edits in other files. Touch only the files listed below. No commits per task: the feature goes in one commit with the version bump at the user's "push it" (CLAUDE.md), no co-author or Anthropic lines.

## Review Focus

- Clicking country A then quickly B: A's late response must not show under B. The panel renders `cache[selected]`, never "the last response".
- A country with exactly 10 books shows 10 covers and no "⋯"; with 11, 10 covers and "+1 more". (Task 2 test.)
- Co-authors from the same country: the book appears once in the list and counts once. (Task 1 test.)
- `/countries/it` works like `/countries/IT`; `/countries/XX1` and `/countries/ZZ` are 404. (Task 1 test for the service; Task 3 browser check for the page.)
- A country clicked on a touch screen: the tap shows the tooltip and selects the country; tapping the sea does not close the panel.

---

### Task 1: The books of a country (service)

**Files:**
- Modify: `src/lib/server/services/libraryOverviewService.ts`
- Test: `test/dashboard/libraryOverview.test.ts`

**Interfaces:**
- Produces: `getBooksByAuthorCountry(userId: number, code: string): Promise<number[]>` — ordered book ids; `code` upper-cased; unknown code → `[]`.
- Internal: extract from `getAuthorCountries` a helper `libraryAuthors(userId: number): Promise<{ bookIds: number[]; authorsByBook: Map<number, AuthorOfBook[]> }>` that both functions use; `AuthorOfBook` gains `name: string`. The ordering query also needs each book's title (select it in the `libraryBooks` query).

- [ ] **Step 1: Write the failing tests** in a new `describe('getBooksByAuthorCountry')`, using the file's `authorFrom` / `addBook` helpers and a local `titles(ids)` that maps ids to titles:

```ts
it('lists the viewer books from the country by surname, then title', async () => {
	const eco = await authorFrom('Umberto Eco', 'IT');
	const calvino = await authorFrom('Italo Calvino', 'IT');
	await addBook({ title: 'Il nome della rosa', ownerId: reader, authorIds: [eco] });
	await addBook({ title: 'Le città invisibili', ownerId: reader, authorIds: [calvino] });
	await addBook({ title: 'Il barone rampante', ownerId: reader, authorIds: [calvino] });
	expect(await titles(await getBooksByAuthorCountry(reader, 'IT'))).toEqual(['Il barone rampante', 'Le città invisibili', 'Il nome della rosa']);
});
it('accepts a lower-case code and gives nothing for an unknown one', ...);
	// 'it' → same ids as 'IT'; 'ZZ' → []
it('follows the map rules', ...);
	// FR writer + IT translator (role 'Translator') → not under IT, under FR;
	// legacy books.authorId ES, no links → under ES;
	// other user's IT book → not under IT;
	// IT + US co-authors → under both; two IT co-authors → once under IT
it('matches the map count for every country', ...);
	// on that mixed fixture: for each { code, count } of getAuthorCountries(reader),
	// (await getBooksByAuthorCountry(reader, code)).length === count
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run test/dashboard/libraryOverview.test.ts`
Expected: FAIL, `getBooksByAuthorCountry` is not exported.

- [ ] **Step 3: Implement `libraryAuthors` and `getBooksByAuthorCountry`; make `getAuthorCountries` use `libraryAuthors`.** The surname is `name.trim().split(/\s+/).at(-1)`.

- [ ] **Step 4: Run the whole file**

Run: `npx vitest run test/dashboard/libraryOverview.test.ts`
Expected: PASS, including the existing `getAuthorCountries` tests unchanged.

### Task 2: The row's data and its endpoint

**Files:**
- Modify: `src/lib/server/services/libraryOverviewService.ts`
- Create: `src/routes/api/stats/author-countries/[code]/+server.ts`
- Test: `test/dashboard/libraryOverview.test.ts`

**Interfaces:**
- Consumes: `getBooksByAuthorCountry` (Task 1); `getBooksCardData(bookIds, viewerId)` from `bookService.ts` (keeps the ids' order).
- Produces: `export const COUNTRY_ROW_LIMIT = 10`; `getAuthorCountryRow(userId: number, code: string, limit = COUNTRY_ROW_LIMIT): Promise<{ total: number; books: StripBook[] }>`; `GET /api/stats/author-countries/[code]` → that object as JSON; `401` (`error(401, 'Unauthorized')`) without `locals.user`.

- [ ] **Step 1: Write the failing tests** in `describe('getAuthorCountryRow')`:

```ts
it('gives the first ten and the total', async () => {
	const a = await authorFrom('Author A', 'IT');
	for (let i = 10; i >= 0; i--) await addBook({ title: `Book ${String(i).padStart(2, '0')}`, ownerId: reader, authorIds: [a] });
	const row = await getAuthorCountryRow(reader, 'IT');
	expect(row.total).toBe(11);
	expect(row.books.map((b) => b.title)).toEqual(Array.from({ length: 10 }, (_, i) => `Book ${String(i).padStart(2, '0')}`));
	expect(row.books.every((b) => b.isDone === false && b.authorName === 'Author A')).toBe(true);
});
it('has everything and nothing more when there are ten', ...); // total 10, books.length 10
```

- [ ] **Step 2: Run it to see it fail** — `npx vitest run test/dashboard/libraryOverview.test.ts`, FAIL on the missing export.
- [ ] **Step 3: Implement `getAuthorCountryRow`** (card data of the first `limit` ids mapped like `nextReadsService`'s `toStripBook`, cover `coverImageUrl ?? originalCoverUrl ?? null`, `isDone: false`) **and the endpoint** (like `src/routes/api/stats/timeline/+server.ts`).
- [ ] **Step 4: Run it** — PASS.

### Task 3: The country's page

**Files:**
- Create: `src/routes/countries/[code]/+page.server.ts`, `src/routes/countries/[code]/+page.svelte`
- Modify: `src/lib/i18n/messages/dashboard.ts`

**Interfaces:**
- Consumes: `getBooksByAuthorCountry` (Task 1), `getBooksCardData`, `getAbsLinkBaseUrl` (`absService.ts`), `isCurrentCountryCode` / `countryName` (`#lib/utils/countries.ts`).
- Produces: page data `{ code: string; books: BookCardData[]; absBaseUrl: string | null }`. Keys, en / it:
  - `dashboard.countryPageCount.one` — `{count} book in your library by an author from this country` / `{count} libro della tua libreria con un autore di questo paese`
  - `dashboard.countryPageCount.other` — `{count} books in your library by an author from this country` / `{count} libri della tua libreria con un autore di questo paese`
  - `dashboard.countryPageEmpty` — `No book in your library has an author from this country.` / `Nessun libro della tua libreria ha un autore di questo paese.`

- [ ] **Step 1: Write `load`:** upper-case `params.code`; `error(404)` unless `isCurrentCountryCode`; `error(401)` without a user (hooks already redirect to login); ids → card data.
- [ ] **Step 2: Write the page** on the author page's model (`src/routes/authors/[id]/+page.svelte`): `<title>{country} - BookShelf</title>`, a back link to `/` labelled `nav.dashboard`, the country name as `h1`, the count line, a `BookCard` grid (`showTags={false}`, same `.books-grid` CSS as the author page), the empty line when there are no books. A card click stores `book-return-<id>` = `/countries/<code>` in `sessionStorage` (as the home page's `handleBookClick`) and goes to `/books/<id>`.
- [ ] **Step 3: Check types** — `npm run check`, no new errors in these files; `npx vitest run test/i18n` PASS.

### Task 4: Clicking the map

**Files:**
- Modify: `src/lib/components/dashboard/AuthorCountryMap.svelte`, `src/lib/i18n/messages/dashboard.ts`

**Interfaces:**
- Consumes: the endpoint (Task 2), `StripCover` (`#lib/components/book/strips/StripCover.svelte`), the `/countries/[code]` page (Task 3).
- Keys, en / it:
  - `dashboard.authorsMapHint` (changed) — `Books by the country of their authors · click a country to see its books` / `Libri per paese dei loro autori · clicca un paese per vederne i libri`
  - `dashboard.countryBooks.one` / `.other` — `{count} book` / `{count} books`; `{count} libro` / `{count} libri`
  - `dashboard.countryBooksLoading` — `Loading books…` / `Caricamento dei libri…`
  - `dashboard.countryBooksFailed` — `The books could not be loaded. Click the country again to retry.` / `Impossibile caricare i libri. Clicca di nuovo il paese per riprovare.`
  - `dashboard.countryBooksMore.one` / `.other` — `+{count} more` / `+{count} more`; `+{count} altro` / `+{count} altri`
  - `dashboard.countryBooksAll` (the tile's label for screen readers) — `All books from {country}` / `Tutti i libri da {country}`; the close button's label is the existing `common.close`.

- [ ] **Step 1: Selection and cache.** `selected = $state<string | null>(null)`; `rows = $state<Record<string, { total: number; books: StripBook[] } | 'loading' | 'failed'>>({})`. `pick(code)`: same code → `selected = null`; a code without books → nothing; otherwise select it and fetch when the cache has no row or `'failed'`. The panel reads `rows[selected]` only.
- [ ] **Step 2: Map.** Coloured paths get `onclick={() => pick(code)}` (the pointer handlers stay); while `selected`, the svg gets a `dim` class fading other `has-books` paths to ~45% and the selected path an outline (`stroke: var(--text-primary); stroke-width: 1.4`), drawn last so the outline shows. Top-list rows become `<button>`s calling `pick`, the selected one highlighted.
- [ ] **Step 3: Panel** under the footer, inside the card: header `{countryName} · {tp('dashboard.countryBooks', total)}` and a × button; loading / failed lines; a scrolling row (`StripCard`'s `.strip-row` CSS) of `StripCover` (`href="/books/{id}"`, `subtitle={authorName}`, `status`, no `dim`), then, when `total > books.length`, a tile the size of a cover linking to `/countries/{code}` with "⋯" and `tp('dashboard.countryBooksMore', total - books.length)`.
- [ ] **Step 4: Browser check** on a scratch copy of the test DB with countries set (see Verification).

### Verification

- [ ] `npx vitest run` — all green.
- [ ] `npm run check` — no new errors in the touched files.
- [ ] Dev server on its own host (memory: `<name>.localhost`), on a scratch copy of `testing/databases/current.sqlite` where a few authors get `countryCode` and one country gets 11+ books. Check: click a country → row; another → switches; same / × → closes; 10 vs 11 books; "⋯" opens `/countries/XX` with every book in the same order; `/countries/it` works, `/countries/ZZ` is 404; Italian and English strings; dark theme.
