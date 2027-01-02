# Account Area Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace "Il mio profilo" + "Preferenze" with one `/account` area: a sidebar and seven sections, each with its own URL, holding today's settings unchanged.

**Architecture:** A shared `src/routes/account/+layout.svelte` draws the sidebar (a `<select>` on mobile) from a pure module `src/lib/utils/accountSections.ts`, which also owns the section paths, the legacy-link mapping and the preference field lists. Each section is a SvelteKit page with its own `+page.server.ts`; the big cards of today's 2,100-line settings page move into components under `src/lib/components/account/`. Old URLs redirect.

**Tech Stack:** SvelteKit 2, Svelte 5 runes, TypeScript strict, Vitest, Tailwind, `@lucide/svelte`.

**Spec:** `docs/superpowers/specs/2027-01-02-account-area-design.md`

## Global Constraints

- Nothing changes meaning, default, storage or API: markup and logic are moved, not rewritten. Keep every existing `t(...)` key the moved markup uses.
- Section paths, exactly: `/account/profile`, `/account/security`, `/account/appearance`, `/account/notifications`, `/account/devices`, `/account/services`, `/account/sharing`. `/account/hardcover` stays and belongs to `services`.
- Card anchors, exactly: `#password`, `#sign-ins`, `#tokens` (security); `#kobo`, `#koreader` (devices); `#audiobookshelf`, `#hardcover` (services, already on the cards); `#library`, `#widgets` (sharing).
- Every new user-facing string gets an English and an Italian entry in `src/lib/i18n/messages/account.ts` (menu strings in `shell.ts`); `test/i18n/i18n.test.ts` enforces parity.
- Every `+page.server.ts` under `/account` keeps its own `if (!locals.user) throw redirect(302, '/login')` (layout loads run in parallel with page loads, so a layout check does not protect them).
- `$lib/server` code is never imported by client code; `accountSections.ts` may use `import type` from `userPreferencesService.ts` only.
- Shared checkout (see memory `shared-checkout-commits`): **before Task 1**, `git status` must show no other session's edits in `src/routes/account/**`, `TopNavbar.svelte`, `notificationService.ts`, `oidcCallbackService.ts`, `i18n/messages/account.ts`, `shell.ts`. Today another session's accent-colour work (`accentPreview`, `--accent-contrast`) is pending there: wait for its release, then start from HEAD so the split carries its final version.
- No per-task commits: the project ships one `feat(account): …` commit with a minor version bump and CHANGELOG entry at "push it" time (CLAUDE.md). Tasks end with tests green instead.

## Review Focus

1. **Unsaved preference edits when switching section** — today all preference cards share one page; after the split, moving from Aspetto e lettura to Notifiche would drop edits silently. Expect a confirm before leaving with unsaved changes (Task 4, `hasUnsavedChanges` tests + manual check).
2. **Saving one preference section overwrites another's or the dashboard layout** — today the page PATCHes the whole preferences object loaded at page open, `dashboardConfig` included. Expect each section to send only its own fields (Task 1 field-list tests, Task 4 API test).
3. **Old links** — ntfy notification click URLs (`#hardcover`, `#audiobookshelf`), the OIDC callback (`?linked=…`, `?error=…&provider=…`), bookmarks to `/account/settings|tokens|widgets`. Expect each to land on the right section with its query kept (Task 1 `legacySettingsTarget` tests, Task 8 redirect tests + repo scan).
4. **Guests and unconfigured services** — guests see no Audiobookshelf/Hardcover cards, no ABS/Hardcover notification toggles, and cannot create widgets, exactly as today (Tasks 4, 6, 7 load tests).
5. **"Ripristina" now sits in Aspetto e lettura but resets everything** (notifications and dashboard layout too, as today). Expect a confirm that says so (Task 4).

---

### Task 1: Section model, legacy mapping, preference fields

**Files:**
- Create: `src/lib/utils/accountSections.ts`
- Modify: `src/lib/i18n/messages/account.ts`, `src/lib/i18n/messages/shell.ts`
- Test: `test/account/accountSections.test.ts`

