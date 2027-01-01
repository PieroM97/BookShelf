import { describe, it, expect } from 'vitest';
import { db, settings } from '#lib/server/db/index.ts';
import { getSettingsByCategory } from '#lib/server/services/settingsService.ts';

async function storeRow(key: string, value: string, category: string) {
	const now = new Date().toISOString();
	await db.insert(settings).values({ key, value, type: 'string', category, label: key, createdAt: now, updatedAt: now });
}

describe('settings of removed features', () => {
	it('a stored key of a removed feature (the old OpenAI key) is never served by category', async () => {
		await storeRow('recommendations.ai.apiKey', 'sk-test-not-real', 'recommendations');
		await storeRow('recommendations.ai.enabled', 'true', 'recommendations');

		expect(await getSettingsByCategory('recommendations')).toEqual({});
	});

	it('a stored value of a known setting still overrides its default', async () => {
		await storeRow('library.name', 'My Shelf', 'library');

		expect((await getSettingsByCategory('library'))['library.name']).toBe('My Shelf');
	});
});
