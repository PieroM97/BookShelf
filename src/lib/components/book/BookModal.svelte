<script lang="ts">
	import { onMount } from 'svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import MetadataSearchModal from '#lib/components/book/MetadataSearchModal.svelte';
	import {
		BookOpen, Star, Calendar, Edit2, Trash2, BookMarked, User, Library, Tag, X,
		Info, AlignLeft, Fingerprint, Image, CalendarDays, Tablet, Download, Search, Loader2, Database, Plus, Headphones, ExternalLink
	} from '@lucide/svelte';
	import type { BookWithRelations } from '#lib/server/services/bookService.ts';
	import { toasts } from '#lib/stores/toast.ts';
	import { askFinishDate, readStatusId } from '#lib/stores/finishDate.ts';
	import { toInputDate, toReleaseInput, isReleaseDate, toCompletedInput, isCompletedDate, isPrerelease, formatReleaseDate, formatDate } from '#lib/utils/date.ts';
	import ReleaseDateInput from './ReleaseDateInput.svelte';
	import CompletedDateInput from './CompletedDateInput.svelte';
	import AbsLinkSection from '#lib/components/audiobook/AbsLinkSection.svelte';
	import { applyMetadataResult, metadataApplyToast, type MetadataResult } from '#lib/utils/bookMetadataApply.ts';
	import { findByNameKey, nameMatchesSearch } from '#lib/utils/nameNormalization.ts';
	import { pushLayer } from '#lib/utils/layers.ts';
	import { guardedClose, guardNavigation, sortedIds, trackDirty } from '#lib/utils/unsavedChanges.ts';
	import { t, currentLocale } from '#lib/i18n/index.ts';
	import { AUTHOR_ROLES, BOOK_LANGUAGES, roleLabel, languageLabel } from '#lib/i18n/bookLabels.ts';

	interface FormOptions {
		statuses: { id: number; name: string; color: string | null }[];
		genres: { id: number; name: string }[];
		formats: { id: number; name: string }[];
		narrators: { id: number; name: string }[];
		tags: { id: number; name: string; color: string | null }[];
		authors: { id: number; name: string }[];
		series: { id: number; title: string }[];
	}

	let {
		book,
		options,
		mode = 'view',
		onClose,
		onSave,
		onDelete,
		absBaseUrl = null,
		isAdmin = false
	}: {
		book: BookWithRelations | null;
		options: FormOptions;
		mode: 'view' | 'edit' | 'add';
		onClose: () => void;
		onSave: (data: any) => Promise<void>;
		onDelete?: () => Promise<void>;
		/** Audiobookshelf base URL; null when the integration is off */
		absBaseUrl?: string | null;
		isAdmin?: boolean;
	} = $props();

	let currentMode = $state(mode);
	let saving = $state(false);
	let deleting = $state(false);
	let activeTab = $state<'basic' | 'summary' | 'identifiers' | 'cover' | 'dates' | 'media'>('basic');

	// Form fields
	let title = $state(book?.title || '');
	let summary = $state(book?.summary || '');
	let comments = $state(book?.comments || '');
	let rating = $state(book?.rating?.toString() || '');
	let providerRating = $state(book?.providerRating?.toString() || '');
	let providerRatingSource = $state(book?.providerRatingSource || '');
	let providerRatingCount = $state(book?.providerRatingCount?.toString() || '');
	let coverImageUrl = $state(book?.coverImageUrl || '');
	let originalCoverUrl = $state(book?.originalCoverUrl || '');
	let statusId = $state(book?.statusId?.toString() || '');
	let formatId = $state(book?.formatId?.toString() || '');
	let releaseDate = $state(toReleaseInput(book?.releaseDate));
	let releaseDateValid = $derived(!releaseDate.trim() || isReleaseDate(releaseDate.trim()));
	let startReadingDate = $state(toInputDate(book?.startReadingDate));
	let completedDate = $state(toCompletedInput(book?.completedDate));
	let completedDateValid = $derived(!completedDate.trim() || isCompletedDate(completedDate.trim()));
	let isbn10 = $state(book?.isbn10 || '');
	let isbn13 = $state(book?.isbn13 || '');
	let asin = $state(book?.asin || '');
	let goodreadsId = $state(book?.goodreadsId || '');
	let googleBooksId = $state(book?.googleBooksId || '');
	let pageCount = $state(book?.pageCount?.toString() || '');
	let booksContained = $state(book?.booksContained?.toString() || '1');
	let publisher = $state(book?.publisher || '');
	let publishYear = $state(book?.publishYear?.toString() || '');
	let edition = $state(book?.edition || '');
	let language = $state(book?.language || 'English');
	let ebookPath = $state(book?.ebookPath || '');

	// Audiobookshelf manual linking (admins, integration enabled); applies immediately, not on Save
	const canLinkAbs = $derived(!!absBaseUrl && isAdmin && !!book?.id && currentMode !== 'add');
	let absItemId = $state<string | null>(book?.absItemId ?? null);

	// Cover download state
	let downloadingCover = $state(false);
	let coverPreviewUrl = $derived(coverImageUrl || originalCoverUrl || '');
	let prerelease = $derived(isPrerelease(book?.releaseDate));

	// Ebook upload state
	let uploadingEbook = $state(false);
	let ebookDragOver = $state(false);
	let ebookInputRef = $state<HTMLInputElement | null>(null);

	// ISBN lookup state
	let lookupLoading = $state(false);
	let lookupIsbn = $state('');

	// Metadata search modal
	let showMetadataModal = $state(false);

	// Relations
	let selectedAuthors = $state<{ id: number; name: string; role: string }[]>(
		book?.authors?.map(a => ({ id: a.id, name: a.name, role: a.role || 'Author' })) || []
	);
	let selectedSeries = $state<{ id: number; title: string; bookNum: string; bookNumEnd: string }[]>(
		book?.series?.map(s => ({ id: s.id, title: s.title, bookNum: s.bookNum?.toString() || '', bookNumEnd: s.bookNumEnd?.toString() || '' })) || []
	);
	let selectedTagIds = $state<number[]>(book?.tags?.map(t => t.id) || []);

	// Auto-calculate booksContained from series ranges (only if not manually set higher)
	$effect(() => {
		let calculatedBooks = 1;
		for (const s of selectedSeries) {
			if (s.bookNum && s.bookNumEnd) {
				const start = parseFloat(s.bookNum);
				const end = parseFloat(s.bookNumEnd);
				if (!isNaN(start) && !isNaN(end) && end > start) {
					calculatedBooks = Math.max(calculatedBooks, Math.floor(end - start + 1));
				}
			}
		}
		// Only update if calculated is higher than current (don't override manual edits downward)
		const currentValue = parseInt(booksContained) || 1;
		if (calculatedBooks > currentValue) {
			booksContained = calculatedBooks.toString();
		}
	});

	// Author picker state
	let authorSearch = $state('');
	let authorRole = $state('Author');
	let showAuthorDropdown = $state(false);
	let creatingAuthor = $state(false);
	let availableAuthors = $state(options.authors);
	let filteredAuthors = $derived(
		availableAuthors.filter(a =>
			a.name.toLowerCase().includes(authorSearch.toLowerCase()) &&
			!selectedAuthors.some(sa => sa.id === a.id)
		).slice(0, 10)
	);
	let canCreateAuthor = $derived(
		authorSearch.trim().length > 0 &&
		!availableAuthors.some(a => a.name.toLowerCase() === authorSearch.trim().toLowerCase())
	);

	// Series picker state
	let seriesSearch = $state('');
	let seriesBookNum = $state('');
	let showSeriesDropdown = $state(false);
	let creatingSeries = $state(false);
	let availableSeries = $state(options.series);
	let filteredSeries = $derived(
		availableSeries.filter(s =>
			s.title.toLowerCase().includes(seriesSearch.toLowerCase()) &&
			!selectedSeries.some(ss => ss.id === s.id)
		).slice(0, 10)
	);
	let canCreateSeries = $derived(
		seriesSearch.trim().length > 0 &&
		!availableSeries.some(s => s.title.toLowerCase() === seriesSearch.trim().toLowerCase())
	);

	// Narrator picker state
	let narratorSearch = $state('');
	let showNarratorDropdown = $state(false);
	let creatingNarrator = $state(false);
	let availableNarrators = $state(options.narrators);
	let filteredNarrators = $derived(
		availableNarrators.filter(n =>
			nameMatchesSearch(n.name, narratorSearch)
		).slice(0, 10)
	);
	let canCreateNarrator = $derived(
		narratorSearch.trim().length > 0 &&
		!findByNameKey(availableNarrators, narratorSearch.trim())
	);
	let selectedNarrator = $state<{ id: number; name: string } | null>(
		book?.narratorId ? options.narrators.find(n => n.id === book.narratorId) ?? null : null
	);

	// Genre picker state
	let genreSearch = $state('');
	let showGenreDropdown = $state(false);
	let creatingGenre = $state(false);
	let availableGenres = $state(options.genres);
	let filteredGenres = $derived(
		availableGenres.filter(g =>
			g.name.toLowerCase().includes(genreSearch.toLowerCase())
		).slice(0, 10)
	);
	let canCreateGenre = $derived(
		genreSearch.trim().length > 0 &&
		!availableGenres.some(g => g.name.toLowerCase() === genreSearch.trim().toLowerCase())
	);
	let selectedGenre = $state<{ id: number; name: string } | null>(
		book?.genreId ? options.genres.find(g => g.id === book.genreId) ?? null : null
	);

	// Tab definitions
	const tabs = $derived([
		{ id: 'basic', label: t('bookModal.tabBasic'), icon: Info },
		{ id: 'summary', label: t('bookModal.tabSummary'), icon: AlignLeft },
		{ id: 'identifiers', label: t('bookModal.tabIdentifiers'), icon: Fingerprint },
		{ id: 'cover', label: t('bookModal.tabCover'), icon: Image },
		{ id: 'dates', label: t('bookModal.tabDates'), icon: CalendarDays },
		{ id: 'media', label: t('bookModal.tabMedia'), icon: Tablet }
	] as const);

	function addAuthor(author: { id: number; name: string }) {
		selectedAuthors = [...selectedAuthors, { id: author.id, name: author.name, role: authorRole }];
		authorSearch = '';
		authorRole = 'Author';
		showAuthorDropdown = false;
	}

	function removeAuthor(id: number) {
		selectedAuthors = selectedAuthors.filter(a => a.id !== id);
	}

	function addSeries(s: { id: number; title: string }) {
		selectedSeries = [...selectedSeries, { id: s.id, title: s.title, bookNum: seriesBookNum, bookNumEnd: '' }];
		seriesSearch = '';
		seriesBookNum = '';
		showSeriesDropdown = false;
	}

	function removeSeries(id: number) {
		selectedSeries = selectedSeries.filter(s => s.id !== id);
	}

	async function createNewAuthor() {
		const name = authorSearch.trim();
		if (!name) return;

		creatingAuthor = true;
		try {
			const res = await fetch('/api/authors', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});

			if (res.ok) {
				const newAuthor = await res.json();
				// Add to available authors list
				availableAuthors = [...availableAuthors, { id: newAuthor.id, name: newAuthor.name }];
				// Add to selected authors
				addAuthor({ id: newAuthor.id, name: newAuthor.name });
			}
		} catch (e) {
			console.error('Failed to create author:', e);
		} finally {
			creatingAuthor = false;
		}
	}

	async function createNewSeries() {
		const title = seriesSearch.trim();
		if (!title) return;

		creatingSeries = true;
		try {
			const res = await fetch('/api/series', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ title })
			});

			if (res.ok) {
				const newSeries = await res.json();
				// Add to available series list
				availableSeries = [...availableSeries, { id: newSeries.id, title: newSeries.title }];
				// Add to selected series
				addSeries({ id: newSeries.id, title: newSeries.title });
			}
		} catch (e) {
			console.error('Failed to create series:', e);
		} finally {
			creatingSeries = false;
		}
	}

	async function createNewNarrator() {
		const name = narratorSearch.trim();
		if (!name) return;

		creatingNarrator = true;
		try {
			const res = await fetch('/api/narrators', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});

			if (res.ok) {
				const newNarrator = await res.json();
				availableNarrators = [...availableNarrators, { id: newNarrator.id, name: newNarrator.name }];
				selectedNarrator = { id: newNarrator.id, name: newNarrator.name };
				narratorSearch = '';
				showNarratorDropdown = false;
			} else {
				const err = await res.json().catch(() => ({}));
				// A near-duplicate already exists (e.g. created in another tab): use the row the 409 names
				if (res.status === 409 && err.existing) {
					const existing = { id: err.existing.id, name: err.existing.name };
					if (!availableNarrators.some(n => n.id === existing.id)) availableNarrators = [...availableNarrators, existing];
					selectNarrator(existing);
					toasts.info(t('bookEdit.usingExistingNarrator', { name: existing.name }));
				} else {
					toasts.error(err.message || t('bookEdit.createNarratorFailed'));
				}
			}
		} catch (e) {
			console.error('Failed to create narrator:', e);
			toasts.error(t('bookEdit.createNarratorFailed'));
		} finally {
			creatingNarrator = false;
		}
	}

	async function createNewGenre() {
		const name = genreSearch.trim();
		if (!name) return;

		creatingGenre = true;
		try {
			const res = await fetch('/api/genres', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name })
			});

			if (res.ok) {
				const newGenre = await res.json();
				availableGenres = [...availableGenres, { id: newGenre.id, name: newGenre.name }];
				selectedGenre = { id: newGenre.id, name: newGenre.name };
				genreSearch = '';
				showGenreDropdown = false;
			}
		} catch (e) {
			console.error('Failed to create genre:', e);
		} finally {
			creatingGenre = false;
		}
	}

	function selectNarrator(n: { id: number; name: string }) {
		selectedNarrator = n;
		narratorSearch = '';
		showNarratorDropdown = false;
	}

	function clearNarrator() {
		selectedNarrator = null;
	}

	function selectGenre(g: { id: number; name: string }) {
		selectedGenre = g;
		genreSearch = '';
		showGenreDropdown = false;
	}

	function clearGenre() {
		selectedGenre = null;
	}

	function toggleTag(tagId: number) {
		if (selectedTagIds.includes(tagId)) {
			selectedTagIds = selectedTagIds.filter(id => id !== tagId);
		} else {
			selectedTagIds = [...selectedTagIds, tagId];
		}
	}

	async function downloadCover() {
		if (!originalCoverUrl) return;
		downloadingCover = true;
		try {
			const res = await fetch('/api/covers/download', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ url: originalCoverUrl, bookId: book?.id })
			});
			if (res.ok) {
				const data = await res.json();
				coverImageUrl = data.coverPath;
				toasts.success(t('bookEdit.coverDownloaded'));
			} else {
				const err = await res.json();
				toasts.error(err.message || t('bookEdit.coverDownloadFailed'));
			}
		} catch {
			toasts.error(t('bookEdit.coverDownloadFailed'));
		} finally {
			downloadingCover = false;
		}
	}

	async function lookupByIsbn() {
		if (!lookupIsbn.trim()) return;
		lookupLoading = true;
		try {
			const res = await fetch(`/api/books/lookup?isbn=${encodeURIComponent(lookupIsbn.trim())}`);
			if (res.ok) {
				const data = await res.json();
				applyLookupData(data);
				toasts.success(t('bookEdit.bookDataFound'));
			} else {
				const err = await res.json();
				toasts.error(err.message || t('bookEdit.bookNotFound'));
			}
		} catch {
			toasts.error(t('bookEdit.lookupFailed'));
		} finally {
			lookupLoading = false;
		}
	}

	async function autoSearch() {
		if (!title.trim()) {
			toasts.error(t('bookEdit.enterTitleFirst'));
			return;
		}
		lookupLoading = true;
		try {
			const authorName = selectedAuthors[0]?.name || '';
			const res = await fetch(`/api/books/lookup?title=${encodeURIComponent(title)}&author=${encodeURIComponent(authorName)}`);
			if (res.ok) {
				const data = await res.json();
				applyLookupData(data);
				toasts.success(t('bookEdit.bookDataFound'));
			} else {
				const err = await res.json();
				toasts.error(err.message || t('bookEdit.bookNotFound'));
			}
		} catch {
			toasts.error(t('bookEdit.lookupFailed'));
		} finally {
			lookupLoading = false;
		}
	}

	function applyLookupData(data: any) {
		if (data.title && !title) title = data.title;
		if (data.summary && !summary) summary = data.summary;
		if (data.publisher && !publisher) publisher = data.publisher;
		if (data.publishYear && !publishYear) publishYear = data.publishYear.toString();
		if (data.pageCount && !pageCount) pageCount = data.pageCount.toString();
		if (data.language && !language) language = data.language;
		if (data.isbn13 && !isbn13) isbn13 = data.isbn13;
		if (data.isbn10 && !isbn10) isbn10 = data.isbn10;
		if (data.coverUrl && !originalCoverUrl) originalCoverUrl = data.coverUrl;
	}

	// Create form: the cover URL is recorded and downloaded once the book exists
	async function handleMetadataApply(result: MetadataResult, selectedFields: string[]) {
		const outcome = await applyMetadataResult(result, selectedFields, {
			authors: selectedAuthors,
			series: selectedSeries,
			lists: { authors: availableAuthors, series: availableSeries, genres: availableGenres, narrators: availableNarrators },
			narrator: selectedNarrator,
			cover: { mode: 'url' }
		});
		availableAuthors = outcome.lists.authors;
		availableSeries = outcome.lists.series;
		availableGenres = outcome.lists.genres;
		if (outcome.lists.narrators) availableNarrators = outcome.lists.narrators;

		const f = outcome.fields;
		if (f.title !== undefined) title = f.title;
		if (f.summary !== undefined) summary = f.summary;
		if (f.originalCoverUrl !== undefined) originalCoverUrl = f.originalCoverUrl;
		if (f.isbn13 !== undefined) isbn13 = f.isbn13;
		if (f.isbn10 !== undefined) isbn10 = f.isbn10;
		if (f.publisher !== undefined) publisher = f.publisher;
		if (f.publishYear !== undefined) publishYear = f.publishYear.toString();
		if (f.pageCount !== undefined) pageCount = f.pageCount.toString();
		if (f.language !== undefined) language = f.language;
		if (f.providerRating !== undefined) providerRating = f.providerRating.toString();
		if (f.providerRatingSource !== undefined) providerRatingSource = f.providerRatingSource;
		if (f.providerRatingCount !== undefined) providerRatingCount = f.providerRatingCount.toString();
		if (f.genre) selectedGenre = f.genre;
		if (f.narrator) selectedNarrator = f.narrator;
		if (f.goodreadsId !== undefined) goodreadsId = f.goodreadsId;
		if (f.googleBooksId !== undefined) googleBooksId = f.googleBooksId;
		if (outcome.addedAuthors.length) selectedAuthors = [...selectedAuthors, ...outcome.addedAuthors];
		if (outcome.addedSeries.length) {
			selectedSeries = [...selectedSeries, ...outcome.addedSeries.map(s => ({ ...s, bookNumEnd: '' }))];
		}

		const toast = metadataApplyToast(outcome);
		toasts[toast.level](toast.message);
	}

	// Ebook upload handling
	async function handleEbookUpload(file: File) {
		if (!book?.id) {
			toasts.error(t('bookModal.saveFirst'));
			return;
		}

		const allowedTypes = ['application/epub+zip', 'application/pdf', 'application/x-cbz'];
		const allowedExtensions = ['.epub', '.pdf', '.cbz'];
		const ext = file.name.toLowerCase().slice(file.name.lastIndexOf('.'));

		if (!allowedExtensions.includes(ext)) {
			toasts.error(t('bookEdit.onlyEbookFormats'));
			return;
		}

		if (file.size > 100 * 1024 * 1024) {
			toasts.error(t('bookEdit.fileTooLarge'));
			return;
		}

		uploadingEbook = true;
		try {
			const formData = new FormData();
			formData.append('ebook', file);

			const res = await fetch(`/api/ebooks/${book.id}/upload`, {
				method: 'POST',
				body: formData
			});

			if (res.ok) {
				const data = await res.json();
				ebookPath = data.ebookPath;
				toasts.success(t('bookEdit.ebookUploaded'));
			} else {
				const err = await res.json();
				toasts.error(err.message || t('bookEdit.ebookUploadFailed'));
			}
		} catch {
			toasts.error(t('bookEdit.uploadFailed'));
		} finally {
			uploadingEbook = false;
		}
	}

	function handleEbookDrop(e: DragEvent) {
		e.preventDefault();
		ebookDragOver = false;
		const file = e.dataTransfer?.files?.[0];
		if (file) {
			handleEbookUpload(file);
		}
	}

	function handleEbookSelect(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		if (file) {
			handleEbookUpload(file);
		}
	}

	async function removeEbook() {
		if (!book?.id || !confirm(t('bookEdit.confirmRemoveEbook'))) return;

		try {
			const res = await fetch(`/api/ebooks/${book.id}`, { method: 'DELETE' });
			if (res.ok) {
				ebookPath = '';
				toasts.success(t('bookEdit.ebookRemoved'));
			} else {
				toasts.error(t('bookEdit.ebookRemoveFailed'));
			}
		} catch {
			toasts.error(t('bookEdit.ebookRemoveFailed'));
		}
	}

	function buildPayload() {
		return {
			title: title.trim(),
			summary: summary.trim() || null,
			comments: comments.trim() || null,
			rating: rating ? parseFloat(rating) : null,
			providerRating: providerRating ? parseFloat(providerRating) : null,
			providerRatingSource: providerRatingSource.trim() || null,
			providerRatingCount: providerRatingCount ? parseInt(providerRatingCount) : null,
			coverImageUrl: coverImageUrl.trim() || null,
			originalCoverUrl: originalCoverUrl.trim() || null,
			statusId: statusId ? parseInt(statusId) : null,
			genreId: selectedGenre?.id ?? null,
			formatId: formatId ? parseInt(formatId) : null,
			narratorId: selectedNarrator?.id ?? null,
			releaseDate: releaseDate.trim() || null,
			startReadingDate: startReadingDate || null,
			completedDate: completedDate || null,
			isbn10: isbn10.trim() || null,
			isbn13: isbn13.trim() || null,
			asin: asin.trim() || null,
			goodreadsId: goodreadsId.trim() || null,
			googleBooksId: googleBooksId.trim() || null,
			pageCount: pageCount ? parseInt(pageCount) : null,
			booksContained: booksContained ? parseInt(booksContained) : 1,
			publisher: publisher.trim() || null,
			publishYear: publishYear ? parseInt(publishYear) : null,
			edition: edition.trim() || null,
			language: language.trim() || 'English',
			authors: selectedAuthors.map(a => ({ id: a.id, role: a.role })),
			series: selectedSeries.map(s => ({
				id: s.id,
				bookNum: s.bookNum ? parseFloat(s.bookNum) : null,
				bookNumEnd: s.bookNumEnd ? parseFloat(s.bookNumEnd) : null
			})),
			tagIds: selectedTagIds
		};
	}

	const form = trackDirty(() => {
		const payload = buildPayload();
		return {
			...payload,
			tagIds: sortedIds(payload.tagIds),
			authorSearch,
			authorRole,
			seriesSearch,
			seriesBookNum: seriesBookNum || '', // a cleared number input holds null
			narratorSearch,
			genreSearch
		};
	});
	// Declared after the booksContained effect, which can change the value on mount
	onMount(() => form.capture());

	const isDirty = () => currentMode !== 'view' && form.isDirty();
	const requestClose = guardedClose(isDirty, () => onClose(), () => saving);
	guardNavigation(isDirty);

	function closeDropdowns() {
		showAuthorDropdown = false;
		showSeriesDropdown = false;
		showNarratorDropdown = false;
		showGenreDropdown = false;
	}

	const anyDropdownOpen = $derived(showAuthorDropdown || showSeriesDropdown || showNarratorDropdown || showGenreDropdown);
	$effect(() => {
		if (anyDropdownOpen) return pushLayer(closeDropdowns);
	});

	async function handleSave() {
		if (!title.trim() || !releaseDateValid || !completedDateValid) return;
		// Moving to Done with Completed empty asks when it was finished instead of stamping today
		const newStatusId = statusId ? parseInt(statusId) : null;
		if (newStatusId !== null && newStatusId === readStatusId() && newStatusId !== (book?.statusId ?? null) && !completedDate.trim()) {
			const finished = await askFinishDate(title.trim());
			if (finished === null) return;
			completedDate = finished;
		}
		saving = true;
		// onSave can navigate on its own, after saving alone stops covering it
		form.markSubmitted();
		try {
			await onSave(buildPayload());
			onClose();
		} catch {
			// onSave has already toasted the error; keep the modal open for correction
			form.markSubmitted(false);
		} finally {
			saving = false;
		}
	}

	async function handleDelete() {
		if (!onDelete || !confirm(t('bookModal.confirmDelete'))) return;
		deleting = true;
		try {
			await onDelete();
			onClose();
		} finally {
			deleting = false;
		}
	}

	function renderStars(rating: number | null) {
		if (!rating) return '';
		return '★'.repeat(Math.floor(rating)) + (rating % 1 >= 0.5 ? '½' : '');
	}
