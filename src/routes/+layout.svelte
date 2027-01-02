<script lang="ts">
	import '../app.css';
	import Sidebar from '#lib/components/layout/Sidebar.svelte';
	import SettingsSidebar from '#lib/components/layout/SettingsSidebar.svelte';
	import TopNavbar from '#lib/components/layout/TopNavbar.svelte';
	import UpdateBanner from '#lib/components/layout/UpdateBanner.svelte';
	import Toast from '#lib/components/ui/Toast.svelte';
	import WhatsNewModal from '#lib/components/WhatsNewModal.svelte';
	import BookOpenOverlay from '#lib/components/book/BookOpenOverlay.svelte';
	import FinishDatePrompt from '#lib/components/book/FinishDatePrompt.svelte';
	import { finishDateRequest } from '#lib/stores/finishDate.ts';
	import { toasts } from '#lib/stores/toast.ts';
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { isSettingsPath, libraryReturnPath } from '#lib/utils/settingsNav.ts';
	import { libraryReturn } from '#lib/stores/libraryReturn.ts';

	let { children, data } = $props();

	// Mobile sidebar state
	let sidebarOpen = $state(false);

	// Check if we're on special pages (no layout)
	let isReaderPage = $derived(page.url.pathname.startsWith('/reader/'));
	let isLoginPage = $derived(page.url.pathname === '/login');

	// Account and admin pages show the settings sidebar instead of the library one
	let inSettings = $derived(isSettingsPath(page.url.pathname));

	// A tap in the mobile drawer closes it; library pages are remembered for "back to books"
	afterNavigate(({ to }) => {
		sidebarOpen = false;
		const back = to ? libraryReturnPath(to.url) : null;
		if (back) libraryReturn.set(back);
	});
</script>

{#if isReaderPage || isLoginPage}
	<!-- No layout for reader and login pages -->
	{@render children()}
{:else}
	<div class="flex flex-col h-screen overflow-hidden">
		<!-- Update Banner - shows when new version available -->
		{#if data.user}
			<UpdateBanner />
		{/if}

		<div class="flex flex-1 overflow-hidden">
			<!-- Sidebar - Desktop -->
			{#if data.user}
				<div class="hidden lg:flex lg:flex-shrink-0">
					{#if inSettings}
						<SettingsSidebar role={data.user.role} />
					{:else}
						<Sidebar data={data.sidebar} />
					{/if}
				</div>
			{/if}

			<!-- Sidebar - Mobile overlay -->
			{#if sidebarOpen && data.user}
				<div class="fixed inset-0 z-50 lg:hidden">
					<!-- Backdrop -->
					<button
						class="absolute inset-0 bg-black/50"
						onclick={() => sidebarOpen = false}
						aria-label="Close sidebar"
					></button>
					<!-- Sidebar -->
					<div class="absolute left-0 top-0 h-full w-64 slide-in-left">
						{#if inSettings}
							<SettingsSidebar role={data.user.role} />
						{:else}
							<Sidebar data={data.sidebar} />
						{/if}
					</div>
				</div>
			{/if}

			<!-- Main content area -->
			<div class="flex-1 flex flex-col overflow-hidden">
				{#if data.user}
					<TopNavbar user={data.user} onToggleSidebar={() => sidebarOpen = !sidebarOpen} />
				{/if}

				<main class="flex-1 overflow-y-auto" style="background-color: var(--bg-primary);">
					{@render children()}
				</main>
			</div>
		</div>
	</div>
{/if}

<!-- Toast notifications -->
<div class="fixed bottom-4 right-4 z-[9999] flex flex-col gap-2 pointer-events-auto">
	{#each $toasts as toast (toast.id)}
		<Toast {toast} />
	{/each}
</div>

<!-- What's New modal for admin users -->
{#if data.whatsNew?.show && data.whatsNew.changelog}
	<WhatsNewModal
		version={data.whatsNew.version}
		changelog={data.whatsNew.changelog}
		onClose={() => {}}
	/>
{/if}

<!-- Opening a book from its cover: the cover lands on the book page, which opens from it -->
<BookOpenOverlay />

<!-- Moving a book to Done asks when it was finished -->
{#if $finishDateRequest}
	{#key $finishDateRequest}
		<FinishDatePrompt request={$finishDateRequest} />
	{/key}
{/if}
