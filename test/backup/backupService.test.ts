import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync, createReadStream } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import Database from 'better-sqlite3';
import { db } from '#lib/server/db/index.ts';
import {
	ArchiveError,
	BackupError,
	backupPath,
	backupSchedulerTick,
	cancelPendingRestore,
	createBackup,
	inspectArchive,
	listBackups,
	pruneAutoBackups,
	saveBackupSchedule,
	saveUploadedBackup,
	stageRestore,
	waitForBackupJob,
	defaultLocations,
	type BackupLocations
} from '#lib/server/services/backupService.ts';
import { createTarGzWriter, readTarGz } from '#lib/server/services/backupArchive.ts';
import { applyPendingRestore, readLastRestore, readPendingRestore, STAGING_DIR } from '#lib/server/services/pendingRestore.ts';
import { GET as getBackups } from '../../src/routes/api/admin/backups/+server.ts';
import { GET as downloadBackup, DELETE as deleteBackupRoute } from '../../src/routes/api/admin/backups/[name]/+server.ts';
import { POST as restoreRoute } from '../../src/routes/api/admin/backups/[name]/restore/+server.ts';
import { addBook, createUser } from '../helpers/fixtures';

const APP = '2.49.0';
const root = mkdtempSync(join(tmpdir(), 'bookshelf-backup-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

let loc: BackupLocations;
let outside: string;

/** A fresh server layout: backups folder, a database path for the swap, and the three static folders */
beforeEach(async () => {
	await waitForBackupJob();
	const base = mkdtempSync(join(root, 'case-'));
	loc = {
		databasePath: join(base, 'data', 'bookshelf.sqlite'),
		backupsDir: join(base, 'data', 'backups'),
		sections: { covers: join(base, 'static', 'covers'), photos: join(base, 'static', 'photos'), ebooks: join(base, 'static', 'ebooks') }
	};
	outside = join(base, 'outside');
	mkdirSync(outside, { recursive: true });
	mkdirSync(join(loc.sections.covers, 'avatars'), { recursive: true });
	mkdirSync(loc.sections.photos, { recursive: true });
	mkdirSync(join(loc.sections.ebooks, 'Author'), { recursive: true });
	writeFileSync(join(loc.sections.covers, 'a.jpg'), 'cover a');
	writeFileSync(join(loc.sections.covers, 'avatars', 'u1.webp'), 'avatar');
	writeFileSync(join(loc.sections.photos, 'p.jpg'), 'photo');
	writeFileSync(join(loc.sections.ebooks, 'Author', 'Book.epub'), 'epub bytes');
	writeFileSync(join(outside, 'secret.txt'), 'secret');
	// Never followed into a backup
	symlinkSync(join(outside, 'secret.txt'), join(loc.sections.covers, 'link.jpg'));
	// A copy of the live database stands in for the file the boot swap replaces
	mkdirSync(join(base, 'data'), { recursive: true });
	await db.$client.backup(loc.databasePath);
});

async function names(path: string): Promise<string[]> {
	const out: string[] = [];
	for await (const e of readTarGz(path)) out.push(e.name);
	return out;
}

/** An archive with a valid manifest and database, plus whatever extra entries a test adds */
async function craftArchive(extra: (w: ReturnType<typeof createTarGzWriter>) => Promise<void>, appVersion = APP): Promise<string> {
	const good = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion });
	const goodPath = join(loc.backupsDir, good.name);
	const dbCopy = join(root, `db-${Date.now()}-${Math.random()}.sqlite`);
	await db.$client.backup(dbCopy);
	rmSync(goodPath);
	const w = createTarGzWriter(goodPath);
	const manifest = { format: 'bookshelf-backup', formatVersion: 1, appVersion, createdAt: new Date().toISOString(), kind: 'manual', sections: ['covers', 'photos'], files: {}, database: { bytes: 0, books: 0, users: 0 } };
	await w.addFile('manifest.json', { data: Buffer.from(JSON.stringify(manifest)) });
	await w.addFile('database.sqlite', { path: dbCopy });
	await w.addDirectory('covers');
	await extra(w);
	await w.finish();
	return good.name;
}