**Interfaces:**
- Produces:
  - `type AccountSectionId = 'profile' | 'security' | 'appearance' | 'notifications' | 'devices' | 'services' | 'sharing'`
  - `ACCOUNT_SECTIONS: readonly { id: AccountSectionId; path: string; labelKey: MessageKey }[]` (sidebar order as in the type)
  - `accountHref(id: AccountSectionId, anchor?: string): string`
  - `sectionForPath(pathname: string): AccountSectionId | null`
  - `legacySettingsTarget(hash: string, search: string): string`
  - `APPEARANCE_FIELDS`, `NOTIFICATION_FIELDS: readonly (keyof UserPreferencesData)[]`
  - `pickFields(prefs: UserPreferencesData, fields: readonly (keyof UserPreferencesData)[]): Partial<UserPreferencesData>`
  - `hasUnsavedChanges(current: UserPreferencesData, saved: UserPreferencesData, fields: readonly (keyof UserPreferencesData)[]): boolean`
  - i18n keys (en / it): `account.navSecurity` Security / Sicurezza · `account.navAppearance` Appearance & reading / Aspetto e lettura · `account.navNotifications` Notifications / Notifiche · `account.navDevices` Devices / Dispositivi · `account.navServices` Connected services / Servizi collegati · `account.navSharing` Sharing / Condivisione · `account.sectionPicker` Account section / Sezione dell'account · `account.unsavedConfirm` You have unsaved changes. Leave without saving? / Hai modifiche non salvate. Uscire senza salvare? · `accountSettings.resetConfirm` Reset all your preferences (appearance, reading, notifications and home layout) to their defaults? / Ripristinare tutte le preferenze (aspetto, lettura, notifiche e disposizione della home) ai valori predefiniti? · `accountSettings.languageHint` Saved in this browser / Salvata in questo browser · `top.accountSettings` (shell.ts) Account & settings / Account e impostazioni. `account.navProfile` already exists.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { ACCOUNT_SECTIONS, accountHref, sectionForPath, legacySettingsTarget, APPEARANCE_FIELDS, NOTIFICATION_FIELDS, pickFields, hasUnsavedChanges } from '#lib/utils/accountSections.ts';
import { getUserPreferences } from '#lib/server/services/userPreferencesService.ts';
import { createUser } from '../helpers/fixtures';

describe('account sections', () => {
	it('lists the seven sections in sidebar order', () => {
		expect(ACCOUNT_SECTIONS.map((s) => s.path)).toEqual(['/account/profile', '/account/security', '/account/appearance', '/account/notifications', '/account/devices', '/account/services', '/account/sharing']);
	});
	it('builds links with an optional anchor', () => {
		expect(accountHref('services', 'hardcover')).toBe('/account/services#hardcover');
		expect(accountHref('security')).toBe('/account/security');
	});
	it('knows which section a path belongs to', () => {
		expect(sectionForPath('/account/devices')).toBe('devices');
		expect(sectionForPath('/account/hardcover')).toBe('services');
		expect(sectionForPath('/account/settings')).toBeNull();
		expect(sectionForPath('/books')).toBeNull();
	});
});

describe('legacySettingsTarget', () => {
	it.each([
		['#hardcover', '', '/account/services#hardcover'],
		['#audiobookshelf', '', '/account/services#audiobookshelf'],
		['', '?linked=true', '/account/security?linked=true#sign-ins'],
		['', '?error=oidc_group_denied&provider=authentik', '/account/security?error=oidc_group_denied&provider=authentik#sign-ins'],
		['', '', '/account/appearance'],
		['#nope', '?foo=1', '/account/appearance']
	])('%s %s → %s', (hash, search, target) => expect(legacySettingsTarget(hash, search)).toBe(target));
});