</script>

<Modal open={true} onClose={requestClose} title={currentMode === 'add' ? t('bookModal.addBook') : book?.title || t('bookModal.book')} size="xl">
	{#if currentMode === 'view' && book}
		<!-- View Mode -->
		<div class="p-6 space-y-6">
			<div class="flex gap-6">
				<!-- Cover -->
				<div class="flex-shrink-0 relative rounded-lg overflow-hidden shadow-md">
					<img
						src={book.coverImageUrl || book.originalCoverUrl || '/placeholder.png'}
						alt={book.title}
						class="w-40 h-60 object-cover"
						onerror={(e) => { (e.currentTarget as HTMLImageElement).onerror = null; (e.currentTarget as HTMLImageElement).src = '/placeholder.png'; }}
					/>
					{#if prerelease}
						<div
							class="absolute top-0 inset-x-0 h-[18px] flex items-center justify-center text-[10px] font-semibold uppercase tracking-wide shadow-sm"
							style="background-color: #ffc107; color: #212529;"
							title={t('bookModal.releases', { date: formatReleaseDate(book.releaseDate, currentLocale()) })}
						>
							{t('bookModal.preRelease')}
						</div>
					{/if}
				</div>

				<!-- Details -->
				<div class="flex-1 space-y-3">
					{#if book.authors.length > 0}
						<p class="text-[var(--text-secondary)] flex items-center gap-2">
							<User class="w-4 h-4" />
							{book.authors.map(a => a.name + (a.role && a.role !== 'Author' ? ` (${roleLabel(a.role)})` : '')).join(', ')}
						</p>
					{/if}

					{#if book.series.length > 0}
						<p class="text-[var(--text-secondary)] flex items-center gap-2">
							<Library class="w-4 h-4" />
							{book.series.map(s => `${s.title}${s.bookNum ? ` #${s.bookNum}${s.bookNumEnd ? `-${s.bookNumEnd}` : ''}` : ''}`).join(', ')}
						</p>
					{/if}

					{#if book.rating}
						<p class="text-yellow-500 flex items-center gap-2">
							<Star class="w-4 h-4 fill-current" />
							{renderStars(book.rating)} ({book.rating})
						</p>
					{/if}

					<div class="flex flex-wrap gap-2">
						{#if book.status}
							<span class="inline-block px-2 py-1 text-sm rounded text-white" style="background-color: {book.status.color || '#6c757d'}">
								{book.status.name}
							</span>
						{/if}

						{#if book.genre}
							<span class="inline-block px-2 py-1 text-sm bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded">
								{book.genre.name}
							</span>
						{/if}

						{#if book.format}
							<span class="inline-block px-2 py-1 text-sm bg-[var(--bg-tertiary)] text-[var(--text-secondary)] rounded">
								{book.format.name}
							</span>
						{/if}
					</div>

					{#if book.tags.length > 0}
						<div class="flex flex-wrap gap-1 mt-2">
							{#each book.tags as tag}
								<span class="px-2 py-0.5 text-xs rounded text-white" style="background-color: {tag.color || '#6c757d'}">
									{tag.name}
								</span>
							{/each}
						</div>
					{/if}
				</div>
			</div>

			{#if book.summary}
				<div>
					<h3 class="text-sm font-medium text-[var(--text-secondary)] mb-2">{t('bookModal.summary')}</h3>
					<p class="text-[var(--text-secondary)] whitespace-pre-wrap text-sm">{book.summary}</p>
				</div>
			{/if}

			{#if book.comments}
				<div>
					<h3 class="text-sm font-medium text-[var(--text-secondary)] mb-2">{t('bookModal.notes')}</h3>
					<p class="text-[var(--text-secondary)] whitespace-pre-wrap text-sm">{book.comments}</p>
				</div>
			{/if}

			<!-- Metadata -->
			<div class="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
				{#if book.pageCount}
					<div><span class="text-[var(--text-muted)]">{t('bookEdit.pages')}:</span> {book.pageCount}</div>
				{/if}
				{#if book.publisher}
					<div><span class="text-[var(--text-muted)]">{t('bookEdit.publisher')}:</span> {book.publisher}</div>
				{/if}
				{#if book.publishYear}
					<div><span class="text-[var(--text-muted)]">{t('bookModal.published')}:</span> {book.publishYear}</div>
				{/if}
				{#if book.isbn13 || book.isbn10}
					<div><span class="text-[var(--text-muted)]">ISBN:</span> {book.isbn13 || book.isbn10}</div>
				{/if}
				{#if book.narrator}
					<div><span class="text-[var(--text-muted)]">{t('bookEdit.narrator')}:</span> {book.narrator.name}</div>
				{/if}
				{#if book.completedDate}
					<div><span class="text-[var(--text-muted)]">{t('bookEdit.completed')}:</span> {formatDate(book.completedDate, 'long', currentLocale())}</div>
				{/if}
				{#if book.startReadingDate}
					<div><span class="text-[var(--text-muted)]">{t('bookModal.started')}:</span> {formatDate(book.startReadingDate, 'long', currentLocale())}</div>
				{/if}
				{#if book.language && book.language !== 'English'}
					<div><span class="text-[var(--text-muted)]">{t('bookEdit.language')}:</span> {languageLabel(book.language)}</div>
				{/if}
			</div>

			<!-- Action buttons -->
			<div class="flex justify-between pt-4 border-t border-[var(--border-color)]">
				<button
					type="button"
					class="px-4 py-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded-lg transition-colors flex items-center gap-2"
					onclick={handleDelete}
					disabled={deleting}
				>
					<Trash2 class="w-4 h-4" />
					{t('common.delete')}
				</button>
				<div class="flex gap-2">
					{#if book.ebookPath}
						<a
							href="/reader/{book.id}"
							class="px-3 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors flex items-center gap-2"
							title={t('bookEdit.read')}
							aria-label={t('bookEdit.read')}
						>
							<BookMarked class="w-4 h-4" />
						</a>
					{/if}
					{#if absItemId && absBaseUrl}
						<a
							href="{absBaseUrl}/item/{absItemId}"
							target="_blank"
							rel="noopener noreferrer"
							class="px-3 py-2 bg-violet-600 text-white rounded-lg hover:bg-violet-700 transition-colors flex items-center gap-2"
							title={t('bookModal.listenOnAbs')}
							aria-label={t('bookModal.listen')}
						>
							<Headphones class="w-4 h-4" />
							<ExternalLink class="w-3 h-3" />
						</a>
					{/if}
					<button
						type="button"
						class="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2"
						onclick={() => currentMode = 'edit'}
					>
						<Edit2 class="w-4 h-4" />
						{t('common.edit')}
					</button>
				</div>
			</div>
		</div>
	{:else}
		<!-- Edit/Add Mode with Tabs -->
		<div class="flex flex-col md:flex-row">
			<!-- Left Column - Cover Preview (hidden on mobile) -->
			<div class="hidden md:block w-48 p-4 bg-[var(--bg-primary)] border-r border-[var(--border-color)] flex-shrink-0">
				<div class="sticky top-4">
					<div class="relative bg-[var(--bg-secondary)] rounded-lg shadow-sm overflow-hidden mb-3">
						<img
							src={coverPreviewUrl || '/placeholder.png'}
							alt={t('bookEdit.coverPreview')}
							class="w-full aspect-[2/3] object-cover"
							onerror={(e) => { (e.currentTarget as HTMLImageElement).onerror = null; (e.currentTarget as HTMLImageElement).src = '/placeholder.png'; }}
						/>
						{#if prerelease}
							<div
								class="absolute top-0 inset-x-0 h-[18px] flex items-center justify-center text-[10px] font-semibold uppercase tracking-wide shadow-sm"
								style="background-color: #ffc107; color: #212529;"
								title={t('bookModal.releases', { date: formatReleaseDate(book?.releaseDate, currentLocale()) })}
							>
								{t('bookModal.preRelease')}
							</div>
						{/if}
					</div>

					{#if ebookPath}
						<a href="/reader/{book?.id}" class="flex items-center justify-center gap-2 w-full py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm" title={t('bookModal.readEbook')} aria-label={t('bookModal.readEbook')}>
							<BookMarked class="w-4 h-4" />
						</a>
					{/if}

					{#if absItemId && absBaseUrl}
						<a
							href="{absBaseUrl}/item/{absItemId}"
							target="_blank"
							rel="noopener noreferrer"
							class="flex items-center justify-center gap-2 w-full py-2 {ebookPath ? 'mt-2' : ''} bg-violet-600 text-white rounded-lg hover:bg-violet-700 text-sm"
							title={t('bookModal.listenOnAbs')}
							aria-label={t('bookModal.listen')}
						>
							<Headphones class="w-4 h-4" />
							<ExternalLink class="w-3 h-3" />
						</a>
					{/if}

					<div class="mt-3 p-2 bg-[var(--bg-tertiary)] rounded text-xs text-[var(--text-secondary)]">
						<p class="font-medium mb-1">{t('bookModal.coverImage')}</p>
						<p>{t('bookModal.coverTabHint')}</p>
					</div>
				</div>
			</div>

			<!-- Right Column - Form with Tabs -->
			<div class="flex-1 min-w-0">
				<form onsubmit={(e) => { e.preventDefault(); handleSave(); }} class="flex flex-col h-full">
					<!-- Tab Navigation -->
					<div class="border-b border-[var(--border-color)] bg-[var(--bg-primary)] px-4 overflow-x-auto">
						<div class="flex gap-1 py-2 min-w-max">
							{#each tabs as tab}
								<button
									type="button"
									class="flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap {activeTab === tab.id ? 'bg-blue-600 text-white' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'}"
									onclick={() => activeTab = tab.id}
								>
									{#if tab.id === 'basic'}
										<Info class="w-4 h-4" />
									{:else if tab.id === 'summary'}
										<AlignLeft class="w-4 h-4" />
									{:else if tab.id === 'identifiers'}
										<Fingerprint class="w-4 h-4" />
									{:else if tab.id === 'cover'}
										<Image class="w-4 h-4" />
									{:else if tab.id === 'dates'}
										<CalendarDays class="w-4 h-4" />
									{:else if tab.id === 'media'}
										<Tablet class="w-4 h-4" />
									{/if}
									<span class="hidden sm:inline">{tab.label}</span>
								</button>
							{/each}
						</div>
					</div>

					<!-- Tab Content -->
					<div class="flex-1 overflow-y-auto p-4 space-y-4" style="max-height: 60vh;">
						<!-- Basic Info Tab -->
						{#if activeTab === 'basic'}
							<div class="space-y-4">
								<!-- Quick Metadata Search -->
								<div class="p-3 rounded-lg bg-gradient-to-r from-blue-50 dark:from-blue-900/30 to-purple-50 dark:to-purple-900/30 border border-blue-200 dark:border-blue-800">
									<div class="flex items-center justify-between">
										<div class="flex items-center gap-2">
											<Database class="w-4 h-4 text-blue-600 dark:text-blue-400" />
											<span class="text-sm font-medium text-[var(--text-secondary)]">{t('bookEdit.quickFill')}</span>
										</div>
										<button
											type="button"
											onclick={() => showMetadataModal = true}
											class="px-3 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center gap-1.5 text-sm font-medium"
										>
											<Search class="w-3.5 h-3.5" />
											{t('bookEdit.searchMetadata')}
										</button>
									</div>
								</div>

								<!-- Title -->
								<div>
									<label for="title" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.title')} <span class="text-red-500">*</span></label>
									<input
										id="title"
										type="text"
										bind:value={title}
										required
										class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
									/>
								</div>

								<!-- Authors -->
								<div>
									<span class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.authors')}</span>
									<div class="space-y-2 mb-2">
										{#each selectedAuthors as author, index}
											<div class="flex items-center gap-2 p-2 bg-[var(--bg-primary)] rounded-lg border {index === 0 ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-900/30' : 'border-[var(--border-color)]'}">
												<span class="flex-1 font-medium text-sm">{author.name}</span>
												<select
													bind:value={selectedAuthors[index].role}
													class="text-xs bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded px-2 py-1"
												>
													{#each AUTHOR_ROLES as role}
														<option value={role}>{roleLabel(role)}</option>
													{/each}
												</select>
												{#if index === 0}
													<span class="text-xs bg-blue-600 text-white px-2 py-0.5 rounded">{t('bookEdit.primary')}</span>
												{/if}
												<button type="button" onclick={() => removeAuthor(author.id)} class="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded">
													<X class="w-4 h-4" />
												</button>
											</div>
										{/each}
									</div>
									<div class="flex gap-2">
										<div class="relative flex-1">
											<input
												type="text"
												placeholder={t('bookEdit.searchAuthors')}
												bind:value={authorSearch}
												onfocus={() => showAuthorDropdown = true}
												oninput={() => showAuthorDropdown = true}
												class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm"
											/>
											{#if showAuthorDropdown && (filteredAuthors.length > 0 || canCreateAuthor)}
												<div class="absolute z-20 w-full mt-1 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg shadow-lg max-h-48 overflow-y-auto">
													{#each filteredAuthors as author}
														<button
															type="button"
															class="w-full px-3 py-2 text-left hover:bg-[var(--bg-tertiary)] text-sm"
															onclick={() => addAuthor(author)}
														>
															{author.name}
														</button>
													{/each}
													{#if canCreateAuthor}
														<button
															type="button"
															class="w-full px-3 py-2 text-left hover:bg-green-50 dark:hover:bg-green-900/30 text-sm border-t border-[var(--border-subtle)] text-green-700 dark:text-green-400 font-medium flex items-center gap-2"
															onclick={createNewAuthor}
															disabled={creatingAuthor}
														>
															{#if creatingAuthor}
																<span class="animate-spin">⏳</span> {t('bookEdit.creating')}
															{:else}
																<Plus class="w-4 h-4" /> {t('bookEdit.createNamed', { name: authorSearch.trim() })}
															{/if}
														</button>
													{/if}
												</div>
											{/if}
										</div>
										<select bind:value={authorRole} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm">
											{#each AUTHOR_ROLES as role}
												<option value={role}>{roleLabel(role)}</option>
											{/each}
										</select>
									</div>
									<p class="text-xs text-[var(--text-muted)] mt-1">{t('bookModal.authorsHint')}</p>
								</div>

								<!-- Series -->
								<div>
									<span class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.series')}</span>
									<div class="space-y-2 mb-2">
										{#each selectedSeries as s, index}
											<div class="flex items-center gap-2 p-2 bg-[var(--bg-primary)] rounded-lg border {index === 0 ? 'border-green-300 dark:border-green-700 bg-green-50 dark:bg-green-900/30' : 'border-[var(--border-color)]'}">
												<span class="flex-1 font-medium text-sm">{s.title}</span>
												<input
													type="number"
													placeholder={t('bookModal.bookNumber')}
													step="0.5"
													bind:value={selectedSeries[index].bookNum}
													class="w-20 px-2 py-1 border border-[var(--border-color)] rounded text-sm bg-[var(--bg-secondary)]"
												/>
												<span class="text-[var(--text-muted)] text-sm">{t('bookModal.to')}</span>
												<input
													type="number"
													placeholder={t('bookModal.endNumber')}
													step="0.5"
													bind:value={selectedSeries[index].bookNumEnd}
													class="w-20 px-2 py-1 border border-[var(--border-color)] rounded text-sm bg-[var(--bg-secondary)]"
												/>
												{#if index === 0}
													<span class="text-xs bg-green-600 text-white px-2 py-0.5 rounded">{t('bookEdit.primary')}</span>
												{/if}
												<button type="button" onclick={() => removeSeries(s.id)} class="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded">
													<X class="w-4 h-4" />
												</button>
											</div>
										{/each}
									</div>
									<div class="flex gap-2">
										<div class="relative flex-1">
											<input
												type="text"
												placeholder={t('bookEdit.searchSeries')}
												bind:value={seriesSearch}
												onfocus={() => showSeriesDropdown = true}
												oninput={() => showSeriesDropdown = true}
												class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm"
											/>
											{#if showSeriesDropdown}
												<div class="absolute z-20 w-full mt-1 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg shadow-lg max-h-48 overflow-y-auto">
													{#each filteredSeries as s}
														<button
															type="button"
															class="w-full px-3 py-2 text-left hover:bg-[var(--bg-tertiary)] text-sm"
															onclick={() => addSeries(s)}
														>
															{s.title}
														</button>
													{/each}
													{#if canCreateSeries}
														<button
															type="button"
															class="w-full px-3 py-2 text-left hover:bg-green-50 dark:hover:bg-green-900/30 text-sm border-t border-[var(--border-subtle)] text-green-700 dark:text-green-400 font-medium flex items-center gap-2"
															onclick={createNewSeries}
															disabled={creatingSeries}
														>
															{#if creatingSeries}
																<span class="animate-spin">⏳</span> {t('bookEdit.creating')}
															{:else}
																<Plus class="w-4 h-4" /> {t('bookEdit.createNamed', { name: seriesSearch.trim() })}
															{/if}
														</button>
													{:else if filteredSeries.length === 0 && seriesSearch.trim().length === 0}
														<div class="px-3 py-2 text-sm text-[var(--text-muted)]">
															{t('bookEdit.seriesHint')}
														</div>
													{:else if filteredSeries.length === 0}
														<div class="px-3 py-2 text-sm text-[var(--text-muted)]">
															{t('bookEdit.noSeriesFound')}
														</div>
													{/if}
												</div>
											{/if}
										</div>
										<input
											type="number"
											placeholder={t('bookModal.bookNumber')}
											step="0.5"
											bind:value={seriesBookNum}
											class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-24 px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm"
										/>
									</div>
								</div>

								<!-- Narrator with create new option -->
								<div>
									<span class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.narrator')}</span>
									{#if selectedNarrator}
										<div class="flex items-center gap-2 p-2 bg-[var(--bg-primary)] rounded-lg border border-[var(--border-color)]">
											<span class="flex-1 text-sm">{selectedNarrator.name}</span>
											<button type="button" onclick={clearNarrator} class="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded">
												<X class="w-4 h-4" />
											</button>
										</div>
									{:else}
										<div class="relative">
											<input
												type="text"
												placeholder={t('bookEdit.searchNarrators')}
												bind:value={narratorSearch}
												onfocus={() => showNarratorDropdown = true}
												oninput={() => showNarratorDropdown = true}
												class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm"
											/>
											{#if showNarratorDropdown}
												<div class="absolute z-20 w-full mt-1 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg shadow-lg max-h-48 overflow-y-auto">
													{#each filteredNarrators as n}
														<button
															type="button"
															class="w-full px-3 py-2 text-left hover:bg-[var(--bg-tertiary)] text-sm"
															onclick={() => selectNarrator(n)}
														>
															{n.name}
														</button>
													{/each}
													{#if canCreateNarrator}
														<button
															type="button"
															class="w-full px-3 py-2 text-left hover:bg-green-50 dark:hover:bg-green-900/30 text-sm border-t border-[var(--border-subtle)] text-green-700 dark:text-green-400 font-medium flex items-center gap-2"
															onclick={createNewNarrator}
															disabled={creatingNarrator}
														>
															{#if creatingNarrator}
																<span class="animate-spin">⏳</span> {t('bookEdit.creating')}
															{:else}
																<Plus class="w-4 h-4" /> {t('bookEdit.createNamed', { name: narratorSearch.trim() })}
															{/if}
														</button>
													{:else if filteredNarrators.length === 0 && narratorSearch.trim().length === 0}
														<div class="px-3 py-2 text-sm text-[var(--text-muted)]">
															{t('bookEdit.narratorHint')}
														</div>
													{:else if filteredNarrators.length === 0}
														<div class="px-3 py-2 text-sm text-[var(--text-muted)]">
															{t('bookEdit.noNarratorsFound')}
														</div>
													{/if}
												</div>
											{/if}
										</div>
									{/if}
								</div>

								<!-- Main Details -->
								<div class="grid grid-cols-2 gap-4">
									<!-- Genre with create new option -->
									<div>
										<span class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.genre')}</span>
										{#if selectedGenre}
											<div class="flex items-center gap-2 p-2 bg-[var(--bg-primary)] rounded-lg border border-[var(--border-color)]">
												<span class="flex-1 text-sm">{selectedGenre.name}</span>
												<button type="button" onclick={clearGenre} class="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/30 rounded">
													<X class="w-4 h-4" />
												</button>
											</div>
										{:else}
											<div class="relative">
												<input
													type="text"
													placeholder={t('bookModal.searchGenres')}
													bind:value={genreSearch}
													onfocus={() => showGenreDropdown = true}
													oninput={() => showGenreDropdown = true}
													class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm"
												/>
												{#if showGenreDropdown && (filteredGenres.length > 0 || canCreateGenre)}
													<div class="absolute z-20 w-full mt-1 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg shadow-lg max-h-48 overflow-y-auto">
														{#each filteredGenres as g}
															<button
																type="button"
																class="w-full px-3 py-2 text-left hover:bg-[var(--bg-tertiary)] text-sm"
																onclick={() => selectGenre(g)}
															>
																{g.name}
															</button>
														{/each}
														{#if canCreateGenre}
															<button
																type="button"
																class="w-full px-3 py-2 text-left hover:bg-green-50 dark:hover:bg-green-900/30 text-sm border-t border-[var(--border-subtle)] text-green-700 dark:text-green-400 font-medium flex items-center gap-2"
																onclick={createNewGenre}
																disabled={creatingGenre}
															>
																{#if creatingGenre}
																	<span class="animate-spin">⏳</span> {t('bookEdit.creating')}
																{:else}
																	<Plus class="w-4 h-4" /> {t('bookEdit.createNamed', { name: genreSearch.trim() })}
																{/if}
															</button>
														{/if}
													</div>
												{/if}
											</div>
										{/if}
									</div>

									<div>
										<label for="formatId" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.format')}</label>
										<select id="formatId" bind:value={formatId} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm">
											<option value="">{t('bookModal.select')}</option>
											{#each options.formats as format}
												<option value={format.id.toString()}>{format.name}</option>
											{/each}
										</select>
									</div>
								</div>

								<!-- Publication Details -->
								<div class="grid grid-cols-2 md:grid-cols-4 gap-4">
									<div>
										<label for="publisher" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.publisher')}</label>
										<input id="publisher" type="text" bind:value={publisher} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
									</div>
									<div>
										<label for="publishYear" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.year')}</label>
										<input id="publishYear" type="number" min="1000" max="2100" bind:value={publishYear} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
									</div>
									<div>
										<label for="pageCount" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.pages')}</label>
										<input id="pageCount" type="number" bind:value={pageCount} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
									</div>
									<div>
										<label for="booksContained" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">
											{t('bookModal.booksContained')}
											<span class="text-xs text-[var(--text-muted)] font-normal">{t('bookModal.forStats')}</span>
										</label>
										<input id="booksContained" type="number" min="1" bind:value={booksContained} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" title={t('bookModal.booksContainedHint')} />
									</div>
									<div>
										<label for="language" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.language')}</label>
										<select id="language" bind:value={language} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm">
											{#each BOOK_LANGUAGES as lang}
												<option value={lang}>{languageLabel(lang)}</option>
											{/each}
										</select>
									</div>
								</div>

								<div class="grid grid-cols-2 gap-4">
									<div>
										<label for="edition" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookModal.edition')}</label>
										<input id="edition" type="text" bind:value={edition} placeholder={t('bookModal.editionPlaceholder')} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
									</div>
								</div>
							</div>
						{/if}

						<!-- Summary Tab -->
						{#if activeTab === 'summary'}
							<div class="space-y-4">
								<div>
									<label for="summary" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.bookSummary')}</label>
									<textarea
										id="summary"
										bind:value={summary}
										rows="10"
										placeholder={t('bookEdit.summaryPlaceholder')}
										class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg focus:ring-2 focus:ring-blue-500"
									></textarea>
								</div>
								<div>
									<label for="comments" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.personalNotes')}</label>
									<textarea
										id="comments"
										bind:value={comments}
										rows="5"
										placeholder={t('bookEdit.notesPlaceholder')}
										class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg focus:ring-2 focus:ring-blue-500"
									></textarea>
								</div>
							</div>
						{/if}

						<!-- Identifiers Tab -->
						{#if activeTab === 'identifiers'}
							<div class="space-y-6">
								<!-- Metadata Search -->
								<div class="p-4 border-2 border-blue-200 dark:border-blue-800 rounded-lg bg-gradient-to-r from-blue-50 dark:from-blue-900/30 to-purple-50 dark:to-purple-900/30">
									<h3 class="font-medium text-[var(--text-primary)] mb-2 flex items-center gap-2">
										<Database class="w-4 h-4 text-blue-600 dark:text-blue-400" />
										{t('bookEdit.metadataLookup')}
									</h3>
									<p class="text-sm text-[var(--text-secondary)] mb-3">
										{t('bookEdit.metadataLookupHint')}
									</p>

									<button
										type="button"
										onclick={() => showMetadataModal = true}
										class="w-full py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center justify-center gap-2 font-medium"
									>
										<Search class="w-4 h-4" />
										{t('bookEdit.searchProviders')}
									</button>
								</div>

								<!-- Identifier Fields -->
								<div>
									<h3 class="font-medium text-[var(--text-primary)] mb-3">{t('bookEdit.identifiers')}</h3>
									<div class="grid grid-cols-2 gap-4">
										<div>
											<label for="isbn13" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">ISBN-13</label>
											<input id="isbn13" type="text" bind:value={isbn13} placeholder="978-0-00-000000-0" class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
										</div>
										<div>
											<label for="isbn10" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">ISBN-10</label>
											<input id="isbn10" type="text" bind:value={isbn10} placeholder="0-00-000000-0" class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
										</div>
										<div>
											<label for="asin" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">ASIN</label>
											<input id="asin" type="text" bind:value={asin} placeholder="B000000000" class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
										</div>
										<div>
											<label for="goodreadsId" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">Goodreads ID</label>
											<input id="goodreadsId" type="text" bind:value={goodreadsId} placeholder="12345678" class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
										</div>
										<div class="col-span-2">
											<label for="googleBooksId" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">Google Books ID</label>
											<input id="googleBooksId" type="text" bind:value={googleBooksId} placeholder="abc123xyz" class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm" />
										</div>
									</div>
								</div>
							</div>
						{/if}

						<!-- Cover Image Tab -->
						{#if activeTab === 'cover'}
							<div class="space-y-6">
								<!-- Mobile cover preview -->
								<div class="md:hidden text-center mb-4">
									<img
										src={coverPreviewUrl || '/placeholder.png'}
										alt={t('bookEdit.coverPreview')}
										class="mx-auto max-h-48 rounded-lg shadow"
										onerror={(e) => { (e.currentTarget as HTMLImageElement).onerror = null; (e.currentTarget as HTMLImageElement).src = '/placeholder.png'; }}
									/>
								</div>

								<!-- External URL -->
								<div>
									<h3 class="font-medium text-[var(--text-primary)] mb-3 flex items-center gap-2">
										<Image class="w-4 h-4" />
										{t('bookEdit.externalUrl')}
									</h3>
									<p class="text-sm text-[var(--text-secondary)] mb-3">{t('bookModal.externalUrlHint')}</p>

									<div class="flex gap-2">
										<input
											type="url"
											placeholder="https://example.com/cover.jpg"
											bind:value={originalCoverUrl}
											class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] flex-1 px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm"
										/>
										<button
											type="button"
											onclick={downloadCover}
											disabled={downloadingCover || !originalCoverUrl}
											class="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2"
										>
											{#if downloadingCover}
												<Loader2 class="w-4 h-4 animate-spin" />
											{:else}
												<Download class="w-4 h-4" />
											{/if}
											{t('bookModal.download')}
										</button>
									</div>
									<p class="text-xs text-[var(--text-muted)] mt-1">{t('bookModal.downloadHint')}</p>
								</div>

								<!-- Current Status -->
								<div class="p-4 bg-[var(--bg-primary)] rounded-lg space-y-2">
									<h4 class="text-sm font-medium text-[var(--text-secondary)]">{t('bookModal.currentStatus')}</h4>
									<div class="text-sm">
										<p><span class="text-[var(--text-muted)]">{t('bookEdit.externalUrl')}:</span> {originalCoverUrl || t('bookEdit.notSet')}</p>
										<p><span class="text-[var(--text-muted)]">{t('bookEdit.localFile')}:</span> {coverImageUrl || t('bookModal.notDownloaded')}</p>
									</div>
								</div>

								<!-- Direct URL (fallback) -->
								<div>
									<label for="coverImageUrl" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookModal.localCoverPath')}</label>
									<input
										id="coverImageUrl"
										type="text"
										bind:value={coverImageUrl}
										placeholder="/covers/book-cover.jpg"
										class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg text-sm"
									/>
									<p class="text-xs text-[var(--text-muted)] mt-1">{t('bookModal.localCoverPathHint')}</p>
								</div>
							</div>
						{/if}

						<!-- Dates & Status Tab -->
						{#if activeTab === 'dates'}
							<div class="space-y-6">
								<div class="grid grid-cols-2 gap-4">
									<div>
										<label for="statusId" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.readingStatus')}</label>
										<select id="statusId" bind:value={statusId} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg">
											<option value="">{t('bookModal.select')}</option>
											{#each options.statuses as status}
												<option value={status.id.toString()}>{status.name}</option>
											{/each}
										</select>
									</div>

									<div>
										<label for="rating" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookEdit.rating')}</label>
										<input
											id="rating"
											type="number"
											min="0"
											max="5"
											step="0.5"
											bind:value={rating}
											placeholder="0-5"
											class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg"
										/>
									</div>
								</div>

								<div class="grid grid-cols-2 md:grid-cols-3 gap-4">
									<div>
										<label for="startReadingDate" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookModal.startedReading')}</label>
										<input id="startReadingDate" type="date" bind:value={startReadingDate} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg" />
									</div>
									<div>
										<CompletedDateInput
											id="completedDate"
											bind:value={completedDate}
											label={t('bookEdit.completed')}
											labelClass="text-sm font-medium text-[var(--text-secondary)]"
											class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg"
										/>
									</div>
									<div>
										<label for="releaseDate" class="block text-sm font-medium text-[var(--text-secondary)] mb-1">{t('bookModal.releaseDate')}</label>
										<ReleaseDateInput id="releaseDate" bind:value={releaseDate} class="bg-[var(--bg-tertiary)] text-[var(--text-primary)] w-full px-3 py-2 border border-[var(--border-color)] rounded-lg" />
									</div>
								</div>

								<!-- Tags -->
								{#if options.tags.length > 0}
									<div>
										<span class="block text-sm font-medium text-[var(--text-secondary)] mb-2">{t('bookEdit.tags')}</span>
										<div class="flex flex-wrap gap-2">
											{#each options.tags as tag}
												<button
													type="button"
													class="px-3 py-1.5 text-sm rounded-full transition-all border-2 {selectedTagIds.includes(tag.id) ? 'border-blue-500 shadow-sm' : 'border-transparent'}"
													style="background-color: {tag.color || '#6c757d'}30; color: {tag.color || '#6c757d'}"
													onclick={() => toggleTag(tag.id)}
												>
													{tag.name}
												</button>
											{/each}
										</div>
									</div>
								{/if}
							</div>
						{/if}

						<!-- Media Tab -->
						{#if activeTab === 'media'}
							<div class="space-y-6">
								{#if ebookPath}
									<div class="p-4 bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 rounded-lg">
										<div class="flex items-center justify-between flex-wrap gap-3">
											<div class="flex items-center gap-3">
												<BookMarked class="w-6 h-6 text-green-600 dark:text-green-400" />
												<div>
													<p class="font-medium text-green-900 dark:text-green-200">{t('bookEdit.ebookAttached')}</p>
													<p class="text-sm text-green-700 dark:text-green-400 break-all">{ebookPath}</p>
												</div>
											</div>
											<div class="flex gap-2">
												{#if currentMode !== 'add'}
													<a
														href="/reader/{book?.id}"
														class="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors"
													>
														{t('bookEdit.read')}
													</a>
												{/if}
												<button
													type="button"
													class="px-4 py-2 bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 rounded-lg hover:bg-red-200 dark:hover:bg-red-900/50 transition-colors"
													onclick={removeEbook}
												>
													{t('common.remove')}
												</button>
											</div>
										</div>
									</div>
								{:else}
									<!-- Upload zone -->
									{#if mode === 'add'}
										<div class="p-4 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 rounded-lg">
											<p class="text-amber-800 dark:text-amber-300 text-sm">
												<strong>{t('bookModal.note')}</strong> {t('bookModal.saveFirst')}
											</p>
										</div>
									{:else}
										<input
											type="file"
											accept=".epub,.pdf,.cbz"
											class="hidden"
											bind:this={ebookInputRef}
											onchange={handleEbookSelect}
										/>
										<button
											type="button"
											class="w-full border-2 border-dashed rounded-lg p-8 text-center transition-colors cursor-pointer {ebookDragOver ? 'border-blue-400 bg-blue-50 dark:bg-blue-900/30' : 'border-[var(--border-color)] hover:border-[var(--text-muted)]'}"
											ondragover={(e) => { e.preventDefault(); ebookDragOver = true; }}
											ondragleave={() => ebookDragOver = false}
											ondrop={handleEbookDrop}
											onclick={() => ebookInputRef?.click()}
											disabled={uploadingEbook}
										>
											{#if uploadingEbook}
												<Loader2 class="w-12 h-12 text-blue-500 dark:text-blue-400 mx-auto mb-3 animate-spin" />
												<p class="text-blue-600 dark:text-blue-400 font-medium">{t('bookEdit.uploading')}</p>
											{:else}
												<Tablet class="w-12 h-12 text-[var(--text-muted)] mx-auto mb-3" />
												<p class="text-[var(--text-secondary)] mb-2 font-medium">{t('bookEdit.noEbook')}</p>
												<p class="text-sm text-[var(--text-muted)] mb-4">{t('bookModal.dropEbook')}</p>
												<p class="text-xs text-[var(--text-muted)]">{t('bookModal.supportedFormats')}</p>
											{/if}
										</button>
									{/if}
								{/if}

								<!-- Reading progress info -->
								{#if ebookPath && book?.readingProgress}
									{@const progress = typeof book.readingProgress === 'string' ? JSON.parse(book.readingProgress) : book.readingProgress}
									<div class="p-4 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg">
										<div class="flex items-center justify-between">
											<div>
												<p class="text-sm font-medium text-blue-900 dark:text-blue-200">{t('bookModal.readingProgress')}</p>
												<p class="text-sm text-blue-700 dark:text-blue-300">{progress.chapter || t('bookModal.reading')}</p>
											</div>
											<div class="text-right">
												<p class="text-2xl font-bold text-blue-600 dark:text-blue-400">{Math.round(progress.percentage || 0)}%</p>
												<p class="text-xs text-blue-500 dark:text-blue-400">{t('bookModal.completedPercent')}</p>
											</div>
										</div>
										<!-- Progress bar -->
										<div class="mt-3 h-2 bg-blue-200 dark:bg-blue-800/50 rounded-full overflow-hidden">
											<div class="h-full bg-blue-600 transition-all" style="width: {progress.percentage || 0}%"></div>
										</div>
									</div>
								{/if}

								<div class="p-4 bg-[var(--bg-primary)] rounded-lg">
									<p class="text-sm text-[var(--text-secondary)]">
										{t('bookModal.readerHint')}
									</p>
								</div>

								<!-- Audiobookshelf Section -->
								{#if canLinkAbs && book}
									<div class="p-4 rounded-lg" style="background-color: var(--bg-secondary); border: 1px solid var(--border-color);">
										<h3 class="text-xs font-medium mb-3 flex items-center gap-2" style="color: var(--text-muted);">
											<Headphones class="w-3.5 h-3.5" />
											Audiobookshelf
										</h3>
										<AbsLinkSection
											bookId={book.id}
											{absItemId}
											absBaseUrl={absBaseUrl ?? ''}
											initialQuery={title}
											onChange={(id) => absItemId = id}
										/>
									</div>
								{/if}
							</div>
						{/if}
					</div>

					<!-- Form buttons -->
					<div class="flex justify-end gap-3 p-4 border-t border-[var(--border-color)] bg-[var(--bg-primary)]">
						<button
							type="button"
							class="px-4 py-2 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] rounded-lg transition-colors"
							onclick={() => currentMode === 'add' ? requestClose() : currentMode = 'view'}
						>
							{t('common.cancel')}
						</button>
						<button
							type="submit"
							disabled={saving || !title.trim() || !releaseDateValid || !completedDateValid}
							class="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center gap-2"
						>
							{#if saving}
								<Loader2 class="w-4 h-4 animate-spin" />
							{/if}
							{saving ? t('common.saving') : t('bookModal.saveBook')}
						</button>
					</div>
				</form>
			</div>
		</div>
	{/if}
</Modal>

<!-- Click outside handlers for dropdowns -->
{#if showAuthorDropdown || showSeriesDropdown || showNarratorDropdown || showGenreDropdown}
	<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
	<div
		class="fixed inset-0 z-10"
		onclick={closeDropdowns}
	></div>
{/if}

<!-- Metadata Search Modal -->
<MetadataSearchModal
	open={showMetadataModal}
	initialTitle={title}
	initialAuthor={selectedAuthors[0]?.name || ''}
	initialIsbn={isbn13 || isbn10 || ''}
	onClose={() => showMetadataModal = false}
	onApply={handleMetadataApply}
/>
