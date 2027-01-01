<script lang="ts">
	import { onMount } from 'svelte';
	import { X, CalendarCheck } from '@lucide/svelte';
	import CompletedDateInput from './CompletedDateInput.svelte';
	import { answerFinishDate, type FinishDateRequest } from '#lib/stores/finishDate.ts';
	import { getCurrentInputDate, isCompletedDate } from '#lib/utils/date.ts';
	import { t } from '#lib/i18n/index.ts';
	import { pushLayer } from '#lib/utils/layers.ts';

	/** The "when did you finish it?" dialog for one request; the layout mounts it afresh for each */
	let { request }: { request: FinishDateRequest } = $props();

	// Today to start with, so finishing today stays one click
	let value = $state(getCurrentInputDate());
	let valid = $derived(isCompletedDate(value.trim()));

	function cancel() {
		answerFinishDate(request, null);
	}

	function save(e: SubmitEvent) {
		e.preventDefault();
		if (valid) answerFinishDate(request, value.trim());
	}

	onMount(() => {
		document.getElementById('finish-date-value')?.focus();
		// Esc closes this before any form or dialog behind it
		return pushLayer(cancel);
	});
</script>

<div
	class="fixed inset-0 z-[60] flex items-center justify-center p-4"
	role="dialog"
	aria-modal="true"
	aria-labelledby="finish-date-title"
	tabindex="-1"
>
	<button type="button" class="absolute inset-0 bg-black/50" onclick={cancel} aria-label={t('common.cancel')}></button>

	<form
		class="relative w-full max-w-sm rounded-xl shadow-2xl border"
		style="background-color: var(--bg-secondary); border-color: var(--border-color);"
		onsubmit={save}
	>
		<div class="flex items-center justify-between p-4 border-b" style="border-color: var(--border-color);">
			<div class="flex items-center gap-2 min-w-0">
				<CalendarCheck class="w-5 h-5 flex-shrink-0" style="color: var(--accent);" />
				<h2 id="finish-date-title" class="text-lg font-semibold" style="color: var(--text-primary);">
					{t('finishDatePrompt.title')}
				</h2>
			</div>
			<button
				type="button"
				class="p-1 rounded hover:bg-black/10 transition-colors"
				style="color: var(--text-muted);"
				onclick={cancel}
				aria-label={t('common.cancel')}
			>
				<X class="w-5 h-5" />
			</button>
		</div>

		<div class="p-4">
			{#if request.title}
				<p class="text-sm mb-3 truncate" style="color: var(--text-secondary);" title={request.title}>{request.title}</p>
			{/if}
			<CompletedDateInput
				id="finish-date-value"
				bind:value
				label={t('finishDatePrompt.label')}
				labelClass="text-sm"
				labelStyle="color: var(--text-secondary);"
				class="w-full px-3 py-2 rounded-lg border text-sm"
				style="background: var(--bg-primary); border-color: var(--border-color); color: var(--text-primary);"
			/>
		</div>

		<div class="flex justify-end gap-3 p-4 border-t" style="border-color: var(--border-color);">
			<button type="button" class="btn-ghost px-4 py-2" onclick={cancel}>
				{t('common.cancel')}
			</button>
			<button type="submit" class="btn-accent px-4 py-2" disabled={!valid}>
				{t('common.save')}
			</button>
		</div>
	</form>
</div>