describe('creating a backup', () => {
	it('writes the manifest first, a database snapshot, covers and photos, and no ebooks unless asked', async () => {
		const owner = await createUser(`owner-${Date.now()}`);
		await addBook({ title: 'Only in the WAL', ownerId: owner });

		const file = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: APP });
		const path = join(loc.backupsDir, file.name);
		expect(file.name).toMatch(/^bookshelf-backup-.*\.tar\.gz$/);

		const entries = await names(path);
		expect(entries.slice(0, 2)).toEqual(['manifest.json', 'database.sqlite']);
		expect(entries).toEqual(expect.arrayContaining(['covers/', 'covers/a.jpg', 'covers/avatars/', 'covers/avatars/u1.webp', 'photos/', 'photos/p.jpg']));
		expect(entries.some((e) => e.startsWith('ebooks'))).toBe(false);
		expect(entries).not.toContain('covers/link.jpg');

		// The snapshot holds the rows still sitting in the write-ahead log
		const summary = await inspectArchive(path, { appVersion: APP });
		const [{ n }] = db.$client.prepare('SELECT COUNT(*) AS n FROM books').all() as { n: number }[];
		expect(summary.database.books).toBe(n);
		expect(summary.manifest.sections).toEqual(['covers', 'photos']);
		expect(summary.files.covers).toEqual({ count: 2, bytes: 'cover a'.length + 'avatar'.length });
	});

	it('adds the ebooks when asked', async () => {
		const file = await createBackup({ kind: 'manual', includeEbooks: true, locations: loc, appVersion: APP });
		const entries = await names(join(loc.backupsDir, file.name));
		expect(entries).toContain('ebooks/Author/Book.epub');
		const summary = await inspectArchive(join(loc.backupsDir, file.name), { appVersion: APP });
		expect(summary.manifest.sections).toEqual(['covers', 'photos', 'ebooks']);
	});

	it('lists backups newest first with their manifest', async () => {
		await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: APP });
		await createBackup({ kind: 'auto', includeEbooks: false, locations: loc, appVersion: APP });
		const list = await listBackups(loc);
		expect(list).toHaveLength(2);
		expect(list[0].kind).toBe('auto');
		expect(list[0].manifest?.appVersion).toBe(APP);
	});
});

describe('checking an archive', () => {
	it('refuses a backup from a newer BookShelf', async () => {
		const file = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: '2.50.0' });
		await expect(inspectArchive(join(loc.backupsDir, file.name), { appVersion: APP })).rejects.toThrow(/newer than this server/);
	});

	it('accepts a backup from an older BookShelf', async () => {
		const file = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: '2.40.3' });
		await expect(inspectArchive(join(loc.backupsDir, file.name), { appVersion: APP })).resolves.toBeTruthy();
	});

	it('refuses an archive without a manifest', async () => {
		const path = join(loc.backupsDir, 'bookshelf-upload-2027-01-01T00-00-00-000Z.tar.gz');
		mkdirSync(loc.backupsDir, { recursive: true });
		const w = createTarGzWriter(path);
		await w.addFile('covers/a.jpg', { data: Buffer.from('x') });
		await w.finish();
		await expect(inspectArchive(path, { appVersion: APP })).rejects.toThrow(/manifest.json is missing/);
	});

	it('refuses a database that is not a BookShelf database', async () => {
		const name = await craftArchive(async () => {});
		// Replace the database with an empty SQLite file
		const path = join(loc.backupsDir, name);
		const empty = join(root, `empty-${Date.now()}.sqlite`);
		new Database(empty).close();
		rmSync(path);
		const w = createTarGzWriter(path);
		await w.addFile('manifest.json', { data: Buffer.from(JSON.stringify({ format: 'bookshelf-backup', formatVersion: 1, appVersion: APP, createdAt: 'x', sections: [] })) });
		await w.addFile('database.sqlite', { path: empty });
		await w.finish();
		await expect(inspectArchive(path, { appVersion: APP })).rejects.toThrow(/not a BookShelf database/);
	});

	it('refuses ebooks its manifest does not list', async () => {
		const name = await craftArchive(async (w) => {
			await w.addFile('ebooks/x.epub', { data: Buffer.from('x') });
		});
		await expect(inspectArchive(join(loc.backupsDir, name), { appVersion: APP })).rejects.toThrow(/manifest doesn't list/);
	});
});

