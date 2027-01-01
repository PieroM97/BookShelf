/**
 * Runs before each test file, before the file's own imports: points the app's database module
 * at a new temporary file, so importing #lib/server/db/index.ts creates and migrates a private
 * database for that file only.
 */
import { afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const dir = mkdtempSync(join(tmpdir(), 'bookshelf-test-'));
process.env.DATABASE_PATH = join(dir, 'test.sqlite');
process.env.LOG_LEVEL = 'error';

afterAll(() => {
	rmSync(dir, { recursive: true, force: true });
});
