import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { applyLanguageChanges, getLanguageProposals } from '#lib/server/services/languageService.ts';

/** Books of the viewer's library whose ebook file or ISBN says another language than the stored one */
export const GET: RequestHandler = async ({ locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	return json({ proposals: await getLanguageProposals(locals.user) });
};

/** Sets the confirmed languages: { changes: [{ bookId, language }] }; books the viewer may not edit are skipped */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!locals.user) throw error(401, 'Unauthorized');
	const body = (await request.json().catch(() => null)) as { changes?: unknown } | null;
	if (!body || !Array.isArray(body.changes)) throw error(400, 'changes must be a list of { bookId, language }');
	const changes = body.changes
		.filter((c): c is { bookId: number; language: string } => typeof c === 'object' && c !== null && typeof (c as { bookId?: unknown }).bookId === 'number' && typeof (c as { language?: unknown }).language === 'string');
	const updated = await applyLanguageChanges(locals.user, changes);
	return json({ updated });
};
