// Shared types for the application

/**
 * Minimal book data for card display
 */
export interface BookCardData {
	id: number;
	title: string;
	coverImageUrl?: string | null;
	originalCoverUrl?: string | null;
	rating?: number | null;
	bookNum?: number | null;
	ebookPath?: string | null;
	/** Whether the book has an ebook, for cards served without the server file path; wins over ebookPath */
	hasEbook?: boolean;
	absItemId?: string | null;
	releaseDate?: string | null;
	authorName?: string | null;
	seriesName?: string | null;
	/** Every series the book is in, primary first (seriesName and bookNum show the first) */
	series?: BookSeriesData[];
	summary?: string | null;
	status?: {
		id: number;
		name: string;
		color: string | null;
		icon: string | null;
	} | null;
	genre?: {
		id: number;
		name: string;
	} | null;
	format?: {
		id: number;
		name: string;
		icon?: string | null;
		color?: string | null;
	} | null;
	tags?: {
		id: number;
		name: string;
		color: string | null;
		icon: string | null;
	}[];
	completedDate?: string | null;
}

/**
 * Author with role information for book display
 */
export interface BookAuthorData {
	id: number;
	name: string;
	role?: string;
	isPrimary?: boolean;
}

/**
 * Series with book number for book display
 */
export interface BookSeriesData {
	id: number;
	title: string;
	bookNum?: number | null;
	bookNumEnd?: number | null;
	isPrimary?: boolean;
}

/** A book Audible lists in a series that the user doesn't own yet (2.27.0) */
export interface AudibleSuggestion {
	asin: string;
	title: string;
	subtitle: string | null;
	sequence: number | null;
	/** As Audible numbers it ("3.5", "1-10"); null when unnumbered */
	sequenceLabel: string | null;
	/** An omnibus range: listed, but never "next" and never a gap */
	isRange: boolean;
	authors: string[];
	narrators: string[];
	runtimeMin: number | null;
	coverUrl: string | null;
	releaseDate: string | null;
	audibleUrl: string;
}

/** A cover in one of the book page's "what to read next" strips; status is the viewer's own */
export interface StripBook {
	id: number;
	title: string;
	coverImageUrl: string | null;
	authorName: string | null;
	status: { id: number; name: string; color: string | null; icon: string | null } | null;
	/** Read or DNF for the viewer: listed after the rest and dimmed */
	isDone: boolean;
}

/** A book from Hardcover like the one on the page, that the viewer cannot reach yet ("Not in your library yet") */
export interface HardcoverSuggestion {
	hardcoverId: number;
	title: string;
	authors: string[];
	coverUrl: string | null;
	year: number | null;
	/** https://hardcover.app/books/<slug> */
	url: string;
}

/** A volume in the book page's series strip: in the library, or missing from it (saved Audible list) */
export type SeriesStripItem =
	| { kind: 'owned'; num: number | null; book: StripBook; isCurrent: boolean }
	| { kind: 'missing'; num: number | null; suggestion: AudibleSuggestion };

export interface SeriesStrip {
	seriesId: number;
	title: string;
	items: SeriesStripItem[];
	/** The first volume after this book that is missing or still to read; null when there is none */
	nextIndex: number | null;
}

/** The book page's strips for choosing what to read next */
export interface NextReads {
	series: SeriesStrip[];
	/** The primary author's other books, outside the series strips; null when there are none */
	author: { id: number; name: string; books: StripBook[] } | null;
	/** Same genre or shared tags, without series mates or books by the same authors */
	similar: StripBook[];
}
