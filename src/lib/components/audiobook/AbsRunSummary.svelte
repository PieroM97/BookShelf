<script lang="ts">
	import { tp, type PluralKey } from '#lib/i18n/index.ts';

	interface RunCounts {
		itemsScanned: number;
		linked: number;
		created: number;
		pushed: number;
		queued: number;
		skipped: number;
		staleFound: number;
		staleCleared: number;
		statusFlips: number;
		failed: number;
		mode: string;
	}

	let { run }: { run: RunCounts } = $props();

	// Preview counts are what an apply run would have done
	const preview = $derived(run.mode === 'preview');
	const parts = $derived(
		(
			[
				[run.linked, preview ? 'absRun.wouldLink' : 'absRun.linked'],
				[run.created, preview ? 'absRun.wouldCreate' : 'absRun.created'],
				[run.pushed, preview ? 'absRun.wouldPush' : 'absRun.pushed'],
				[run.queued, 'absRun.queued'],
				[run.staleFound, 'absRun.stale'],
				[run.staleCleared, 'absRun.staleCleared'],
				[run.statusFlips, preview ? 'absRun.wouldChangeStatus' : 'absRun.statusChanged'],
				[run.skipped, 'absRun.skipped'],
				[run.failed, 'absRun.failed']
			] as [number, PluralKey][]
		).filter(([n]) => n > 0)
	);
</script>

<span class="text-sm" style="color: var(--text-secondary);">
	{tp('absRun.scanned', run.itemsScanned)}{#each parts as [n, key]}<span> · <span style={key === 'absRun.failed' ? 'color: #ef4444;' : ''}>{tp(key, n)}</span></span>{/each}
</span>
