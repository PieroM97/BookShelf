/**
 * Hardcover library sync: how a BookShelf reading state maps to Hardcover and back, and what one
 * linked pair needs written at a run (spec 2027-01-01-hardcover-library-sync-design.md).
 *
 * Pure: no database, no network. The run feeds both sides and the state each side held after the
 * previous run (LastSeen); a side "changed" when it differs from that. Status and rating are decided
 * apart, so a status edited in one app and a rating edited in the other both travel. When a value
 * cannot be written (a status back to Unread, a rating on an owned-only book), nextLast still records
 * what each side holds, so the same difference never triggers again.
 */

export type BsStatus = 'UNREAD' | 'NEXT' | 'WISHLIST' | 'CURRENT' | 'READ' | 'ON_HOLD' | 'DNF' | null;
export type HcStatusId = 1 | 2 | 3 | 4 | 5 | 6;
type HcWritableStatus = 1 | 2 | 3 | 4 | 5;

export interface BsSide {
	status: BsStatus;
	rating: number | null;
	startDate: string | null;
	completedDate: string | null;
	updatedAt: string;
}

/** statusId null: no user_book on Hardcover (owned tells whether the book is in the Owned list) */
export interface HcSide {
	statusId: HcStatusId | null;
	owned: boolean;
	rating: number | null;
	startedAt: string | null;
	finishedAt: string | null;
	updatedAt: string | null;
}

export interface LastSeen {
	bsStatus: BsStatus;
	bsRating: number | null;
	hcStatusId: HcStatusId | null;
	hcOwned: boolean;
	hcRating: number | null;
}

export type HcTarget = { kind: 'status'; statusId: HcWritableStatus } | { kind: 'owned' } | { kind: 'skip' };
export type PairNote = 'left_as_is_unread' | 'rating_on_unread' | 'hc_status_removed';

export interface PairDecision {
	toHc: { status?: HcTarget; rating?: number | null; read?: { startedAt: string | null; finishedAt: string | null } };
	toBs: { status?: BsStatus; rating?: number | null; dates?: { startReadingDate: string | null; completedDate: string | null } };
	notes: PairNote[];
	nextLast: LastSeen;
}

export interface DecideInput {
	bs: BsSide;
	hc: HcSide;
	last: LastSeen | null;
	hasWishlist: boolean;
	unreadAsOwned: boolean;
	/** Hardcover already has a read (dates) for this user_book */
	hcHasRead: boolean;
}

const BS_TO_HC: Record<Exclude<BsStatus, 'UNREAD' | null>, HcWritableStatus> = {
	NEXT: 1,
	WISHLIST: 1,
	CURRENT: 2,
	READ: 3,
	ON_HOLD: 4,
	DNF: 5
};
const HC_TO_BS: Record<Exclude<HcStatusId, 1 | 6>, BsStatus> = { 2: 'CURRENT', 3: 'READ', 4: 'ON_HOLD', 5: 'DNF' };

