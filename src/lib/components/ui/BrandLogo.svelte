<script lang="ts">
	// BookShelf lockup: a flat vector mark (three spines on a shelf, one leaning)
	// followed by the name as live text. Colors come from the theme variables,
	// so the logo follows light and dark mode on its own.
	interface Props {
		/** Mark height in pixels; the name scales with it. */
		size?: number;
		/** Show the name next to the mark. */
		wordmark?: boolean;
		class?: string;
	}

	let { size = 52, wordmark = true, class: className = '' }: Props = $props();
</script>

<div class="brand-logo {className}" style="--brand-size: {size}px;">
	<svg
		class="brand-mark"
		width={size}
		height={size}
		viewBox="0 0 48 48"
		aria-hidden="true"
		focusable="false"
	>
		<rect class="spine-a" x="9" y="12" width="7" height="26" rx="1.5" />
		<rect class="spine-b" x="18" y="8" width="7" height="30" rx="1.5" />
		<rect class="spine-c" x="31" y="14" width="7" height="24" rx="1.5" transform="rotate(-14 31 38)" />
		<rect class="shelf" x="6" y="38" width="36" height="3" rx="1.5" />
	</svg>
	{#if wordmark}
		<span class="brand-wordmark">BookShelf</span>
	{/if}
</div>

<style>
	/* Light theme: cloth-bound spines on a wooden shelf. */
	.brand-logo {
		--brand-spine-a: #9b3b42;
		--brand-spine-b: #3f5573;
		--brand-spine-c: #b87333;
		--brand-shelf: #8a5a33;
		display: inline-flex;
		align-items: center;
		gap: calc(var(--brand-size) * 0.22);
	}

	/* Dark theme: the app's green accent. */
	:global(.dark) .brand-logo {
		--brand-spine-a: var(--accent);
		--brand-spine-b: var(--accent-hover);
		--brand-spine-c: var(--accent-muted);
		--brand-shelf: var(--text-primary);
	}

	.brand-mark {
		flex-shrink: 0;
	}

	.spine-a {
		fill: var(--brand-spine-a);
	}

	.spine-b {
		fill: var(--brand-spine-b);
	}

	.spine-c {
		fill: var(--brand-spine-c);
	}

	.shelf {
		fill: var(--brand-shelf);
	}

	.brand-wordmark {
		font-size: calc(var(--brand-size) * 0.62);
		font-weight: 700;
		line-height: 1;
		letter-spacing: -0.02em;
		color: var(--text-primary);
	}
</style>
