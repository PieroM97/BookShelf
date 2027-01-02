import { describe, it, expect, vi, beforeEach } from 'vitest';
import { eq } from 'drizzle-orm';

vi.mock('#lib/server/services/authorPhotoService.ts', () => ({ findAuthorPhoto: vi.fn() }));
vi.mock('#lib/server/services/firstPublishedService.ts', () => ({ findFirstPublished: vi.fn() }));
vi.mock('#lib/server/services/authorCountryService.ts', () => ({ findAuthorCountry: vi.fn() }));
vi.mock('#lib/server/services/ebookPageCountService.ts', () => ({ estimateEbookPages: vi.fn() }));
vi.mock('#lib/server/services/photoStore.ts', () => ({
	downloadPhoto: vi.fn(),
	PhotoDownloadError: class PhotoDownloadError extends Error {}
}));

import { db, authors, books } from '#lib/server/db/index.ts';
import { findAuthorPhoto } from '#lib/server/services/authorPhotoService.ts';
import { findFirstPublished } from '#lib/server/services/firstPublishedService.ts';
import { findAuthorCountry } from '#lib/server/services/authorCountryService.ts';
import { downloadPhoto } from '#lib/server/services/photoStore.ts';
import { estimateEbookPages } from '#lib/server/services/ebookPageCountService.ts';
import {
	runEnrichmentBatch,
	fetchAuthorPhotoNow,
	firstPublishedForBook,
	AUTHORS_PER_RUN,
	BOOKS_PER_RUN,
	COUNTRIES_PER_RUN,
	PAGES_PER_RUN
} from '#lib/server/services/enrichmentService.ts';
import { seedDefaults, createAuthor, addBook } from '../helpers/fixtures';

const photo = vi.mocked(findAuthorPhoto);
const firstPublished = vi.mocked(findFirstPublished);
const country = vi.mocked(findAuthorCountry);
const download = vi.mocked(downloadPhoto);
const pageEstimate = vi.mocked(estimateEbookPages);

const NOW = new Date('2027-01-01T12:00:00Z');
const hoursLater = (h: number) => new Date(NOW.getTime() + h * 3600_000);
const run = (now: Date = NOW) => runEnrichmentBatch({ now, pauseMs: 0 });

const HUGO = { imageUrl: 'https://upload.wikimedia.org/hugo.jpg', wikipediaUrl: 'https://en.wikipedia.org/wiki/Victor_Hugo' };

async function author(id: number) {
	const [row] = await db.select().from(authors).where(eq(authors.id, id));
	return row;
}
async function book(id: number) {
	const [row] = await db.select().from(books).where(eq(books.id, id));
	return row;
}

let seeded = false;
beforeEach(async () => {
	if (!seeded) {
		await seedDefaults();
		seeded = true;
	}
	await db.delete(books);
	await db.delete(authors);
	vi.resetAllMocks();
	photo.mockResolvedValue({ status: 'no_match' });
	firstPublished.mockResolvedValue({ status: 'no_match' });
	country.mockResolvedValue({ status: 'no_match' });
	download.mockResolvedValue('/photos/author_x.jpg');
	pageEstimate.mockResolvedValue({ status: 'no_match' });
});

