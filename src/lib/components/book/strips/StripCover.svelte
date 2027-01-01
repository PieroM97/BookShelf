<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { StripBook } from '#lib/types/index.ts';
	import DynamicIcon from '#lib/components/ui/DynamicIcon.svelte';
	import { t } from '#lib/i18n/index.ts';

	let {
		href,
		external = false,
		cover,
		title,
		subtitle = null,
		status = null,
		dim = false,
		ghost = false,
		badge = null,
		numLabel = null,
		current = false,
		action
	}: {
		href: string;
		/** An outside page (Audible): opens in a new tab */
		external?: boolean;
		cover: string | null;
		title: string;
		subtitle?: string | null;
		/** The viewer's own status */
		status?: StripBook['status'];
		/** Read or DNF */
		dim?: boolean;
		/** A volume missing from the library */
		ghost?: boolean;
		badge?: { label: string; tone: 'current' | 'next' } | null;
		/** The volume's number in the series */
		numLabel?: string | null;
		/** Marks the tile the series strip scrolls into view */
		current?: boolean;
		/** A button over the cover (add a missing volume) */
		action?: Snippet;
	} = $props();

	function fallback(e: Event) {
		const img = e.currentTarget as HTMLImageElement;
		img.onerror = null;
		img.src = '/placeholder.png';
	}
</script>

<div class="tile" class:dim class:ghost data-current={current ? '' : undefined}>
	<a
		{href}
		target={external ? '_blank' : undefined}
		rel={external ? 'noopener noreferrer' : undefined}
		class="group block"
		title={subtitle ? `${title} · ${subtitle}` : title}
	>
		<div class="cover" class:is-current={current}>
			{#if cover}
				<img src={cover} alt="" class="absolute inset-0 w-full h-full object-cover blur-xl scale-110 opacity-60" loading="lazy" aria-hidden="true" referrerpolicy="no-referrer" />
			{/if}
			<img
				src={cover || '/placeholder.png'}
				alt={title}
				class="relative w-full h-full object-contain group-hover:scale-105 transition-transform drop-shadow-md"
				loading="lazy"
				referrerpolicy="no-referrer"
				onerror={fallback}
			/>
			{#if badge}
				<span class="badge {badge.tone}">{badge.label}</span>
			{/if}
			{#if numLabel}
				<span class="num">#{numLabel}</span>
			{/if}
		</div>
		{#if status}
			<div class="status" style="background-color: {status.color || '#6c757d'}">
				{#if status.icon}<DynamicIcon icon={status.icon} size={9} />{/if}
				<span class="truncate">{status.name}</span>
			</div>
		{:else if ghost}
			<div class="status missing">{t('strips.notInLibrary')}</div>
		{/if}
		<p class="mt-1 font-medium text-xs line-clamp-2" style="color: var(--text-primary);">{title}</p>
		{#if subtitle}
			<p class="text-[10px] mt-0.5 truncate" style="color: var(--text-muted);">{subtitle}</p>
		{/if}
	</a>
	{#if action}
		<div class="action">{@render action()}</div>
	{/if}
</div>

<style>
	.tile {
		position: relative;
		flex: 0 0 auto;
		width: 6.5rem;
		scroll-snap-align: start;
	}
	.cover {
		position: relative;
		aspect-ratio: 2 / 3;
		overflow: hidden;
		border-radius: 0.5rem;
		background-color: var(--bg-tertiary);
	}
	.cover.is-current {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.dim .cover,
	.dim .status {
		opacity: 0.55;
	}
	.ghost .cover {
		border: 1px dashed var(--border-color);
	}
	.ghost .cover img {
		opacity: 0.45;
		filter: grayscale(0.6);
	}
	.badge {
		position: absolute;
		top: 0.3rem;
		left: 0.3rem;
		padding: 0.05rem 0.4rem;
		border-radius: 9999px;
		font-size: 0.6rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.03em;
		color: white;
	}
	.badge.current {
		background-color: var(--text-muted);
	}
	.badge.next {
		background-color: var(--accent);
	}
	.num {
		position: absolute;
		top: 0.3rem;
		right: 0.3rem;
		padding: 0.05rem 0.35rem;
		border-radius: 0.25rem;
		font-size: 0.6rem;
		font-weight: 600;
		color: white;
		background-color: rgb(0 0 0 / 0.55);
	}
	.status {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.2rem;
		margin-top: 0.25rem;
		padding: 0.1rem 0.25rem;
		border-radius: 0.25rem;
		font-size: 0.6rem;
		font-weight: 600;
		text-transform: uppercase;
		color: white;
	}
	.status.missing {
		color: var(--text-muted);
		background-color: var(--bg-tertiary);
		text-transform: none;
	}
	.action {
		position: absolute;
		right: 0.3rem;
		/* Bottom corner of the 2:3 cover */
		top: calc(6.5rem * 1.5 - 2.1rem);
	}
</style>
