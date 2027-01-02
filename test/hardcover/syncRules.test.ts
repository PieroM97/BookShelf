import { describe, it, expect } from 'vitest';
import {
	hcTargetFor,
	bsStatusFromHc,
	decidePair,
	isFullDate,
	type BsSide,
	type HcSide,
	type LastSeen,
	type PairDecision
} from '#lib/server/services/hardcoverSyncRules.ts';

const T1 = '2026-06-01T10:00:00.000Z';
const T2 = '2026-06-02T10:00:00.000Z';

function bs(o: Partial<BsSide> = {}): BsSide {
	return { status: 'UNREAD', rating: null, startDate: null, completedDate: null, updatedAt: T1, ...o };
}
function hc(o: Partial<HcSide> = {}): HcSide {
	return { statusId: null, owned: false, rating: null, startedAt: null, finishedAt: null, updatedAt: T1, ...o };
}
/** What each side holds, as last seen */
function seen(b: BsSide, h: HcSide): LastSeen {
	return { bsStatus: b.status, bsRating: b.rating, hcStatusId: h.statusId, hcOwned: h.owned, hcRating: h.rating };
}
function decide(b: BsSide, h: HcSide, last: LastSeen | null, o: { hasWishlist?: boolean; unreadAsOwned?: boolean; hcHasRead?: boolean } = {}): PairDecision {
	return decidePair({ bs: b, hc: h, last, hasWishlist: o.hasWishlist ?? true, unreadAsOwned: o.unreadAsOwned ?? true, hcHasRead: o.hcHasRead ?? false });
}
const nothing = (d: PairDecision) => {
	expect(d.toHc).toEqual({});
	expect(d.toBs).toEqual({});
};

describe('hcTargetFor', () => {
	it('maps Next and Wishlist to Want to Read', () => {
		expect(hcTargetFor('NEXT', true)).toEqual({ kind: 'status', statusId: 1 });
		expect(hcTargetFor('WISHLIST', true)).toEqual({ kind: 'status', statusId: 1 });
	});
	it('maps Current, Done, On Hold and DNF one to one', () => {
		expect(hcTargetFor('CURRENT', true)).toEqual({ kind: 'status', statusId: 2 });
		expect(hcTargetFor('READ', true)).toEqual({ kind: 'status', statusId: 3 });
		expect(hcTargetFor('ON_HOLD', true)).toEqual({ kind: 'status', statusId: 4 });
		expect(hcTargetFor('DNF', true)).toEqual({ kind: 'status', statusId: 5 });
	});
	it('maps Unread and no status to owned', () => {
		expect(hcTargetFor('UNREAD', true)).toEqual({ kind: 'owned' });
		expect(hcTargetFor(null, true)).toEqual({ kind: 'owned' });
	});
	it('skips Unread when owned-with-no-status is not available', () => {
		expect(hcTargetFor('UNREAD', false)).toEqual({ kind: 'skip' });
	});
});

describe('bsStatusFromHc', () => {
	it('keeps Next and Wishlist on Want to Read', () => {
		expect(bsStatusFromHc(hc({ statusId: 1 }), 'NEXT', true)).toBe('keep');
		expect(bsStatusFromHc(hc({ statusId: 1 }), 'WISHLIST', true)).toBe('keep');
	});
	it('turns Unread into Next on Want to Read', () => {
		expect(bsStatusFromHc(hc({ statusId: 1 }), 'UNREAD', true)).toBe('NEXT');
	});
	it('creates Want to Read books as Wishlist when the instance has it, else Next', () => {
		expect(bsStatusFromHc(hc({ statusId: 1 }), undefined, true)).toBe('WISHLIST');
		expect(bsStatusFromHc(hc({ statusId: 1 }), undefined, false)).toBe('NEXT');
	});
	it('reads owned with no user_book as Unread', () => {
		expect(bsStatusFromHc(hc({ statusId: null, owned: true }), undefined, true)).toBe('UNREAD');
	});
	it('ignores Ignored', () => {
		expect(bsStatusFromHc(hc({ statusId: 6 }), 'READ', true)).toBe('ignore');
	});
	it('lets a status win over owned', () => {
		expect(bsStatusFromHc(hc({ statusId: 3, owned: true }), 'UNREAD', true)).toBe('READ');
	});
});

