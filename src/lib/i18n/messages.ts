/**
 * Interface text, one table per area of the app in messages/*.ts. English is the source:
 * every key lives there first. Each other language lists every key of the area too (the
 * Record type enforces it) with the same {name} placeholders, which translate() fills.
 * Keys start with a prefix for the page or component ('dashboard.', 'bookCard.'); the tests
 * check that no key is in two areas.
 * Plurals are two keys, 'x.one' and 'x.other', read with tp('x', count).
 * To add a language: add its table to every area and its code in locale.ts.
 */
import * as shell from './messages/shell.ts';
import * as common from './messages/common.ts';
import * as dashboard from './messages/dashboard.ts';
import * as books from './messages/books.ts';
import * as bookDetail from './messages/bookDetail.ts';
import * as stats from './messages/stats.ts';
import * as account from './messages/account.ts';
import * as whatsNew from './messages/whatsNew.ts';
import * as bookEdit from './messages/bookEdit.ts';
import * as series from './messages/series.ts';
import * as people from './messages/people.ts';
import * as lists from './messages/lists.ts';
import * as barcodeScan from './messages/barcodeScan.ts';
import * as adminUsers from './messages/adminUsers.ts';
import * as adminSettings from './messages/adminSettings.ts';
import * as adminOidc from './messages/adminOidc.ts';
import * as adminSystem from './messages/adminSystem.ts';
import * as adminMedia from './messages/adminMedia.ts';

/** Every area, for the tests */
export const AREAS = {
	shell,
	common,
	dashboard,
	books,
	bookDetail,
	stats,
	account,
	whatsNew,
	bookEdit,
	series,
	people,
	lists,
	barcodeScan,
	adminUsers,
	adminSettings,
	adminOidc,
	adminSystem,
	adminMedia
};

export const en = {
	...shell.en,
	...common.en,
	...dashboard.en,
	...books.en,
	...bookDetail.en,
	...stats.en,
	...account.en,
	...whatsNew.en,
	...bookEdit.en,
	...series.en,
	...people.en,
	...lists.en,
	...barcodeScan.en,
	...adminUsers.en,
	...adminSettings.en,
	...adminOidc.en,
	...adminSystem.en,
	...adminMedia.en
};

export type MessageKey = keyof typeof en;

export const it: Record<MessageKey, string> = {
	...shell.it,
	...common.it,
	...dashboard.it,
	...books.it,
	...bookDetail.it,
	...stats.it,
	...account.it,
	...whatsNew.it,
	...bookEdit.it,
	...series.it,
	...people.it,
	...lists.it,
	...barcodeScan.it,
	...adminUsers.it,
	...adminSettings.it,
	...adminOidc.it,
	...adminSystem.it,
	...adminMedia.it
};

export const fr: Record<MessageKey, string> = {
	...shell.fr,
	...common.fr,
	...dashboard.fr,
	...books.fr,
	...bookDetail.fr,
	...stats.fr,
	...account.fr,
	...whatsNew.fr,
	...bookEdit.fr,
	...series.fr,
	...people.fr,
	...lists.fr,
	...barcodeScan.fr,
	...adminUsers.fr,
	...adminSettings.fr,
	...adminOidc.fr,
	...adminSystem.fr,
	...adminMedia.fr
};

export const de: Record<MessageKey, string> = {
	...shell.de,
	...common.de,
	...dashboard.de,
	...books.de,
	...bookDetail.de,
	...stats.de,
	...account.de,
	...whatsNew.de,
	...bookEdit.de,
	...series.de,
	...people.de,
	...lists.de,
	...barcodeScan.de,
	...adminUsers.de,
	...adminSettings.de,
	...adminOidc.de,
	...adminSystem.de,
	...adminMedia.de
};
