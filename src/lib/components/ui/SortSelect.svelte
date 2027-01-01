<script lang="ts">
	import { BROWSE_SURFACES, sortOptions, type BrowseSurface, type SortOrder } from '#lib/utils/browse.ts';
	import { t, type MessageKey } from '#lib/i18n/index.ts';

	// browse.ts holds the English labels: preset ones by their text, field names for the generated ones
	const PRESETS: Record<string, MessageKey> = {
		'Recently Added': 'listControls.sortRecentlyAdded',
		'Oldest Added': 'listControls.sortOldestAdded',
		'Recently Updated': 'listControls.sortRecentlyUpdated',
		'Title A-Z': 'listControls.sortTitleAz',
		'Title Z-A': 'listControls.sortTitleZa',
		'Author A-Z': 'listControls.sortAuthorAz',
		'Author Z-A': 'listControls.sortAuthorZa',
		'Series Order': 'listControls.sortSeriesOrder',
		Status: 'listControls.sortStatus',
		'Highest Rated': 'listControls.sortHighestRated',
		'Lowest Rated': 'listControls.sortLowestRated',
		'Recently Completed': 'listControls.sortRecentlyCompleted',
		'Most Books': 'listControls.sortMostBooks',
		'Most Complete': 'listControls.sortMostComplete',
		'Name A-Z': 'listControls.sortNameAz',
		'Name Z-A': 'listControls.sortNameZa'
	};
	const FIELDS: Record<string, MessageKey> = {
		Added: 'listControls.fieldAdded',
		Updated: 'listControls.fieldUpdated',
		Title: 'listControls.fieldTitle',
		Author: 'listControls.fieldAuthor',
		Series: 'listControls.fieldSeries',
		Status: 'listControls.fieldStatus',
		Rating: 'listControls.fieldRating',
		Completed: 'listControls.fieldCompleted',
		Format: 'listControls.fieldFormat',
		Genre: 'listControls.fieldGenre',
		Books: 'listControls.fieldBooks',
		Complete: 'listControls.fieldComplete',
		Read: 'listControls.fieldRead',
		Name: 'listControls.fieldName'
	};

	let {
		surface,
		sort,
		order,
		label,
		onchange
	}: {
		surface: BrowseSurface;
		sort: string;
		order: SortOrder;
		/** Accessible name, e.g. "Sort series by" */
		label: string;
		onchange: (sort: string, order: SortOrder) => void;
	} = $props();

	// Includes the active combination even when only a header click can produce it
	let options = $derived(sortOptions(surface, sort, order).map((o) => ({ value: o.value, label: translateLabel(o.value, o.label) })));

	function translateLabel(value: string, label: string): string {
		const i = value.lastIndexOf('-');
		const field = BROWSE_SURFACES[surface].fields[value.slice(0, i)];
		const isPreset = BROWSE_SURFACES[surface].options.some((o) => `${o.sort}-${o.order}` === value);
		if (isPreset) return PRESETS[label] ? t(PRESETS[label]) : label;
		if (!field) return label;
		const name = FIELDS[field.label] ? t(FIELDS[field.label]) : field.label;
		const desc = value.slice(i + 1) === 'desc';
		switch (field.kind) {
			case 'text':
				return t(desc ? 'listControls.sortZa' : 'listControls.sortAz', { field: name });
			case 'date':
				return t(desc ? 'listControls.sortNewest' : 'listControls.sortOldest', { field: name });
			case 'number':
				return t(desc ? 'listControls.sortHighest' : 'listControls.sortLowest', { field: name });
			case 'workflow':
				return desc ? t('listControls.sortReversed', { field: name }) : name;
		}
	}
</script>

<select
	class="select py-1.5 text-sm flex-shrink-0"
	style="width: auto;"
	aria-label={label}
	value={`${sort}-${order}`}
	onchange={(e) => {
		const value = e.currentTarget.value;
		const i = value.lastIndexOf('-');
		onchange(value.slice(0, i), value.slice(i + 1) as SortOrder);
	}}
>
	{#each options as option (option.value)}
		<option value={option.value}>{option.label}</option>
	{/each}
</select>
