This page covers KOReader sync, the OPDS catalog and Kobo sync.

E-readers only ever see books in your own library.

## KOReader Sync

1. In **Account & settings → Devices → KOReader Sync**, create your KOReader login (separate from your BookShelf password) and turn sync on.
2. Copy the **Sync Server URL** shown there (it looks like `https://bookshelf.example.com/api/koreader`).
3. In KOReader, open Progress sync, set a custom sync server to that URL, and use **Login** (not Register) with the credentials from step 1.

<!-- Keeps the numbered steps and the notes below as two separate lists. -->

- Books are matched by the file hash KOReader uses. A book can have several hashes, so a device holding an older copy of a replaced file still matches.
- A push from KOReader updates your progress and last-read date. It never changes a reading status, and it only adds a book to your library if the book is public or yours.
- PDF and comic pages sync both ways. For EPUB, KOReader's position opens in the browser, but a browser EPUB position isn't something KOReader can open, so it keeps its own.
- Unmatched entries can be linked to a book by hand from the same settings card, or deleted.
- BookShelf keeps only the hash KOReader signs in with, so the settings card can't show your KOReader password again. Forgot it? Use **Edit Credentials** to set a new one and log in again on each device.
- After 20 wrong passwords in 15 minutes, a device's address is refused for 15 minutes.

!!! note "Admins: after upgrading from an older release"
    Run **Admin → Settings → Storage → Verify & Add Hashes** once so every ebook has its KOReader hash. It never removes a hash, so existing devices keep working.

## OPDS Catalog

Apps such as KOReader, Moon+ Reader and Calibre can browse and download from `https://bookshelf.example.com/opds`. Sign in with your BookShelf email and password, or with your email and a personal API token (**Account & settings → Security → API Tokens**) as the password. Accounts that use single sign-on, and everyone while password sign-in is turned off for the website, need the token. The feed is private to you and lists only the ebooks in your library. Admins turn it on with **Enable OPDS** in **Admin → Settings → OPDS**.

## Kobo Sync

BookShelf can act as the sync server for a Kobo e-reader. Set it up from **Account & settings → Devices → Kobo Sync**, which has step-by-step device instructions. Tag a book **kobo** to send it to the device; reading progress syncs both ways, and the Kobo Store still works.
