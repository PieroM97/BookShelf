<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import {
		Mic,
		Edit2,
		Trash2,
		Star,
		ArrowLeft,
		Globe,
		Calendar,
		MapPin,
		ExternalLink,
		Check,
		Pencil,
		Headphones,
		BookOpen,
		X
	} from '@lucide/svelte';
	import EntityShareActions from '#lib/components/bulk/EntityShareActions.svelte';
	import DynamicIcon from '#lib/components/ui/DynamicIcon.svelte';
	import { toasts } from '#lib/stores/toast.ts';
	import { formatDate } from '#lib/utils/date.ts';
	import { t, tp, currentLocale } from '#lib/i18n/index.ts';
	import { formatNumber, formatRating } from '#lib/i18n/numbers.ts';
	import { externalLink } from '#lib/utils/externalLink.ts';

	let { data } = $props();

	let deleting = $state(false);

	// Inline editing state
	let editingBio = $state(false);
	let editingNotes = $state(false);
	let savingBio = $state(false);
	let savingNotes = $state(false);
	let editingTags = $state(false);
	let togglingTag = $state<number | null>(null);

	// Keep a local copy of narrator tags for immediate UI updates
	// Follows the page when another narrator opens in it; adding or removing a tag overrides it locally
	let narratorTags = $derived(data.narratorTags);

	// Local editable copies
	let editBioValue = $state('');
	let editNotesValue = $state('');

	// Initialize edit values when editing starts
	function startEditBio() {
		editBioValue = data.narrator.bio || '';
		editingBio = true;
	}

	function startEditNotes() {
		editNotesValue = data.myNotes || '';
		editingNotes = true;
	}

	async function saveBio() {
		savingBio = true;
		try {
			const res = await fetch(`/api/narrators/${data.narrator.id}`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ name: data.narrator.name, bio: editBioValue })
			});
			if (res.ok) {
				toasts.success(t('entityDetail.bioSaved'));
				editingBio = false;
				invalidateAll();
			} else {
				const err = await res.json();
				toasts.error(err.message || t('entityDetail.bioFailed'));
			}
		} finally {
			savingBio = false;
		}
	}

	async function saveNotes() {
		savingNotes = true;
		try {
			// The caller's own notes, never the shared narrator row
			const res = await fetch(`/api/narrators/${data.narrator.id}/notes`, {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ notes: editNotesValue })
			});
			if (res.ok) {
				toasts.success(t('bookDetail.notesSaved'));
				editingNotes = false;
				invalidateAll();
			} else {
				const err = await res.json();
				toasts.error(err.message || t('bookDetail.notesFailed'));
			}
		} finally {
			savingNotes = false;
		}
	}

	function cancelBioEdit() {
		editingBio = false;
	}

	function cancelNotesEdit() {
		editingNotes = false;
	}

	async function toggleTag(tagId: number) {
		togglingTag = tagId;
		try {
			const res = await fetch(`/api/narrators/${data.narrator.id}/tags`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ tagId })
			});
			if (res.ok) {
				const result = await res.json();
				if (result.action === 'added') {
					const addedTag = data.options.tags.find(t => t.id === tagId);
					if (addedTag) {
						narratorTags = [...narratorTags, addedTag];
					}
					toasts.success(t('entityDetail.tagAdded'));
				} else {
					narratorTags = narratorTags.filter(t => t.id !== tagId);
					toasts.success(t('entityDetail.tagRemoved'));
				}
			} else {
				const err = await res.json();
				toasts.error(err.message || t('entityDetail.tagFailed'));
			}
		} finally {
			togglingTag = null;
		}
	}

	async function handleDelete() {
		if (!confirm(t('narratorModal.confirmDelete'))) {
			return;
		}
		deleting = true;
		try {
			const res = await fetch(`/api/narrators/${data.narrator.id}`, {
				method: 'DELETE'
			});
			if (res.ok) {
				toasts.success(t('narratorDetail.deleted'));
				goto('/narrators');
			} else {
				const err = await res.json();
				toasts.error(err.message || t('narratorModal.deleteFailed'));
			}
		} finally {
			deleting = false;
		}
	}
</script>

<svelte:head>
	<title>{data.narrator.name} - BookShelf</title>
</svelte:head>

