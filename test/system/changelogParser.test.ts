import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { parseChangelogText, getAllVersions } from '#lib/server/services/changelogService.ts';

const SAMPLE = `# Changelog

## [Unreleased]

## [2.0.0] - 2027-01-02

### Added
- **Languages page**: a new *Languages* entry.
- **A country's books** on the home map name the author.
- **Old style** - with a description
- Plain item with **Import**
  - a sub-item with \`code\`

### Fixed
- **Only fix**: the whole version hangs on it.

## [1.0.0] - 2027-01-01

### Fixed
- **Single**: a version whose only entry has a colon after its bold lead.
`;

describe('parseChangelogText', () => {
	const versions = parseChangelogText(SAMPLE);

	it('keeps every entry, whatever follows its bold lead', () => {
		expect(versions.map((v) => v.version)).toEqual(['2.0.0', '1.0.0']);
		expect(versions[0].sections.map((s) => s.title)).toEqual(['Added', 'Fixed']);
		expect(versions[0].sections[0].items.map((i) => i.text)).toEqual([
			'**Languages page**: a new *Languages* entry.',
			"**A country's books** on the home map name the author.",
			'**Old style** - with a description',
			'Plain item with **Import**'
		]);
		expect(versions[1].sections[0].items[0].text).toBe(
			'**Single**: a version whose only entry has a colon after its bold lead.'
		);
	});

	it('attaches indented entries to the entry above', () => {
		expect(versions[0].sections[0].items[3].subItems).toEqual(['a sub-item with `code`']);
		expect(versions[0].sections[0].items[0].subItems).toEqual([]);
	});
});

describe('CHANGELOG.md', () => {
	it('loses no top-level entry of a released version', () => {
		const text = readFileSync('CHANGELOG.md', 'utf-8');
		const released = text.slice(text.search(/^## \[\d/m));
		const entries = released.split('\n').filter((line) => /^-\s+\S/.test(line)).length;
		const parsed = getAllVersions()
			.flatMap((v) => v.sections)
			.reduce((n, s) => n + s.items.length, 0);
		expect(parsed).toBe(entries);
	});
});
