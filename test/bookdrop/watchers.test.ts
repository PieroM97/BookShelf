import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { saveSettings, getWatchedFolders } from '#lib/server/services/bookdropService.ts';
import { initializeWatchers, isWatcherRunning, stopAllWatchers } from '#lib/server/services/fileWatcherService.ts';
import { createUser } from '../helpers/fixtures';

const folder = mkdtempSync(path.join(tmpdir(), 'bookdrop-watch-'));

afterAll(async () => {
	await stopAllWatchers();
	rmSync(folder, { recursive: true, force: true });
});

describe('BookDrop watchers at startup', () => {
	it('restart the folder an admin saved, under that admin', async () => {
		const admin = await createUser('bookdrop-admin');
		await saveSettings({ folderPath: folder, enabled: true }, admin);
		const other = await createUser('bookdrop-off');
		await saveSettings({ folderPath: folder, enabled: false }, other);

		expect(await getWatchedFolders()).toEqual([{ userId: admin, folderPath: folder }]);
		expect(await initializeWatchers()).toBe(1);
		expect(isWatcherRunning(admin)).toBe(true);
		expect(isWatcherRunning(other)).toBe(false);
	});
});
