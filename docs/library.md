This page covers your own library, adding books and organizing them.

## Your Library

Everyone on a BookShelf server has their own library. A book can be in several people's libraries at once, but your reading state is yours alone:

- **Yours only:** status, rating, notes, reading dates, DNF details and reader position. Nobody else's state shows on a shared book, and you don't need catalog permissions to change your own.
- **Shared by everyone who has the book:** the catalog record itself (title, authors, series, cover, files).
- **What you see:** author, series and narrator pages, lists, totals, search, shelves, the e-reader catalog and exports all count only the books you can actually see.

Opening a book's content (the web reader, downloads, OPDS, Kobo and KOReader) requires the book to be in your own library. A book you can see but haven't added offers **Add and read**.

## Adding Books

There are multiple ways to add books to your library:

### Manual Entry

Click **"+ Add Book"** to add a book with full details:

- **Basic Info:** Title, authors (with roles), rating, status, Books Contained (for omnibus editions)
- **Details:** ISBN, ASIN, publisher, page count, language
- **Classification:** Genre, format, series and number, narrator, tags
- **Dates:** Release date, start/completion dates. When you don't remember the day you finished a book, tick **Year only** next to the completion date and enter just the year.
- **Personal:** Summary, notes, DNF tracking
- **Cover:** Upload image or provide URL (covers from a URL are downloaded for you)

Pickers for authors, series, narrators and genres let you type a new name and click **Create**. The narrator picker recognizes near-duplicates: typing "AB Narrator" offers the existing "A. B. Narrator" instead of creating a second one.

Leaving a form with unsaved changes asks "Discard changes?" first.

### Lookup (Metadata Search)

The **Lookup** button works the same on the Add Book window, the edit page, the book page and the Add to Library page:

1. Search by title, author or ISBN
2. Results come from the enabled providers: **Google Books, Open Library, Audible, Hardcover and ComicVine**
3. Pick a result and tick the fields to apply
4. Existing authors, series and genres are matched (including "A. B. Author" vs "A.B. Author"); missing ones are created
5. The toast tells you how many fields were applied and names anything that couldn't be added

Audible results can also fill the **narrator** (the first listed narrator, marked "first of N" when there are several). A provider's rating is saved as the book's community rating; your own star rating is never overwritten.

### Scanning a Barcode

On the **Add Book** page, **Scan barcode** reads the ISBN barcode on the back cover, from a phone or from a computer with a webcam:

- **Live camera** - when BookShelf is opened over **HTTPS** (or on `localhost`), point the camera at the barcode; it is read on its own, and the phone vibrates
- **Photo** - over plain `http://` browsers refuse the live camera, so tap **Take or choose a photo**: the phone opens its camera app (a computer opens a file picker). With the live camera on, the same button pauses it while you take the photo
- **Type it** - an ISBN-10 or ISBN-13, with or without hyphens; a pasted "ISBN 978-…" works too

Only book barcodes (starting with 978 or 979) are accepted. If a book with that ISBN is already in BookShelf you can open it or add it anyway; otherwise the Lookup opens with the ISBN and its results. The barcode is read in your browser: the picture is never uploaded.

### Changing a Cover

The quickest way is to paste it:

1. Copy an image (right-click it in your browser and choose **Copy Image**), or copy a link to an image
2. Open the book's page and press **Ctrl+V** (**⌘V** on a Mac), anywhere outside a text field
3. The cover is replaced and saved at once; the "Cover updated" notice has an **Undo** button that brings the previous cover back

On the edit page the same paste changes the preview, and the new cover is kept when you click **Save**. The **Cover** tab there still takes an image URL to download.

Pasting works for anyone who can edit the book. JPG, PNG, GIF and WebP images up to 10 MB are accepted. Phones have no paste shortcut, so use the **Cover** tab there.

### BookDrop Auto-Import

Drop ebook files into a folder and have them queued for import:

1. Open **Settings → BookDrop** and set it up
2. Map a host folder to the watch folder (in Docker, e.g. `/app/bookdrop`)
3. Drop EPUB, PDF or CBZ files into the folder
4. Review the queue and import; imported books belong to the person who imported them

!!! note "Tip"
    For best results with BookDrop, name files like: `Title by Author.epub` or `Author - Title.epub`

Viewers and guests cannot add, upload or import books.

## Organizing Books

### Statuses

New installs start with these reading statuses (an upgraded library keeps whatever statuses it had):

| Status | Description |
|---|---|
| **Current** | Books in progress |
| **Next** | Queued up to read next; the dashboard's To Be Read count and random pick use this |
| **On Hold** | Started but paused |
| **Unread** | On your shelf, not started |
| **Done** | Finished |
| **DNF** | Did Not Finish, with reason, page stopped and percentage |

Moving a book to Current fills in the start date if it is empty, using today's date in the server's timezone. Moving it to Done asks when you finished it: pick the day, or tick **Year only** for just the year (the field starts on today, and *Cancel* leaves the status as it was). *Change Status* on several books asks once for all of them. Status changes that come from a sync or the API still use today when they carry no date. Status and rating can be changed straight from a book card or the book page.

### Genres, Formats and Tags

- **Genres and formats** with custom colors and icons
- **Tags** on books, authors and narrators, with colors and icons; click a tag to filter by it
- **System tags** BookShelf adds for you: **Audiobook Shelf** (linked to Audiobookshelf) and **Auto-Added** (added by the Audiobookshelf sync)
- **Bulk actions** change many books at once; books you aren't allowed to change are skipped and reported

### Authors and Narrators

- Books can have several authors with roles (Author, Co-Author, Editor, Translator, Illustrator), with one primary
- Author and narrator pages have photos, bios (fetched from Wikipedia), dates and tags
- An author's **country** (for the home map) is looked up in the background from Wikipedia and Wikidata; set or correct it on the author's edit page, and a country set by hand is never replaced
- Click a country on the home map (or its name in the top five) to see your books by an author from there under the map; past ten, **⋯** opens a page with all of them (`/countries/IT`)
- **Narrator pages** list every book a narrator reads that you can see
- **Personal notes** on any series, author or narrator you can see; only you can read your note

### Browsing

- **My Books, Series, Authors and Narrators** are in the main navigation, each with a grid or list view, sorting and a page-size picker. Your view and sort are remembered per page in this browser.
- **Shelf view** (My Books): covers stand on shelves at their real proportions, with the title and author under each book and the reading status as a coloured ribbon. Books without a cover get a plain generated one. Select mode works there too.
- Sorts include Author, Recently Updated (includes reading activity), Series Order and Status (Current, Next, On Hold, Unread, Done, DNF). Unrated books always sort last.
- Books with a future release date show a **Pre-release** banner until the date arrives.
- **Media sources** ("Owned On" badges such as Kindle, Audible, Physical) record where you own a book. The defaults cover the main ebook and audiobook stores, subscriptions (Storytel, Everand, BookBeat, Libro.fm), Italian shops and libraries (IBS, Feltrinelli, Mondadori Store, MLOL), and Gift, Borrowed and Second-hand. Admins manage the shared list; anyone can add private sources.