describe('preference fields', () => {
	it('split the preference cards between the two sections, nothing else', () => {
		expect(APPEARANCE_FIELDS).toEqual(['theme', 'accentColor', 'defaultBooksView', 'defaultBooksSort', 'defaultBooksSortOrder', 'booksPerPage', 'readerFontFamily', 'readerFontSize', 'readerLineHeight', 'readerTheme']);
		expect(NOTIFICATION_FIELDS).toEqual(['goalReminders', 'emailNotifications', 'ntfyTopic', 'ntfyEnabled', 'notifyBookAdded', 'notifyBookCompleted', 'notifyGoalReached', 'notifySeriesCompleted', 'notifyAbsConnection', 'notifyHardcoverConnection']);
	});
	it('pick and compare only the listed fields', async () => {
		const saved = await getUserPreferences(await createUser('fields-user'));
		expect(Object.keys(pickFields(saved, APPEARANCE_FIELDS)).sort()).toEqual([...APPEARANCE_FIELDS].sort());
		const edited = { ...saved, ntfyTopic: 'changed' };
		expect(hasUnsavedChanges(edited, saved, APPEARANCE_FIELDS)).toBe(false);
		expect(hasUnsavedChanges(edited, saved, NOTIFICATION_FIELDS)).toBe(true);
	});
});
```

- [ ] **Step 2: Run, expect FAIL** — `npx vitest run test/account/accountSections.test.ts` → cannot resolve `accountSections.ts`.
- [ ] **Step 3: Implement `accountSections.ts` and add the i18n keys.** `legacySettingsTarget`: a search containing `linked` or `error` → security with the search kept and `#sign-ins`; else hash `#hardcover`/`#audiobookshelf` → services with that anchor; else appearance. `sectionForPath`: exact section path or a path below it; `/account/hardcover` → `services`.
- [ ] **Step 4: Run, expect PASS** — same command, plus `npx vitest run test/i18n`.

---

### Task 2: Layout, sidebar, Profilo

**Files:**
- Create: `src/routes/account/+layout.svelte`, `src/routes/account/profile/+page.svelte`, `src/routes/account/profile/+page.server.ts`
- Modify: `src/routes/account/+page.server.ts` (becomes a redirect), delete `src/routes/account/+page.svelte`
- Test: `test/account/accountSectionLoads.test.ts` (created here, extended by later tasks)

**Interfaces:**
- Consumes: `ACCOUNT_SECTIONS`, `sectionForPath` (Task 1).
- Produces: the layout renders `{@render children()}` to the right of the sidebar; section pages render only their cards (no own header tabs, no "quick nav"). Each page sets `<title>` to `` `${t(sectionLabelKey)} | ${t('account.title')}` ``.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest';
import { load as accountRoot } from '../../src/routes/account/+page.server.ts';
import { load as profile } from '../../src/routes/account/profile/+page.server.ts';
import { createUser } from '../helpers/fixtures';

const ev = (user: { id: number; role: string } | null, search = '') =>
	({ locals: { user }, url: new URL(`http://x/account/x${search}`) }) as never;
async function thrown(run: () => unknown): Promise<{ status: number; location: string }> {
	try { await run(); } catch (e) { return e as { status: number; location: string }; }
	throw new Error('load did not throw');
}

describe('account area', () => {
	it('/account opens Profilo', async () => {
		expect(await thrown(() => accountRoot(ev({ id: 1, role: 'member' })))).toMatchObject({ status: 302, location: '/account/profile' });
	});
	it('Profilo sends signed-out visitors to /login and returns the user otherwise', async () => {
		expect(await thrown(() => profile(ev(null)))).toMatchObject({ status: 302, location: '/login' });
		const id = await createUser('profile-user');
		expect(((await profile(ev({ id, role: 'member' }))) as { user: { username: string } }).user.username).toBe('profile-user');
	});
});
```

- [ ] **Step 2: Run, expect FAIL** — `npx vitest run test/account/accountSectionLoads.test.ts` → `profile/+page.server.ts` missing.
- [ ] **Step 3: Implement.** `profile/+page.server.ts` is today's `/account/+page.server.ts` load; `/account/+page.server.ts` becomes `throw redirect(302, accountHref('profile'))`. `profile/+page.svelte` is today's `/account/+page.svelte` minus the quick-nav tabs, the "Preferenze" link card and the Change Password card (moves in Task 3). Layout: `lg:` two columns, sidebar `<nav>` of `ACCOUNT_SECTIONS` links with the icons today's cards use (User, Shield, Palette, Bell, Tablet, Link, Users), the active one from `sectionForPath($page.url.pathname)` styled like today's active tab (`var(--accent)` / `var(--accent-contrast)`); below `lg` a `<select aria-label={t('account.sectionPicker')}>` that `goto`s the chosen path.
- [ ] **Step 4: Run, expect PASS**, then `npm run check` → 0 errors.

---

### Task 3: Sicurezza (password, accessi esterni, token API)

**Files:**
- Create: `src/routes/account/security/+page.svelte`, `+page.server.ts`; `src/lib/components/account/PasswordCard.svelte` (from the profile page), `SignInsCard.svelte` (the OIDC "Account collegati" section + `unlinkOidcAccount`), `ApiTokensCard.svelte` (all of `account/tokens/+page.svelte` below its header/quick-nav, create button included)
- Modify: `src/lib/server/services/oidcCallbackService.ts` (the five `/account/settings…` redirects → `accountHref('security')` + same query)
- Test: `test/account/accountSectionLoads.test.ts`

**Interfaces:**
- Consumes: `accountHref` (Task 1); `ev`, `thrown` (Task 2).
- Produces: security load returns `{ oidcLinks, availableProviders, justLinked, alreadyLinked, linkingError, tokens }` with the shapes of today's settings and tokens loads. Cards carry `id="password"`, `id="sign-ins"`, `id="tokens"`. `SignInsCard` shows only when today's condition holds (`oidcLinks.length > 0 || availableProviders.length > 0`).

- [ ] **Step 1: Write the failing tests** (append)

```ts
import { load as security } from '../../src/routes/account/security/+page.server.ts';
import { createToken } from '#lib/server/services/apiTokenService.ts';

