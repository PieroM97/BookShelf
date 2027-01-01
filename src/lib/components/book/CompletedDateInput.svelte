<script lang="ts">
	import { untrack } from 'svelte';
	import { isYearOnly } from '#lib/utils/date.ts';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Completed field: a date picker, or with "Year only" a 4-digit year (2019) for a book whose
	 * finishing day is not known. A date picker cannot hold a year alone.
	 * The parent blocks saving with isCompletedDate; this field only shows the problem.
	 */
	interface Props {
		value: string;
		id: string;
		label: string;
		labelClass?: string;
		labelStyle?: string;
		class?: string;
		style?: string;
	}

	let {
		value = $bindable(''),
		id,
		label,
		labelClass = '',
		labelStyle = '',
		class: className = '',
		style = ''
	}: Props = $props();

	// Kept on an empty field so the year can be typed; a stored year opens in year mode
	let yearMode = $state(untrack(() => isYearOnly(value)));
	let showYear = $derived(yearMode || isYearOnly(value));
	let invalid = $derived(showYear && value.trim() !== '' && !isYearOnly(value));

	function setYearOnly(on: boolean) {
		// A date keeps its year; a year cannot fill a date picker, so it is cleared
		value = on ? value.trim().slice(0, 4) : '';
		yearMode = on;
	}
</script>

<div class="flex flex-wrap items-center justify-between gap-x-2 mb-1">
	<label for={id} class={labelClass} style={labelStyle}>{label}</label>
	<label class="inline-flex items-center gap-1 text-xs cursor-pointer select-none" style="color: var(--text-muted);">
		<input
			type="checkbox"
			checked={showYear}
			onchange={(e) => setYearOnly(e.currentTarget.checked)}
			style="accent-color: var(--accent);"
		/>
		{t('completedDateInput.yearOnly')}
	</label>
</div>
{#if showYear}
	<input
		{id}
		type="text"
		inputmode="numeric"
		autocomplete="off"
		maxlength="4"
		placeholder={t('completedDateInput.yearPlaceholder')}
		bind:value
		aria-invalid={invalid}
		aria-describedby={invalid ? `${id}-error` : undefined}
		class={className}
		style={invalid ? `${style} border-color: #dc2626;` : style}
	/>
	{#if invalid}
		<p id="{id}-error" class="text-xs mt-1 text-red-500">{t('completedDateInput.invalid')}</p>
	{/if}
{:else}
	<input {id} type="date" bind:value class={className} {style} />
{/if}
