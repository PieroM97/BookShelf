import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, readdirSync } from 'fs';
import { dirname, join } from 'path';
import Database from 'better-sqlite3';
import { writePendingRestore, defaultLocations, readLastRestore } from '#lib/server/services/pendingRestore.ts';

// No static import of the database: the restore must be staged before db/index.ts first runs
describe('restore at startup', () => {
	it('swaps the staged database in before the app opens it, then migrates it', async () => {
		const databasePath = process.env.DATABASE_PATH!;
		const loc = defaultLocations(databasePath);

		// The database the app ran on before the restart
		mkdirSync(dirname(databasePath), { recursive: true });
		const old = new Database(databasePath);
		old.exec('CREATE TABLE old_marker (id INTEGER)');
		old.close();

		// A staged restore: database only, so the project's static folders stay out of it
		const pending = join(loc.backupsDir, 'restore-pending');
		mkdirSync(pending, { recursive: true });
		const staged = new Database(join(pending, 'database.sqlite'));
		staged.exec('CREATE TABLE restored_marker (id INTEGER); INSERT INTO restored_marker VALUES (42)');
		staged.close();
		writePendingRestore(loc, {
			source: 'bookshelf-backup-2027-01-01T00-00-00-000Z.tar.gz',
			stagedAt: new Date().toISOString(),
			preRestoreBackup: 'bookshelf-pre-restore-2027-01-01T00-00-00-000Z.tar.gz',
			archiveAppVersion: '2.49.0',
			archiveCreatedAt: new Date().toISOString(),
			sections: []
		});

		const { db } = await import('#lib/server/db/index.ts');
		const tables = (db.$client.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
		expect(tables).toContain('restored_marker');
		expect(tables).not.toContain('old_marker');
		// Migrations ran on the restored database
		expect(tables).toContain('books');
		expect((db.$client.prepare('SELECT id FROM restored_marker').get() as { id: number }).id).toBe(42);

		expect(existsSync(pending)).toBe(false);
		expect(readLastRestore(loc)?.ok).toBe(true);
		const aside = readdirSync(loc.backupsDir).filter((n) => n.startsWith('replaced-'));
		expect(aside).toHaveLength(1);
		const kept = new Database(join(loc.backupsDir, aside[0], 'test.sqlite'), { readonly: true });
		expect(kept.prepare("SELECT name FROM sqlite_master WHERE name = 'old_marker'").get()).toBeTruthy();
		kept.close();
	});
});
