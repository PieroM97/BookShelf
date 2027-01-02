# Settings Area Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One "Settings" area for account and administration: its own sidebar replacing the library sidebar on `/account/*` and `/admin/*`, System Settings tabs turned into pages with a save per section, admin entries gone from the library sidebar and the user menu.

**Architecture:** Two pure modules carry every decision: `adminSettingsSections.ts` (the 11 System Settings sections, their setting categories, per-section change/discard helpers) and `settingsNav.ts` (the five headings and their entries, active-entry and path tests). The root layout renders a new `SettingsSidebar` instead of `Sidebar` on settings paths. The existing System Settings page moves to `/admin/settings/[section]` and reads its section from the load instead of local state; its `load` is unchanged apart from the section check.

**Tech Stack:** SvelteKit 2, Svelte 5 runes, TypeScript strict, Vitest, Tailwind, `@lucide/svelte`.

**Spec:** `docs/superpowers/specs/2027-01-02-settings-area-design.md`

## Global Constraints

- No setting changes meaning, default, storage or API. `PUT /api/settings` is called as today, with fewer keys.
- Every `/admin/*` `load` keeps its own `locals.user.role !== 'admin'` check; hiding headings is cosmetic.
- Every new or changed string exists in `en`, `it`, `fr`, `de` of its area (`test/i18n/i18n.test.ts` enforces parity). FR/DE follow `dev_only/i18n/GLOSSARY-fr.md` / `GLOSSARY-de.md`.
- Unused i18n keys are removed in all four languages after `grep -rn "'<key>'" src` shows no use.
- Shared checkout (memory `shared-checkout-commits`): another session's uncommitted accent-colour edits sit in `src/routes/+layout.svelte`, `src/routes/admin/settings/+page.svelte`, `src/routes/admin/abs/+page.svelte`, `src/routes/admin/settings/oidc/+page.svelte`. **Before the first edit**, copy each file's working copy to `dev_only/settings-area/wip/` and `git show HEAD:<path>` to `dev_only/settings-area/head/`. Build on top of their edits; the commit carries HEAD plus this change only.
- No per-task commits: one `feat(settings): …` commit with a minor version bump (next free, 2.84.0 today) at "push it" time, no co-author or Anthropic lines. Tasks end with tests green.

## Review Focus

1. **Unsaved System Settings edits when leaving a section** (to another section or any other page): expect the account prompt (`account.unsavedConfirm`); Cancel keeps edits and URL, OK discards that section's edits only. Pinned by Task 1 `discardSectionChanges` tests and Task 6 checks.
2. **Save in one section writes another section's values** — expect only the open section's changed keys in the `PUT`. Pinned by Task 1 `sectionChanges` tests.
3. **Non-admins** (member, guest) see only the Account heading; typing an admin URL still redirects to `/`. Pinned by Task 2 `settingsGroupsFor` tests and Task 3 load tests.
4. **Old addresses** — `/admin/settings` and bookmarks to it, and `/admin/settings/oidc`, which must stay the OIDC page (static route beats `[section]`). Pinned by Task 3 load tests and Task 6 checks.
5. **Leaving Settings** — the back entry returns to the last library page with its query (`/books?genre=3`), `/` on a fresh load into settings; the mobile drawer closes after a tap. Pinned by Task 2 `libraryReturnPath` tests and Task 6 checks.

---

### Task 1: System Settings sections model

**Files:**
- Create: `src/lib/utils/adminSettingsSections.ts`
- Modify: `src/lib/i18n/messages/shell.ts` (all four tables)
- Test: `test/settings/adminSettingsSections.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const ADMIN_SETTINGS_SECTIONS: readonly ['general','storage','metadata','opds','import','registration','email','notifications','integrations','backups','ui'];
  export type AdminSettingsSection = (typeof ADMIN_SETTINGS_SECTIONS)[number];
  export function isAdminSettingsSection(value: string): value is AdminSettingsSection;
  export const SECTION_CATEGORIES: Record<AdminSettingsSection, readonly string[]>;
  export const SECTION_LABEL_KEYS: Record<AdminSettingsSection, MessageKey>;
  export function sectionChanges(section: AdminSettingsSection, edited: Record<string, string>, saved: Record<string, string>, categoryOfKey: Record<string, string>): Record<string, string>;
  export function discardSectionChanges(section: AdminSettingsSection, edited: Record<string, string>, saved: Record<string, string>, categoryOfKey: Record<string, string>): Record<string, string>;
  ```
