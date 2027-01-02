<script lang="ts">
	import { inlineParts } from '#lib/utils/inlineMarkdown.ts';

	// Text with **bold**, *italic*, `code` and [links](url), as changelog entries are written
	let { text }: { text: string } = $props();
	const parts = $derived(inlineParts(text));
</script>

{#each parts as part, i (i)}{#if part.kind === 'bold'}<strong class="inline-bold">{part.value}</strong>{:else if part.kind === 'italic'}<em>{part.value}</em>{:else if part.kind === 'code'}<code class="inline-code">{part.value}</code>{:else if part.kind === 'link'}<a class="inline-link" href={part.href} target={part.href.startsWith('/') ? undefined : '_blank'} rel={part.href.startsWith('/') ? undefined : 'noopener noreferrer'}>{part.value}</a>{:else}{part.value}{/if}{/each}

<style>
	.inline-bold {
		font-weight: 600;
		color: var(--text-primary);
	}

	.inline-code {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.9em;
		padding: 0.05em 0.3em;
		border-radius: 0.25rem;
		background: var(--bg-tertiary);
	}

	.inline-link {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
</style>
