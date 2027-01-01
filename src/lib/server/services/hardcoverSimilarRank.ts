/**
 * Ranking for "Not in your library yet": pure, no I/O.
 *
 * A candidate's score is how close its Hardcover genre and mood profile is to ours (cosine of
 * count-share vectors, genres weighing 1.5×), plus a little popularity, plus a boost when it has an
 * edition in our book's language (then shown under that edition). Our book, our series and books by
 * our authors are left out (the book page has strips for those); another series appears once, as
 * its first volume.
 */

import { personNameKey } from '#lib/utils/nameNormalization.ts';
import type { HcBookRef, HcCandidate, HcSource, HcTag } from './hardcoverSimilarClient';

export interface SavedSuggestion extends HcBookRef {
	seriesName: string | null;
	seriesPosition: number | null;
	score: number;
	/** Every ISBN known for it (default edition and the edition in our language): the viewer's copies are matched on these */
	isbns: string[];
}

const GENRE_WEIGHT = 1.5;
const MOOD_WEIGHT = 1;
const PROFILE_WEIGHT = 10;
const POPULARITY_WEIGHT = 0.3;
const LOCAL_EDITION_BOOST = 1;

function profile(tags: HcTag[]): Map<string, number> {
	const totals = { genre: 0, mood: 0 };
	for (const t of tags) totals[t.category] += t.count;
	const v = new Map<string, number>();
	for (const t of tags) {
		const total = totals[t.category];
		if (total <= 0) continue;
		const key = `${t.category}:${t.tag.toLowerCase()}`;
		const w = (t.category === 'genre' ? GENRE_WEIGHT : MOOD_WEIGHT) * (t.count / total);
		v.set(key, (v.get(key) ?? 0) + w);
	}
	return v;
}

function cosine(a: Map<string, number>, b: Map<string, number>): number {
	let dot = 0;
	let na = 0;
	let nb = 0;
	for (const [k, x] of a) {
		na += x * x;
		const y = b.get(k);
		if (y !== undefined) dot += x * y;
	}
	for (const y of b.values()) nb += y * y;
	return na > 0 && nb > 0 ? dot / Math.sqrt(na * nb) : 0;
}

const uniq = (list: string[]) => [...new Set(list.filter(Boolean))];

export function rankCandidates(source: HcSource, candidates: HcCandidate[], language: string | null, max = 30): SavedSuggestion[] {
	const ours = profile(source.tags);
	const ourAuthors = new Set(source.authors.map(personNameKey));
	const useLocal = !!language && language !== 'en';

	const scored: { c: HcCandidate; score: number }[] = [];
	for (const c of candidates) {
		if (c.id === source.id) continue;
		if (c.series && source.seriesIds.includes(c.series.id)) continue;
		if (c.authors.some((a) => ourAuthors.has(personNameKey(a)))) continue;
		const local = useLocal && c.localEdition ? LOCAL_EDITION_BOOST : 0;
		const score = PROFILE_WEIGHT * cosine(ours, profile(c.tags)) + POPULARITY_WEIGHT * Math.log10(1 + Math.max(0, c.usersCount)) + local;
		scored.push({ c, score });
	}
	scored.sort((a, b) => b.score - a.score);

	const out: SavedSuggestion[] = [];
	const seenSeries = new Set<number>();
	const seenIds = new Set<number>();
	for (const { c, score } of scored) {
		if (out.length >= max) break;
		let item: SavedSuggestion;
		if (c.series) {
			if (seenSeries.has(c.series.id)) continue;
			const first = c.series.firstVolume;
			const swap = !!first && first.id !== c.id;
			// Never volume 5 of a series the viewer has not started: a later volume needs its first one
			if (!swap && (c.series.position ?? 1) > 1) continue;
			seenSeries.add(c.series.id);
			if (swap && first!.authors.some((a) => ourAuthors.has(personNameKey(a)))) continue;
			item = swap
				? { ...first!, seriesName: c.series.name, seriesPosition: 1, score, isbns: isbnsOf(first!) }
				: { ...refOf(c), seriesName: c.series.name, seriesPosition: c.series.position, score, isbns: isbnsOf(c) };
		} else {
			item = { ...refOf(c), seriesName: null, seriesPosition: null, score, isbns: isbnsOf(c) };
		}
		if (item.id === source.id || seenIds.has(item.id)) continue;
		if (useLocal && c.localEdition && item.id === c.id) {
			item = {
				...item,
				title: c.localEdition.title,
				altTitles: uniq([c.title, ...c.altTitles]),
				isbn13: c.localEdition.isbn13,
				isbn10: c.localEdition.isbn10,
				isbns: uniq([...item.isbns, c.localEdition.isbn13 ?? '', c.localEdition.isbn10 ?? ''])
			};
		}
		seenIds.add(item.id);
		out.push(item);
	}
	return out;
}

const isbnsOf = (b: { isbn13: string | null; isbn10: string | null }) => uniq([b.isbn13 ?? '', b.isbn10 ?? '']);

function refOf(c: HcCandidate): HcBookRef {
	return {
		id: c.id,
		slug: c.slug,
		title: c.title,
		altTitles: c.altTitles,
		authors: c.authors,
		year: c.year,
		description: c.description,
		coverUrl: c.coverUrl,
		isbn13: c.isbn13,
		isbn10: c.isbn10
	};
}
