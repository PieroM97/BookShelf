/**
 * OPDS Ebook Download Endpoint
 *
 * GET /opds/download/[id] - Download ebook file with Basic Auth
 *
 * This endpoint is specifically for OPDS clients that use Basic Auth.
 * Regular web users should use /api/ebooks/[id]/file instead.
 */

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db/index.ts';
import { books } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { getEbookStream, getContentType, ebookExists } from '#lib/server/services/ebookService.ts';
import { canReadEbook } from '#lib/server/services/libraryShareService.ts';
import { basename } from 'path';

export const GET: RequestHandler = async ({ params, locals }) => {
	// The OPDS branch of the hook checked the Basic Auth credentials (opdsAuthService) and set locals.user
	if (!locals.user) {
		return new Response('Unauthorized', {
			status: 401,
			headers: {
				'WWW-Authenticate': 'Basic realm="BookShelf OPDS"',
				'Content-Type': 'text/plain'
			}
		});
	}

	const bookId = parseInt(params.id);

	if (isNaN(bookId)) {
		throw error(400, 'Invalid book ID');
	}

	const [book] = await db.select().from(books).where(eq(books.id, bookId)).limit(1);

	if (!book) {
		throw error(404, 'Book not found');
	}

	if (!(await canReadEbook(locals.user, bookId))) {
		throw error(403, 'You do not have access to this book');
	}

	if (!book.ebookPath) {
		throw error(404, 'No ebook attached to this book');
	}

	if (!ebookExists(book.ebookPath)) {
		throw error(404, 'Ebook file not found');
	}

	const stream = getEbookStream(book.ebookPath);
	if (!stream) {
		throw error(500, 'Failed to read ebook file');
	}

	const contentType = getContentType(book.ebookFormat || 'epub');
	const filename = basename(book.ebookPath);

	// Convert Node.js stream to Web ReadableStream
	const webStream = new ReadableStream({
		start(controller) {
			stream.on('data', (chunk) => {
				controller.enqueue(chunk);
			});
			stream.on('end', () => {
				controller.close();
			});
			stream.on('error', (err) => {
				controller.error(err);
			});
		},
		cancel() {
			stream.destroy();
		}
	});

	return new Response(webStream, {
		headers: {
			'Content-Type': contentType,
			'Content-Disposition': `attachment; filename="${filename}"`,
			'Cache-Control': 'private, max-age=3600'
		}
	});
};