describe('path traversal', () => {
	it.each([
		['covers/../../outside/evil.txt'],
		['../outside/evil.txt'],
		['/tmp/evil.txt'],
		['photos/a/../../../evil.txt']
	])('refuses %j and writes nothing outside the restore folders', async (evil) => {
		const name = await craftArchive(async (w) => {
			await w.addFile(evil, { data: Buffer.from('pwned') });
		});
		await expect(stageRestore(name, { locations: loc, appVersion: APP })).rejects.toThrow(ArchiveError);
		expect(readdirSync(outside)).toEqual(['secret.txt']);
		expect(readPendingRestore(loc)).toBeNull();
		expect(existsSync(join(loc.sections.covers, STAGING_DIR))).toBe(false);
		// Refused before the pre-restore backup: nothing new in the folder but the crafted archive
		expect((await listBackups(loc)).map((b) => b.name)).toEqual([name]);
	});

	it('only serves names the backups use, inside the backups folder', () => {
		expect(backupPath('bookshelf-backup-2027-01-01T00-00-00-000Z.tar.gz', loc)).toBe(join(loc.backupsDir, 'bookshelf-backup-2027-01-01T00-00-00-000Z.tar.gz'));
		for (const bad of ['../bookshelf.sqlite', 'bookshelf-backup-../../x.tar.gz', 'database.sqlite', '/etc/passwd', 'bookshelf-backup-2027-01-01T00-00-00-000Z.tar.gz/../x']) {
			expect(backupPath(bad, loc)).toBeNull();
		}
	});

	it('answers 400 to a download or restore of a name outside the pattern, 403 to a member', async () => {
		const admin = { user: { id: 1, role: 'admin' } };
		const member = { user: { id: 2, role: 'member' } };
		const status = async (run: () => Response | Promise<Response>) => {
			try {
				return (await run()).status;
			} catch (e) {
				return (e as { status: number }).status;
			}
		};
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const call = (fn: (e: any) => Response | Promise<Response>, locals: unknown, name = '') => () => fn({ locals, params: { name }, request: new Request('http://x') });
		expect(await status(call(downloadBackup, admin, '../../data/bookshelf.sqlite'))).toBe(400);
		expect(await status(call(deleteBackupRoute, admin, '..%2F..%2Fx'))).toBe(400);
		expect(await status(call(restoreRoute, admin, '../x.tar.gz'))).toBe(400);
		expect(await status(call(getBackups, member))).toBe(403);
		expect(await status(call(downloadBackup, member, 'bookshelf-backup-2027-01-01T00-00-00-000Z.tar.gz'))).toBe(403);
		expect(await status(call(restoreRoute, { user: null }, 'bookshelf-backup-2027-01-01T00-00-00-000Z.tar.gz'))).toBe(403);
	});
});

describe('download route', () => {
	it('streams the archive to an admin as an attachment', async () => {
		const live = defaultLocations();
		mkdirSync(live.backupsDir, { recursive: true });
		const name = 'bookshelf-backup-2027-01-01T00-00-00-000Z.tar.gz';
		const w = createTarGzWriter(join(live.backupsDir, name));
		await w.addFile('manifest.json', { data: Buffer.from('{}') });
		await w.finish();

		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const res = await downloadBackup({ locals: { user: { id: 1, role: 'admin' } }, params: { name } } as any);
		expect(res.status).toBe(200);
		expect(res.headers.get('Content-Disposition')).toBe(`attachment; filename="${name}"`);
		expect(Buffer.from(await res.arrayBuffer()).equals(readFileSync(join(live.backupsDir, name)))).toBe(true);
	});
});

