<script lang="ts">
	/**
	 * LucideIcon - Renders a stored icon name: a Lucide name ("book-open") or a legacy
	 * Font Awesome class ("fas fa-bookmark"). Names come from iconRegistry.ts.
	 *
	 * Usage:
	 *   <LucideIcon name="book" />
	 *   <LucideIcon name="target" size={20} />
	 */
	import { resolveIcon } from './iconRegistry.ts';

	let {
		name,
		size = 16,
		color,
		fallback = 'book-open',
		class: className = ''
	}: {
		name: string | null | undefined;
		size?: number;
		color?: string;
		/** Icon shown for an empty or unknown name */
		fallback?: string;
		class?: string;
	} = $props();

	const Icon = $derived(resolveIcon(name, fallback));
</script>

<Icon
	class="shrink-0 {className}"
	style="width: {size}px; height: {size}px;{color ? ` color: ${color};` : ''}"
	aria-hidden="true"
/>
