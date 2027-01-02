import { describe, it, expect, beforeAll } from 'vitest';
import {
	titleAuthorMatch,
	identifierKeys,
	pickLinkedCopy,
	matchHcEntry,
	loadLibraryRefs,
	loadReachableRefs,
	type BsBookRef
} from '#lib/server/services/hardcoverMatch.ts';
import type { HcLibraryEntry } from '#lib/server/services/hardcoverLibrary.ts';
import { seedDefaults, createUser, createAuthor, addBook, setState } from '../helpers/fixtures';

function ref(o: Partial<BsBookRef> & { bookId: number }): BsBookRef {
	return { title: 'T', authors: [], isbn13: null, isbn10: null, asin: null, inLibrary: true, status: 'UNREAD', rating: null, addedAt: '2026-01-01T00:00:00Z', ...o };
}
function entry(o: Partial<HcLibraryEntry> = {}): HcLibraryEntry {
	return {
		hcBookId: 365331,
		editionId: 1,
		userBookId: 9,
		side: { statusId: 3, owned: false, rating: null, startedAt: null, finishedAt: null, updatedAt: null },
		hasRead: false,
		title: 'The Name of the Rose',
		altTitles: ['Il nome della rosa'],
		authors: ['Umberto Eco'],
		identifiers: { isbn13: [], isbn10: [], asin: [] },
		...o
	};
}

describe('titleAuthorMatch', () => {
	it('matches a translation through an alternative title and the author', () => {
		expect(titleAuthorMatch({ title: 'Il nome della rosa', authors: ['Umberto Eco'] }, { title: 'The Name of the Rose', altTitles: ['Il nome della rosa'], authors: ['Umberto Eco', 'William Weaver'] })).toBe('confident');
	});
	it('matches an author written surname first', () => {
		expect(titleAuthorMatch({ title: 'The Name of the Rose', authors: ['Eco, Umberto'] }, { title: 'The Name of the Rose', altTitles: [], authors: ['Umberto Eco'] })).toBe('confident');
	});
	it('matches an author whose name is transliterated another way', () => {
		expect(titleAuthorMatch({ title: 'Guerra e pace', authors: ['Lev Tolstoj'] }, { title: 'War and Peace', altTitles: ['Guerra e pace'], authors: ['Leo Tolstoy'] })).toBe('confident');
	});
	it('matches an author whose name Hardcover writes with a second surname', () => {
		expect(titleAuthorMatch({ title: 'Don Chisciotte della Mancia', authors: ['Miguel de Cervantes'] }, { title: 'Don Quixote', altTitles: ['Don Chisciotte della Mancia'], authors: ['Miguel de Cervantes Saavedra'] })).toBe('confident');
	});
	it('is doubtful on the same title by an author who only shares a first name', () => {
		expect(titleAuthorMatch({ title: 'I miserabili', authors: ['Victor Hugo'] }, { title: 'I miserabili', altTitles: [], authors: ['Victor Serge'] })).toBe('doubtful');
	});
	it('is doubtful on the same title by another author', () => {
		expect(titleAuthorMatch({ title: 'Emma', authors: ['Jane Austen'] }, { title: 'Emma', altTitles: [], authors: ['Someone Else'] })).toBe('doubtful');
	});
	it('is doubtful on the same author and a title that starts the other', () => {
		expect(titleAuthorMatch({ title: 'Il nome della rosa', authors: ['Umberto Eco'] }, { title: 'Il nome della rosa. Postille', altTitles: [], authors: ['Umberto Eco'] })).toBe('doubtful');
	});
	it('finds nothing in junk search titles', () => {
		expect(titleAuthorMatch({ title: 'Il nome della rosa', authors: ['Umberto Eco'] }, { title: 'Come leggere Il nome della rosa di Umberto Eco', altTitles: [], authors: ['Bruno Pischedda'] })).toBe('none');
	});
	it('never matches empty titles', () => {
		expect(titleAuthorMatch({ title: '', authors: ['A'] }, { title: '', altTitles: [], authors: ['A'] })).toBe('none');
	});
});

describe('identifierKeys', () => {
	it('gives one key to the ISBN-10 and ISBN-13 of the same edition', () => {
		expect(identifierKeys({ isbn13: null, isbn10: '0-15-600131-4', asin: null })).toEqual(identifierKeys({ isbn13: '9780156001311', isbn10: null, asin: null }));
	});
	it('keeps ASINs apart from ISBNs', () => {
		expect(identifierKeys({ isbn13: null, isbn10: null, asin: ' b00abc ' })).toEqual(['asin:B00ABC']);
	});
});

