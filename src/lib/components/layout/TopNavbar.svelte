<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import {
		Search,
		Plus,
		Bell,
		User,
		LogOut,
		Settings,
		Menu,
		X,
		Upload,
		BarChart2,
		Heart,
		Moon,
		Sun,
		Monitor,
		Terminal,
		Shield,
		FolderDown,
		Target,
		Code,
		Activity,
		Users,
		Sliders,
		UserCog,
		Ticket,
		FileText,
		ExternalLink,
		Headphones,
		Languages
	} from '@lucide/svelte';
	import { APP_CONFIG } from '#lib/config/app.ts';
	import GlobalSearch from '#lib/components/search/GlobalSearch.svelte';
	import { theme } from '#lib/stores/theme.ts';
	import UserAvatar from '#lib/components/ui/UserAvatar.svelte';
	import { onAccountChange } from '#lib/utils/accountSync.ts';
	import { t, currentLocale, setLocale, LOCALES, LOCALE_NAMES } from '#lib/i18n/index.ts';

	interface NavUser {
		id: number;
		username: string;
		email: string;
		role: string | null;
		firstName?: string | null;
		avatarPath?: string | null;
		isAdmin?: boolean;
	}

	let { user, onToggleSidebar }: { user: NavUser | null; onToggleSidebar?: () => void } = $props();

	// Another tab changed the profile photo: reload the data so this navbar shows it too
	$effect(() => onAccountChange(() => invalidateAll()));

	let searchOpen = $state(false);
	let userMenuOpen = $state(false);
	let addMenuOpen = $state(false);
	let currentTheme = $state<'light' | 'dark' | 'system'>('system');

	// Subscribe to theme store
	$effect(() => {
		const unsubscribe = theme.subscribe(value => {
			currentTheme = value;
		});
		return unsubscribe;
	});

	// Keyboard shortcut for search
	function handleKeydown(e: KeyboardEvent) {
		if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
			e.preventDefault();
			searchOpen = true;
		}
	}

	function closeMenus() {
		userMenuOpen = false;
		addMenuOpen = false;
	}
</script>

<svelte:window on:keydown={handleKeydown} />

