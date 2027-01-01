<script lang="ts">
	import { tick } from 'svelte';
	import { t } from '#lib/i18n/index.ts';
	import {
		primarySeriesChanged,
		replacePrimarySeries,
		type BookSeriesEntry,
		type PrimarySeriesChoice
	} from '#lib/utils/bookSeriesEdit.ts';

	let {
		current,
		options,
		onSave
	}: {
		/** The book's series, primary first; the panel changes the first */
		current: BookSeriesEntry[];
		options: { id: number; title: string }[];
		/** Saves the whole new series list */
		onSave: (series: BookSeriesEntry[]) => Promise<void>;
	} = $props();

	const uid = $props.id();
	let panel = $state<HTMLDivElement>();
	let seriesId = $state<number | null>(null);
	let bookNum = $state<number | null>(null);
	let saving = $state(false);
	// The series list is only in the DOM while the panel is open: every row has a panel
	let isOpen = $state(false);

	/** Open under (or above) the control that was clicked */
	export async function open(anchor: HTMLElement) {
		if (!panel) return;
		isOpen = true;
		await tick();
		seriesId = current[0]?.id ?? null;
		bookNum = current[0]?.bookNum ?? null;
		await tick();
		panel.showPopover();
		const a = anchor.getBoundingClientRect();
		const p = panel.getBoundingClientRect();
		const below = a.bottom + 4 + p.height <= window.innerHeight;
		panel.style.top = `${Math.max(8, below ? a.bottom + 4 : a.top - 4 - p.height)}px`;
		panel.style.left = `${Math.max(8, Math.min(a.left, window.innerWidth - p.width - 8))}px`;
		panel.querySelector('select')?.focus();
	}

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		const choice: PrimarySeriesChoice = seriesId === null ? null : { id: seriesId, bookNum: bookNum ?? null };
		if (primarySeriesChanged(current, choice)) {
			saving = true;
			try {
				await onSave(replacePrimarySeries(current, choice));
			} finally {
				saving = false;
			}
		}
		panel?.hidePopover();
	}
</script>

<!-- In the top layer (popover), so the list's rounded, clipped box can't cut it off; clicks stay out of the row -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	bind:this={panel}
	popover="auto"
	class="series-panel"
	data-row-control
	onclick={(e) => e.stopPropagation()}
	ontoggle={(e) => (isOpen = e.newState === 'open')}
>
	<form onsubmit={handleSubmit}>
		<label for="{uid}-series">{t('bookRow.series')}</label>
		<select id="{uid}-series" bind:value={seriesId} disabled={saving}>
			<option value={null}>{t('bookRow.noSeries')}</option>
			{#if isOpen}
				{#each options as option (option.id)}
					<option value={option.id}>{option.title}</option>
				{/each}
			{/if}
		</select>

		<label for="{uid}-num">{t('bookRow.bookNumber')}</label>
		<input id="{uid}-num" type="number" min="0" step="any" bind:value={bookNum} disabled={saving || seriesId === null} />

		<div class="actions">
			<button type="button" class="btn-cancel" onclick={() => panel?.hidePopover()} disabled={saving}>
				{t('common.cancel')}
			</button>
			<button type="submit" class="btn-save" disabled={saving}>{t('common.save')}</button>
		</div>
	</form>
</div>

<style>
	.series-panel {
		position: fixed;
		inset: auto;
		margin: 0;
		width: 16rem;
		padding: 0.75rem;
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		background-color: var(--bg-secondary);
		color: var(--text-primary);
		box-shadow: 0 10px 25px rgba(0, 0, 0, 0.3);
		cursor: default;
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	label {
		font-size: 0.7rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		color: var(--text-muted);
	}

	select,
	input {
		width: 100%;
		padding: 0.375rem 0.5rem;
		border: 1px solid var(--border-color);
		border-radius: 0.375rem;
		background-color: var(--bg-tertiary);
		color: var(--text-primary);
		font-size: 0.875rem;
	}

	input:disabled {
		opacity: 0.5;
	}

	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 0.375rem;
	}

	.actions button {
		padding: 0.375rem 0.75rem;
		border-radius: 0.375rem;
		font-size: 0.8rem;
		font-weight: 500;
		cursor: pointer;
	}

	.actions button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.btn-cancel {
		background: none;
		border: 1px solid var(--border-color);
		color: var(--text-secondary);
	}

	.btn-save {
		border: 1px solid transparent;
		background-color: var(--accent);
		color: var(--accent-contrast, white);
	}
</style>