describe('pickLinkedCopy', () => {
	it('prefers the rated copy, then the more advanced status, then the older one', () => {
		const rated = ref({ bookId: 1, rating: 4, status: 'NEXT' });
		const done = ref({ bookId: 2, status: 'READ' });
		const older = ref({ bookId: 3, status: 'READ', addedAt: '2020-01-01T00:00:00Z' });
		expect(pickLinkedCopy([done, rated]).linked.bookId).toBe(1);
		expect(pickLinkedCopy([ref({ bookId: 4, status: 'NEXT' }), done]).linked.bookId).toBe(2);
		const pick = pickLinkedCopy([done, older]);
		expect(pick.linked.bookId).toBe(3);
		expect(pick.others.map((r) => r.bookId)).toEqual([2]);
	});
});

describe('matchHcEntry', () => {
	it('links by ISBN, across ISBN-10 and ISBN-13', () => {
		const res = matchHcEntry(entry({ identifiers: { isbn13: ['9780156001311'], isbn10: [], asin: [] } }), [ref({ bookId: 5, title: 'Altro titolo', isbn10: '0156001314' })], new Set());
		expect(res).toMatchObject({ kind: 'link', by: 'isbn' });
		expect(res.kind === 'link' && res.ref.bookId).toBe(5);
	});
	it('links by title and author', () => {
		const res = matchHcEntry(entry(), [ref({ bookId: 6, title: 'Il nome della rosa', authors: ['Umberto Eco'] })], new Set());
		expect(res).toMatchObject({ kind: 'link', by: 'title' });
	});
	it('links by title when Hardcover spells the author another way', () => {
		const res = matchHcEntry(entry({ title: 'War and Peace', altTitles: ['Guerra e pace'], authors: ['Leo Tolstoy'] }), [ref({ bookId: 10, title: 'Guerra e pace', authors: ['Lev Tolstoj'] })], new Set());
		expect(res).toMatchObject({ kind: 'link', by: 'title' });
	});
	it('is doubtful with two confident candidates', () => {
		const res = matchHcEntry(entry(), [ref({ bookId: 6, title: 'Il nome della rosa', authors: ['Umberto Eco'] }), ref({ bookId: 7, title: 'The Name of the Rose', authors: ['Umberto Eco'] })], new Set());
		expect(res).toEqual({ kind: 'doubtful', candidates: [6, 7] });
	});
	it('prefers the copy already in the library over one it only reaches', () => {
		const res = matchHcEntry(entry(), [ref({ bookId: 6, title: 'Il nome della rosa', authors: ['Umberto Eco'], inLibrary: false }), ref({ bookId: 7, title: 'The Name of the Rose', authors: ['Umberto Eco'] })], new Set());
		expect(res.kind === 'link' && res.ref.bookId).toBe(7);
	});
	it('never links automatically to a book already linked to another Hardcover book', () => {
		const res = matchHcEntry(entry(), [ref({ bookId: 6, title: 'Il nome della rosa', authors: ['Umberto Eco'] })], new Set([6]));
		expect(res).toEqual({ kind: 'doubtful', candidates: [6] });
	});
	it('links a reachable book not in the library with by reach', () => {
		const res = matchHcEntry(entry(), [ref({ bookId: 8, title: 'Il nome della rosa', authors: ['Umberto Eco'], inLibrary: false })], new Set());
		expect(res).toMatchObject({ kind: 'link', by: 'reach' });
	});
	it('finds nothing for an unknown book', () => {
		expect(matchHcEntry(entry(), [ref({ bookId: 9, title: 'Other', authors: ['X'] })], new Set())).toEqual({ kind: 'none' });
	});
});

describe('loading BookShelf books', () => {
	let me: number;
	let other: number;
	const ids: Record<string, number> = {};

	beforeAll(async () => {
		await seedDefaults();
		me = await createUser('hc-match-me');
		other = await createUser('hc-match-other');
		const eco = await createAuthor('Umberto Eco');
		ids.mine = await addBook({ title: 'Il nome della rosa', ownerId: me, authorIds: [eco], isbn13: '9788845278655' });
		await setState(me, ids.mine, { status: 'READ', rating: 4.5 });
		ids.publicBook = await addBook({ title: 'Il pendolo di Foucault', ownerId: null, authorIds: [eco] });
		ids.othersPrivate = await addBook({ title: 'Baudolino', ownerId: other, authorIds: [eco] });
	});

	it('loads the library with authors, identifiers, status and rating', async () => {
		const refs = await loadLibraryRefs(me);
		const mine = refs.find((r) => r.bookId === ids.mine)!;
		expect(mine).toMatchObject({ title: 'Il nome della rosa', authors: ['Umberto Eco'], isbn13: '9788845278655', inLibrary: true, status: 'READ', rating: 4.5 });
		expect(refs.some((r) => r.bookId === ids.publicBook)).toBe(false);
	});

	it('loads reachable books, public ones included, never another member\'s private book', async () => {
		const refs = await loadReachableRefs(me);
		expect(refs.find((r) => r.bookId === ids.publicBook)).toMatchObject({ inLibrary: false, status: null });
		expect(refs.find((r) => r.bookId === ids.mine)?.inLibrary).toBe(true);
		expect(refs.some((r) => r.bookId === ids.othersPrivate)).toBe(false);
	});
});
