import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// An app path, not another site's (www.kobo.com/account/settings)
const OLD = /(?<![\w.])\/account\/(settings|tokens|widgets)\b/;
const ALLOWED = [
	'src/lib/utils/accountSections.ts',
	'src/routes/account/settings/',
	'src/routes/account/tokens/',
	'src/routes/account/widgets/'
];

function walk(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? walk(path) : [path];
	});
}

describe('links to the old account pages', () => {
	it('are gone from the source, apart from the redirects themselves', () => {
		const offenders = walk('src')
			.filter((file) => !ALLOWED.some((allowed) => file.startsWith(allowed)))
			.filter((file) => OLD.test(readFileSync(file, 'utf8')));
		expect(offenders).toEqual([]);
	});

	it('are gone from the user docs, which name the new sections', () => {
		// "Account → Settings → …", "Account → API Tokens", "Account → Widgets", "Account Settings → …"
		const OLD_PROSE = /Account\s*→\s*(Settings|API Tokens|Widgets)\b|Account Settings\s*→/;
		const docs = walk('docs').filter((file) => file.endsWith('.md') && !file.startsWith('docs/superpowers/'));
		const offenders = ['README.md', ...docs].filter((file) => {
			const text = readFileSync(file, 'utf8');
			return OLD_PROSE.test(text) || OLD.test(text);
		});
		expect(offenders).toEqual([]);
	});

	it("are gone from the reader's KOReader sync messages", () => {
		expect(readFileSync('src/routes/reader/[id]/+page.svelte', 'utf8')).not.toMatch(/Account Settings\s*→/);
	});
});
