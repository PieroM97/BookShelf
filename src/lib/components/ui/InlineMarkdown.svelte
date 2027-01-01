<script lang="ts">
	import { inlineParts } from '#lib/utils/inlineMarkdown.ts';

	// Text with **bold** and `code`, as changelog entries are written
	let { text }: { text: string } = $props();
	const parts = $derived(inlineParts(text));
</script>

{#each parts as part, i (i)}{#if part.kind === 'bold'}<strong>{part.value}</strong>{:else if part.kind === 'code'}<code class="inline-code">{part.value}</code>{:else}{part.value}{/if}{/each}

<style>
	.inline-code {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 0.9em;
		padding: 0.05em 0.3em;
		border-radius: 0.25rem;
		background: var(--bg-tertiary);
	}
</style>
