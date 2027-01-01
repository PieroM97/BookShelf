import { describe, it, expect } from 'vitest';
import { rankCandidates } from '#lib/server/services/hardcoverSimilarRank.ts';
import type { HcCandidate, HcSource, HcTag, HcBookRef } from '#lib/server/services/hardcoverSimilarClient.ts';

const t = (tag: string, category: 'genre' | 'mood', count: number): HcTag => ({ tagId: 0, tag, category, count });

const src = (over: Partial<HcSource> = {}): HcSource => ({
	id: 1,
	title: 'The Name of the Rose',
	altTitles: ['Il nome della rosa'],
	authors: ['Umberto Eco'],
	seriesIds: [],
	tags: [t('Mystery', 'genre', 10), t('mysterious', 'mood', 10)],
	...over
});

const ref = (id: number, title: string, over: Partial<HcBookRef> = {}): HcBookRef => ({
	id,
	slug: `b-${id}`,
	title,
	altTitles: [],
	authors: [`Author ${id}`],
	year: 2000,
	description: null,
	coverUrl: null,
	isbn13: null,
	isbn10: null,
	...over
});

const cand = (id: number, title: string, tags: HcTag[], over: Partial<HcCandidate> = {}): HcCandidate => ({
	...ref(id, title),
	usersCount: 100,
	rating: null,
	tags,
	series: null,
	localEdition: null,
	...over
});

const titles = (list: { title: string }[]) => list.map((s) => s.title);

