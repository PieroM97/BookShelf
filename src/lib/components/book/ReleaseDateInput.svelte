<script lang="ts">
	import { isReleaseDate } from '#lib/utils/date.ts';
	import { t } from '#lib/i18n/index.ts';

	/**
	 * Released field: a year (1862), a year and month (1862-03) or a full date (1862-03-30).
	 * A date picker cannot hold a year alone, and first publications are often known only to the year.
	 * The parent blocks saving with isReleaseDate; this field only shows the problem.
	 */
	interface Props {
		value: string;
		id?: string;
		class?: string;
		style?: string;
	}

	let { value = $bindable(''), id, class: className = '', style = '' }: Props = $props();

	let invalid = $derived(value.trim() !== '' && !isReleaseDate(value.trim()));
</script>

<input
	{id}
	type="text"
	autocomplete="off"
	maxlength="10"
	placeholder={t('releaseDateInput.placeholder')}
	bind:value
	aria-invalid={invalid}
	aria-describedby={invalid && id ? `${id}-error` : undefined}
	class={className}
	style={invalid ? `${style} border-color: #dc2626;` : style}
/>
{#if invalid}
	<p id={id ? `${id}-error` : undefined} class="text-xs mt-1 text-red-500">{t('releaseDateInput.invalid')}</p>
{/if}
