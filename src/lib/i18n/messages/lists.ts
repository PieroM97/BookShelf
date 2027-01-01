/** Column headers of the entity list views (series, authors, narrators) */
export const en = {
	'listHeader.next': 'Next',
	'listHeader.sortedAscending': ', sorted ascending',
	'listHeader.sortedDescending': ', sorted descending'
} as const;

export const it: Record<keyof typeof en, string> = {
	'listHeader.next': 'Prossimo',
	'listHeader.sortedAscending': ', in ordine crescente',
	'listHeader.sortedDescending': ', in ordine decrescente'
};
