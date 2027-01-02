<script lang="ts">
	import { onMount } from 'svelte';
	import { toLocalDate, toInputDate } from '#lib/utils/date.ts';
	import { ChevronLeft, ChevronRight, Flame, BookOpen, Clock } from '@lucide/svelte';
	import { t, tp, currentLocale, type MessageKey } from '#lib/i18n/index.ts';

	interface DayActivity {
		date: string;
		totalMinutes: number;
		sessionCount: number;
		booksRead: number[];
		readingMinutes?: number;
		listeningMinutes?: number;
		/** Estimated from the books' reading dates: already in readingMinutes */
		estimatedMinutes?: number;
		estimatedBooks?: Array<{ bookId: number; title: string; pagesPerDay: number | null; minutes: number }>;
	}

	type HeatmapSource = 'all' | 'books' | 'listening';

	interface HeatmapData {
		days: DayActivity[];
		totalMinutes: number;
		totalSessions: number;
		longestStreak: number;
		currentStreak: number;
		source?: HeatmapSource;
		listeningAvailable?: boolean;
		listeningError?: string;
		estimatedDays?: number;
	}

	const SOURCE_STORAGE_KEY = 'heatmapSource';
	// Estimated books listed in a day's tooltip before "+N more books"
	const TOOLTIP_BOOKS = 5;
	const sourceOptions = $derived<Array<{ value: HeatmapSource; label: string }>>([
		{ value: 'all', label: t('heatmap.all') },
		{ value: 'books', label: t('heatmap.books') },
		{ value: 'listening', label: t('heatmap.listening') }
	]);
	const sourceTotal: Record<HeatmapSource, MessageKey> = {
		all: 'heatmap.totalAll',
		books: 'heatmap.totalBooks',
		listening: 'heatmap.totalListening'
	};

	interface Props {
		initialYear?: number;
	}

	let { initialYear = new Date().getFullYear() }: Props = $props();

	let year = $state(initialYear);
	let loading = $state(true);
	let heatmapData = $state<HeatmapData | null>(null);
	let hoveredDay = $state<DayActivity | null>(null);
	let tooltipPosition = $state({ x: 0, y: 0 });
	// null until the server resolves the default (All when ABS is configured, Books otherwise)
	let source = $state<HeatmapSource | null>(null);
	let ready = $state(false);

	// Plain (non-reactive) bookkeeping for the fetch effect
	let requestSeq = 0;
	let lastFetchKey = '';

	// Hide the toggle entirely when ABS isn't configured; keep it (with a note) when ABS is unreachable
	let showSourceToggle = $derived(
		!!heatmapData && (heatmapData.listeningAvailable === true || !!heatmapData.listeningError)
	);
	let listeningNote = $derived(
		heatmapData?.listeningError
			? heatmapData.listeningError === 'truncated'
				? t('heatmap.listeningTruncated')
				: t('heatmap.listeningUnavailable')
			: null
	);
	let activeSource = $derived<HeatmapSource>(source ?? heatmapData?.source ?? 'books');

	// Generate calendar grid
	let calendarWeeks = $derived(generateCalendarWeeks(year, heatmapData?.days || []));

	// Short month and weekday names in the interface language, capitalized ("Jan", "Gen")
	function shortNames(count: number, options: Intl.DateTimeFormatOptions, date: (i: number) => Date): string[] {
		const format = new Intl.DateTimeFormat(currentLocale(), { ...options, timeZone: 'UTC' });
		return Array.from({ length: count }, (_, i) => {
			const name = format.format(date(i));
			return name.charAt(0).toUpperCase() + name.slice(1);
		});
	}
	const monthNames = $derived(shortNames(12, { month: 'short' }, (i) => new Date(Date.UTC(2000, i, 1))));
	// Sunday first, like the grid (5 January 2025 was a Sunday)
	const dayNames = $derived(shortNames(7, { weekday: 'short' }, (i) => new Date(Date.UTC(2025, 0, 5 + i))));

	// Fetch heatmap data; a newer request always wins over an older one
	async function fetchData(fetchYear: number, fetchSource: HeatmapSource | null) {
		const seq = ++requestSeq;
		loading = true;
		try {
			const res = await fetch(
				`/api/reading-sessions?type=heatmap&year=${fetchYear}&source=${fetchSource ?? 'auto'}`
			);
			const data: HeatmapData = await res.json();
			if (seq !== requestSeq) return;

			// Stored preference no longer possible (ABS turned off): fall back to Books
			if (fetchSource && fetchSource !== 'books' && !data.listeningAvailable && !data.listeningError) {
				localStorage.removeItem(SOURCE_STORAGE_KEY);
				source = 'books';
				return;
			}

			heatmapData = data;
			if (!fetchSource && data.source) {
				// Adopt the server-resolved default without triggering a second fetch
				lastFetchKey = `${fetchYear}|${data.source}`;
				source = data.source;
			}
		} catch (err) {
			if (seq !== requestSeq) return;
			console.error('Failed to fetch heatmap data:', err);
		}
		loading = false;
	}

	function selectSource(value: HeatmapSource) {
		localStorage.setItem(SOURCE_STORAGE_KEY, value);
		source = value;
	}

	// Generate week-based calendar grid for the year
	function generateCalendarWeeks(
		year: number,
		days: DayActivity[]
	): Array<Array<{ date: string; activity: DayActivity | null; isCurrentMonth: boolean }>> {
		const dayMap = new Map(days.map((d) => [d.date, d]));
		const weeks: Array<
			Array<{ date: string; activity: DayActivity | null; isCurrentMonth: boolean }>
		> = [];

		// Start from Jan 1 of the year
		const startDate = new Date(year, 0, 1);
		// Go back to the Sunday of that week
		const startDay = startDate.getDay();
		startDate.setDate(startDate.getDate() - startDay);

		// End at Dec 31 of the year
		const endDate = new Date(year, 11, 31);
		// Go forward to the Saturday of that week
		const endDay = endDate.getDay();
		endDate.setDate(endDate.getDate() + (6 - endDay));

		let currentDate = new Date(startDate);
		let currentWeek: Array<{ date: string; activity: DayActivity | null; isCurrentMonth: boolean }> =
			[];

		while (currentDate <= endDate) {
			const dateStr = toInputDate(currentDate.toISOString());
			const isCurrentYear = currentDate.getFullYear() === year;

			currentWeek.push({
				date: dateStr,
				activity: isCurrentYear ? (dayMap.get(dateStr) || null) : null,
				isCurrentMonth: isCurrentYear
			});

			if (currentWeek.length === 7) {
				weeks.push(currentWeek);
				currentWeek = [];
			}

			currentDate.setDate(currentDate.getDate() + 1);
		}

		if (currentWeek.length > 0) {
			weeks.push(currentWeek);
		}

		return weeks;
	}

	// Get color intensity based on reading minutes
	function getIntensityClass(minutes: number | undefined): string {
		if (!minutes || minutes === 0) return 'level-0';
		if (minutes < 15) return 'level-1';
		if (minutes < 30) return 'level-2';
		if (minutes < 60) return 'level-3';
		return 'level-4';
	}

	// Tooltip text: breakdown when a day has both kinds of activity
	function describeDay(day: DayActivity): string {
		const reading = day.readingMinutes ?? 0;
		const listening = day.listeningMinutes ?? 0;
		const time = formatMinutes(day.totalMinutes);
		if (reading > 0 && listening > 0) {
			return t('heatmap.dayBoth', { time, reading: formatMinutes(reading), listening: formatMinutes(listening) });
		}
		return t(listening > 0 ? 'heatmap.dayListening' : 'heatmap.dayReading', { time });
	}

	// Format minutes for display
	function formatMinutes(minutes: number): string {
		if (minutes < 60) return t('heatmap.minutes', { minutes });
		const hours = Math.floor(minutes / 60);
		const mins = minutes % 60;
		return mins > 0 ? t('heatmap.hoursMinutes', { hours, minutes: mins }) : t('heatmap.hours', { hours });
	}

	// Handle day hover
	function handleDayHover(day: DayActivity | null, event: MouseEvent) {
		if (day && day.totalMinutes > 0) {
			hoveredDay = day;
			const rect = (event.target as HTMLElement).getBoundingClientRect();
			tooltipPosition = {
				x: rect.left + rect.width / 2,
				y: rect.top - 10
			};
		} else {
			hoveredDay = null;
		}
	}

	// Navigate years
	function prevYear() {
		year--;
	}

	function nextYear() {
		year++;
	}

	// Get month label positions for the header
	function getMonthLabels(): Array<{ month: string; weekIndex: number }> {
		const labels: Array<{ month: string; weekIndex: number }> = [];
		let lastMonth = -1;

		calendarWeeks.forEach((week, weekIndex) => {
			// Find first day of year in this week
			const yearDay = week.find((d) => d.isCurrentMonth);
			if (yearDay) {
				const month = toLocalDate(yearDay.date).getMonth();
				if (month !== lastMonth) {
					labels.push({ month: monthNames[month], weekIndex });
					lastMonth = month;
				}
			}
		});

		return labels;
	}

	let monthLabels = $derived(getMonthLabels());

	onMount(() => {
		const stored = localStorage.getItem(SOURCE_STORAGE_KEY);
		if (stored === 'all' || stored === 'books' || stored === 'listening') {
			source = stored;
		}
		ready = true;
	});

	// Single fetch trigger: initial load, year navigation and source changes
	$effect(() => {
		if (!ready) return;
		const key = `${year}|${source ?? 'auto'}`;
		if (key === lastFetchKey) return;
		lastFetchKey = key;
		fetchData(year, source);
	});
