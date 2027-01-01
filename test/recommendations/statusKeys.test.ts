import { describe, it, expect, beforeAll } from 'vitest';
import { db, statuses } from '#lib/server/db/index.ts';
import { getRuleBasedRecommendations } from '#lib/server/services/recommendationService.ts';
import { createUser, createAuthor, addBook, setState } from '../helpers/fixtures';

// Its own database without seedDefaults: the statuses get ids in another order than a fresh install's
beforeAll(async () => {
	const now = new Date().toISOString();
	for (const [name, key] of [['DNF', 'DNF'], ['Current', 'CURRENT'], ['Done', 'READ'], ['Unread', 'UNREAD']]) {
		await db.insert(statuses).values({ name, key, isSystem: true, createdAt: now, updatedAt: now });
	}
});

describe('rule-based recommendations: status ids', () => {
	it('looks statuses up by key, whatever their ids', async () => {
		const u = await createUser('keys');
		const a = await createAuthor('Author K');
		const t1 = await addBook({ title: 'T1', ownerId: u, authorIds: [a] });
		await addBook({ title: 'T2', ownerId: u, authorIds: [a] });
		await setState(u, t1, { status: 'READ', rating: 5 });

		const recs = await getRuleBasedRecommendations(u);
		expect(recs.find((r) => r.type === 'author' && r.subtitle === 'Author K')?.books.map((b) => b.title)).toEqual(['T2']);
	});
});