- `SECTION_CATEGORIES`, exactly (mirrors today's `categoryToTab`): `general: ['library','display']`, `backups: []`, every other section `[<its own id>]`. Categories `auth` and `backup` belong to no section, as today.
- `SECTION_LABEL_KEYS`: general `adminSettings.general`, storage `adminSettings.storage`, metadata `adminSettings.metadata`, opds `settings.opds`, import `adminSettings.import`, registration `settings.registration`, email `settings.email`, notifications `settings.pushNotifications`, integrations `adminSettings.integrations`, backups `adminSettings.backups`, ui `settings.interface`.
- New keys in `shell.ts` (Task 2 uses the rest):

  | key | en | it | fr | de |
  |---|---|---|---|---|
  | `settings.title` | Settings | Impostazioni | Paramètres | Einstellungen |
  | `settings.back` | Back to books | Torna ai libri | Retour aux livres | Zurück zu den Büchern |
  | `settings.groupAccount` | Account | Account | Compte | Konto |
  | `settings.groupUsers` | Users | Utenti | Utilisateurs | Benutzer |
  | `settings.groupLibrary` | Library | Libreria | Bibliothèque | Bibliothek |
  | `settings.groupServices` | Services | Servizi | Services | Dienste |
  | `settings.groupSystem` | System | Sistema | Système | System |
  | `settings.registration` | Registration | Registrazione | Inscription | Registrierung |
  | `settings.sso` | SSO | SSO | SSO | SSO |
  | `settings.email` | Email | Email | E-mail | E-Mail |
  | `settings.opds` | OPDS | OPDS | OPDS | OPDS |
  | `settings.pushNotifications` | Push notifications | Notifiche push | Notifications push | Push-Benachrichtigungen |
  | `settings.interface` | Interface | Interfaccia | Interface | Oberfläche |

- [ ] **Step 1: Write the failing tests**
  ```ts
  const cat = { 'library.a': 'library', 'display.b': 'display', 'storage.c': 'storage' };
  const saved = { 'library.a': '1', 'display.b': '2', 'storage.c': '3' };
  const edited = { 'library.a': 'x', 'display.b': '2', 'storage.c': 'y' };
  it('sends only the open section\'s changed keys', () => {
    expect(sectionChanges('general', edited, saved, cat)).toEqual({ 'library.a': 'x' });
    expect(sectionChanges('storage', edited, saved, cat)).toEqual({ 'storage.c': 'y' });
    expect(sectionChanges('general', saved, saved, cat)).toEqual({});
    expect(sectionChanges('backups', edited, saved, cat)).toEqual({});
  });
  it('discards one section and keeps the others\' edits', () => {
    expect(discardSectionChanges('general', edited, saved, cat)).toEqual({ 'library.a': '1', 'display.b': '2', 'storage.c': 'y' });
  });
  it('knows its sections', () => {
    expect(ADMIN_SETTINGS_SECTIONS).toHaveLength(11);
    expect(isAdminSettingsSection('storage')).toBe(true);
    expect(isAdminSettingsSection('oidc')).toBe(false);
    expect(isAdminSettingsSection('__proto__')).toBe(false);
  });
  it('labels every section with an existing key', () => {
    for (const key of Object.values(SECTION_LABEL_KEYS)) expect(en).toHaveProperty([key]);
  });
  ```
- [ ] **Step 2: Run** `npx vitest run test/settings/adminSettingsSections.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** the module and the `shell.ts` keys. `discardSectionChanges` returns a new object; it never mutates `edited`.
- [ ] **Step 4: Run** the test file and `npx vitest run test/i18n` — expect PASS. Check the FR/DE values against the glossaries (`check.mjs` only reads staged tables under `dev_only/i18n/`, not `src`).

---

### Task 2: Settings navigation model

**Files:**
- Create: `src/lib/utils/settingsNav.ts`, `src/lib/stores/libraryReturn.ts`
- Test: `test/settings/settingsNav.test.ts`

**Interfaces:**
- Consumes: `ACCOUNT_SECTIONS`, `sectionForPath` from `accountSections.ts`; `SECTION_LABEL_KEYS` from Task 1.
- Produces:
  ```ts
  export type SettingsGroupId = 'account' | 'users' | 'library' | 'services' | 'system';
  export interface SettingsNavEntry { id: string; href: string; labelKey: MessageKey }
  export interface SettingsNavGroup { id: SettingsGroupId; labelKey: MessageKey; adminOnly: boolean; entries: readonly SettingsNavEntry[] }
  export const SETTINGS_GROUPS: readonly SettingsNavGroup[];
  export function settingsGroupsFor(role: string | undefined): readonly SettingsNavGroup[];
  export function isSettingsPath(pathname: string): boolean;
  export function activeSettingsEntry(pathname: string): string | null;
  export function libraryReturnPath(url: URL): string | null;
  // libraryReturn.ts
  export const libraryReturn: Writable<string>; // starts at '/'
  ```
- Groups and entries, in this order (`id` → `href`, label key):
  - `account` (`settings.groupAccount`): the 7 `ACCOUNT_SECTIONS`, `id` = section id, `href` = section path, their `labelKey`.
  - `users` (`settings.groupUsers`, admin): `users` → `/admin/users` (`nav.users`) · `invites` → `/admin/invite-codes` (`nav.inviteCodes`) · `registration` → `/admin/settings/registration` · `sso` → `/admin/settings/oidc` (`settings.sso`) · `email` → `/admin/settings/email`
  - `library` (`settings.groupLibrary`, admin): `general`, `storage`, `metadata`, `import` → `/admin/settings/<id>` · `bookdrop` → `/admin/bookdrop` (`nav.bookdrop`) · `mediaSources` → `/admin/media-sources` (`nav.mediaSources`) · `dataCleanup` → `/admin/data-cleanup` (`nav.dataCleanup`)
  - `services` (`settings.groupServices`, admin): `opds`, `integrations` → `/admin/settings/<id>` · `absSync` → `/admin/abs` (`top.absSync`) · `pushNotifications` → `/admin/settings/notifications` · `widgets` → `/admin/widgets` (`top.widgets`)
  - `system` (`settings.groupSystem`, admin): `backups` → `/admin/settings/backups` · `interface` → `/admin/settings/ui` · `console` → `/admin/console` (`top.console`) · `diagnostics` → `/admin/diagnostics` (`nav.diagnostics`) · `changelog` → `/admin/changelog` (`changelog.title`)
  - Entries pointing at `/admin/settings/<section>` take `SECTION_LABEL_KEYS[section]`.

- [ ] **Step 1: Write the failing tests**
  - `SETTINGS_GROUPS.flatMap(g => g.entries.map(e => e.href))` equals the 29 hrefs above in order; entry ids are unique; every `labelKey` is a key of `en`.
  - `settingsGroupsFor('admin').map(g => g.id)` → `['account','users','library','services','system']`; `settingsGroupsFor('member')`, `('guest')`, `(undefined)` → `['account']`.
  - `isSettingsPath`: true for `/account`, `/account/profile`, `/admin`, `/admin/users`, `/admin/settings/storage`; false for `/`, `/books`, `/accounts`, `/administrator`, `/library`.
  - `activeSettingsEntry`: `/account/hardcover` → `services`, `/admin/settings/oidc` → `sso`, `/admin/settings/storage` → `storage`, `/admin/settings/notifications` → `pushNotifications`, `/admin/users` → `users`, `/admin/settings` → `null`, `/books` → `null`.
  - `libraryReturnPath(new URL('http://x/books?genre=3'))` → `/books?genre=3`; `http://x/` → `/`; `http://x/account/profile` → `null`; `http://x/admin/users` → `null`.
- [ ] **Step 2: Run** `npx vitest run test/settings/settingsNav.test.ts` — expect FAIL.
- [ ] **Step 3: Implement.** `activeSettingsEntry` uses `sectionForPath` for `/account/*` and otherwise the entry whose `href` equals the path or is its prefix followed by `/`.
- [ ] **Step 4: Run** — expect PASS.

---

### Task 3: System Settings at `/admin/settings/[section]`

**Files:**
- Move: `src/routes/admin/settings/+page.svelte` → `src/routes/admin/settings/[section]/+page.svelte` (`git mv`; the accent edits travel with it)
- Move: `src/routes/admin/settings/+page.server.ts` → `src/routes/admin/settings/[section]/+page.server.ts`
- Create: `src/routes/admin/settings/+page.server.ts` (redirect)
- Test: `test/settings/adminSettingsRoutes.test.ts`

**Interfaces:**
- Consumes: Task 1 (all exports), `settings.title`.
- `[section]` load: after the existing sign-in/admin checks, `if (!isAdminSettingsSection(params.section)) throw error(404, 'Not found')`; returns today's data plus `section: AdminSettingsSection`.
- `/admin/settings` load: `throw redirect(302, '/admin/settings/general')`.

- [ ] **Step 1: Write the failing tests** (same `ev`/`thrown` helpers as `test/account/accountSectionLoads.test.ts`, with `params`)
  - root load → `{ status: 302, location: '/admin/settings/general' }`
  - `[section]` signed out → 302 `/login`; member → 302 `/`; admin with `nope` → status 404; admin with `oidc` → 404; admin with `storage` → `data.section === 'storage'` and `data.settings.storage` is an array.
- [ ] **Step 2: Run** `npx vitest run test/settings/adminSettingsRoutes.test.ts` — expect FAIL.
- [ ] **Step 3: Implement the loads and move the files.**
- [ ] **Step 4: Rework the page** (`[section]/+page.svelte`):
  - `activeTab` state and the `tabs` array go; `let section = $derived(data.section)` replaces every `activeTab` read. The `oidc` branch and `'oidc'` in `TabId` go (use `AdminSettingsSection` instead of `TabId`).
  - Header: the tab row, `adminSettings.title` and `adminSettings.subtitle` go; `<h1>` is `t(SECTION_LABEL_KEYS[section])`; `<title>` is `{t(SECTION_LABEL_KEYS[section])} | {t('settings.title')}` (the account pages' format). Save button shows when `section !== 'backups'`.
  - The `$effect` that fills `editedSettings` goes. Build once at script start: `savedSettings` (key → value from `data.settings`), `editedSettings = $state({ ...savedSettings })`, `categoryOfKey` (key → category).
  - `saveSettings` sends `sectionChanges(section, …)`, plus `integration.abs_api_key` when `section === 'integrations'` and a key was typed; on success merges the sent values (not the key) into `savedSettings`.
  - `beforeNavigate`: ignore `type === 'leave'`; if the section has changes (or `section === 'integrations'` and `absApiKeyInput.trim()`), `confirm(t('account.unsavedConfirm'))` — Cancel → `navigation.cancel()`; OK → `editedSettings = discardSectionChanges(…)`, `absApiKeyInput = ''`.
- [ ] **Step 5: Run** the test file, `npm test`, `npm run check` — expect PASS, 0 errors.

---

### Task 4: Settings sidebar in the shell

**Files:**
- Create: `src/lib/components/layout/SettingsSidebar.svelte`
- Modify: `src/routes/+layout.svelte`

**Interfaces:**
- Consumes: Task 2 (all exports), `sidebarCollapsed` store, `BrandLogo`.
- `SettingsSidebar` props: `{ role: string }`.

- [ ] **Step 1: Build `SettingsSidebar`** with the `Sidebar` shell and classes (`.sidebar`, `.sidebar-item`, `.sidebar-section`, same widths and collapse toggle): `BrandLogo` on top; the back entry (`ArrowLeft`, `t('settings.back')`, `href={$libraryReturn}`); then each group of `settingsGroupsFor(role)` — heading hidden when collapsed, `Shield` (w-3 h-3, accent, `title={t('nav.admin')}`) before admin headings; entries with `class:active` and `aria-current="page"` when `activeSettingsEntry(page.url.pathname) === entry.id`, `title` = label when collapsed. Icons by entry id: profile `User`, security `Shield`, appearance `Palette`, notifications `Bell`, devices `Tablet`, services `Link`, sharing `Users`, users `Users`, invites `Ticket`, registration `UserPlus`, sso `KeyRound`, email `Mail`, general `Settings`, storage `FolderOpen`, metadata `Database`, import `Upload`, bookdrop `Inbox`, mediaSources `ShoppingBag`, dataCleanup `Merge`, opds `Rss`, integrations `Plug`, absSync `Headphones`, pushNotifications `BellRing`, widgets `LayoutDashboard`, backups `Archive`, interface `Monitor`, console `Terminal`, diagnostics `Activity`, changelog `ScrollText`.
- [ ] **Step 2: Root layout**: `inSettings = $derived(isSettingsPath(page.url.pathname))`; desktop and mobile slots render `<SettingsSidebar role={data.user.role} />` when `inSettings`, else `<Sidebar data={data.sidebar} />`. `afterNavigate(({ to }) => { sidebarOpen = false; const p = to && libraryReturnPath(to.url); if (p) libraryReturn.set(p); })`.
- [ ] **Step 3: Run** `npm run check` — 0 errors.

---

### Task 5: Remove the old doors, fix the links, update the docs

**Files:**
- Modify: `src/routes/account/+layout.svelte` — drop the aside, the select, `pickSection` and the icon map; keep `<div class="max-w-5xl mx-auto px-4 py-8">{@render children()}</div>` (System Settings' width).
- Modify: `src/lib/utils/accountSections.ts` — remove `goToPickedSection` and its tests.
- Modify: `src/lib/components/layout/Sidebar.svelte` — remove the Admin section (expanded and collapsed), `adminOpen`, and imports left unused.
- Modify: `src/lib/components/layout/TopNavbar.svelte` — one entry `href={accountHref('profile')}`, `Settings` icon, `t('settings.title')`; the admin block goes; unused imports go.
- Modify: `src/routes/admin/invite-codes/+page.svelte` link → `/admin/settings/registration`; `src/routes/admin/abs/+page.svelte` both links → `/admin/settings/integrations`; `src/routes/admin/settings/oidc/+page.svelte` back link removed.
- Modify: `src/routes/reader/[id]/+page.svelte` KOReader messages: `Account & settings → Devices → KOReader Sync` → `Settings → Devices → KOReader Sync`.
- Modify: every other `src` file with `Admin → …` in a message or comment (15 today: `absSyncService.ts`, `audibleSuggestService.ts`, `hardcoverConnectionService.ts`, `backupService.ts`, `pendingRestore.ts`, `metadataProviders/storedSettings.ts`, `api/v1/+server.ts`, `api/metadata/providers/+server.ts`, `books/[id]/+page.server.ts`, `hooks.server.ts`, …): same rewrite as the docs below. No test asserts these texts today.
- Modify i18n: `account.title` values become Settings / Impostazioni / Paramètres / Einstellungen (the account pages' `<title>` keeps using it); `invites.systemSettings` values become `Settings → Registration` / `Impostazioni → Registrazione` / `Paramètres → Inscription` / `Einstellungen → Registrierung`; remove what is now unused — candidates `top.accountSettings`, `top.admin`, `top.manageUsers`, `top.inviteCodes`, `top.systemSettings`, `top.bookdrop`, `top.diagnostics`, `nav.settings`, `account.sectionPicker`, `adminSettings.title`, `adminSettings.subtitle`, `adminSettings.pageTitle`, tab-only labels such as `adminSettings.users`, `adminSettings.notifications`, `adminSettings.ui`.
- Modify docs (`README.md`, `docs/*.md`, not `docs/superpowers/`): `Account & settings → X → Y` → `Settings → X → Y`; `Admin → Settings → <tab>` → `Settings → <entry>` (Users tab → Registration; `SSO → Manage SSO Providers` → `SSO`; others keep their names); `Admin → Invite Codes` → `Settings → Invite codes`; `Admin → Data Cleanup` → `Settings → Data cleanup`; bare `Admin → Settings` → prose naming the admin headings (Users, Library, Services, System); `docs/admin.md` intro says where admin pages live now.
- Test: `test/settings/noOldSettingsLinks.test.ts`

- [ ] **Step 1: Write the failing tests** (walk helper as in `test/account/noOldAccountLinks.test.ts`)
  - No file under `src/` matches `/["'`]\/admin\/settings["'`?#]/` (every link names a section).
  - No file under `src/` and no `README.md`/`docs/**/*.md` outside `docs/superpowers/` matches `/Account & settings\s*→|Admin\s*→/`.
- [ ] **Step 2: Run** `npx vitest run test/settings/noOldSettingsLinks.test.ts` — expect FAIL listing the files above.
- [ ] **Step 3: Implement** the file list above, until the test lists no file.
- [ ] **Step 4: Run** `npm test` and `npm run check` — all PASS, 0 errors.

---

### Task 6: Check it in the browser

Dev server on its own host (memory `dev-server-own-host`): a `.claude/launch.json` entry `settings-area` with `"url": "http://settings.localhost:<free port>"`, `ORIGIN` to match, a scratch copy of `testing/databases/current.sqlite`, logins in `dev_only/`.

- [ ] As admin: `/books?genre=<id>` → user menu → Settings lands on Profile; the library sidebar is replaced; five headings in the spec's order; every one of the 29 entries opens its page with the right entry highlighted; "Back to books" returns to `/books?genre=<id>`.
- [ ] `/admin/settings` → General; `/admin/settings/oidc` → the OIDC page with SSO highlighted; `/admin/settings/nope` → 404.
- [ ] Edit a value in Storage, click Metadata → prompt; Cancel stays with the edit; OK leaves, and Storage shows the saved value again. Edit Storage and General, save General → the network `PUT /api/settings` body holds only General keys.
- [ ] Collapsed sidebar: settings entries show icons with tooltips; the toggle works.
- [ ] As member: only the Account heading; `/admin/users` redirects to `/`. User menu: Settings, language, Documentation, Log out; no admin list. Library sidebar: no Admin section.
- [ ] Mobile (375 px): the hamburger opens the settings nav on settings pages, the library nav elsewhere; tapping an entry closes the drawer; no section `<select>` on account pages.
- [ ] IT, FR, DE: headings and entries read correctly, nothing truncated at 256 px.
- [ ] Console: no errors on any settings page.