describe('rankCandidates', () => {
	it('ranks a shared genre above a shared mood of equal strength', () => {
		const out = rankCandidates(src(), [cand(2, 'Mood only', [t('mysterious', 'mood', 10)]), cand(3, 'Genre only', [t('mystery', 'genre', 10)])], null);
		expect(titles(out)).toEqual(['Genre only', 'Mood only']);
	});

	it('ranks a closer tag profile above a far more popular partial match', () => {
		const s = src({ tags: [t('Mystery', 'genre', 10), t('Historical Fiction', 'genre', 10), t('mysterious', 'mood', 10)] });
		const out = rankCandidates(
			s,
			[
				cand(2, 'Popular, one genre', [t('Mystery', 'genre', 50)], { usersCount: 1_000_000 }),
				cand(3, 'Same profile', [t('Mystery', 'genre', 5), t('Historical Fiction', 'genre', 5), t('mysterious', 'mood', 8)], { usersCount: 50 })
			],
			null
		);
		expect(titles(out)).toEqual(['Same profile', 'Popular, one genre']);
	});

	it('breaks a tie on profile with the number of readers', () => {
		const tags = [t('Mystery', 'genre', 10), t('mysterious', 'mood', 10)];
		const out = rankCandidates(src(), [cand(2, 'Fewer readers', tags, { usersCount: 10 }), cand(3, 'More readers', tags, { usersCount: 5000 })], null);
		expect(titles(out)).toEqual(['More readers', 'Fewer readers']);
	});

	it('boosts a candidate with an edition in our language and shows that edition', () => {
		const tags = [t('Mystery', 'genre', 10), t('mysterious', 'mood', 10)];
		const out = rankCandidates(
			src(),
			[
				cand(2, 'No Italian edition', tags, { usersCount: 5000 }),
				cand(3, "Foucault's Pendulum", tags, {
					usersCount: 10,
					isbn13: '9780000000003',
					localEdition: { title: 'Il pendolo di Foucault', isbn13: '9788845292613', isbn10: null }
				})
			],
			'it'
		);
		expect(titles(out)).toEqual(['Il pendolo di Foucault', 'No Italian edition']);
		expect(out[0].isbn13).toBe('9788845292613');
		expect(out[0].altTitles).toContain("Foucault's Pendulum");
	});

	it('keeps the original edition when our language is English', () => {
		const out = rankCandidates(
			src(),
			[cand(3, "Foucault's Pendulum", [t('Mystery', 'genre', 10)], { localEdition: { title: 'Other', isbn13: '1', isbn10: null } })],
			'en'
		);
		expect(titles(out)).toEqual(["Foucault's Pendulum"]);
	});

	it('drops our own book, our series and books by our authors', () => {
		const tags = [t('Mystery', 'genre', 10)];
		const out = rankCandidates(
			src({ seriesIds: [77] }),
			[
				cand(1, 'Ourselves', tags),
				cand(2, 'Series mate', tags, { series: { id: 77, name: 'S', position: 2, firstVolume: null } }),
				cand(3, 'Same author', tags, { authors: ['Eco, Umberto'] }),
				cand(4, 'Kept', tags)
			],
			null
		);
		expect(titles(out)).toEqual(['Kept']);
	});

	it('keeps one entry per other series and swaps in its first volume', () => {
		const tags = [t('Mystery', 'genre', 10)];
		const hp1 = ref(51, "Harry Potter and the Philosopher's Stone", { authors: ['J.K. Rowling'] });
		const series = (position: number) => ({ id: 1185, name: 'Harry Potter', position, firstVolume: hp1 });
		const out = rankCandidates(
			src(),
			[
				cand(55, 'Harry Potter 5', tags, { usersCount: 900, series: series(5) }),
				cand(56, 'Harry Potter 6', tags, { usersCount: 800, series: series(6) })
			],
			null
		);
		expect(out).toHaveLength(1);
		expect(out[0]).toMatchObject({ id: 51, title: "Harry Potter and the Philosopher's Stone", seriesName: 'Harry Potter', seriesPosition: 1 });
	});

	it('keeps a first or unnumbered volume itself when its series has no first volume data', () => {
		const tags = [t('Mystery', 'genre', 10)];
		const out = rankCandidates(
			src(),
			[
				cand(9, 'Book One', tags, { series: { id: 5, name: 'Trilogy', position: 1, firstVolume: null } }),
				cand(10, 'Side Story', tags, { series: { id: 6, name: 'Tales', position: null, firstVolume: null } })
			],
			null
		);
		expect(out.map((s) => [s.title, s.seriesPosition])).toEqual([['Book One', 1], ['Side Story', null]]);
	});

	it('never suggests a later volume of a series whose first volume is unknown', () => {
		const out = rankCandidates(
			src(),
			[cand(9, 'Book Three', [t('Mystery', 'genre', 10)], { series: { id: 5, name: 'Trilogy', position: 3, firstVolume: null } })],
			null
		);
		expect(out).toEqual([]);
	});

	it('keeps every known ISBN, default and local edition, when showing the local edition', () => {
		const out = rankCandidates(
			src(),
			[cand(3, "Foucault's Pendulum", [t('Mystery', 'genre', 10)], {
				isbn13: '9780000000003',
				isbn10: '0000000003',
				localEdition: { title: 'Il pendolo di Foucault', isbn13: '9788845292613', isbn10: null }
			})],
			'it'
		);
		expect(out[0].isbns.sort()).toEqual(['0000000003', '9780000000003', '9788845292613']);
	});

	it('lists a first volume once when it is also a candidate itself', () => {
		const tags = [t('Mystery', 'genre', 10)];
		const v1 = ref(51, 'Volume One');
		const out = rankCandidates(
			src(),
			[
				cand(51, 'Volume One', tags, { series: { id: 8, name: 'S', position: 1, firstVolume: v1 } }),
				cand(52, 'Volume Two', tags, { series: { id: 8, name: 'S', position: 2, firstVolume: v1 } })
			],
			null
		);
		expect(titles(out)).toEqual(['Volume One']);
	});

	it('returns at most max items, 30 by default', () => {
		const many = Array.from({ length: 40 }, (_, i) => cand(100 + i, `B${i}`, [t('Mystery', 'genre', 10)]));
		expect(rankCandidates(src(), many, null)).toHaveLength(30);
		expect(rankCandidates(src(), many, null, 5)).toHaveLength(5);
	});
});