</script>

<div class="heatmap-container">
	<!-- Header with year navigation and stats -->
	<div class="heatmap-header">
		<div class="year-nav">
			<button class="nav-btn" onclick={prevYear} title={t('heatmap.previousYear')}>
				<ChevronLeft class="w-5 h-5" />
			</button>
			<span class="year-label">{year}</span>
			<button
				class="nav-btn"
				onclick={nextYear}
				disabled={year >= new Date().getFullYear()}
				title={t('heatmap.nextYear')}
			>
				<ChevronRight class="w-5 h-5" />
			</button>
			{#if showSourceToggle}
				<div class="source-toggle" role="group" aria-label={t('heatmap.activitySource')}>
					{#each sourceOptions as option}
						<button
							class="source-btn"
							class:active={activeSource === option.value}
							aria-pressed={activeSource === option.value}
							onclick={() => selectSource(option.value)}
						>
							{option.label}
						</button>
					{/each}
				</div>
				{#if listeningNote}
					<span class="source-note" title={heatmapData?.listeningError}>{listeningNote}</span>
				{/if}
			{/if}
		</div>

		{#if heatmapData}
			<div class="stats-row">
				<div class="stat">
					<Clock class="w-4 h-4" />
					<span>{t(sourceTotal[activeSource], { time: formatMinutes(heatmapData.totalMinutes) })}</span>
				</div>
				<div class="stat">
					<BookOpen class="w-4 h-4" />
					<span>{tp('heatmap.sessions', heatmapData.totalSessions)}</span>
				</div>
				<div class="stat">
					<Flame class="w-4 h-4" />
					<span>{tp('heatmap.streak', heatmapData.currentStreak)}</span>
				</div>
				<div class="stat">
					<span class="text-xs opacity-70">{tp('heatmap.best', heatmapData.longestStreak)}</span>
				</div>
			</div>
		{/if}
	</div>

	<!-- Heatmap grid -->
	<div class="heatmap-scroll">
		{#if loading}
			<div class="loading-state">{t('heatmap.loading')}</div>
		{:else}
			<div class="heatmap-grid">
				<!-- Month labels -->
				<div class="month-labels">
					<div class="day-label-spacer"></div>
					{#each monthLabels as label}
						<div class="month-label" style="grid-column: {label.weekIndex + 2}">
							{label.month}
						</div>
					{/each}
				</div>

				<!-- Day labels + Grid -->
				<div class="grid-with-labels">
					<!-- Day labels (only show Mon, Wed, Fri) -->
					<div class="day-labels">
						<div class="day-label"></div>
						<div class="day-label">{dayNames[1]}</div>
						<div class="day-label"></div>
						<div class="day-label">{dayNames[3]}</div>
						<div class="day-label"></div>
						<div class="day-label">{dayNames[5]}</div>
						<div class="day-label"></div>
					</div>

					<!-- Calendar grid -->
					<div class="calendar-grid">
						{#each calendarWeeks as week, weekIndex}
							<div class="week-column">
								{#each week as day}
									<!-- svelte-ignore a11y_no_static_element_interactions -->
									<div
										class="day-cell {getIntensityClass(day.activity?.totalMinutes)} {day.isCurrentMonth ? '' : 'outside-year'}"
										onmouseenter={(e) => handleDayHover(day.activity, e)}
										onmouseleave={() => (hoveredDay = null)}
									></div>
								{/each}
							</div>
						{/each}
					</div>
				</div>
			</div>
		{/if}
	</div>

	<!-- Legend -->
	<div class="heatmap-legend">
		{#if heatmapData?.estimatedDays}
			<span class="estimates-note">{t('heatmap.estimatesNote')}</span>
		{/if}
		<span class="legend-label">{t('heatmap.less')}</span>
		<div class="legend-cells">
			<div class="legend-cell level-0"></div>
			<div class="legend-cell level-1"></div>
			<div class="legend-cell level-2"></div>
			<div class="legend-cell level-3"></div>
			<div class="legend-cell level-4"></div>
		</div>
		<span class="legend-label">{t('heatmap.more')}</span>
	</div>

	<!-- Tooltip -->
	{#if hoveredDay}
		<div
			class="tooltip"
			style="left: {tooltipPosition.x}px; top: {tooltipPosition.y}px"
		>
			<div class="tooltip-date">
				{toLocalDate(hoveredDay.date).toLocaleDateString(currentLocale(), {
					weekday: 'short',
					month: 'short',
					day: 'numeric'
				})}
			</div>
			<div class="tooltip-stats">
				{describeDay(hoveredDay)}
				{#if hoveredDay.sessionCount > 1}
					<span class="text-xs opacity-70">({tp('heatmap.sessions', hoveredDay.sessionCount)})</span>
				{/if}
			</div>
			{#each (hoveredDay.estimatedBooks ?? []).slice(0, TOOLTIP_BOOKS) as book (book.bookId)}
				<div class="tooltip-estimate">
					{book.pagesPerDay === null
						? t('heatmap.estimatedBookNoPages', { title: book.title })
						: t('heatmap.estimatedBook', { title: book.title, pages: book.pagesPerDay })}
				</div>
			{/each}
			{#if (hoveredDay.estimatedBooks?.length ?? 0) > TOOLTIP_BOOKS}
				<div class="tooltip-estimate">{tp('heatmap.moreBooks', (hoveredDay.estimatedBooks?.length ?? 0) - TOOLTIP_BOOKS)}</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.heatmap-container {
		position: relative;
		padding: 1rem;
		border-radius: 0.5rem;
		background: var(--bg-secondary, #f8f9fa);
	}

	.heatmap-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 1rem;
		flex-wrap: wrap;
		gap: 1rem;
	}

	.year-nav {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.nav-btn {
		padding: 0.25rem;
		border: 1px solid var(--border-color, #dee2e6);
		border-radius: 0.25rem;
		background: var(--bg-primary, white);
		color: var(--text-primary, #1a1a1a);
		cursor: pointer;
		transition: all 0.2s;
	}

	.nav-btn:hover:not(:disabled) {
		background: var(--bg-tertiary, #e9ecef);
	}

	.nav-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.source-toggle {
		display: flex;
		margin-left: 0.75rem;
	}

	.source-btn {
		padding: 0.25rem 0.625rem;
		border: 1px solid var(--border-color, #dee2e6);
		background: var(--bg-primary, white);
		color: var(--text-primary, #1a1a1a);
		font-size: 0.8rem;
		cursor: pointer;
		transition: all 0.2s;
	}

	.source-btn + .source-btn {
		border-left: none;
	}

	.source-btn:first-child {
		border-radius: 0.25rem 0 0 0.25rem;
	}

	.source-btn:last-child {
		border-radius: 0 0.25rem 0.25rem 0;
	}

	.source-btn:hover:not(.active) {
		background: var(--bg-tertiary, #e9ecef);
	}

	.source-btn.active {
		background: var(--bg-tertiary, #e9ecef);
		font-weight: 600;
	}

	.source-note {
		font-size: 0.75rem;
		color: var(--text-muted, #adb5bd);
	}

	.year-label {
		font-size: 1.25rem;
		font-weight: 600;
		min-width: 60px;
		text-align: center;
	}

	.stats-row {
		display: flex;
		gap: 1.5rem;
		flex-wrap: wrap;
	}

	.stat {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		font-size: 0.875rem;
		color: var(--text-secondary, #6c757d);
	}

	.heatmap-scroll {
		overflow-x: auto;
		padding-bottom: 0.5rem;
	}

	.loading-state {
		padding: 2rem;
		text-align: center;
		color: var(--text-muted, #adb5bd);
	}

	.heatmap-grid {
		min-width: 800px;
	}

	.month-labels {
		display: grid;
		grid-template-columns: 30px repeat(53, 12px);
		gap: 2px;
		margin-bottom: 4px;
		font-size: 0.75rem;
		color: var(--text-muted, #6c757d);
	}

	.day-label-spacer {
		width: 30px;
	}

	.month-label {
		white-space: nowrap;
	}

	.grid-with-labels {
		display: flex;
		gap: 4px;
	}

	.day-labels {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 0.65rem;
		color: var(--text-muted, #6c757d);
		width: 26px;
	}

	.day-label {
		height: 12px;
		display: flex;
		align-items: center;
	}

	.calendar-grid {
		display: flex;
		gap: 2px;
	}

	.week-column {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.day-cell {
		width: 12px;
		height: 12px;
		border-radius: 2px;
		cursor: pointer;
		transition: all 0.1s;
	}

	.day-cell:hover {
		transform: scale(1.2);
	}

	.day-cell.outside-year {
		visibility: hidden;
	}

	/* Intensity levels - green theme like GitHub (light and dark values in app.css) */
	.level-0 {
		background: var(--heatmap-0, #ebedf0);
	}
	.level-1 {
		background: var(--heatmap-1, #9be9a8);
	}
	.level-2 {
		background: var(--heatmap-2, #40c463);
	}
	.level-3 {
		background: var(--heatmap-3, #30a14e);
	}
	.level-4 {
		background: var(--heatmap-4, #216e39);
	}

	.heatmap-legend {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 0.5rem;
		margin-top: 0.75rem;
		font-size: 0.75rem;
		color: var(--text-muted, #6c757d);
	}

	.legend-cells {
		display: flex;
		gap: 2px;
	}

	.legend-cell {
		width: 12px;
		height: 12px;
		border-radius: 2px;
	}

	.legend-label {
		font-size: 0.7rem;
	}

	.estimates-note {
		margin-right: auto;
		font-style: italic;
	}

	.tooltip {
		position: fixed;
		transform: translate(-50%, -100%);
		background: var(--bg-primary, white);
		border: 1px solid var(--border-color, #dee2e6);
		border-radius: 0.375rem;
		padding: 0.5rem 0.75rem;
		box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
		z-index: 1000;
		pointer-events: none;
		white-space: nowrap;
	}

	.tooltip-date {
		font-weight: 600;
		font-size: 0.875rem;
		margin-bottom: 0.25rem;
	}

	.tooltip-stats {
		font-size: 0.8rem;
		color: var(--text-secondary, #6c757d);
	}

	.tooltip-estimate {
		max-width: 20rem;
		overflow: hidden;
		text-overflow: ellipsis;
		font-size: 0.75rem;
		color: var(--text-muted, #6c757d);
	}

	/* Responsive */
	@media (max-width: 640px) {
		.stats-row {
			gap: 0.75rem;
		}

		.stat {
			font-size: 0.75rem;
		}

		.heatmap-header {
			flex-direction: column;
			align-items: flex-start;
		}
	}
</style>
