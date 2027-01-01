<script lang="ts">
	// A user's profile photo, or the accent circle with their initial when they have none
	// (or when the photo can't be loaded).
	let {
		username,
		firstName = null,
		avatarPath = null,
		size = 32
	}: {
		username: string;
		firstName?: string | null;
		avatarPath?: string | null;
		size?: number;
	} = $props();

	let failedPath = $state<string | null>(null);
	const showPhoto = $derived(!!avatarPath && failedPath !== avatarPath);
	const initial = $derived((firstName?.trim()?.[0] || username[0] || '?').toUpperCase());
</script>

{#if showPhoto}
	<img
		src={avatarPath}
		alt=""
		class="rounded-full object-cover shrink-0"
		style="width: {size}px; height: {size}px;"
		onerror={() => (failedPath = avatarPath)}
	/>
{:else}
	<div
		class="rounded-full flex items-center justify-center font-medium shrink-0 select-none"
		style="width: {size}px; height: {size}px; font-size: {Math.round(size * 0.4)}px; background-color: var(--accent); color: var(--accent-contrast, white);"
		aria-hidden="true"
	>
		{initial}
	</div>
{/if}
