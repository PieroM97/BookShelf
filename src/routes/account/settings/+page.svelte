<script lang="ts">
	// The old preferences page: its content is spread over the account sections now.
	// Links into it carry a #hash the server never sees, so the redirect happens here.
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { legacySettingsTarget } from '#lib/utils/accountSections.ts';

	onMount(() => {
		goto(legacySettingsTarget(location.hash, location.search), { replaceState: true });
	});
</script>
