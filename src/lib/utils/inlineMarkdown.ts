/**
 * The inline markdown the changelog uses: **bold**, *italic*, `code` and [links](url).
 * Split into parts that a component renders as elements, so no HTML from the text is
 * ever interpreted.
 */
export type InlinePart =
	| { kind: 'text' | 'bold' | 'italic' | 'code'; value: string }
	| { kind: 'link'; value: string; href: string };

// A link goes only to a web address or a page of this app
const SAFE_HREF = /^(https?:\/\/|\/(?!\/))/i;

export function inlineParts(text: string): InlinePart[] {
	const parts: InlinePart[] = [];
	const pattern =
		/\*\*([^*]+)\*\*|`([^`]+)`|\*([^*\s](?:[^*]*[^*\s])?)\*|\[([^\]]+)\]\(([^)\s]+(?:\([^)\s]*\))?)\)/g;
	let last = 0;
	for (const match of text.matchAll(pattern)) {
		const [whole, bold, code, italic, label, href] = match;
		if (label !== undefined && !SAFE_HREF.test(href)) continue;
		const at = match.index ?? 0;
		if (at > last) parts.push({ kind: 'text', value: text.slice(last, at) });
		if (bold !== undefined) parts.push({ kind: 'bold', value: bold });
		else if (code !== undefined) parts.push({ kind: 'code', value: code });
		else if (italic !== undefined) parts.push({ kind: 'italic', value: italic });
		else parts.push({ kind: 'link', value: label, href });
		last = at + whole.length;
	}
	if (last < text.length) parts.push({ kind: 'text', value: text.slice(last) });
	return parts;
}