describe('restoring', () => {
	it('stages the restore, keeps a pre-restore backup, and swaps everything at the next start', async () => {
		const backup = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: APP });

		// The library moves on after the backup
		rmSync(join(loc.sections.covers, 'a.jpg'));
		writeFileSync(join(loc.sections.covers, 'new.jpg'), 'new cover');
		writeFileSync(join(loc.sections.ebooks, 'Author', 'Later.epub'), 'later');

		const pending = await stageRestore(backup.name, { locations: loc, appVersion: APP });
		expect(pending.sections).toEqual(['covers', 'photos']);
		expect(pending.preRestoreBackup).toMatch(/^bookshelf-pre-restore-/);
		expect(existsSync(join(loc.backupsDir, pending.preRestoreBackup))).toBe(true);
		// Nothing live changes before the restart
		expect(existsSync(join(loc.sections.covers, 'new.jpg'))).toBe(true);
		expect(existsSync(join(loc.sections.covers, 'a.jpg'))).toBe(false);

		// A second restore waits for the first
		await expect(stageRestore(backup.name, { locations: loc, appVersion: APP })).rejects.toThrow(BackupError);

		const before = readFileSync(loc.databasePath);
		const outcome = applyPendingRestore(loc, () => {});
		expect(outcome?.ok).toBe(true);
		expect(outcome?.errors).toEqual([]);

		expect(readdirSync(loc.sections.covers).sort()).toEqual(['a.jpg', 'avatars']);
		expect(readFileSync(join(loc.sections.covers, 'a.jpg'), 'utf8')).toBe('cover a');
		expect(readFileSync(join(loc.sections.photos, 'p.jpg'), 'utf8')).toBe('photo');
		// Ebooks were not in the backup: left as they are
		expect(readdirSync(join(loc.sections.ebooks, 'Author')).sort()).toEqual(['Book.epub', 'Later.epub']);

		// The staged database is in place and the old one kept aside
		const restored = new Database(loc.databasePath, { readonly: true });
		expect((restored.prepare('SELECT COUNT(*) AS n FROM books').get() as { n: number }).n).toBeGreaterThanOrEqual(0);
		restored.close();
		expect(readFileSync(outcome!.replacedDatabase!).equals(before)).toBe(true);

		expect(readPendingRestore(loc)).toBeNull();
		expect(existsSync(join(loc.sections.covers, STAGING_DIR))).toBe(false);
		expect(readLastRestore(loc)?.ok).toBe(true);
		// Applying again does nothing
		expect(applyPendingRestore(loc, () => {})).toBeNull();
	});

	it('puts a folder back as it was when its swap fails half-way', async () => {
		const backup = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: APP });
		writeFileSync(join(loc.sections.covers, 'new.jpg'), 'new cover');
		await stageRestore(backup.name, { locations: loc, appVersion: APP });
		const before = readdirSync(loc.sections.covers).filter((n) => n !== STAGING_DIR).sort();

		// lost+found is never moved, so a staged one can't take its place: the swap fails after moving
		mkdirSync(join(loc.sections.covers, 'lost+found'));
		writeFileSync(join(loc.sections.covers, 'lost+found', 'keep'), 'x');
		mkdirSync(join(loc.sections.covers, STAGING_DIR, 'lost+found'));
		writeFileSync(join(loc.sections.covers, STAGING_DIR, 'lost+found', 'other'), 'y');

		const outcome = applyPendingRestore(loc, () => {});
		expect(outcome?.ok).toBe(false);
		expect(outcome?.errors.join(' ')).toMatch(/covers not restored/);
		expect(readdirSync(loc.sections.covers).sort()).toEqual([...before, 'lost+found'].sort());
		expect(readFileSync(join(loc.sections.covers, 'new.jpg'), 'utf8')).toBe('new cover');
		// photos had nothing in the way
		expect(readFileSync(join(loc.sections.photos, 'p.jpg'), 'utf8')).toBe('photo');
		expect(readPendingRestore(loc)).toBeNull();
		expect(readLastRestore(loc)?.ok).toBe(false);
	});

	it('restores the ebooks too when the backup holds them', async () => {
		const backup = await createBackup({ kind: 'manual', includeEbooks: true, locations: loc, appVersion: APP });
		writeFileSync(join(loc.sections.ebooks, 'Author', 'Later.epub'), 'later');

		const pending = await stageRestore(backup.name, { locations: loc, appVersion: APP });
		expect(pending.sections).toEqual(['covers', 'photos', 'ebooks']);
		const pre = await inspectArchive(join(loc.backupsDir, pending.preRestoreBackup), { appVersion: APP });
		expect(pre.manifest.sections).toContain('ebooks');

		applyPendingRestore(loc, () => {});
		expect(readdirSync(join(loc.sections.ebooks, 'Author'))).toEqual(['Book.epub']);
	});

	it('cancelling throws the staged files away', async () => {
		const backup = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: APP });
		await stageRestore(backup.name, { locations: loc, appVersion: APP });
		expect(existsSync(join(loc.sections.covers, STAGING_DIR))).toBe(true);

		expect(cancelPendingRestore(loc)).toBe(true);
		expect(readPendingRestore(loc)).toBeNull();
		expect(existsSync(join(loc.sections.covers, STAGING_DIR))).toBe(false);
		expect(cancelPendingRestore(loc)).toBe(false);
		expect(applyPendingRestore(loc, () => {})).toBeNull();
	});

	it('refuses a restore from a newer BookShelf before touching anything', async () => {
		const backup = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: '3.0.0' });
		await expect(stageRestore(backup.name, { locations: loc, appVersion: APP })).rejects.toThrow(/newer than this server/);
		expect((await listBackups(loc)).map((b) => b.kind)).toEqual(['manual']);
		expect(readPendingRestore(loc)).toBeNull();
	});
});

