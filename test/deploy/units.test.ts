import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const service = readFileSync(join(process.cwd(), 'deploy', 'bookshelf-update.service'), 'utf8');

describe('deploy/bookshelf-update.service', () => {
	it('gives the updater time for a pull and two full 5-minute health waits', () => {
		const m = /^TimeoutStartSec=(\d+)min$/m.exec(service);
		expect(m).not.toBeNull();
		expect(Number(m?.[1])).toBeGreaterThanOrEqual(20);
	});
});