describe('author photos', () => {
	it('downloads the Wikipedia photo and keeps the article link', async () => {
		const id = await createAuthor('Victor Hugo');
		photo.mockResolvedValue({ status: 'found', value: HUGO });

		await run();

		expect(photo).toHaveBeenCalledWith('Victor Hugo');
		expect(download).toHaveBeenCalledWith(HUGO.imageUrl, 'author', id);
		const row = await author(id);
		expect(row.photoUrl).toBe('/photos/author_x.jpg');
		expect(row.wikipediaUrl).toBe(HUGO.wikipediaUrl);
		expect(row.photoLookupStatus).toBe('found');
		expect(row.photoLookupAt).toBe(NOW.toISOString());
	});

	it('keeps a Wikipedia link the author already has', async () => {
		const id = await createAuthor('Victor Hugo');
		await db.update(authors).set({ wikipediaUrl: 'https://fr.wikipedia.org/wiki/Victor_Hugo' }).where(eq(authors.id, id));
		photo.mockResolvedValue({ status: 'found', value: HUGO });

		await run();

		expect((await author(id)).wikipediaUrl).toBe('https://fr.wikipedia.org/wiki/Victor_Hugo');
	});

	it('never looks up an author who has a photo', async () => {
		const id = await createAuthor('Has Photo');
		await db.update(authors).set({ photoUrl: '/photos/mine.jpg' }).where(eq(authors.id, id));

		await run();

		expect(photo).not.toHaveBeenCalled();
	});

	it('does not ask again after no match', async () => {
		const id = await createAuthor('Nobody Known');

		await run();
		await run(hoursLater(48));

		expect(photo).toHaveBeenCalledTimes(1);
		expect((await author(id)).photoLookupStatus).toBe('no_match');
	});

	it('retries a failed lookup only after 24 hours', async () => {
		const id = await createAuthor('Victor Hugo');
		photo.mockResolvedValue({ status: 'failed', error: 'HTTP 429' });

		await run();
		expect((await author(id)).photoLookupStatus).toBe('failed');
		await run(hoursLater(1));
		expect(photo).toHaveBeenCalledTimes(1);
		await run(hoursLater(25));
		expect(photo).toHaveBeenCalledTimes(2);
	});

	it('marks the author failed when the image cannot be downloaded', async () => {
		const id = await createAuthor('Victor Hugo');
		photo.mockResolvedValue({ status: 'found', value: HUGO });
		download.mockRejectedValue(new Error('403'));

		await expect(run()).resolves.toBeDefined();

		const row = await author(id);
		expect(row.photoUrl).toBeNull();
		expect(row.photoLookupStatus).toBe('failed');
	});

	it('does not overwrite a photo set after selection', async () => {
		const id = await createAuthor('Victor Hugo');
		photo.mockImplementation(async () => {
			await db.update(authors).set({ photoUrl: '/photos/user.jpg' }).where(eq(authors.id, id));
			return { status: 'found', value: HUGO };
		});

		await run();

		expect((await author(id)).photoUrl).toBe('/photos/user.jpg');
		expect(download).not.toHaveBeenCalled();
	});

	it('never throws when a lookup throws, and records a failure', async () => {
		const id = await createAuthor('Victor Hugo');
		photo.mockRejectedValue(new Error('boom'));

		await expect(run()).resolves.toBeDefined();
		expect((await author(id)).photoLookupStatus).toBe('failed');
	});

	it('stops asking Wikipedia for the rest of the run after a failure', async () => {
		const first = await createAuthor('First Author');
		const second = await createAuthor('Second Author');
		photo.mockResolvedValue({ status: 'failed', error: 'HTTP 429' });

		await run();

		expect(photo).toHaveBeenCalledTimes(1);
		expect((await author(first)).photoLookupStatus).toBe('failed');
		expect((await author(second)).photoLookupStatus).toBeNull();
	});

	it(`looks up at most ${AUTHORS_PER_RUN} authors per run`, async () => {
		for (let i = 0; i < AUTHORS_PER_RUN + 2; i++) await createAuthor(`Author ${i}`);

		const result = await run();

		expect(photo).toHaveBeenCalledTimes(AUTHORS_PER_RUN);
		expect(result.authors).toBe(AUTHORS_PER_RUN);
	});
});

describe('first publication', () => {
	it('fills an empty Released with the first publication and leaves Year alone', async () => {
		const hugo = await createAuthor('Victor Hugo');
		const id = await addBook({ title: 'Les Miserables (Classics Collection)', ownerId: null, authorIds: [hugo] });
		await db.update(books).set({ publishYear: 2006, language: 'English' }).where(eq(books.id, id));
		firstPublished.mockResolvedValue({ status: 'found', value: '1862' });

		await run();

		expect(firstPublished).toHaveBeenCalledWith('Les Miserables (Classics Collection)', ['Victor Hugo'], 'English');
		const row = await book(id);
		expect(row.releaseDate).toBe('1862');
		expect(row.publishYear).toBe(2006);
		expect(row.firstPublishedStatus).toBe('found');
	});

	it('passes every author, the primary one first', async () => {
		const translator = await createAuthor('Some Translator');
		const hugo = await createAuthor('Victor Hugo');
		await addBook({ title: 'I miserabili', ownerId: null, authorIds: [hugo, translator] });

		await run();

		expect(firstPublished.mock.calls[0][1]).toEqual(['Victor Hugo', 'Some Translator']);
	});

	it('never looks up a book whose Released is set', async () => {
		const id = await addBook({ title: 'Dated Book', ownerId: null });
		await db.update(books).set({ releaseDate: '2001-01-01' }).where(eq(books.id, id));

		await run();

		expect(firstPublished).not.toHaveBeenCalled();
		expect((await book(id)).releaseDate).toBe('2001-01-01');
	});

	it('does not overwrite a Released set after selection', async () => {
		const id = await addBook({ title: 'Race', ownerId: null });
		firstPublished.mockImplementation(async () => {
			await db.update(books).set({ releaseDate: '1999' }).where(eq(books.id, id));
			return { status: 'found', value: '1862' };
		});

		await run();

		expect((await book(id)).releaseDate).toBe('1999');
	});

	it(`looks up at most ${BOOKS_PER_RUN} books per run`, async () => {
		for (let i = 0; i < BOOKS_PER_RUN + 2; i++) await addBook({ title: `Book ${i}`, ownerId: null });

		const result = await run();

		expect(firstPublished).toHaveBeenCalledTimes(BOOKS_PER_RUN);
		expect(result.books).toBe(BOOKS_PER_RUN);
	});
});