describe('isFullDate', () => {
	it('accepts only YYYY-MM-DD', () => {
		expect(isFullDate('2026-04-02')).toBe(true);
		expect(isFullDate('2026')).toBe(false);
		expect(isFullDate('2026-04')).toBe(false);
		expect(isFullDate(null)).toBe(false);
	});
});

describe('decidePair after a previous run', () => {
	it('writes nothing when neither side changed', () => {
		const b = bs({ status: 'READ', rating: 4 });
		const h = hc({ statusId: 3, rating: 4 });
		nothing(decide(b, h, seen(b, h), { hcHasRead: true }));
	});

	it('pushes a status changed in BookShelf', () => {
		const h = hc({ statusId: 1 });
		const last = seen(bs({ status: 'NEXT' }), h);
		const d = decide(bs({ status: 'READ', updatedAt: T2 }), h, last, { hcHasRead: true });
		expect(d.toHc.status).toEqual({ kind: 'status', statusId: 3 });
		expect(d.toBs).toEqual({});
	});

	it('pulls a rating changed on Hardcover', () => {
		const b = bs({ status: 'READ', rating: 4 });
		const last = seen(b, hc({ statusId: 3, rating: 4 }));
		const d = decide(b, hc({ statusId: 3, rating: 4.5, updatedAt: T2 }), last, { hcHasRead: true });
		expect(d.toBs.rating).toBe(4.5);
		expect(d.toHc).toEqual({});
	});

	it('applies a BookShelf status change and a Hardcover rating change together', () => {
		const b0 = bs({ status: 'CURRENT', rating: 3 });
		const h0 = hc({ statusId: 2, rating: 3 });
		const d = decide(bs({ status: 'READ', rating: 3, updatedAt: T2 }), hc({ statusId: 2, rating: 4, updatedAt: T2 }), seen(b0, h0), { hcHasRead: true });
		expect(d.toHc.status).toEqual({ kind: 'status', statusId: 3 });
		expect(d.toBs.rating).toBe(4);
		expect(d.toHc.rating).toBeUndefined();
		expect(d.toBs.status).toBeUndefined();
	});

	it('writes nothing when both changed to the same meaning', () => {
		const last = seen(bs({ status: 'UNREAD' }), hc({ statusId: null, owned: true }));
		nothing(decide(bs({ status: 'WISHLIST' }), hc({ statusId: 1 }), last));
	});

	it('lets the later change win when both changed differently', () => {
		const last = seen(bs({ status: 'NEXT' }), hc({ statusId: 1 }));
		const hcLater = decide(bs({ status: 'CURRENT', updatedAt: T1 }), hc({ statusId: 3, updatedAt: T2 }), last);
		expect(hcLater.toBs.status).toBe('READ');
		expect(hcLater.toHc.status).toBeUndefined();
		const bsLater = decide(bs({ status: 'CURRENT', updatedAt: T2 }), hc({ statusId: 3, updatedAt: T1 }), last);
		expect(bsLater.toHc.status).toEqual({ kind: 'status', statusId: 2 });
		expect(bsLater.toBs.status).toBeUndefined();
	});

	it('lets BookShelf win a tie', () => {
		const last = seen(bs({ status: 'NEXT' }), hc({ statusId: 1 }));
		const d = decide(bs({ status: 'CURRENT', updatedAt: T1 }), hc({ statusId: 3, updatedAt: T1 }), last);
		expect(d.toHc.status).toEqual({ kind: 'status', statusId: 2 });
	});

	it('leaves Hardcover as is when a book goes back to Unread in BookShelf', () => {
		const h = hc({ statusId: 1, owned: false });
		const last = seen(bs({ status: 'NEXT' }), h);
		const d = decide(bs({ status: 'UNREAD', updatedAt: T2 }), h, last);
		expect(d.toHc).toEqual({});
		expect(d.toBs).toEqual({});
		expect(d.notes).toContain('left_as_is_unread');
		expect(d.nextLast).toEqual({ bsStatus: 'UNREAD', bsRating: null, hcStatusId: 1, hcOwned: false, hcRating: null });
	});

	it('does not send a rating on an Unread book with no user_book', () => {
		const h = hc({ statusId: null, owned: true });
		const last = seen(bs({ status: 'UNREAD' }), h);
		const d = decide(bs({ status: 'UNREAD', rating: 4, updatedAt: T2 }), h, last);
		expect(d.toHc.rating).toBeUndefined();
		expect(d.notes).toContain('rating_on_unread');
	});

	it('sends a rating held back on an Unread book together with the status once the book is read', () => {
		const h = hc({ statusId: null, owned: true });
		const last: LastSeen = { bsStatus: 'UNREAD', bsRating: 4, hcStatusId: null, hcOwned: true, hcRating: null };
		const d = decide(bs({ status: 'READ', rating: 4, updatedAt: T2 }), h, last);
		expect(d.toHc.status).toEqual({ kind: 'status', statusId: 3 });
		expect(d.toHc.rating).toBe(4);
		expect(d.nextLast.hcRating).toBe(4);
	});

	it('sends the rating again with the status after the user_book was deleted on Hardcover', () => {
		const h = hc({ statusId: null, owned: true });
		const last: LastSeen = { bsStatus: 'READ', bsRating: 4, hcStatusId: null, hcOwned: true, hcRating: null };
		const d = decide(bs({ status: 'CURRENT', rating: 4, updatedAt: T2 }), h, last);
		expect(d.toHc.status).toEqual({ kind: 'status', statusId: 2 });
		expect(d.toHc.rating).toBe(4);
	});

	it('keeps BookShelf untouched when the user_book is deleted on Hardcover but the book stays owned', () => {
		const b = bs({ status: 'READ', rating: 4, completedDate: '2026-04-02' });
		const last = seen(b, hc({ statusId: 3, owned: true, rating: 4 }));
		const d = decide(b, hc({ statusId: null, owned: true, rating: null, updatedAt: T2 }), last);
		expect(d.toBs).toEqual({});
		expect(d.toHc).toEqual({});
		expect(d.notes).toContain('hc_status_removed');
	});

	it('does not pull the status of an Ignored book', () => {
		const b = bs({ status: 'READ' });
		const last = seen(b, hc({ statusId: 3 }));
		nothing(decide(b, hc({ statusId: 6, updatedAt: T2 }), last, { hcHasRead: true }));
	});

	it('writes nothing at the second call with the first call\'s nextLast', () => {
		const b = bs({ status: 'READ', rating: 4.5, startDate: '2026-03-01', completedDate: '2026-04-02' });
		const h = hc({ statusId: 1, rating: null });
		const first = decide(b, h, null);
		const hAfter = hc({ statusId: 3, rating: 4.5 });
		nothing(decide(b, hAfter, first.nextLast, { hcHasRead: true }));
	});
});

