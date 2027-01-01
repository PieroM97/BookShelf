/**
 * The inline markdown the changelog uses: **bold** and `code`. Split into parts that a
 * component renders as elements, so no HTML from the text is ever interpreted.
 */
export type InlinePart = { kind: 'text' | 'bold' | 'code'; value: string };

export function inlineParts(text: string): InlinePart[] {
	const parts: InlinePart[] = [];
	const pattern = /\*\*([^*]+)\*\*|`([^`]+)`/g;
	let last = 0;
	for (const match of text.matchAll(pattern)) {
		const at = match.index ?? 0;
		if (at > last) parts.push({ kind: 'text', value: text.slice(last, at) });
		if (match[1] !== undefined) parts.push({ kind: 'bold', value: match[1] });
		else parts.push({ kind: 'code', value: match[2] });
		last = at + match[0].length;
	}
	if (last < text.length) parts.push({ kind: 'text', value: text.slice(last) });
	return parts;
}
