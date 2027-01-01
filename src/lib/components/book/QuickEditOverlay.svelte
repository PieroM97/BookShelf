<script lang="ts">
	import { Check } from '@lucide/svelte';
	import DynamicIcon from '#lib/components/ui/DynamicIcon.svelte';
	import StarRating from '#lib/components/ui/StarRating.svelte';
	import { t } from '#lib/i18n/index.ts';

	interface Status {
		id: number;
		name: string;
		color: string | null;
		icon: string | null;
	}

	let {
		bookId,
		currentRating = null,
		currentStatusId = null,
		statuses = [],
		onRatingChange,
		onStatusChange,
		onClose
	}: {
		bookId: number;
		currentRating?: number | null;
		currentStatusId?: number | null;
		statuses: Status[];
		/** null removes the rating (clicking the current one again) */
		onRatingChange: (bookId: number, rating: number | null) => Promise<void>;
		onStatusChange: (bookId: number, statusId: number) => Promise<void>;
		onClose: () => void;
	} = $props();

	let saving = $state(false);

	async function handleRating(rating: number | null) {
		if (saving) return;
		saving = true;
		try {
			await onRatingChange(bookId, rating);
		} finally {
			saving = false;
		}
	}

	async function handleStatus(statusId: number) {
		if (saving || statusId === currentStatusId) return;
		saving = true;
		try {
			await onStatusChange(bookId, statusId);
		} finally {
			saving = false;
		}
	}

	function handleOverlayClick(e: MouseEvent) {
		e.stopPropagation();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			onClose();
		}
	}
</script>

<div
	class="absolute inset-0 bg-black/80 flex flex-col items-center p-2 z-10 rounded-t-lg overflow-y-auto"
	style="justify-content: safe center;"
	onclick={handleOverlayClick}
	onkeydown={handleKeydown}
	role="dialog"
	aria-label={t('quickEdit.dialogLabel')}
	tabindex="-1"
>
	<!-- Star Rating -->
	<!-- Sized to fit the narrowest card; the half stars already say the value -->
	<div class="mb-3 shrink-0" style="--star-empty-color: #9ca3af;">
		<StarRating value={currentRating} size={20} onChange={handleRating} />
	</div>

	<!-- Status Buttons -->
	<div class="flex flex-wrap justify-center gap-1 max-w-full">
		{#each statuses.slice(0, 6) as status}
			<button
				type="button"
				class="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium transition-all disabled:opacity-50"
				style="background-color: {status.id === currentStatusId ? status.color || '#6c757d' : 'rgba(255,255,255,0.1)'}; color: {status.id === currentStatusId ? 'white' : '#ccc'};"
				disabled={saving}
				onclick={() => handleStatus(status.id)}
				title={status.name}
			>
				{#if status.icon}
					<DynamicIcon icon={status.icon} size={10} />
				{/if}
				<span class="truncate max-w-[60px]">{status.name}</span>
				{#if status.id === currentStatusId}
					<Check class="w-3 h-3" />
				{/if}
			</button>
		{/each}
	</div>

	<!-- Close hint -->
	<p class="text-gray-400 text-[9px] mt-2">{t('quickEdit.clickOutside')}</p>
</div>