describe('decidePair at the first link', () => {
	it('takes the Hardcover status when BookShelf has none', () => {
		const d = decide(bs({ status: 'UNREAD' }), hc({ statusId: 2 }), null);
		expect(d.toBs.status).toBe('CURRENT');
		expect(d.toHc.status).toBeUndefined();
	});

	it('lets Done win over a later Currently Reading', () => {
		const d = decide(bs({ status: 'READ', updatedAt: T1 }), hc({ statusId: 2, updatedAt: T2 }), null);
		expect(d.toHc.status).toEqual({ kind: 'status', statusId: 3 });
		expect(d.toBs.status).toBeUndefined();
	});

	it('lets Read on Hardcover win over a later BookShelf status', () => {
		const d = decide(bs({ status: 'CURRENT', updatedAt: T2 }), hc({ statusId: 3, updatedAt: T1 }), null);
		expect(d.toBs.status).toBe('READ');
	});

	it('lets the later change win between two other real statuses', () => {
		const d = decide(bs({ status: 'ON_HOLD', updatedAt: T1 }), hc({ statusId: 2, updatedAt: T2 }), null);
		expect(d.toBs.status).toBe('CURRENT');
	});

	it('pushes owned for an Unread book absent from Hardcover', () => {
		const d = decide(bs({ status: 'UNREAD' }), hc({ statusId: null, owned: false, updatedAt: null }), null);
		expect(d.toHc.status).toEqual({ kind: 'owned' });
	});

	it('lets BookShelf win two different ratings', () => {
		const d = decide(bs({ status: 'READ', rating: 3 }), hc({ statusId: 3, rating: 4 }), null, { hcHasRead: true });
		expect(d.toHc.rating).toBe(3);
		expect(d.toBs.rating).toBeUndefined();
	});

	it('takes the only rating there is', () => {
		const d = decide(bs({ status: 'READ', rating: null }), hc({ statusId: 3, rating: 4 }), null, { hcHasRead: true });
		expect(d.toBs.rating).toBe(4);
		expect(d.toHc.rating).toBeUndefined();
	});
});

