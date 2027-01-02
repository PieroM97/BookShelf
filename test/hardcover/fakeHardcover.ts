/** An in-memory Hardcover and the BookShelf-side helpers shared by the Hardcover sync tests */
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { hardcoverConnections, hardcoverLinks, statuses, userBooks, users } from '#lib/server/db/schema.ts';
import { HardcoverQueryError, HardcoverQuotaLow, HardcoverScopeMissing, HardcoverTokenRejected } from '#lib/server/services/hardcoverApi.ts';
import type { HardcoverLibraryApi, HcBookDetails, HcEditionHit, HcLibraryEntry, HcSearchHit } from '#lib/server/services/hardcoverLibrary.ts';
import type { HcStatusId } from '#lib/server/services/hardcoverSyncRules.ts';
import { hcTitleKey, sharesAuthor } from '#lib/server/services/hardcoverLookup.ts';
import { sealSecret } from '#lib/server/services/secretBox.ts';
import { createUser } from '../helpers/fixtures';

/** editions[].title: an edition filed under the work with a title of its own ('Guerra e pace' under War and Peace) */
export interface CatalogBook { title: string; altTitles?: string[]; authors: string[]; editions: { id: number; isbn13?: string; isbn10?: string; title?: string }[]; year?: number; pages?: number }
interface UserBook { id: number; statusId: HcStatusId; rating: number | null; updatedAt: string; editionId: number | null; reads: { startedAt: string | null; finishedAt: string | null }[]; imported: boolean }

export class FakeHardcover implements HardcoverLibraryApi {
	catalog = new Map<number, CatalogBook>();
	userBooks = new Map<number, UserBook>();
	owned = new Map<number, number>();
	activities: { id: number; bookId: number; createdAt: string }[] = [];
	mutations: string[] = [];
	searches: string[] = [];
	/** the authors each search was asked with */
	searchAuthors: string[][] = [];
	activityQueries = 0;
	activityDeletes = 0;
	nextId = 1000;
	/** throw HardcoverQuotaLow once this many mutations were made */
	quotaAfter: number | null = null;
	/** throw HardcoverTokenRejected on every call */
	rejectToken = false;
	socialScopes = true;
	dailyRemaining: number | null = 4000;
	/** Hardcover books whose insert or owned-marking is refused with a query error (one book fails, the run goes on) */
	refuse = new Set<number>();
	/** false on the view unreserved() returns: like a client with no daily reserve, it is not stopped by quotaAfter */
	reserved = true;

	private gate(mutation?: string) {
		if (this.rejectToken) throw new HardcoverTokenRejected();
		// Once the quota is low, every request of a client that keeps a reserve is refused
		if (this.reserved && this.quotaAfter !== null && this.mutations.length >= this.quotaAfter) throw new HardcoverQuotaLow(3600);
		if (mutation) this.mutations.push(mutation);
	}
	/** The same Hardcover, seen by a client created with reserve 0 */
	unreserved(): FakeHardcover {
		return new Proxy(this, { get: (t, p, r) => (p === 'reserved' ? false : Reflect.get(t, p, r)) });
	}
	private stamp() {
		return new Date(Date.now() + 1000).toISOString();
	}

	book(id: number, b: CatalogBook) {
		this.catalog.set(id, b);
		return this;
	}
	hold(bookId: number, o: Partial<UserBook> = {}) {
		this.userBooks.set(bookId, { id: this.nextId++, statusId: 3, rating: null, updatedAt: '2026-01-01T00:00:00Z', editionId: this.catalog.get(bookId)?.editions[0]?.id ?? null, reads: [], imported: false, ...o });
		return this;
	}

