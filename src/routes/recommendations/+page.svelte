<script lang="ts">
	import { BookOpen, User, Folder } from '@lucide/svelte';

	let { data } = $props();

	const typeIcons: Record<string, typeof BookOpen> = {
		series: BookOpen,
		author: User,
		genre: Folder
	};
</script>

<svelte:head>
	<title>Recommendations - BookShelf</title>
</svelte:head>

<div class="p-6 max-w-6xl mx-auto">
	<!-- Header -->
	<div class="mb-8">
		<h1 class="text-2xl font-bold" style="color: var(--text-primary);">Recommendations</h1>
		<p style="color: var(--text-secondary);">
			Discover your next great read based on your library
		</p>
	</div>

	<!-- Rule-based Recommendations -->
	{#if data.ruleBasedRecommendations.length > 0}
		<div class="space-y-8">
			{#each data.ruleBasedRecommendations as section}
				{@const Icon = typeIcons[section.type] || BookOpen}
				<div class="card p-6">
					<div class="flex items-center gap-3 mb-4">
						<Icon class="w-5 h-5" style="color: var(--accent);" />
						<div>
							<h3 class="font-semibold" style="color: var(--text-primary);">{section.title}</h3>
							{#if section.subtitle}
								<p class="text-sm" style="color: var(--text-muted);">{section.subtitle}</p>
							{/if}
						</div>
					</div>

					<div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-3">
						{#each section.books as book}
							<a href="/books/{book.id}" class="group">
								<div class="aspect-[2/3] rounded-lg overflow-hidden mb-2 relative" style="background-color: var(--bg-tertiary);">
									<img
										src={book.coverImageUrl || '/placeholder.png'}
										alt={book.title}
										class="w-full h-full object-cover group-hover:scale-105 transition-transform"
										onerror={(e) => {
											(e.target as HTMLImageElement).src = '/placeholder.png';
										}}
									/>
									{#if book.bookNum}
										<div class="absolute top-1 right-1 text-xs px-1.5 py-0.5 rounded bg-black/70 text-white">
											#{book.bookNum}
										</div>
									{/if}
								</div>
								<h4
									class="text-sm font-medium truncate group-hover:underline"
									style="color: var(--text-primary);"
								>
									{book.title}
								</h4>
								{#if book.authorName}
									<p class="text-xs truncate" style="color: var(--text-muted);">
										{book.authorName}
									</p>
								{/if}
							</a>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	{:else}
		<div class="card p-8 text-center">
			<BookOpen class="w-12 h-12 mx-auto mb-4" style="color: var(--text-muted);" />
			<h3 class="font-semibold mb-2" style="color: var(--text-primary);">
				No Recommendations Yet
			</h3>
			<p style="color: var(--text-muted);">
				Start reading and rating books to get personalized recommendations!
			</p>
		</div>
	{/if}
</div>
