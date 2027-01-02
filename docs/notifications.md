This page covers push notifications and reading widgets for your website.

## Notifications

BookShelf can send push notifications through [ntfy](https://ntfy.sh) (the public service or your own server).

- **Admins** turn ntfy on in **Admin → Settings → Notifications** and can set an admin topic for system messages (backups, repeated Audiobookshelf sync failures).
- **Everyone** sets their own topic in **Account & settings → Notifications** and picks events: book added, book completed, goal reached (sent by the finished book that reaches your yearly goal or a challenge's target), series completed, and **Audiobookshelf Sync Stopped** (sent once when your key stops working).

## Widgets

Widgets show your reading on a blog or website. Each one shows only the data of the person who created it.

1. Go to **Account & settings → Sharing → Widgets**
2. Pick a type: **Currently Reading, Recent Reads, Next Up, Upcoming Releases, Reading Stats** or **Reading Goal**
3. Choose a light or dark theme and how many books to show (1 to 20)
4. Copy the private URL or the ready-made iframe code. The full URL is shown only once, so copy it then

You can rename a widget, change its theme or book count, get a new URL (the old one stops working) or revoke it. Up to 20 widgets per person.

Widgets are off until an admin turns on **Widget Access** on **Admin → Widgets & API**. That page also lists everyone's widgets with an off switch for each, and has the separate switch and token for the v1 API. Personal API tokens are under **Account & settings → Security → API Tokens**.
