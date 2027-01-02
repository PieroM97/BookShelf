<script lang="ts">
	import { page } from '$app/state';
	import BrandLogo from '#lib/components/ui/BrandLogo.svelte';
	import {
		ArrowLeft,
		User,
		Shield,
		Palette,
		Bell,
		BellRing,
		Tablet,
		Link,
		Users,
		Ticket,
		UserPlus,
		KeyRound,
		Mail,
		Settings,
		FolderOpen,
		Database,
		Upload,
		Inbox,
		ShoppingBag,
		Merge,
		Rss,
		Plug,
		Headphones,
		LayoutDashboard,
		Archive,
		Monitor,
		Terminal,
		Activity,
		ScrollText,
		PanelLeftClose,
		PanelLeft
	} from '@lucide/svelte';
	import { sidebarCollapsed } from '#lib/stores/sidebar.ts';
	import { libraryReturn } from '#lib/stores/libraryReturn.ts';
	import { settingsGroupsFor, activeSettingsEntry } from '#lib/utils/settingsNav.ts';
	import { t } from '#lib/i18n/index.ts';

	let { role }: { role: string } = $props();

	const icons: Record<string, typeof User> = {
		profile: User,
		security: Shield,
		appearance: Palette,
		notifications: Bell,
		devices: Tablet,
		services: Link,
		sharing: Users,
		users: Users,
		invites: Ticket,
		registration: UserPlus,
		sso: KeyRound,
		email: Mail,
		general: Settings,
		storage: FolderOpen,
		metadata: Database,
		import: Upload,
		bookdrop: Inbox,
		mediaSources: ShoppingBag,
		dataCleanup: Merge,
		opds: Rss,
		integrations: Plug,
		absSync: Headphones,
		pushNotifications: BellRing,
		widgets: LayoutDashboard,
		backups: Archive,
		interface: Monitor,
		console: Terminal,
		diagnostics: Activity,
		changelog: ScrollText
	};

	let groups = $derived(settingsGroupsFor(role));
	let active = $derived(activeSettingsEntry(page.url.pathname));
	let collapsed = $derived($sidebarCollapsed);

	function toggleCollapse() {
		sidebarCollapsed.update((v) => !v);
	}
</script>

<aside class="sidebar h-full flex flex-col overflow-hidden transition-all duration-300" class:collapsed style="width: {collapsed ? '64px' : '256px'};">
	<div class="p-4 flex items-center gap-3" class:justify-center={collapsed}>
		<BrandLogo size={32} wordmark={!collapsed} class="whitespace-nowrap" />
	</div>

	<nav class="flex-1 overflow-y-auto py-2" class:px-3={!collapsed} class:px-2={collapsed} aria-label={t('settings.title')}>
		<a href={$libraryReturn} class="sidebar-item text-sm" class:collapsed title={collapsed ? t('settings.back') : undefined}>
			<ArrowLeft class="w-4 h-4 flex-shrink-0" />
			{#if !collapsed}<span>{t('settings.back')}</span>{/if}
		</a>

		{#if !collapsed}
			<div class="mt-4 px-3 text-lg font-bold" style="color: var(--text-primary);">{t('settings.title')}</div>
		{/if}

		{#each groups as group (group.id)}
			<div class="mt-4">
				{#if !collapsed}
					<div class="sidebar-section flex items-center gap-1">
						{#if group.adminOnly}
							<Shield class="w-3 h-3" style="color: var(--accent);" aria-hidden="true" />
							<span class="sr-only">{t('nav.admin')}:</span>
						{/if}
						<span>{t(group.labelKey)}</span>
					</div>
				{/if}
				<div class="mt-1 space-y-1">
					{#each group.entries as entry (entry.id)}
						{@const Icon = icons[entry.id] ?? Settings}
						<a
							href={entry.href}
							class="sidebar-item text-sm"
							class:active={active === entry.id}
							class:collapsed
							aria-current={active === entry.id ? 'page' : undefined}
							title={collapsed ? t(entry.labelKey) : undefined}
						>
							<Icon class="w-4 h-4 flex-shrink-0" />
							<!-- Long labels (IT, FR, DE) wrap rather than lose their end -->
							{#if !collapsed}<span class="min-w-0 leading-snug">{t(entry.labelKey)}</span>{/if}
						</a>
					{/each}
				</div>
			</div>
		{/each}
	</nav>

	<div class="p-3 border-t" style="border-color: var(--border-color);">
		<button
			onclick={toggleCollapse}
			class="sidebar-item text-sm w-full"
			class:collapsed
			title={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
		>
			{#if collapsed}
				<PanelLeft class="w-4 h-4 flex-shrink-0" />
			{:else}
				<PanelLeftClose class="w-4 h-4 flex-shrink-0" />
				<span>{t('nav.collapse')}</span>
			{/if}
		</button>
	</div>
</aside>
