/**
 * The signed-in user's Hardcover "To match" list
 *
 * GET  -> { items: MatchItem[], hardcoverReachable } : books waiting for a decision and pairs removed
 *         on either side, with titles from both sides (Hardcover titles in one read; the rows are
 *         listed without them when Hardcover cannot answer)
 * POST { linkId, action, hcBookId?, bookId?, hcUrl? } -> { ok: true }
 *   action: link_hc | not_on_hc | link_bs | add_new | skip | make_linked_copy | relink
 *   404 for a row that is not the caller's, 400 for a choice that does not fit the row
 *
 * Every role but guest. Nothing here writes to Hardcover: the next run syncs what was chosen.
 */

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listHardcoverMatches, MATCH_ACTIONS, resolveHardcoverMatch, type MatchAction, type MatchInput } from '#lib/server/services/hardcoverMatchActions.ts';
import { hardcoverGate, readJsonObject } from '#lib/server/utils/hardcoverRoute.ts';

const KEYS = new Set(['linkId', 'action', 'hcBookId', 'bookId', 'hcUrl']);
const MAX_URL = 500;
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0;

function parseInput(body: Record<string, unknown>): MatchInput | null {
	if (Object.keys(body).some((k) => !KEYS.has(k))) return null;
	const { linkId, action, hcBookId, bookId, hcUrl } = body;
	if (!isId(linkId) || typeof action !== 'string' || !MATCH_ACTIONS.includes(action as MatchAction)) return null;
	if (hcBookId !== undefined && !isId(hcBookId)) return null;
	if (bookId !== undefined && !isId(bookId)) return null;
	if (hcUrl !== undefined && (typeof hcUrl !== 'string' || hcUrl.length > MAX_URL)) return null;
	return { linkId, action: action as MatchAction, hcBookId, bookId, hcUrl };
}

export const GET: RequestHandler = async ({ locals }) => {
	const user = hardcoverGate(locals.user);
	if (user instanceof Response) return user;
	return json(await listHardcoverMatches(user.id), { headers: { 'cache-control': 'no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
	const user = hardcoverGate(locals.user);
	if (user instanceof Response) return user;

	const body = await readJsonObject(request);
	const input = body ? parseInput(body) : null;
	if (!input) return json({ message: 'Expected { linkId, action, hcBookId?, bookId?, hcUrl? }' }, { status: 400 });

	const result = await resolveHardcoverMatch(user.id, input);
	if (!result.ok) return json({ message: result.message, code: result.code }, { status: result.status });
	return json({ ok: true });
};
