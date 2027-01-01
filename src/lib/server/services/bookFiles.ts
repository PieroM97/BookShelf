/**
 * Files a book keeps on disk: its uploaded cover (/covers/...) and its ebook. Removed when the
 * book is deleted, unless another book still points at the same file (a duplicated book shares
 * its cover, for example). Covers from a web address and files outside their folder are left alone.
 */
import { unlink } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import { db, books } from '#lib/server/db/index.ts';
import { resolveInside } from '#lib/server/utils/safePath.ts';
import { getEbookPath } from './ebookService';
import { createLogger } from '#lib/server/services/loggerService.ts';

const log = createLogger('bookFiles');

// Where /covers/ and the ebook library are served from (see coverService and ebookService)
const COVERS_DIR = 'static/covers';
const EBOOKS_DIR = 'static/ebooks';

export interface BookFiles {
	coverImageUrl: string | null;
	ebookPath: string | null;
}

async function stillUsed(column: typeof books.coverImageUrl | typeof books.ebookPath, value: string): Promise<boolean> {
	const [row] = await db.select({ id: books.id }).from(books).where(eq(column, value)).limit(1);
	return !!row;
}

async function removeFile(file: string | null, what: string): Promise<boolean> {
	if (!file || !existsSync(file)) return false;
	try {
		await unlink(file);
		return true;
	} catch (e) {
		log.warn(`Could not delete the ${what} of a deleted book`, { file, error: e instanceof Error ? e.message : String(e) });
		return false;
	}
}

/** Call after the book rows are gone: deletes each file no remaining book uses. */
export async function removeOrphanedBookFiles(deleted: BookFiles[]): Promise<{ covers: number; ebooks: number }> {
	const done = { covers: 0, ebooks: 0 };
	const seen = new Set<string>();

	for (const { coverImageUrl, ebookPath } of deleted) {
		if (coverImageUrl?.startsWith('/covers/') && !seen.has(`c:${coverImageUrl}`)) {
			seen.add(`c:${coverImageUrl}`);
			if (!(await stillUsed(books.coverImageUrl, coverImageUrl))) {
				const file = resolveInside(COVERS_DIR, coverImageUrl.slice('/covers/'.length));
				if (await removeFile(file, 'cover')) done.covers++;
			}
		}

		if (ebookPath && !seen.has(`e:${ebookPath}`)) {
			seen.add(`e:${ebookPath}`);
			if (!(await stillUsed(books.ebookPath, ebookPath))) {
				// Resolved the way downloads resolve it, then held to the ebook folder
				const located = getEbookPath(ebookPath);
				const file = located ? resolveInside(EBOOKS_DIR, path.relative(EBOOKS_DIR, located)) : null;
				if (await removeFile(file, 'ebook')) done.ebooks++;
			}
		}
	}
	return done;
}
