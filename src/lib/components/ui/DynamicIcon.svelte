<script lang="ts">
	/**
	 * DynamicIcon - Renders a status, tag or genre icon stored as a Font Awesome class
	 * ("fas fa-bookmark") or a Lucide name ("circle-check"), without loading Font Awesome.
	 *
	 * Usage:
	 *   <DynamicIcon icon="fas fa-bookmark" />
	 *   <DynamicIcon icon="fas fa-check-circle" size={20} />
	 */
	import LucideIcon from './LucideIcon.svelte';

	let {
		icon,
		size = 16,
		color,
		fallback = 'bookmark',
		class: className = ''
	}: {
		icon: string | null | undefined;
		size?: number;
		color?: string;
		/** Icon shown for an empty or unknown value */
		fallback?: string;
		class?: string;
	} = $props();
</script>

<LucideIcon name={icon} {size} {color} {fallback} class="inline-block align-middle {className}" />