<div class="page-container">
	<!-- Back navigation -->
	<button type="button" onclick={() => history.back()} class="back-link">
		<ArrowLeft class="w-4 h-4" />
		{t('common.back')}
	</button>

	<!-- Header section -->
	<div class="narrator-header">
		<div class="header-left">
			{#if data.narrator.photoUrl}
				<img src={data.narrator.photoUrl} alt={data.narrator.name} class="narrator-photo" />
			{:else}
				<div class="narrator-photo-placeholder">
					<Mic class="w-12 h-12" />
				</div>
			{/if}
			<div class="header-info">
				<h1 class="narrator-name">{data.narrator.name}</h1>
				<div class="narrator-meta">
					{#if data.narrator.birthPlace}
						<span class="meta-item">
							<MapPin class="w-3.5 h-3.5" />
							{data.narrator.birthPlace}
						</span>
					{/if}
					{#if data.narrator.birthDate}
						<span class="meta-item">
							<Calendar class="w-3.5 h-3.5" />
							{t('entityDetail.born', { date: formatDate(data.narrator.birthDate, 'long', currentLocale()) })}
							{#if data.narrator.deathDate}
								– {t('entityDetail.died', { date: formatDate(data.narrator.deathDate, 'long', currentLocale()) })}
							{/if}
						</span>
					{/if}
				</div>
				<div class="narrator-links">
					{#if data.narrator.website}
						<a href={externalLink(data.narrator.website)} target="_blank" rel="noopener noreferrer" class="narrator-link">
							<Globe class="w-3.5 h-3.5" />
							{t('person.website')}
							<ExternalLink class="w-3 h-3" />
						</a>
					{/if}
					{#if data.narrator.wikipediaUrl}
						<a href={externalLink(data.narrator.wikipediaUrl)} target="_blank" rel="noopener noreferrer" class="narrator-link">
							<span class="font-serif font-bold leading-none" style="font-size: 12px;" aria-hidden="true">W</span>
							Wikipedia
							<ExternalLink class="w-3 h-3" />
						</a>
					{/if}
				</div>
			</div>
		</div>
		{#if data.canEdit || (data.publicLibraryEnabled && (data.shareable > 0 || data.unshareable > 0))}
		<div class="header-actions">
			<EntityShareActions
				kind="narrator"
				entityId={data.narrator.id}
				enabled={data.publicLibraryEnabled}
				shareable={data.shareable}
				unshareable={data.unshareable}
			/>
			{#if data.canEdit}
			<a href="/narrators/{data.narrator.id}/edit" class="btn-secondary">
				<Edit2 class="w-4 h-4" />
				{t('common.edit')}
			</a>
			<button
				type="button"
				class="btn-danger"
				onclick={handleDelete}
				disabled={deleting}
			>
				<Trash2 class="w-4 h-4" />
				{t('common.delete')}
			</button>
			{/if}
		</div>
		{/if}
	</div>

	<!-- Compact Stats Bar -->
	<div class="stats-bar">
		<div class="progress-row">
			<div class="progress-stats">
				<span class="stat-inline">
					<Headphones class="w-3.5 h-3.5" />
					<strong>{data.narrator.bookCount}</strong> {tp('entityDetail.booksNoun', data.narrator.bookCount)}
				</span>
				{#if data.narrator.avgRating}
					<span class="stat-inline rating">
						<Star class="w-3.5 h-3.5" style="fill: #f59e0b; color: #f59e0b;" />
						{formatRating(data.narrator.avgRating)}
					</span>
				{/if}
			</div>
		</div>
	</div>

	<!-- Bio, Notes & Tags in a compact grid -->
	<div class="details-grid">
		<!-- Biography -->
		<div class="detail-card">
			<div class="detail-header">
				<h3 class="detail-title">{t('person.biography')}</h3>
				{#if data.canEdit && !editingBio}
					<button type="button" class="edit-icon-btn" onclick={startEditBio} title={t('common.edit')} aria-label={t('common.edit')}>
						<Pencil class="w-3 h-3" />
					</button>
				{/if}
			</div>
			{#if editingBio}
				<div class="inline-edit">
					<textarea
						class="edit-textarea"
						bind:value={editBioValue}
						placeholder={t('entityDetail.addBio')}
						rows="3"
					></textarea>
					<div class="edit-actions">
						<button type="button" class="btn-save-sm" onclick={saveBio} disabled={savingBio}>
							<Check class="w-3 h-3" />
							{savingBio ? t('common.saving') : t('common.save')}
						</button>
						<button type="button" class="btn-cancel-sm" onclick={cancelBioEdit} disabled={savingBio}>
							{t('common.cancel')}
						</button>
					</div>
				</div>
			{:else if data.canEdit}
				<button type="button" class="detail-content-btn" onclick={startEditBio}>
					{#if data.narrator.bio}
						<span class="detail-text">{data.narrator.bio}</span>
					{:else}
						<span class="detail-placeholder">{t('entityDetail.clickToAdd')}</span>
					{/if}
				</button>
			{:else if data.narrator.bio}
				<span class="detail-text">{data.narrator.bio}</span>
			{:else}
				<span class="detail-placeholder">{t('entityDetail.noBio')}</span>
			{/if}
		</div>

		<!-- My notes: the viewer's own, nobody else sees them -->
		{#if data.canWriteNotes}
		<div class="detail-card">
			<div class="detail-header">
				<h3 class="detail-title">{t('entityDetail.notes')}</h3>
				{#if !editingNotes}
					<button type="button" class="edit-icon-btn" onclick={startEditNotes} title={t('common.edit')} aria-label={t('common.edit')}>
						<Pencil class="w-3 h-3" />
					</button>
				{/if}
			</div>
			{#if editingNotes}
				<div class="inline-edit">
					<textarea
						class="edit-textarea"
						bind:value={editNotesValue}
						placeholder={t('entityDetail.addNotes')}
						rows="3"
					></textarea>
					<div class="edit-actions">
						<button type="button" class="btn-save-sm" onclick={saveNotes} disabled={savingNotes}>
							<Check class="w-3 h-3" />
							{savingNotes ? t('common.saving') : t('common.save')}
						</button>
						<button type="button" class="btn-cancel-sm" onclick={cancelNotesEdit} disabled={savingNotes}>
							{t('common.cancel')}
						</button>
					</div>
				</div>
			{:else}
				<button type="button" class="detail-content-btn" onclick={startEditNotes}>
					{#if data.myNotes}
						<span class="detail-text">{data.myNotes}</span>
					{:else}
						<span class="detail-placeholder">{t('entityDetail.clickToAdd')}</span>
					{/if}
				</button>
			{/if}
		</div>
		{/if}

		<!-- Tags -->
		<div class="detail-card detail-card-wide">
			<div class="detail-header">
				<h3 class="detail-title">{t('entityDetail.tags')}</h3>
				{#if data.canEdit}
				<button type="button" class="edit-icon-btn" onclick={() => editingTags = !editingTags} title={editingTags ? t('entityDetail.done') : t('entityDetail.editTags')} aria-label={editingTags ? t('entityDetail.done') : t('entityDetail.editTags')}>
					{#if editingTags}
						<Check class="w-3 h-3" />
					{:else}
						<Pencil class="w-3 h-3" />
					{/if}
				</button>
				{/if}
			</div>
			<div class="tags-display">
				{#if data.canEdit && editingTags}
					<!-- Show all tags with toggle buttons -->
					<div class="tags-edit-grid">
						{#each data.options.tags as tag (tag.id)}
							{@const isSelected = narratorTags.some(t => t.id === tag.id)}
							<button
								type="button"
								class="tag-toggle"
								class:selected={isSelected}
								disabled={togglingTag === tag.id}
								onclick={() => toggleTag(tag.id)}
								style="--tag-color: {tag.color || '#6c757d'}"
							>
								{#if tag.icon}
									<DynamicIcon icon={tag.icon} size={12} />
								{:else}
									<span class="tag-dot" style="background-color: {tag.color || '#6c757d'}"></span>
								{/if}
								{tag.name}
								{#if isSelected}
									<X class="w-3 h-3 remove-icon" />
								{/if}
							</button>
						{/each}
					</div>
				{:else}
					<!-- Show current tags -->
					{#if narratorTags.length > 0}
						<div class="tags-list">
							{#each narratorTags as tag (tag.id)}
								<a href="/narrators?tag={tag.id}" class="narrator-tag" style="--tag-color: {tag.color || '#6c757d'}">
									{#if tag.icon}
										<DynamicIcon icon={tag.icon} size={12} />
									{:else}
										<span class="tag-dot" style="background-color: {tag.color || '#6c757d'}"></span>
									{/if}
									{tag.name}
								</a>
							{/each}
						</div>
					{:else if data.canEdit}
						<button type="button" class="detail-content-btn" onclick={() => editingTags = true}>
							<span class="detail-placeholder">{t('entityDetail.clickToAddTags')}</span>
						</button>
					{:else}
						<span class="detail-placeholder">{t('entityDetail.noTags')}</span>
					{/if}
				{/if}
			</div>
		</div>
	</div>

	<!-- Books Section -->
	<div class="audiobooks-section">
		<div class="audiobooks-header">
			<h2 class="section-title">
				<BookOpen class="w-5 h-5" />
				{t('entityDetail.books', { count: data.books.length })}
			</h2>
		</div>

		{#if data.books.length > 0}
			<div class="audiobooks-grid">
				{#each data.books as book (book.id)}
					<a href="/books/{book.id}" class="audiobook-card">
						{#if book.coverImageUrl}
							<img
								src={book.coverImageUrl}
								alt={book.title}
								class="audiobook-cover"
							/>
						{:else}
							<div class="audiobook-cover-placeholder">
								<BookOpen class="w-8 h-8" />
							</div>
						{/if}
						<div class="audiobook-title">{book.title}</div>
						{#if book.rating}
							<div class="book-rating">
								<Star class="w-3 h-3" style="color: #fbbf24; fill: #fbbf24;" />
								<span>{formatNumber(book.rating)}</span>
							</div>
						{/if}
					</a>
				{/each}
			</div>
		{:else}
			<div class="empty-state">
				<BookOpen class="w-12 h-12" />
				<p>{t('narratorDetail.noBooks')}</p>
			</div>
		{/if}
	</div>
</div>

<style>
	.page-container {
		max-width: 1400px;
		margin: 0 auto;
		padding: 1rem 1rem 2rem;
	}

	.back-link {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		color: var(--text-muted);
		text-decoration: none;
		font-size: 0.8rem;
		margin-bottom: 0.75rem;
		transition: color 0.2s;
		background: none;
		border: none;
		padding: 0;
		cursor: pointer;
	}

	.back-link:hover {
		color: var(--accent);
	}

	/* Header */
	.narrator-header {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-bottom: 1rem;
	}

	@media (min-width: 640px) {
		.narrator-header {
			flex-direction: row;
			align-items: flex-start;
			justify-content: space-between;
		}
	}

	.header-left {
		display: flex;
		gap: 1rem;
		align-items: flex-start;
	}

	.narrator-photo {
		width: 5rem;
		height: 5rem;
		border-radius: 0.5rem;
		object-fit: cover;
		flex-shrink: 0;
	}

	.narrator-photo-placeholder {
		width: 5rem;
		height: 5rem;
		border-radius: 0.5rem;
		background-color: var(--bg-tertiary);
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.header-info {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.narrator-name {
		font-size: 1.5rem;
		font-weight: 700;
		color: var(--text-primary);
		line-height: 1.2;
	}

	.narrator-meta {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.meta-item {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.narrator-links {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.25rem;
	}

	.narrator-link {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.75rem;
		color: var(--accent);
		text-decoration: none;
		padding: 0.2rem 0.4rem;
		border-radius: 0.25rem;
		background-color: color-mix(in srgb, var(--accent) 10%, transparent);
		transition: background-color 0.2s;
	}

	.narrator-link:hover {
		background-color: color-mix(in srgb, var(--accent) 20%, transparent);
	}

	.header-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.btn-secondary,
	.btn-danger {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem 1rem;
		border-radius: 0.5rem;
		font-weight: 500;
		font-size: 0.875rem;
		cursor: pointer;
		transition: all 0.2s;
		text-decoration: none;
		border: none;
	}

	.btn-secondary {
		background-color: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
	}

	.btn-secondary:hover {
		background-color: var(--bg-hover);
	}

	.btn-danger {
		background-color: transparent;
		color: var(--error, #ef4444);
		border: 1px solid var(--error, #ef4444);
	}

	.btn-danger:hover {
		background-color: rgba(239, 68, 68, 0.1);
	}



	/* Compact Stats Bar */
	.stats-bar {
		background-color: var(--bg-secondary);
		border-radius: 0.5rem;
		border: 1px solid var(--border-color);
		padding: 0.75rem 1rem;
		margin-bottom: 1rem;
	}

	.progress-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.progress-stats {
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.stat-inline {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.875rem;
		color: var(--text-secondary);
	}

	.stat-inline strong {
		color: var(--text-primary);
	}

	.stat-inline.rating {
		color: #f59e0b;
		font-weight: 600;
	}

	/* Details Grid - Compact layout for Bio, Notes, Tags */
	.details-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 1rem;
		margin-bottom: 1.5rem;
	}

	@media (max-width: 900px) {
		.details-grid {
			grid-template-columns: 1fr 1fr;
		}
		.detail-card-wide {
			grid-column: span 2;
		}
	}

	@media (max-width: 600px) {
		.details-grid {
			grid-template-columns: 1fr;
		}
		.detail-card-wide {
			grid-column: span 1;
		}
	}

	.detail-card {
		background-color: var(--bg-secondary);
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		padding: 0.75rem;
	}

	.detail-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.5rem;
	}

	.detail-title {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-muted);
		text-transform: uppercase;
		letter-spacing: 0.05em;
		margin: 0;
	}

	.edit-icon-btn {
		background: transparent;
		border: none;
		color: var(--text-muted);
		cursor: pointer;
		padding: 0.25rem;
		border-radius: 0.25rem;
		transition: all 0.2s;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.edit-icon-btn:hover {
		color: var(--accent);
		background-color: var(--bg-tertiary);
	}

	.detail-content-btn {
		width: 100%;
		text-align: left;
		background: none;
		border: none;
		cursor: pointer;
		padding: 0;
	}

	.detail-text {
		display: block;
		color: var(--text-secondary);
		font-size: 0.875rem;
		line-height: 1.5;
		white-space: pre-wrap;
		max-height: 4.5em;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.detail-placeholder {
		color: var(--text-muted);
		font-style: italic;
		font-size: 0.875rem;
	}

	/* Inline Edit - Compact */
	.inline-edit {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.edit-textarea {
		width: 100%;
		padding: 0.5rem;
		background-color: var(--bg-tertiary);
		border: 1px solid var(--accent);
		border-radius: 0.375rem;
		color: var(--text-primary);
		font-family: inherit;
		font-size: 0.875rem;
		line-height: 1.5;
		resize: vertical;
	}

	.edit-textarea:focus {
		outline: none;
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 15%, transparent);
	}

	.edit-textarea::placeholder {
		color: var(--text-muted);
	}

	.edit-actions {
		display: flex;
		gap: 0.375rem;
	}

	.btn-save-sm,
	.btn-cancel-sm {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.25rem 0.5rem;
		border-radius: 0.375rem;
		font-weight: 500;
		font-size: 0.75rem;
		cursor: pointer;
		transition: all 0.2s;
		border: none;
	}

	.btn-save-sm {
		background-color: var(--success, #10b981);
		color: white;
	}

	.btn-save-sm:hover:not(:disabled) {
		opacity: 0.9;
	}

	.btn-save-sm:disabled,
	.btn-cancel-sm:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.btn-cancel-sm {
		background-color: var(--bg-tertiary);
		color: var(--text-muted);
	}

	.btn-cancel-sm:hover:not(:disabled) {
		color: var(--text-primary);
	}

	/* Audiobooks Section */
	.audiobooks-section {
		margin-top: 1rem;
	}

	.audiobooks-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 0.75rem;
	}

	.audiobooks-header .section-title {
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
		margin: 0;
		display: flex;
		align-items: center;
		gap: 0.375rem;
	}

	.audiobooks-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 1rem;
	}

	@media (min-width: 640px) {
		.audiobooks-grid {
			grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
		}
	}

	.audiobook-card {
		background: none;
		border: none;
		cursor: pointer;
		text-align: left;
		padding: 0;
		transition: transform 0.2s;
	}

	.audiobook-card:hover {
		transform: translateY(-2px);
	}

	.audiobook-cover {
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: 0.5rem;
		background-color: var(--bg-tertiary);
	}

	.audiobook-cover-placeholder {
		width: 100%;
		aspect-ratio: 1;
		border-radius: 0.5rem;
		background-color: var(--bg-tertiary);
		display: flex;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
	}

	.audiobook-title {
		margin-top: 0.5rem;
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--text-primary);
		line-height: 1.3;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.book-rating {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.75rem;
		color: var(--text-muted);
		margin-top: 0.25rem;
	}

	/* Empty State */
	.empty-state {
		text-align: center;
		padding: 3rem;
		color: var(--text-muted);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1rem;
	}

	.empty-state p {
		margin: 0;
	}

	/* Tags */
	.tags-display {
		min-height: 1.5rem;
	}

	.tags-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}

	.narrator-tag {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.2rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--tag-color);
		background-color: color-mix(in srgb, var(--tag-color) 15%, transparent);
		text-decoration: none;
		transition: all 0.2s;
	}

	.narrator-tag:hover {
		background-color: color-mix(in srgb, var(--tag-color) 25%, transparent);
	}

	.tag-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		flex-shrink: 0;
	}

	.tags-edit-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}

	.tag-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		padding: 0.25rem 0.5rem;
		border-radius: 0.375rem;
		font-size: 0.75rem;
		font-weight: 500;
		cursor: pointer;
		border: 1px solid var(--border-color);
		background-color: var(--bg-tertiary);
		color: var(--text-secondary);
		transition: all 0.2s;
	}

	.tag-toggle:hover:not(:disabled) {
		border-color: var(--tag-color);
		background-color: color-mix(in srgb, var(--tag-color) 10%, transparent);
	}

	.tag-toggle.selected {
		border-color: var(--tag-color);
		background-color: color-mix(in srgb, var(--tag-color) 20%, transparent);
		color: var(--tag-color);
	}

	.tag-toggle:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}


</style>
