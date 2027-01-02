<script lang="ts">
	// The settings sidebar (root layout) lists the sections; this only sets the width
	let { children } = $props();
</script>

<div class="max-w-5xl mx-auto px-4 py-8">
	{@render children()}
</div>