describe('author countries', () => {
	it('fills an empty author country', async () => {
		const id = await createAuthor('Victor Hugo');
		country.mockResolvedValue({ status: 'found', value: 'FR' });

		await run();

		expect(country).toHaveBeenCalledWith('Victor Hugo');
		const row = await author(id);
		expect(row.countryCode).toBe('FR');
		expect(row.countryLookupStatus).toBe('found');
		expect(row.countryLookupAt).toBe(NOW.toISOString());
	});

	it('never looks up an author whose country is set', async () => {
		const id = await createAuthor('Victor Hugo');
		await db.update(authors).set({ countryCode: 'BE' }).where(eq(authors.id, id));

		await run();

		expect(country).not.toHaveBeenCalled();
	});

	it('never overwrites a country typed while the lookup ran', async () => {
		const id = await createAuthor('Victor Hugo');
		country.mockImplementation(async () => {
			await db.update(authors).set({ countryCode: 'BE' }).where(eq(authors.id, id));
			return { status: 'found', value: 'FR' };
		});

		await run();

		expect((await author(id)).countryCode).toBe('BE');
	});

	it('does not ask again after no match', async () => {
		const id = await createAuthor('Nobody Known');

		await run();
		await run(hoursLater(48));

		expect(country).toHaveBeenCalledTimes(1);
		expect((await author(id)).countryLookupStatus).toBe('no_match');
	});

	it('retries a failed lookup only after 24 hours', async () => {
		await createAuthor('Victor Hugo');
		country.mockResolvedValue({ status: 'failed', error: 'HTTP 429' });

		await run();
		await run(hoursLater(1));
		expect(country).toHaveBeenCalledTimes(1);
		await run(hoursLater(25));
		expect(country).toHaveBeenCalledTimes(2);
	});

	it('stops the run at the first failure', async () => {
		await createAuthor('First Author');
		await createAuthor('Second Author');
		country.mockResolvedValue({ status: 'failed', error: 'HTTP 503' });

		await run();

		expect(country).toHaveBeenCalledTimes(1);
	});

	it('never throws when the lookup throws, and records a failure', async () => {
		const id = await createAuthor('Victor Hugo');
		country.mockRejectedValue(new Error('boom'));

		await expect(run()).resolves.toBeDefined();

		expect((await author(id)).countryLookupStatus).toBe('failed');
	});

	it('takes at most COUNTRIES_PER_RUN authors a run', async () => {
		for (let i = 0; i < COUNTRIES_PER_RUN + 2; i++) await createAuthor(`Author ${i}`);

		await run();

		expect(country).toHaveBeenCalledTimes(COUNTRIES_PER_RUN);
	});
});