<header class="navbar h-14 flex items-center justify-between px-4 sticky top-0 z-40">
	<!-- Left side -->
	<div class="flex items-center gap-4">
		<!-- Mobile menu toggle -->
		<button
			class="lg:hidden btn-ghost btn-icon rounded-lg"
			onclick={onToggleSidebar}
			aria-label={t('top.toggleSidebar')}
		>
			<Menu class="w-5 h-5" />
		</button>

		<!-- Search button -->
		<button
			type="button"
			class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors"
			style="background-color: var(--bg-tertiary); color: var(--text-muted);"
			onclick={() => searchOpen = true}
			aria-label={t('top.openSearch')}
		>
			<Search class="w-4 h-4" />
			<span class="hidden sm:inline">{t('top.search')}</span>
			<kbd class="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs" style="background-color: var(--bg-hover);">
				<span>⌘</span>K
			</kbd>
		</button>
	</div>

	<!-- Right side -->
	<div class="flex items-center gap-2">
		<!-- Quick Add button -->
		<div class="relative">
			<button
				class="btn-ghost btn-icon rounded-lg"
				onclick={() => { addMenuOpen = !addMenuOpen; userMenuOpen = false; }}
				aria-label={t('top.quickAdd')}
			>
				<Plus class="w-5 h-5" />
			</button>

			{#if addMenuOpen}
				<div class="dropdown-menu right-0 top-full mt-1 fade-in" role="presentation" onclick={closeMenus}>
					<a href="/library/add" class="dropdown-item">
						<Plus class="w-4 h-4" />
						<span>{t('top.addToLibrary')}</span>
					</a>
					<a href="/authors?add=true" class="dropdown-item">
						<User class="w-4 h-4" />
						<span>{t('top.addAuthor')}</span>
					</a>
					<a href="/series?add=true" class="dropdown-item">
						<svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
							<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
						</svg>
						<span>{t('top.addSeries')}</span>
					</a>
				</div>
			{/if}
		</div>

		<!-- Stats shortcut -->
		<a href="/stats" class="btn-ghost btn-icon rounded-lg hidden sm:flex" aria-label={t('top.statistics')}>
			<BarChart2 class="w-5 h-5" />
		</a>

		<!-- Goals shortcut -->
		<a href="/stats/goals" class="btn-ghost btn-icon rounded-lg hidden sm:flex" aria-label={t('top.readingGoals')}>
			<Target class="w-5 h-5" />
		</a>

		<!-- Favorites shortcut -->
		<a href="/books?tag=favorite" class="btn-ghost btn-icon rounded-lg hidden sm:flex" aria-label={t('top.favorites')}>
			<Heart class="w-5 h-5" />
		</a>

		<!-- Theme toggle -->
		<button
			class="btn-ghost btn-icon rounded-lg"
			onclick={() => theme.toggle()}
			aria-label={t('top.toggleTheme')}
		>
			{#if currentTheme === 'system'}
				<Monitor class="w-5 h-5" />
			{:else if currentTheme === 'dark'}
				<Sun class="w-5 h-5" />
			{:else}
				<Moon class="w-5 h-5" />
			{/if}
		</button>

		<!-- User menu -->
		{#if user}
			<div class="relative ml-2">
				<button
					class="flex items-center gap-2 px-2 py-1 rounded-lg transition-colors hover:bg-[var(--bg-tertiary)]"
					aria-label={t('top.accountMenu')}
					onclick={() => { userMenuOpen = !userMenuOpen; addMenuOpen = false; }}
				>
					<UserAvatar username={user.username} firstName={user.firstName} avatarPath={user.avatarPath} size={32} />
				</button>

				{#if userMenuOpen}
					<div class="dropdown-menu right-0 top-full mt-1 w-52 fade-in">
						<div class="px-3 py-2 border-b flex items-center gap-2.5" style="border-color: var(--border-color);">
							<UserAvatar username={user.username} firstName={user.firstName} avatarPath={user.avatarPath} size={36} />
							<div class="min-w-0">
								<p class="font-medium truncate" style="color: var(--text-primary);">{user.username}</p>
								<p class="text-xs truncate" style="color: var(--text-muted);">{user.email}</p>
							</div>
						</div>
						<!-- Account Section -->
						<div class="px-3 py-1 mt-1">
							<span class="text-xs font-medium flex items-center gap-1" style="color: var(--text-muted);">
								<User class="w-3 h-3" />
								{t('top.account')}
							</span>
						</div>
						<a href="/account" class="dropdown-item" onclick={closeMenus}>
							<UserCog class="w-4 h-4" />
							<span>{t('top.myProfile')}</span>
						</a>
						<a href="/account/settings" class="dropdown-item" onclick={closeMenus}>
							<Sliders class="w-4 h-4" />
							<span>{t('top.myPreferences')}</span>
						</a>
						{#if user.role === 'admin'}
							<div class="border-t my-1" style="border-color: var(--border-color);"></div>
							<div class="px-3 py-1">
								<span class="text-xs font-medium flex items-center gap-1" style="color: var(--text-muted);">
									<Shield class="w-3 h-3" />
									{t('top.admin')}
								</span>
							</div>
							<a href="/admin/users" class="dropdown-item" onclick={closeMenus}>
								<Users class="w-4 h-4" />
								<span>{t('top.manageUsers')}</span>
							</a>
							<a href="/admin/invite-codes" class="dropdown-item" onclick={closeMenus}>
								<Ticket class="w-4 h-4" />
								<span>{t('top.inviteCodes')}</span>
							</a>
							<a href="/admin/settings" class="dropdown-item" onclick={closeMenus}>
								<Settings class="w-4 h-4" />
								<span>{t('top.systemSettings')}</span>
							</a>
							<a href="/admin/console" class="dropdown-item" onclick={closeMenus}>
								<Terminal class="w-4 h-4" />
								<span>{t('top.console')}</span>
							</a>
							<a href="/admin/bookdrop" class="dropdown-item" onclick={closeMenus}>
								<FolderDown class="w-4 h-4" />
								<span>{t('top.bookdrop')}</span>
							</a>
							<a href="/admin/widgets" class="dropdown-item" onclick={closeMenus}>
								<Code class="w-4 h-4" />
								<span>{t('top.widgets')}</span>
							</a>
							<a href="/admin/abs" class="dropdown-item" onclick={closeMenus}>
								<Headphones class="w-4 h-4" />
								<span>{t('top.absSync')}</span>
							</a>
							<a href="/admin/diagnostics" class="dropdown-item" onclick={closeMenus}>
								<Activity class="w-4 h-4" />
								<span>{t('top.diagnostics')}</span>
							</a>
						{/if}
						<div class="border-t my-1" style="border-color: var(--border-color);"></div>
						<!-- Language: remembered in this browser -->
						<div class="px-3 py-1.5 flex items-center gap-2" role="group" aria-label={t('top.language')}>
							<Languages class="w-4 h-4" style="color: var(--text-muted);" />
							<span class="text-sm" style="color: var(--text-secondary);">{t('top.language')}</span>
							<div class="ml-auto flex gap-1">
								{#each LOCALES as code}
									<button
										type="button"
										class="px-2 py-0.5 rounded text-xs font-medium transition-colors"
										style={currentLocale() === code
											? 'background-color: var(--bg-tertiary); color: var(--text-primary);'
											: 'color: var(--text-muted);'}
										title={LOCALE_NAMES[code]}
										aria-pressed={currentLocale() === code}
										onclick={() => setLocale(code)}
									>{code.toUpperCase()}</button>
								{/each}
							</div>
						</div>
						<div class="border-t my-1" style="border-color: var(--border-color);"></div>
						<a
							href={APP_CONFIG.links.docs}
							target="_blank"
							rel="noopener noreferrer"
							class="dropdown-item"
							onclick={closeMenus}
						>
							<FileText class="w-4 h-4" />
							<span>{t('top.documentation')}</span>
							<ExternalLink class="w-3 h-3 ml-auto" style="color: var(--text-muted);" />
						</a>
						<div class="border-t my-1" style="border-color: var(--border-color);"></div>
						<form action="/logout" method="POST" class="contents">
							<button type="submit" class="dropdown-item w-full text-left" style="color: #ef4444;">
								<LogOut class="w-4 h-4" />
								<span>{t('top.logOut')}</span>
							</button>
						</form>
					</div>
				{/if}
			</div>
		{/if}
	</div>
</header>

<!-- Global Search Modal -->
{#if searchOpen}
	<GlobalSearch onClose={() => searchOpen = false} />
{/if}

<!-- Click outside to close menus -->
{#if userMenuOpen || addMenuOpen}
	<button
		class="fixed inset-0 z-30"
		onclick={closeMenus}
		aria-label={t('top.closeMenu')}
	></button>
{/if}
