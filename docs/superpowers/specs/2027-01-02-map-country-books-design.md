# Home map: a country's books

## Intent

On the home map "Where your authors come from", clicking a country shows the user's books whose
author is from that country. The user wants to see at a glance what they have from a given
country without leaving the home page.

## Goals

- Clicking a coloured country, or a name in the top-countries list under the map, opens a panel
  under the map, inside the same card: "Italia · 12 libri", a × to close, and a horizontally
  scrolling row of covers with title and author. Each cover opens the book page.
- The row shows at most 10 books. When the country has more, it ends with an eleventh tile, a
  "⋯" with "+14 altri" under it, that opens the country's own page.
- The country's page (`/countries/IT`) lists all of them: the country's name as title, "24 books
  in your library by an author from this country", a link back to the home page, and the
  standard grid of book cards, as on an author's page, in the same order as the row.
- Clicking another country switches the panel to it; clicking the selected one again, or the ×,
  closes it.
- While a country is selected it is outlined and the other countries with books fade; the
  selected name in the top list is highlighted.
- The list holds exactly the books the map counts for that country: the viewer's library
  (`user_books`), any author except translators, illustrators, editors, foreword and afterword
  writers, and the legacy single author when a book has no author links. A book with authors
  from two countries appears under both.
- The hint under the card title says a country can be clicked.
- English and Italian strings.

## Non-goals

- No country filter on the Books page and no link to one.
- No sorting options on the country's page, no pagination: it holds all of the country's books.
- No link to the country's page when the row already shows every book.
- No keyboard access to the map shapes themselves (the top-list names are buttons).

## Approaches

- **A, chosen by the user:** a row of covers under the map, on the home page. The user can
  switch from one country to another in one click; the trade-off is no sorting or bulk actions,
  and a long row for a big country.
- **B:** clicking opens the Books page filtered by the author's country (`/books?country=IT`):
  full list with sorting, other filters and bulk actions, but it leaves the home page and needs a
  new filter in the Books page and its filter panel.

Both were shown as clickable mock-ups; the user picked A. For more than 10 books the user then
asked for a "⋯" tile opening another page, and picked a page of the country's own over the Books
page filtered by country (that would have needed a new filter in the Books page and its filter
panel, files another session is changing right now).

## How it works

- The books are fetched when a country is clicked, from a new endpoint
  `GET /api/stats/author-countries/[code]` (signed-in user only) that returns the total and the
  first 10, and kept in the component for the life of the page, so coming back to a country
  costs nothing. The home page stays as light as today.
- The service that counts countries for the map and the new one share the rule that gives each
  book its authors, so the count, the row and the country's page cannot drift apart.
- The country's page loads the ordered book ids from the same service and the cards with the
  shared card helper the author page uses (`getBooksCardData`).
- The row reuses the book page's strip cover (`StripCover`): cover, title, author, the
  viewer's status badge. Read books are not dimmed or moved to the end: here every book is an
  answer to "what do I have from this country".

## Builder's calls

- Order: the first author's surname (the last word of the name), then title.
- While loading, a short "Loading…" line in the panel; on failure, one line saying the books
  could not be loaded (clicking the country again retries).
- A touch on a country selects it and still shows the tooltip, as today.
- The endpoint returns the strip books only (id, title, cover, author name, status); a lower-case
  code is upper-cased, and a code with no books returns an empty list.
- The country's page: a code that is not two letters is a 404; a valid code with no books says
  so instead of showing an empty grid. Signed-out visitors go to the login like on other pages.
