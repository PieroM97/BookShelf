/** Series pages and their components */
export const en = {
	// Series list
	'seriesList.sortBy': 'Sort series by',

	// Audible suggestion row on a series page
	'audibleSuggestion.narratedBy': 'Narrated by {names}',
	'audibleSuggestion.runtimeHours': '{hours}h {minutes}m',
	'audibleSuggestion.runtimeMinutes': '{minutes}m',
	'audibleSuggestion.added': 'Added "{title}"',
	'audibleSuggestion.alreadyHave': 'You already have "{title}"',
	'audibleSuggestion.addFailed': 'Could not add this book',
	'audibleSuggestion.bookNumber': 'Book {number}',
	'audibleSuggestion.preRelease': 'Pre-release',
	'audibleSuggestion.releases': 'Releases {date}',
	'audibleSuggestion.openOnAudible': 'Open on Audible',
	'audibleSuggestion.openTitleOnAudible': 'Open {title} on Audible',
	'audibleSuggestion.openBook': 'Open the book',
	'audibleSuggestion.addedLabel': 'Added',
	'audibleSuggestion.addToLibrary': 'Add to my library',
	'audibleSuggestion.addTitleToLibrary': 'Add {title} to my library'
} as const;

export const it: Record<keyof typeof en, string> = {
	'seriesList.sortBy': 'Ordina le serie per',

	'audibleSuggestion.narratedBy': 'Letto da {names}',
	'audibleSuggestion.runtimeHours': '{hours} h {minutes} min',
	'audibleSuggestion.runtimeMinutes': '{minutes} min',
	'audibleSuggestion.added': 'Aggiunto alla libreria: {title}',
	'audibleSuggestion.alreadyHave': 'Hai già "{title}"',
	'audibleSuggestion.addFailed': 'Impossibile aggiungere questo libro',
	'audibleSuggestion.bookNumber': 'Libro {number}',
	'audibleSuggestion.preRelease': 'In uscita',
	'audibleSuggestion.releases': 'Uscita: {date}',
	'audibleSuggestion.openOnAudible': 'Apri su Audible',
	'audibleSuggestion.openTitleOnAudible': 'Apri {title} su Audible',
	'audibleSuggestion.openBook': 'Apri il libro',
	'audibleSuggestion.addedLabel': 'Aggiunto',
	'audibleSuggestion.addToLibrary': 'Aggiungi alla mia libreria',
	'audibleSuggestion.addTitleToLibrary': 'Aggiungi {title} alla mia libreria'
};