describe('Sicurezza', () => {
	it('returns the user tokens and the OIDC linking outcome from the query', async () => {
		const id = await createUser('security-user');
		await createToken(id, 'script');
		const data = (await security(ev({ id, role: 'member' }, '?error=already_linked'))) as { tokens: { name: string }[]; linkingError: string | null; justLinked: boolean };
		expect(data.tokens.map((t) => t.name)).toEqual(['script']);
		expect(data.linkingError).toBe('This identity is already linked to another account');
		expect(((await security(ev({ id, role: 'member' }, '?linked=true'))) as { justLinked: boolean }).justLinked).toBe(true);
	});
	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => security(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** — move the linking-status block of `settings/+page.server.ts` and the tokens load verbatim; page renders PasswordCard, SignInsCard, ApiTokensCard in that order.
- [ ] **Step 4: Run, expect PASS**; `npm run check`.

---

### Task 4: Aspetto e lettura, Notifiche

**Files:**
- Create: `src/routes/account/appearance/+page.svelte`, `+page.server.ts`; `src/routes/account/notifications/+page.svelte`, `+page.server.ts`; `src/lib/utils/preferencesClient.ts`
- Test: `test/account/accountSectionLoads.test.ts`, `test/account/preferencesPatch.test.ts`

**Interfaces:**
- Consumes: `APPEARANCE_FIELDS`, `NOTIFICATION_FIELDS`, `pickFields`, `hasUnsavedChanges` (Task 1).
- Produces:
  - `savePreferenceFields(prefs: UserPreferencesData, fields: readonly (keyof UserPreferencesData)[]): Promise<UserPreferencesData | null>` in `preferencesClient.ts`: PATCHes `pickFields(prefs, fields)` to `/api/account/preferences`, toasts success/failure with today's keys, returns the saved preferences or `null`.
  - appearance load `{ preferences }`; notifications load `{ preferences, ntfyEnabled, absAvailable, hardcoverAvailable }` where `absAvailable = !!(await getAbsLinkBaseUrl()) && role !== 'guest'`, `hardcoverAvailable = role !== 'guest'` (today's card conditions).
- Behaviour: each page keeps a `saved` snapshot; a Save button sends its own fields and refreshes the snapshot; `beforeNavigate` cancels unless `!hasUnsavedChanges(...) || confirm(t('account.unsavedConfirm'))`. Appearance keeps today's theme preview, the accent `accentPreview` effect, and "Ripristina" (DELETE, unchanged) behind `confirm(t('accountSettings.resetConfirm'))`; it adds a Language row reusing `LOCALES`, `LOCALE_NAMES`, `setLocale` with `accountSettings.languageHint` under it. Notifications' "send test" saves its own fields first, as today; its ABS/Hardcover toggles use the two flags.

- [ ] **Step 1: Write the failing tests**

```ts
// accountSectionLoads.test.ts (append)
import { load as notifications } from '../../src/routes/account/notifications/+page.server.ts';
describe('Notifiche', () => {
	it('hides the Audiobookshelf and Hardcover toggles from guests', async () => {
		const id = await createUser('notif-user');
		expect(await notifications(ev({ id, role: 'guest' }))).toMatchObject({ absAvailable: false, hardcoverAvailable: false });
		expect(await notifications(ev({ id, role: 'member' }))).toMatchObject({ hardcoverAvailable: true });
	});
});

// preferencesPatch.test.ts: the API already applies partial updates; pin what the split relies on
import { PATCH } from '../../src/routes/api/account/preferences/+server.ts';
import { getUserPreferences, DEFAULT_DASHBOARD_CONFIG } from '#lib/server/services/userPreferencesService.ts';
import { APPEARANCE_FIELDS, pickFields } from '#lib/utils/accountSections.ts';

const patch = (id: number, body: unknown) =>
	PATCH({ request: new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }), locals: { user: { id, role: 'member' } } } as never);

it('saving the appearance fields leaves notifications and home layout alone', async () => {
	const id = await createUser('patch-user');
	const layout = { ...DEFAULT_DASHBOARD_CONFIG, sections: DEFAULT_DASHBOARD_CONFIG.sections.slice(1) };
	await patch(id, { ntfyTopic: 'keep-me', dashboardConfig: layout });
	const loadedEarlier = await getUserPreferences(id);
	await patch(id, pickFields({ ...loadedEarlier, theme: 'dark', dashboardConfig: null, ntfyTopic: null }, APPEARANCE_FIELDS));
	const after = await getUserPreferences(id);
	expect(after.theme).toBe('dark');
	expect(after.ntfyTopic).toBe('keep-me');
	expect(after.dashboardConfig).toEqual(layout);
});
```

- [ ] **Step 2: Run, expect FAIL** (notifications load missing; the PATCH test may already pass, which is fine: it pins behaviour the split relies on).
- [ ] **Step 3: Implement** the two pages from the Appearance, Books Display, Reader and Notifications sections of `settings/+page.svelte`.
- [ ] **Step 4: Run, expect PASS**; `npm run check`.

---

### Task 5: Dispositivi (Kobo, KOReader)

**Files:**
- Create: `src/routes/account/devices/+page.svelte`, `+page.server.ts` (auth check only, returns `{}`); `src/lib/components/account/KoboSyncCard.svelte`, `KoreaderSyncCard.svelte` (with its "Link to Book" modal, `formatRelativeTime`, `copyToClipboard`)
- Test: `test/account/accountSectionLoads.test.ts`

- [ ] **Step 1: Failing test**

```ts
import { load as devices } from '../../src/routes/account/devices/+page.server.ts';
it('Dispositivi sends signed-out visitors to /login', async () => {
	expect(await thrown(() => devices(ev(null)))).toMatchObject({ status: 302, location: '/login' });
});
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** — move the Kobo and KOReader sections with their state and `onMount` loaders verbatim; cards get `id="kobo"`, `id="koreader"`; page order Kobo, KOReader.
- [ ] **Step 4: Run, expect PASS**; `npm run check`.

---

### Task 6: Servizi collegati

**Files:**
- Create: `src/routes/account/services/+page.svelte`, `+page.server.ts`
- Modify: `src/lib/server/services/notificationService.ts` (click URLs → `accountHref('services', 'audiobookshelf' | 'hardcover')`), `src/routes/account/hardcover/+page.svelte` (both `/account/settings#hardcover` links → `accountHref('services', 'hardcover')`)
- Test: `test/account/accountSectionLoads.test.ts`

**Interfaces:** services load returns `{ absCard, hardcoverCard }` built exactly as in today's settings load.

- [ ] **Step 1: Failing tests**

```ts
import { load as services } from '../../src/routes/account/services/+page.server.ts';
describe('Servizi collegati', () => {
	it('shows guests no service and members Hardcover (ABS is not set up in tests)', async () => {
		const id = await createUser('services-user');
		expect(await services(ev({ id, role: 'guest' }))).toMatchObject({ absCard: null, hardcoverCard: null });
		const member = (await services(ev({ id, role: 'member' }))) as { absCard: unknown; hardcoverCard: unknown };
		expect(member.absCard).toBeNull();
		expect(member.hardcoverCard).not.toBeNull();
	});
	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => services(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**; the page renders `AbsAccountCard` then `HardcoverAccountCard` when present, and a short empty state (reuse an existing "nothing connected" string if one exists, else add `account.servicesEmpty` en/it) when both are null.
- [ ] **Step 4: Run, expect PASS**; `npm run check`.

---

### Task 7: Condivisione (libreria, widget)

**Files:**
- Create: `src/routes/account/sharing/+page.svelte`, `+page.server.ts`; `src/lib/components/account/LibrarySharingCard.svelte` (both sharing sections, share modal, `shareLibrary`, `removeLibraryShare`, `updateSharePermission`), `WidgetsCard.svelte` (all of `account/widgets/+page.svelte` below its header/quick-nav)
- Test: `test/account/accountSectionLoads.test.ts`

**Interfaces:** sharing load returns `{ librarySharing: { myShares, sharedWithMe, shareableUsers }, widgets, widgetsEnabled, canCreate, maxWidgets }` (today's two loads merged). Cards carry `id="library"`, `id="widgets"`.

- [ ] **Step 1: Failing tests**

```ts
import { load as sharing } from '../../src/routes/account/sharing/+page.server.ts';
describe('Condivisione', () => {
	it('lets members but not guests create widgets, and lists shares', async () => {
		const id = await createUser('sharing-user');
		expect(await sharing(ev({ id, role: 'guest' }))).toMatchObject({ canCreate: false });
		const member = (await sharing(ev({ id, role: 'member' }))) as { canCreate: boolean; librarySharing: { myShares: unknown[] } };
		expect(member.canCreate).toBe(true);
		expect(member.librarySharing.myShares).toEqual([]);
	});
	it('sends signed-out visitors to /login', async () => {
		expect(await thrown(() => sharing(ev(null)))).toMatchObject({ status: 302, location: '/login' });
	});
});
```
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS**; `npm run check`.

---

### Task 8: Retire the old pages, one menu entry

**Files:**
- Modify: `src/routes/account/tokens/+page.server.ts` → `throw redirect(301, accountHref('security', 'tokens'))`; `src/routes/account/widgets/+page.server.ts` → `throw redirect(301, accountHref('sharing', 'widgets'))`; delete both `+page.svelte`
- Replace: `src/routes/account/settings/+page.svelte` with a client redirect (`onMount` → `goto(legacySettingsTarget(location.hash, location.search), { replaceState: true })`); delete `settings/+page.server.ts`
- Modify: `src/lib/components/layout/TopNavbar.svelte` — drop the "Account" mini-header and both entries; one `<a href={accountHref('profile')}>` with `UserCog` and `t('top.accountSettings')`; language switch unchanged
- Modify: i18n — remove keys no longer used (`top.myProfile`, `top.myPreferences`, `account.navSettings`, `account.navTokens`, `account.navWidgets`, `account.preferences`, and any `accountSettings.*`/`tokens.*`/`widgets.*` page-title key left unused), English and Italian together
- Test: `test/account/accountSectionLoads.test.ts`, `test/account/noOldAccountLinks.test.ts`

- [ ] **Step 1: Failing tests**
  - tokens load → `{ status: 301, location: '/account/security#tokens' }`; widgets load → `{ status: 301, location: '/account/sharing#widgets' }`.
  - `noOldAccountLinks.test.ts`: walk `src/` and fail listing every file that contains `/account/settings`, `/account/tokens` or `/account/widgets`, except `src/lib/utils/accountSections.ts` and the files under `src/routes/account/{settings,tokens,widgets}/`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** For unused-key cleanup, `grep -rn "'<key>'" src` for each candidate before removing it.
- [ ] **Step 4: Run, expect PASS** — `npm test` (whole suite) and `npm run check` → 0 errors.

---

### Task 9: Check it in the browser

Run a dev server on its own host (memory `dev-server-own-host`: `.claude/launch.json` entry with `"url": "http://account.localhost:<port>"` and `ORIGIN` to match, scratch copy of the test DB).

- [ ] Each of the seven sections opens from the sidebar and shows the cards listed in the spec table; nothing from the old pages is missing (compare against HEAD's `/account`, `/account/settings`, `/account/tokens`, `/account/widgets`).
- [ ] Mobile (375px): the select replaces the sidebar and navigates.
- [ ] Edit the theme in Aspetto e lettura, click Notifiche → confirm appears; cancel stays, OK leaves. Save, then click Notifiche → no confirm.
- [ ] "Ripristina" asks first, naming notifications and home layout; Cancel changes nothing.
- [ ] `/account/settings#hardcover`, `/account/settings?linked=true`, `/account/settings`, `/account/tokens`, `/account/widgets`, `/account` land on the right section and anchor.
- [ ] As a guest user: no Servizi collegati cards, no ABS/Hardcover notification toggles, no widget creation.
- [ ] User menu: one "Account e impostazioni" entry; language switch still works there and in Aspetto e lettura.
- [ ] Console has no errors on any section.