describe('page counts from ebook files', () => {
	async function ebook(title: string, o: { path?: string | null; format?: string | null; pageCount?: number | null } = {}) {
		const id = await addBook({ title, ownerId: null });
		await db
			.update(books)
			.set({ ebookPath: o.path === undefined ? `${title}.epub` : o.path, ebookFormat: o.format === undefined ? 'epub' : o.format, pageCount: o.pageCount ?? null })
			.where(eq(books.id, id));
		return id;
	}

	it('fills an empty page count from the book\'s ebook file', async () => {
		const id = await ebook('Germinal');
		pageEstimate.mockResolvedValue({ status: 'found', value: 592 });

		const counts = await run();

		expect(pageEstimate).toHaveBeenCalledWith('Germinal.epub', 'epub');
		expect((await book(id)).pageCount).toBe(592);
		expect(counts.pages).toBe(1);
	});

	it('leaves a page count already there, and books with no file', async () => {
		await ebook('Nana', { pageCount: 420 });
		await ebook('No file', { path: null, format: null });
		await ebook('Empty path', { path: '', format: null });

		await run();

		expect(pageEstimate).not.toHaveBeenCalled();
	});

	it('takes the format from the file name when the book has none', async () => {
		await ebook('Scan', { path: 'scans/Scan.PDF', format: null });
		await run();
		expect(pageEstimate).toHaveBeenCalledWith('scans/Scan.PDF', 'pdf');
	});

	it('does not read again a file that gave no page count', async () => {
		await ebook('Pictures only');
		await run();
		await run(hoursLater(48));
		expect(pageEstimate).toHaveBeenCalledTimes(1);
	});

	it('reads a file that could not be read again a day later, not before', async () => {
		const id = await ebook('Missing file');
		pageEstimate.mockResolvedValue({ status: 'failed', error: 'file not found' });
		await run();
		await run(hoursLater(1));
		expect(pageEstimate).toHaveBeenCalledTimes(1);

		pageEstimate.mockResolvedValue({ status: 'found', value: 300 });
		await run(hoursLater(25));
		expect(pageEstimate).toHaveBeenCalledTimes(2);
		expect((await book(id)).pageCount).toBe(300);
	});

	it('keeps a page count typed while the file was read', async () => {
		const id = await ebook('Typed meanwhile');
		pageEstimate.mockImplementation(async () => {
			await db.update(books).set({ pageCount: 100 }).where(eq(books.id, id));
			return { status: 'found', value: 300 };
		});
		await run();
		expect((await book(id)).pageCount).toBe(100);
	});

	it(`reads at most ${PAGES_PER_RUN} files a run`, async () => {
		for (let i = 0; i < PAGES_PER_RUN + 2; i++) await ebook(`Book ${i}`);
		pageEstimate.mockResolvedValue({ status: 'found', value: 200 });
		expect((await run()).pages).toBe(PAGES_PER_RUN);
		expect((await run()).pages).toBe(2);
	});
});

describe('manual retry: author photo', () => {
	it('fetches now even after an earlier no match, and returns the saved photo', async () => {
		const id = await createAuthor('Victor Hugo');
		await db.update(authors).set({ photoLookupStatus: 'no_match', photoLookupAt: NOW.toISOString() }).where(eq(authors.id, id));
		photo.mockResolvedValue({ status: 'found', value: HUGO });

		const result = await fetchAuthorPhotoNow(id);

		expect(result).toEqual({ status: 'found', photoUrl: '/photos/author_x.jpg', wikipediaUrl: HUGO.wikipediaUrl });
		expect((await author(id)).photoLookupStatus).toBe('found');
	});

	it('refuses an author who already has a photo, without asking Wikipedia', async () => {
		const id = await createAuthor('Has Photo');
		await db.update(authors).set({ photoUrl: '/photos/mine.jpg' }).where(eq(authors.id, id));

		expect(await fetchAuthorPhotoNow(id)).toEqual({ status: 'has_photo' });
		expect(photo).not.toHaveBeenCalled();
	});

	it('says so for an unknown author, no match and a failure', async () => {
		expect(await fetchAuthorPhotoNow(999999)).toEqual({ status: 'not_found' });
		const id = await createAuthor('Nobody Known');
		expect(await fetchAuthorPhotoNow(id)).toEqual({ status: 'no_match' });
		photo.mockResolvedValue({ status: 'failed', error: 'HTTP 503' });
		expect(await fetchAuthorPhotoNow(id)).toEqual({ status: 'failed' });
	});
});

describe('manual retry: first publication', () => {
	it('returns the date for the form without saving it', async () => {
		const hugo = await createAuthor('Victor Hugo');
		const id = await addBook({ title: 'Les Miserables', ownerId: null, authorIds: [hugo] });
		await db.update(books).set({ releaseDate: '2006-01-01' }).where(eq(books.id, id));
		firstPublished.mockResolvedValue({ status: 'found', value: '1862' });

		expect(await firstPublishedForBook(id)).toEqual({ status: 'found', value: '1862' });
		expect(firstPublished).toHaveBeenCalledWith('Les Miserables', ['Victor Hugo'], 'English');
		expect((await book(id)).releaseDate).toBe('2006-01-01');
	});

	it('says so for an unknown book', async () => {
		expect(await firstPublishedForBook(999999)).toEqual({ status: 'not_found' });
	});
});
