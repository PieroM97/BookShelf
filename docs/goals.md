This page covers goals, challenges, streaks and reading statistics.

## Goals, Challenges & Streaks

Goals live under **Stats → Goals**. BookShelf supports 6 types of reading challenge:

- **Total Books Goal**: Read X books in a year (e.g., 52 books = one per week)
- **Genre Challenge**: Read X books from specific genres
- **Author Challenge**: Read X different authors or X books by one author
- **Format Challenge**: Read X books in specific formats (e.g., 24 audiobooks)
- **Page Count Goal**: Read X pages total (e.g., 15,000 pages)
- **Monthly Challenge**: Read X books every month

<!-- Keeps the goal types and the notes below as two separate lists. -->

- Goals count your own finished books. An omnibus counts as the number of books it contains (the **Books Contained** field).
- The year and month roll over at midnight in the server's timezone (`APP_TIMEZONE`), so finishing a book late on December 31 still counts for that year.
- A book finished with only the year known (**Year only**) counts toward that year's goals and totals but toward no month: it is left out of the Monthly Challenge and the monthly charts, which show it as "+1 book without a month".
- Your **current streak** counts consecutive days with reading activity, grouped by local day.
- Each user sets their own goals and challenges (members, librarians and admins); viewers and guests, who can't mark books as read, can look but not set them. Before 2.50.0 one set of goals was shared by everyone: on upgrade, every user gets their own copy of it.

### Goal Insights

- **On Track** Green indicator when ahead of pace
- **Behind** Yellow when slightly behind with catch-up suggestions
- **At Risk** Red when significantly behind with suggested pace

## Statistics

Statistics, the dashboard and the heatmap show only your own reading and your own listening.

### Reading Heatmap

A contribution-style graph of your activity through the year. Each square is a day, coloured by minutes spent. An **All / Books / Listening** toggle switches between reading sessions, Audiobookshelf listening (once you've connected your own account), or both.

The heatmap also fills from your books' reading dates, so books read on paper or elsewhere show up without a reader session. Each book's pages are spread over its days, from start to finish, at about 1.5 minutes a page. A book with only a finish date gets a start estimated from its pages and your usual pace; a book you are reading counts up to today, for at most twice its expected time. These days are marked *(estimate)* in the tooltip. Time measured in the reader or in Audiobookshelf always wins over an estimate, and books marked Done in bulk (four or more on one day, without a start date) are left out.

### Dashboard

- **Sections** you can turn on, off and reorder with the gear icon: Reading Goal, Currently Reading, Up Next in Series, a Smart Shelf, Recently Added, Recently Completed, Where Your Authors Come From, When Your Books Were Published
- **Up Next in Series** shows one card per series with your progress and the next book
- **Where Your Authors Come From:** a world map shaded by how many of your books have an author from each country, with the top five; translators, illustrators, editors and foreword or afterword writers don't count
- **When Your Books Were Published:** your books by publication year, opening on centuries; click a bar, use **+**/**−**, pinch or Ctrl/⌘ + scroll to zoom into decades and years, drag to move, hover or tap a bar for its titles
- **Quick Stats:** books this year, pages, average rating, top authors and narrators, DNF rate

### Analytics

- **Timeline:** Visual timeline of books read, grouped by month/year; books finished with only the year known are listed under **No month**
- **Genre, Author and Format** breakdowns
- **DNF Tracking:** reason, page stopped and percentage read, with your DNF rate
