# One "Account" area instead of Profile + Preferences

## Intent

The user menu offers "Il mio profilo" and "Preferenze", which read as the same thing. Behind them the
split is arbitrary: the Preferences page mixes personal taste (theme, reader) with devices, external
services and sharing, the same page is called "Preferenze" in the menu and "Impostazioni" on the page,
and security is spread over three places (password on Profile, external sign-ins on Preferences,
API tokens on their own tab). The goal is that a user finds any setting without guessing which page
holds it. Approved by the user on 2027-01-02.

## Goals

- One area, `/account`, with a left sidebar (a select at the top on mobile) and one URL per section:

  | Section | Path | Content (moved, not rewritten) |
  |---|---|---|
  | Profilo | `/account/profile` | photo, first/last name, username, email, joined date |
  | Sicurezza | `/account/security` | change password · external sign-ins (OIDC) · API tokens |
  | Aspetto e lettura | `/account/appearance` | theme, accent colour, language · books display · reader |
  | Notifiche | `/account/notifications` | ntfy push |
  | Dispositivi | `/account/devices` | Kobo sync · KOReader sync |
  | Servizi collegati | `/account/services` | Audiobookshelf · Hardcover (the Hardcover match page stays at `/account/hardcover`, its back link points here) |
  | Condivisione | `/account/sharing` | library sharing · embeddable widgets |

- `/account` itself opens Profilo (redirect to `/account/profile`).
- The user menu has a single entry, "Account e impostazioni", instead of "Il mio profilo" and
  "Preferenze". The language switch stays in the menu as a shortcut and also appears in
  Aspetto e lettura (same per-browser behaviour, said so on the page).
- Each section saves on its own: the global "Salva" button that only covered four blocks goes away.
  Preference sections (Aspetto e lettura, Notifiche) save through the existing
  `PATCH /api/account/preferences`, sending only their own fields.
- Old addresses keep working: `/account/settings` redirects by hash and query —
  `#hardcover`/`#audiobookshelf` → Servizi collegati, the OIDC callback's `?linked=…`/`?error=…`
  → Sicurezza with the query kept, otherwise → Aspetto e lettura; `/account/tokens` → Sicurezza,
  `/account/widgets` → Condivisione. The hash part is only visible in the browser, so the
  `/account/settings` redirect runs client-side. Server-side links (notification click URLs,
  OIDC callback redirects) are updated to the new paths directly.

## Non-goals

- No setting changes meaning, default, storage or API. Nothing is added or removed.
- The admin area is untouched.
- No visual redesign of the cards themselves beyond what the move needs (headings, spacing).

## Anti-goals

- A setting that was reachable before and is not reachable now, or a link (notification, OIDC,
  bookmark) that lands on a blank or wrong page.
- Losing an unsaved change silently when switching sections more than today's page already does.

## Constraints

- Another session's uncommitted accent-colour work (`src/lib/stores/accent.ts`,
  `src/lib/utils/accent.ts`, `--accent-contrast` edits) sits in the account pages this change splits
  up. Start only after that work is released, so the split moves its final version.
- Svelte 5 runes, i18n keys in English and Italian (`src/lib/i18n/messages/account.ts`, `shell.ts`).
- Role rules stay as today (e.g. Audiobookshelf and Hardcover cards only when their `load` returns them).

## Approaches

1. **One area, sidebar, one route per section (chosen).** Each section is its own page under a shared
   `/account/+layout.svelte`; each page's `load` fetches only what it shows. Clean URLs for links and
   redirects, smaller files than today's 2,100-line page.
2. **One long page with a sticky in-page index.** Least work, but keeps the single huge page and the
   mixed save behaviour; doesn't fix the naming overlap by itself.
3. **Keep two menu entries, reshuffle content.** Rejected by the user: keeps two doors into one area.

## Left to the builder

- How the existing 2,100-line settings page is cut into per-section components (by card is the
  natural seam) and where shared helpers go.
- Sidebar icons (reuse the icons the cards already use) and the mobile select's look.
- Exact Italian/English wording of the new section names and menu entry, following the table above.