describe('decidePair dates', () => {
	it('keeps BookShelf dates and fills the blank one on a pulled Read', () => {
		const d = decide(
			bs({ status: 'CURRENT', startDate: '2026-03-01', completedDate: null }),
			hc({ statusId: 3, startedAt: '2026-02-27', finishedAt: '2026-04-02', updatedAt: T2 }),
			seen(bs({ status: 'CURRENT' }), hc({ statusId: 2 })),
			{ hcHasRead: true }
		);
		expect(d.toBs.status).toBe('READ');
		expect(d.toBs.dates).toEqual({ startReadingDate: '2026-03-01', completedDate: '2026-04-02' });
	});

	it('keeps the completed date when Hardcover moves a Done book to Want to Read', () => {
		const b = bs({ status: 'READ', startDate: '2026-03-01', completedDate: '2026-04-02' });
		const d = decide(b, hc({ statusId: 1, updatedAt: T2 }), seen(b, hc({ statusId: 3 })), { hcHasRead: true });
		expect(d.toBs.status).toBe('NEXT');
		expect(d.toBs.dates).toEqual({ startReadingDate: '2026-03-01', completedDate: '2026-04-02' });
	});

	it('never stamps today on a pulled Read with no date', () => {
		const d = decide(bs({ status: 'UNREAD' }), hc({ statusId: 3 }), null, { hcHasRead: false });
		expect(d.toBs.status).toBe('READ');
		expect(d.toBs.dates).toEqual({ startReadingDate: null, completedDate: null });
	});

	it('sends the BookShelf dates as a read when pushing Done to a user_book with no read', () => {
		const d = decide(bs({ status: 'READ', startDate: '2026-03-01', completedDate: '2026-04-02' }), hc({ statusId: 1 }), null, { hcHasRead: false });
		expect(d.toHc.read).toEqual({ startedAt: '2026-03-01', finishedAt: '2026-04-02' });
	});

	it('sends no read when Hardcover already has one', () => {
		const d = decide(bs({ status: 'READ', startDate: '2026-03-01', completedDate: '2026-04-02' }), hc({ statusId: 1 }), null, { hcHasRead: true });
		expect(d.toHc.read).toBeUndefined();
	});

	it('does not send a year-only completed date', () => {
		const d = decide(bs({ status: 'READ', startDate: '2026-01-05', completedDate: '2026' }), hc({ statusId: 1 }), null, { hcHasRead: false });
		expect(d.toHc.read).toEqual({ startedAt: '2026-01-05', finishedAt: null });
	});

	it('fills a blank BookShelf completed date when both sides already say Done', () => {
		const b = bs({ status: 'READ', completedDate: null });
		const h = hc({ statusId: 3, finishedAt: '2026-04-02' });
		const d = decide(b, h, seen(b, h), { hcHasRead: true });
		expect(d.toBs.status).toBeUndefined();
		expect(d.toBs.dates).toEqual({ startReadingDate: null, completedDate: '2026-04-02' });
	});

	it('never replaces a year-only BookShelf completed date with a Hardcover date', () => {
		const b = bs({ status: 'READ', completedDate: '2026' });
		const h = hc({ statusId: 3, finishedAt: '2026-04-02' });
		const d = decide(b, h, seen(b, h), { hcHasRead: true });
		expect(d.toBs.dates).toBeUndefined();
	});
});