export function isFullDate(value: string | null | undefined): value is string {
	return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const fullOrNull = (value: string | null | undefined): string | null => (isFullDate(value) ? value : null);

/** A real reading status: Unread and no status are not one */
const bsIsReal = (s: BsStatus): boolean => s !== null && s !== 'UNREAD';
/** A status BookShelf takes from Hardcover: Ignored is not one */
const hcIsReal = (id: HcStatusId | null): boolean => id !== null && id !== 6;

export function hcTargetFor(status: BsStatus, unreadAsOwned: boolean): HcTarget {
	if (status === null || status === 'UNREAD') return unreadAsOwned ? { kind: 'owned' } : { kind: 'skip' };
	return { kind: 'status', statusId: BS_TO_HC[status] };
}

/**
 * The BookShelf status for a Hardcover state. current undefined = the book is being created.
 * 'keep' = what BookShelf has already means this; 'ignore' = Hardcover's Ignored, never taken.
 */
export function bsStatusFromHc(hc: HcSide, current: BsStatus | undefined, hasWishlist: boolean): BsStatus | 'keep' | 'ignore' {
	if (hc.statusId === 6) return 'ignore';
	// Owned with no user_book: Unread for a new book; an existing book keeps its status (decidePair
	// treats a status that disappeared from Hardcover as a deletion, never as "back to Unread")
	if (hc.statusId === null) return current === undefined ? 'UNREAD' : 'keep';
	if (hc.statusId === 1) {
		if (current === undefined) return hasWishlist ? 'WISHLIST' : 'NEXT';
		return current === 'NEXT' || current === 'WISHLIST' ? 'keep' : 'NEXT';
	}
	const mapped = HC_TO_BS[hc.statusId];
	return current === mapped ? 'keep' : mapped;
}

/** True when the Hardcover side already says what the BookShelf status means */
function sameStatusMeaning(status: BsStatus, hc: HcSide, unreadAsOwned: boolean): boolean {
	const target = hcTargetFor(status, unreadAsOwned);
	if (target.kind === 'status') return hc.statusId === target.statusId;
	if (target.kind === 'owned') return hc.statusId === null && hc.owned;
	return hc.statusId === null;
}

/** BookShelf wins a tie or a missing Hardcover stamp */
const hcIsLater = (bs: BsSide, hc: HcSide): boolean => hc.updatedAt !== null && Date.parse(hc.updatedAt) > Date.parse(bs.updatedAt);

type Direction = 'toHc' | 'toBs' | null;

function statusDirection(input: DecideInput): Direction {
	const { bs, hc, last, unreadAsOwned } = input;
	if (sameStatusMeaning(bs.status, hc, unreadAsOwned)) return null;
	if (last) {
		const bsChanged = bs.status !== last.bsStatus;
		const hcChanged = hc.statusId !== last.hcStatusId || hc.owned !== last.hcOwned;
		if (!bsChanged && !hcChanged) return null;
		if (bsChanged && !hcChanged) return 'toHc';
		if (hcChanged && !bsChanged) return 'toBs';
		return hcIsLater(bs, hc) ? 'toBs' : 'toHc';
	}
	// First link
	const bsReal = bsIsReal(bs.status);
	const hcReal = hcIsReal(hc.statusId);
	if (bsReal && !hcReal) return 'toHc';
	if (hcReal && !bsReal) return 'toBs';
	if (bsReal && hcReal) {
		if (bs.status === 'READ') return 'toHc';
		if (hc.statusId === 3) return 'toBs';
		return hcIsLater(bs, hc) ? 'toBs' : 'toHc';
	}
	// Neither has a real status: an Unread book is sent as owned
	return hc.statusId === 6 ? null : 'toHc';
}

function ratingDirection(input: DecideInput): Direction {
	const { bs, hc, last } = input;
	if (bs.rating === hc.rating) return null;
	if (last) {
		const bsChanged = bs.rating !== last.bsRating;
		const hcChanged = hc.rating !== last.hcRating;
		if (!bsChanged && !hcChanged) return null;
		if (bsChanged && !hcChanged) return 'toHc';
		if (hcChanged && !bsChanged) return 'toBs';
		return hcIsLater(bs, hc) ? 'toBs' : 'toHc';
	}
	if (bs.rating === null) return 'toBs';
	return 'toHc';
}

/** BookShelf dates after a pull: its own dates stay, blanks fill from Hardcover, never today */
function pulledDates(bs: BsSide, hc: HcSide, status: BsStatus): { startReadingDate: string | null; completedDate: string | null } {
	const started = status === 'CURRENT' || status === 'READ' || status === 'DNF' || status === 'ON_HOLD';
	return {
		startReadingDate: bs.startDate ?? (started ? fullOrNull(hc.startedAt) : null),
		completedDate: bs.completedDate ?? (status === 'READ' ? fullOrNull(hc.finishedAt) : null)
	};
}

export function decidePair(input: DecideInput): PairDecision {
	const { bs, hc, hasWishlist, unreadAsOwned, hcHasRead } = input;
	const decision: PairDecision = { toHc: {}, toBs: {}, notes: [], nextLast: { bsStatus: bs.status, bsRating: bs.rating, hcStatusId: hc.statusId, hcOwned: hc.owned, hcRating: hc.rating } };

	// ----- status -----
	const statusDir = statusDirection(input);
	if (statusDir === 'toHc') {
		const target = hcTargetFor(bs.status, unreadAsOwned);
		if (target.kind === 'status') {
			decision.toHc.status = target;
		} else if (hc.statusId !== null) {
			// Removing a status means deleting the user_book (its rating, review and reads): never
			decision.notes.push('left_as_is_unread');
		} else if (target.kind === 'owned' && !hc.owned) {
			decision.toHc.status = target;
		}
	} else if (statusDir === 'toBs') {
		const next = bsStatusFromHc(hc, bs.status, hasWishlist);
		if (hc.statusId === null && bsIsReal(bs.status)) {
			// The user_book was deleted on Hardcover: a deletion never turns into lost data here
			decision.notes.push('hc_status_removed');
		} else if (next !== 'keep' && next !== 'ignore') {
			decision.toBs.status = next;
			decision.toBs.dates = pulledDates(bs, hc, next);
		}
	}

	// ----- rating -----
	const ratingDir = ratingDirection(input);
	if (ratingDir === 'toHc') {
		const userBookAfter = hc.statusId !== null || decision.toHc.status?.kind === 'status';
		if (userBookAfter) decision.toHc.rating = bs.rating;
		else decision.notes.push('rating_on_unread');
	} else if (ratingDir === 'toBs' && hc.statusId !== null) {
		// Ratings live on user_books: with none there is no Hardcover rating to take (a deleted
		// user_book must not clear the BookShelf rating)
		decision.toBs.rating = hc.rating;
	}
	// A new user_book carries the BookShelf rating, even one that did not change: a rating held back
	// on an Unread book, or lost with a user_book deleted on Hardcover, goes with the status
	if (!('rating' in decision.toHc) && hc.statusId === null && decision.toHc.status?.kind === 'status' && bs.rating !== null) {
		decision.toHc.rating = bs.rating;
	}

	// ----- dates that only fill blanks -----
	const bsStatusAfter = decision.toBs.status !== undefined ? decision.toBs.status : bs.status;
	if (decision.toBs.dates === undefined && decision.toBs.status === undefined && bsIsReal(bsStatusAfter)) {
		const filled = pulledDates(bs, hc, bsStatusAfter);
		if (filled.startReadingDate !== bs.startDate || filled.completedDate !== bs.completedDate) decision.toBs.dates = filled;
	}
	const hcStatusAfter = decision.toHc.status?.kind === 'status' ? decision.toHc.status.statusId : hc.statusId;
	if (!hcHasRead && (hcStatusAfter === 2 || hcStatusAfter === 3 || hcStatusAfter === 5)) {
		const startedAt = fullOrNull(bs.startDate);
		const finishedAt = hcStatusAfter === 3 ? fullOrNull(bs.completedDate) : null;
		if (startedAt !== null || finishedAt !== null) decision.toHc.read = { startedAt, finishedAt };
	}

	// ----- what each side holds once this is written -----
	decision.nextLast = {
		bsStatus: bsStatusAfter,
		bsRating: 'rating' in decision.toBs ? (decision.toBs.rating ?? null) : bs.rating,
		hcStatusId: hcStatusAfter,
		hcOwned: decision.toHc.status?.kind === 'owned' ? true : hc.owned,
		hcRating: 'rating' in decision.toHc ? (decision.toHc.rating ?? null) : hc.rating
	};
	return decision;
}
