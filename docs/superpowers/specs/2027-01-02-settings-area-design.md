# One "Settings" area: account and administration in the same place

## Intent

Everything a user configures should live in one place that is named the same way everywhere and
looks the same whichever part of it is open. Today:

- The same area has two names: "Account & settings" in the user menu, "My Account" on the page.
  The admin side has two as well: "Settings" in the library sidebar, "System Settings" in the menu.
- Admin pages are listed twice and neither list is complete: the library sidebar has 7 entries,
  the user menu 8, with only 5 in common (Media sources and Data cleanup only in the sidebar;
  Console, Widgets and Audiobookshelf sync only in the menu).
- On account pages the library sidebar stays on screen although it is of no use there, and the
  account's own section list becomes a `<select>` below 1280 px.
- System Settings uses a row of 12 horizontal tabs that overflows ("Notifications" is cut off), the
  open tab is not in the URL (no direct links, Back does not return to it), and one Save button
  covers every tab — while the account area uses a left list, one URL per section and a save per
  section.

Approved direction (user, 2027-01-02): account and administration in the **same** area, one name,
its own sidebar replacing the library sidebar.

## Goals

- **One name: "Settings"** — EN "Settings", IT "Impostazioni", FR "Paramètres", DE "Einstellungen" —
  for the user-menu entry and the title of the area's sidebar.
- **The sidebar changes with the area.** On every `/account/*` and `/admin/*` page the library
  sidebar is replaced by the settings sidebar, on desktop and in the mobile drawer alike. Its top
  entry goes back to the library: to the last non-settings page visited, `/` if there is none.
  It follows the same collapse toggle as the library sidebar (icons with tooltips when collapsed).
- **Sidebar content** — flat headings, like the library sidebar; the four admin headings carry the
  shield icon and show only to admins:

  | Heading | Entries → destination |
  |---|---|
  | Account | the 7 sections of today, same paths (`/account/profile` … `/account/sharing`) |
  | Users | Users `/admin/users` · Invite codes `/admin/invite-codes` · Registration `/admin/settings/registration` · SSO `/admin/settings/oidc` (the existing OIDC page) · Email `/admin/settings/email` |
  | Library | General `/admin/settings/general` · Storage `/admin/settings/storage` · Metadata `/admin/settings/metadata` · Import `/admin/settings/import` · BookDrop `/admin/bookdrop` · Media sources `/admin/media-sources` · Data cleanup `/admin/data-cleanup` |
  | Services | OPDS `/admin/settings/opds` · Integrations `/admin/settings/integrations` · Audiobookshelf sync `/admin/abs` · Push notifications `/admin/settings/notifications` · Widgets `/admin/widgets` |
  | System | Backups `/admin/settings/backups` · Interface `/admin/settings/ui` · Console `/admin/console` · Diagnostics `/admin/diagnostics` · Changelog `/admin/changelog` |

- **System Settings tabs become pages.** `/admin/settings/[section]` for the 11 settings sections above
  (the SSO tab, which only linked to the OIDC page, goes away: the OIDC page is the entry).
  `/admin/settings` redirects to `/admin/settings/general`; an unknown section is a 404. Each page
  shows its section name as its heading; the tab row and the "System Settings" header go.
- **Save per section, as in the account area.** Each section page has its own Save button, which
  sends only the fields of that section (Integrations also sends a newly typed Audiobookshelf key,
  as today). Backups has none, as today. Leaving a section with unsaved changes asks first, with the
  same prompt the account sections use.
- **The library sidebar loses its Admin section** (expanded and collapsed forms).
- **The user menu** keeps: Settings (→ `/account/profile`), the language switch, Documentation,
  Log out. The admin list goes.
- **The account area's own section list and `<select>` go**: the settings sidebar replaces both.
- **Links kept working**: in-app links to `/admin/settings` point at the right section
  (invite codes → Registration, Audiobookshelf sync page → Integrations); the OIDC page's
  "← System Settings" back link goes (the sidebar does that job).

## Non-goals

- No setting changes meaning, default, storage or API. No admin page is added, removed or merged
  (Integrations and Audiobookshelf sync stay two entries).
- No redesign of the pages' own content (cards, forms); only the shell around them and the
  settings-page headers change.
- Account paths and their redirects from the previous change stay as they are.

## Anti-goals

- A page reachable before and not reachable now, for any role; an admin entry visible to a
  non-admin.
- An unsaved System Settings change lost without a prompt when moving to another section — today
  switching tabs keeps edits, so splitting into pages must not silently drop them.
- A mobile user stuck on Profile without a visible way to the other sections.

## Constraints

- Another session's uncommitted accent-colour work (`src/lib/stores/accent.ts`,
  `src/lib/utils/accent.ts`, `--accent-contrast` edits) touches files this change edits:
  `src/routes/+layout.svelte`, `src/routes/admin/settings/+page.svelte`, account pages. Start after
  it is released, or build on top and commit only this change's hunks.
- All admin pages check `locals.user.role === 'admin'` in their own `load`; the sidebar's hiding is
  cosmetic and must not replace those checks.
- Svelte 5 runes; i18n keys in EN, IT, FR, DE (`shell.ts`, `account.ts`, `adminSettings.ts`),
  FR/DE checked with `dev_only/i18n/check.mjs`.

## Approaches

1. **Root layout picks the sidebar; System Settings keeps its page, section from the URL (chosen).**
   `+layout.svelte` renders a new `SettingsSidebar` instead of `Sidebar` when the path is under
   `/account` or `/admin`. The 1,950-line settings page moves to `/admin/settings/[section]` and
   reads its section from `params` instead of local state; its `load` is unchanged. Least code
   moved in the file the accent work also touches.
2. **Root layout picks the sidebar; one page file per System Settings section.** Cleaner files,
   each `load` fetching only its data, but a large cut of a file with in-flight edits, for no
   visible difference.
3. **Nested settings layout without touching the root.** Not possible: a nested SvelteKit layout
   cannot remove the root layout's sidebar.

## Calls made after the builder check

- `PUT /api/settings` already takes a partial map: saving one section needs no API change.
- Confirming "leave without saving" throws away that section's edits. Approach 1 keeps the same
  page component across sections, so the builder resets them explicitly on leave.
- The `$effect` that fills `editedSettings` from `data.settings` must run once, not on every
  `data` change: otherwise a layout reload on navigation would wipe edits without a prompt.
- The mobile drawer closes after a navigation (today only the backdrop closes it).
- Changelog stays reachable from the What's New modal as well.
- The accent-colour work: build on top of it and commit only this change's hunks, following the
  shared-checkout rule; after the move, its 10 lines travel with the file to `[section]/+page.svelte`
  and stay uncommitted.

## Left to the builder

- Exact EN/IT/FR/DE wording of headings and entries, following the table (watch "Library" as a
  heading next to the "back to library" entry: the back entry may read "Back to books").
- Sidebar icons (reuse those of today's sidebar, menu and tabs).
- Content width of settings pages so account and admin pages line up.
- How "last non-settings page" is remembered (a store updated on navigation is enough).