	async me() {
		this.gate();
		return { id: 1, username: 'reader' };
	}
	async checkScopes() {
		return [];
	}
	async library(): Promise<HcLibraryEntry[]> {
		this.gate();
		const ids = new Set([...this.userBooks.keys(), ...this.owned.keys()]);
		return [...ids].map((bookId) => {
			const b = this.catalog.get(bookId)!;
			const ub = this.userBooks.get(bookId);
			const read = ub?.reads.at(-1) ?? null;
			return {
				hcBookId: bookId,
				editionId: ub?.editionId ?? this.owned.get(bookId) ?? null,
				userBookId: ub?.id ?? null,
				side: {
					statusId: ub?.statusId ?? null,
					owned: this.owned.has(bookId),
					rating: ub?.rating ?? null,
					startedAt: read?.startedAt ?? null,
					finishedAt: read?.finishedAt ?? null,
					updatedAt: ub?.updatedAt ?? null
				},
				hasRead: !!read,
				title: b.title,
				altTitles: b.altTitles ?? [],
				authors: b.authors,
				identifiers: { isbn13: b.editions.map((e) => e.isbn13).filter((v): v is string => !!v), isbn10: b.editions.map((e) => e.isbn10).filter((v): v is string => !!v), asin: [] }
			};
		});
	}
	async editionsByIdentifiers(ids: { isbn13: string[]; isbn10: string[]; asin: string[] }): Promise<HcEditionHit[]> {
		this.gate();
		const hits: HcEditionHit[] = [];
		for (const [bookId, b] of this.catalog) {
			for (const e of b.editions) {
				if ((e.isbn13 && ids.isbn13.includes(e.isbn13)) || (e.isbn10 && ids.isbn10.includes(e.isbn10))) {
					hits.push({ editionId: e.id, hcBookId: bookId, isbn13: e.isbn13 ?? null, isbn10: e.isbn10 ?? null, asin: null });
				}
			}
		}
		return hits;
	}
	async search(title: string, authors: string[]): Promise<HcSearchHit[]> {
		this.gate();
		this.searches.push(title);
		this.searchAuthors.push(authors);
		// Like the real one: first the work an edition with our title and one of our authors is filed under
		if (authors.length > 0) {
			for (const [id, b] of this.catalog) {
				const ed = b.editions.find((e) => e.title && hcTitleKey(e.title) === hcTitleKey(title));
				if (ed?.title && sharesAuthor(authors, b.authors)) return [{ hcBookId: id, title: b.title, altTitles: [...(b.altTitles ?? []), ed.title], authors: b.authors }];
			}
		}
		const key = (s: string) => s.toLowerCase();
		return [...this.catalog.entries()]
			.filter(([, b]) => [b.title, ...(b.altTitles ?? [])].some((t) => key(t) === key(title)) && (authors.length === 0 || b.authors.length > 0))
			.map(([id, b]) => ({ hcBookId: id, title: b.title, altTitles: b.altTitles ?? [], authors: b.authors }));
	}
	async books(ids: number[]): Promise<HcBookDetails[]> {
		this.gate();
		return ids.filter((id) => this.catalog.has(id)).map((id) => {
			const b = this.catalog.get(id)!;
			return { hcBookId: id, editionId: b.editions[0]?.id ?? null, title: b.title, altTitles: b.altTitles ?? [], authors: b.authors, description: null, year: b.year ?? null, isbn13: b.editions[0]?.isbn13 ?? null, isbn10: b.editions[0]?.isbn10 ?? null, asin: null, coverUrl: null, series: null, slug: `b-${id}`, pages: b.pages ?? null };
		});
	}
	async bookIdBySlug(slug: string) {
		this.gate();
		return [...this.catalog.keys()].find((id) => `b-${id}` === slug) ?? null;
	}
	async insertUserBook(o: Parameters<HardcoverLibraryApi['insertUserBook']>[0]) {
		this.gate('insert');
		if (this.refuse.has(o.hcBookId)) throw new HardcoverQueryError('insert_user_book refused');
		if (this.userBooks.has(o.hcBookId)) throw new Error(`duplicate user_book for ${o.hcBookId}`);
		const ub: UserBook = { id: this.nextId++, statusId: o.statusId, rating: o.rating, updatedAt: this.stamp(), editionId: o.editionId, reads: [], imported: o.imported };
		this.userBooks.set(o.hcBookId, ub);
		return { userBookId: ub.id, updatedAt: ub.updatedAt };
	}
	async updateUserBook(userBookId: number, o: { statusId?: 1 | 2 | 3 | 4 | 5; rating?: number | null }) {
		this.gate('update');
		const ub = [...this.userBooks.values()].find((u) => u.id === userBookId)!;
		if (o.statusId !== undefined) ub.statusId = o.statusId;
		if ('rating' in o) ub.rating = o.rating ?? null;
		ub.updatedAt = this.stamp();
		return { updatedAt: ub.updatedAt };
	}
	async insertRead(userBookId: number, r: { startedAt: string | null; finishedAt: string | null }) {
		this.gate('read');
		[...this.userBooks.values()].find((u) => u.id === userBookId)!.reads.push({ startedAt: r.startedAt, finishedAt: r.finishedAt });
	}
	async markOwned(editionId: number) {
		this.gate('owned');
		const bookId = [...this.catalog.entries()].find(([, b]) => b.editions.some((e) => e.id === editionId))![0];
		if (this.refuse.has(bookId)) throw new HardcoverQueryError('owned list refused');
		this.owned.set(bookId, editionId);
		this.activities.push({ id: this.nextId++, bookId, createdAt: new Date().toISOString() });
	}
	async ownedActivitiesSince(bookIds: number[], sinceIso: string) {
		this.gate();
		this.activityQueries++;
		if (!this.socialScopes) throw new HardcoverScopeMissing(['read:social']);
		return this.activities.filter((a) => bookIds.includes(a.bookId) && a.createdAt >= sinceIso).map((a) => a.id);
	}
	async deleteActivities(ids: number[]) {
		this.gate();
		this.activityDeletes++;
		this.activities = this.activities.filter((a) => !ids.includes(a.id));
	}
}

// ---------- BookShelf side ----------
let hcUser = 100;

export async function connectedUser(name: string, o: { role?: string; initialSyncDoneAt?: string } = {}) {
	const userId = await createUser(name);
	if (o.role) await db.update(users).set({ role: o.role }).where(eq(users.id, userId));
	const now = new Date().toISOString();
	await db.insert(hardcoverConnections).values({ userId, hcUserId: hcUser++, hcUsername: name, tokenCiphertext: sealSecret('hc_pat_test'), tokenFingerprint: 'f', syncEnabled: 1, connectedAt: now, initialSyncDoneAt: o.initialSyncDoneAt ?? null, createdAt: now, updatedAt: now });
	return userId;
}

export async function state(userId: number, bookId: number) {
	const [row] = await db
		.select({ status: statuses.key, rating: userBooks.rating, start: userBooks.startReadingDate, done: userBooks.completedDate })
		.from(userBooks)
		.leftJoin(statuses, eq(statuses.id, userBooks.statusId))
		.where(and(eq(userBooks.userId, userId), eq(userBooks.bookId, bookId)));
	return row ?? null;
}

export async function linksOf(userId: number) {
	return db.select().from(hardcoverLinks).where(eq(hardcoverLinks.userId, userId)).orderBy(hardcoverLinks.id);
}