describe('uploads', () => {
	it('keeps a valid archive and deletes one that fails the check', async () => {
		const made = await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: APP });
		const body = Readable.toWeb(createReadStream(join(loc.backupsDir, made.name))) as unknown as ReadableStream<Uint8Array>;
		const { file, summary } = await saveUploadedBackup(body, { locations: loc, appVersion: APP });
		expect(file.kind).toBe('upload');
		expect(summary.manifest.appVersion).toBe(APP);

		const junk = new Blob(['not an archive']).stream();
		await expect(saveUploadedBackup(junk, { locations: loc, appVersion: APP })).rejects.toThrow(ArchiveError);
		expect(readdirSync(loc.backupsDir).filter((n) => n.includes('upload')).length).toBe(1);
		expect(readdirSync(loc.backupsDir).some((n) => n.endsWith('.part'))).toBe(false);
	});
});

describe('automatic backups', () => {
	it('keeps the newest automatic backups and never deletes manual ones', async () => {
		await createBackup({ kind: 'manual', includeEbooks: false, locations: loc, appVersion: APP });
		for (let i = 0; i < 4; i++) {
			await createBackup({ kind: 'auto', includeEbooks: false, locations: loc, appVersion: APP });
			await new Promise((r) => setTimeout(r, 5));
		}
		const before = (await listBackups(loc)).filter((b) => b.kind === 'auto').map((b) => b.name);
		const removed = await pruneAutoBackups(2, loc);
		expect(removed).toEqual(before.slice(2));
		const after = await listBackups(loc);
		expect(after.filter((b) => b.kind === 'auto').map((b) => b.name)).toEqual(before.slice(0, 2));
		expect(after.filter((b) => b.kind === 'manual')).toHaveLength(1);
	});

	it('runs when due, then waits for the interval, and stays off at 0', async () => {
		await saveBackupSchedule({ intervalHours: 0, includeEbooks: false, retention: 2 });
		expect(await backupSchedulerTick(Date.now() + 10 * 86_400_000, loc)).toBe('off');

		await saveBackupSchedule({ intervalHours: 24, includeEbooks: false, retention: 2 });
		const later = Date.now() + 60 * 60 * 1000;
		expect(await backupSchedulerTick(later, loc)).toBe('started');
		await waitForBackupJob();
		const autos = (await listBackups(loc)).filter((b) => b.kind === 'auto');
		expect(autos).toHaveLength(1);
		expect(await backupSchedulerTick(later, loc)).toBe('not-due');
		expect(await backupSchedulerTick(Date.now() + 25 * 60 * 60 * 1000, loc)).toBe('started');
		await waitForBackupJob();
		await saveBackupSchedule({ intervalHours: 0, includeEbooks: false, retention: 7 });
	});

	it('refuses an interval or retention outside the allowed values', async () => {
		await expect(saveBackupSchedule({ intervalHours: 5, includeEbooks: false, retention: 7 })).rejects.toThrow(BackupError);
		await expect(saveBackupSchedule({ intervalHours: 24, includeEbooks: false, retention: 0 })).rejects.toThrow(BackupError);
		await expect(saveBackupSchedule({ intervalHours: 24, includeEbooks: false, retention: 101 })).rejects.toThrow(BackupError);
	});
});
