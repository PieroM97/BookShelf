<script lang="ts">
	import {
		Settings, FolderOpen, BookOpen, Monitor, Rss, Upload, Save, Check,
		AlertCircle, Loader2, Database, Eye, EyeOff, FileText,
		HelpCircle, UserPlus, KeyRound, Users, Shield, Mail, Send, Bell, Hash, Plug, Headphones, RefreshCw, Search, Archive
	} from '@lucide/svelte';
	import AbsLinkModal from '#lib/components/audiobook/AbsLinkModal.svelte';
	import BackupPanel from '#lib/components/admin/BackupPanel.svelte';
	import { t, tp, currentLocale, type MessageKey } from '#lib/i18n/index.ts';

	interface Placeholder {
		placeholder: string;
		description: string;
		example: string;
	}

	interface SettingOption {
		value: string;
		label: string;
	}

	interface Setting {
		key: string;
		value: string;
		type: string;
		category: string;
		label: string;
		description: string;
		options?: SettingOption[];
	}

	let { data } = $props();

	// Tab state
	type TabId = 'general' | 'storage' | 'metadata' | 'opds' | 'import' | 'registration' | 'email' | 'oidc' | 'ui' | 'notifications' | 'integrations' | 'backups';
	let activeTab = $state<TabId>('general');

	// Tab definitions
	const tabs: { id: TabId; label: string; icon: typeof Settings; description: string }[] = $derived([
		{ id: 'general', label: t('adminSettings.general'), icon: Settings, description: 'Library and display settings' },
		{ id: 'storage', label: t('adminSettings.storage'), icon: FolderOpen, description: 'File storage configuration' },
		{ id: 'metadata', label: t('adminSettings.metadata'), icon: Database, description: 'Book metadata providers' },
		{ id: 'opds', label: 'OPDS', icon: Rss, description: 'OPDS catalog settings' },
		{ id: 'import', label: t('adminSettings.import'), icon: Upload, description: 'Import behavior' },
		{ id: 'registration', label: t('adminSettings.users'), icon: UserPlus, description: 'User registration' },
		{ id: 'email', label: 'Email', icon: Mail, description: 'SMTP email settings' },
		{ id: 'oidc', label: 'SSO', icon: KeyRound, description: 'OIDC/SSO providers' },
		{ id: 'notifications', label: t('adminSettings.notifications'), icon: Bell, description: 'ntfy push notifications' },
		{ id: 'integrations', label: t('adminSettings.integrations'), icon: Plug, description: 'Audiobookshelf and other services' },
		{ id: 'backups', label: t('adminSettings.backups'), icon: Archive, description: 'Backup and restore' },
		{ id: 'ui', label: t('adminSettings.ui'), icon: Monitor, description: 'User interface settings' }
	]);

	// Local copy of settings for editing
	let editedSettings = $state<Record<string, string>>({});
	let isSaving = $state(false);
	let saveSuccess = $state(false);
	let saveError = $state('');

	// Pattern preview state
	let placeholders = $state<Placeholder[]>([]);
	let ebookPatternPreview = $state('');
	let coverPatternPreview = $state('');
	let audiobookPatternPreview = $state('');
	let showPatternHelp = $state(false);

	// Email test state
	let testEmailAddress = $state('');
	let testingEmail = $state(false);
	let emailTestResult = $state<{ success: boolean; message: string } | null>(null);
	let showSmtpPassword = $state(false);

	// Map categories to tabs
	const categoryToTab: Record<string, TabId> = {
		library: 'general',
		display: 'general',
		storage: 'storage',
		metadata: 'metadata',
		opds: 'opds',
		import: 'import',
		registration: 'registration',
		email: 'email',
		notifications: 'notifications',
		integrations: 'integrations',
		ui: 'ui'
	};

	// Audiobookshelf state (the stored API key is never sent to the page)
	let absApiKeyInput = $state('');
	let showAbsApiKey = $state(false);
	let absApiKeySet = $state(data.absStatus.apiKeySet);
	let absSync = $state(data.absStatus.sync);
	let testingAbs = $state(false);
	let absTestResult = $state<{ success: boolean; message: string } | null>(null);
	let syncingAbs = $state(false);
	let absPreviewOnly = $state(false);
	let absSyncResult = $state<{ success: boolean; message: string } | null>(null);
	const absRunning = $derived(syncingAbs || !!absSync.running);
	const absIntervalOptions = $derived([
		{ value: '0', label: t('adminSettings.absIntervalOff') },
		{ value: '15', label: t('adminSettings.every15Minutes') },
		{ value: '30', label: t('adminSettings.every30Minutes') },
		{ value: '60', label: t('adminSettings.everyHour') },
		{ value: '360', label: t('adminSettings.every6Hours') },
		{ value: '720', label: t('adminSettings.every12Hours') },
		{ value: '1440', label: t('adminSettings.every24Hours') }
	]);

	// Audible series suggestions
	let audibleSuggest = $state(data.audibleSuggest);
	let startingAudible = $state(false);
	let audibleRefreshResult = $state<{ success: boolean; message: string } | null>(null);
	const audibleRunning = $derived(startingAudible || !!audibleSuggest.running);
	const audibleIntervalOptions = $derived([
		{ value: '0', label: t('adminSettings.audibleIntervalOff') },
		{ value: '360', label: t('adminSettings.every6Hours') },
		{ value: '720', label: t('adminSettings.every12Hours') },
		{ value: '1440', label: t('adminSettings.daily') },
		{ value: '10080', label: t('adminSettings.weekly') }
	]);
	const audibleNextRunLabel = $derived.by(() => {
		if (!audibleSuggest.enabled) return t('adminSettings.audibleNotScheduledOff');
		if (audibleSuggest.schedule.nextRunAt === null) return t('adminSettings.audibleNotScheduledManual');
		const next = new Date(audibleSuggest.schedule.nextRunAt);
		if (next.getTime() <= Date.now()) return t('adminSettings.dueNow');
		return `≈ ${next.toLocaleString(currentLocale())}`;
	});

	async function loadAudibleSuggest() {
		try {
			const res = await fetch('/api/admin/audible-suggest');
			if (res.ok) audibleSuggest = await res.json();
		} catch {
			// Keep the last known state
		}
	}

	async function runAudibleRefreshNow() {
		startingAudible = true;
		audibleRefreshResult = null;
		try {
			const res = await fetch('/api/admin/audible-suggest/refresh', { method: 'POST' });
			const result = await res.json();
			audibleRefreshResult = res.status === 202
				? { success: true, message: t('adminSettings.audibleRefreshStarted', { id: result.runId }) }
				: { success: false, message: result.message || t('adminSettings.audibleRefreshStartFailed') };
		} catch {
			audibleRefreshResult = { success: false, message: t('adminSettings.audibleRefreshError') };
		} finally {
			startingAudible = false;
			await loadAudibleSuggest();
		}
	}

	// Poll while a run is in flight
	$effect(() => {
		if (!audibleSuggest.running) return;
		const timer = setInterval(loadAudibleSuggest, 5000);
		return () => clearInterval(timer);
	});

	// Audiobookshelf manual linking
	let absLinkStats = $state<{ linkedCount: number; unlinkedCount: number; unlinked: { id: number; title: string; author: string | null }[] } | null>(null);
	let absLinkStatsError = $state('');
	let absLinkTarget = $state<{ id: number; title: string } | null>(null);

	async function loadAbsLinkStats() {
		absLinkStatsError = '';
		try {
			const res = await fetch('/api/v1/admin/abs/unlinked');
			const body = await res.json();
			if (!res.ok) throw new Error(body.message || t('adminSettings.loadAudiobooksFailed'));
			absLinkStats = body;
		} catch (e) {
			absLinkStatsError = e instanceof Error ? e.message : t('adminSettings.loadAudiobooksFailed');
		}
	}

	$effect(() => {
		if (activeTab === 'integrations' && data.isAdmin && absLinkStats === null && !absLinkStatsError) loadAbsLinkStats();
	});

	function formatSyncDuration(ms: number | null): string {
		if (ms === null) return '';
		if (ms < 1000) return `${ms} ms`;
		const seconds = ms / 1000;
		if (seconds < 60) return `${seconds.toFixed(1)} s`;
		return `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`;
	}

	// Saved schedule; the selector may hold an unsaved change
	const absNextRunLabel = $derived.by(() => {
		if (!absSync.enabled) return t('adminSettings.absNotScheduledOff');
		if (absSync.schedule.nextRunAt === null) return t('adminSettings.absNotScheduledManual');
		const next = new Date(absSync.schedule.nextRunAt);
		if (next.getTime() <= Date.now()) return t('adminSettings.dueNow');
		return `≈ ${next.toLocaleString(currentLocale())}`;
	});

	async function refreshAbsSync() {
		try {
			const res = await fetch('/api/admin/abs/sync');
			if (res.ok) absSync = await res.json();
		} catch {
			// Keep the last known state
		}
	}

	// Poll while a run is in flight
	$effect(() => {
		if (!absSync.running) return;
		const timer = setInterval(refreshAbsSync, 5000);
		return () => clearInterval(timer);
	});

	// ntfy test state
	let testingNtfy = $state(false);
	let ntfyTestResult = $state<{ success: boolean; message: string } | null>(null);

	// MD5 hash generation state
	let generatingHashes = $state(false);
	let hashStats = $state<{ withEbook: number; withHash: number; needsHash: number } | null>(null);
	let hashResult = $state<{
		total: number;
		updated: number;
		added: number;
		unchanged: number;
		missing: { id: number; title: string }[];
		errors: { id: number; title: string; error: string }[];
	} | null>(null);

	// Fetch placeholders on mount
	$effect(() => {
		fetch('/api/settings/patterns')
			.then(res => res.json())
			.then(data => {
				placeholders = data.placeholders || [];
			})
			.catch(console.error);
	});

	// Update pattern previews when patterns change
	async function updatePatternPreview(pattern: string, type: 'ebook' | 'cover' | 'audiobook') {
		try {
			const res = await fetch('/api/settings/patterns', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ pattern })
			});
			const data = await res.json();
			if (type === 'ebook') {
				ebookPatternPreview = data.preview || '';
			} else if (type === 'cover') {
				coverPatternPreview = data.preview || '';
			} else {
				audiobookPatternPreview = data.preview || '';
			}
		} catch (err) {
			console.error('Failed to preview pattern:', err);
		}
	}

	// Initialize pattern previews
	$effect(() => {
		const ebookPattern = editedSettings['storage.ebook_path_pattern'];
		const coverPattern = editedSettings['storage.cover_path_pattern'];
		const audiobookPattern = editedSettings['storage.audiobook_path_pattern'];
		if (ebookPattern) updatePatternPreview(ebookPattern, 'ebook');
		if (coverPattern) updatePatternPreview(coverPattern, 'cover');
		if (audiobookPattern) updatePatternPreview(audiobookPattern, 'audiobook');
	});

	// Initialize edited settings from data
	$effect(() => {
		const initial: Record<string, string> = {};
		for (const category of Object.values(data.settings)) {
			for (const setting of category as Setting[]) {
				initial[setting.key] = setting.value;
			}
		}
		editedSettings = initial;
	});

	// Category display info
	const categoryInfo: Record<string, { icon: typeof Settings; title: string; description: string }> = $derived({
		storage: {
			icon: FolderOpen,
			title: t('adminSettings.storage'),
			description: t('adminSettings.storageDesc')
		},
		library: {
			icon: BookOpen,
			title: t('adminSettings.library'),
			description: t('adminSettings.libraryDesc')
		},
		display: {
			icon: Monitor,
			title: t('adminSettings.display'),
			description: t('adminSettings.displayDesc')
		},
		opds: {
			icon: Rss,
			title: t('adminSettings.opdsCatalog'),
			description: t('adminSettings.opdsCatalogDesc')
		},
		import: {
			icon: Upload,
			title: t('adminSettings.import'),
			description: t('adminSettings.importDesc')
		},
		metadata: {
			icon: Database,
			title: t('adminSettings.metadataProviders'),
			description: t('adminSettings.metadataProvidersDesc')
		},
		registration: {
			icon: UserPlus,
			title: t('adminSettings.registration'),
			description: t('adminSettings.registrationDesc')
		},
		email: {
			icon: Mail,
			title: 'Email / SMTP',
			description: t('adminSettings.emailDesc')
		},
		ui: {
			icon: Monitor,
			title: t('adminSettings.userInterface'),
			description: t('adminSettings.userInterfaceDesc')
		}
	});

	// The server sends English labels: show ours by setting key, the server's for any other key
	const SETTING_KEYS: Record<string, { label?: MessageKey; description: MessageKey }> = {
		'storage.covers_path': { label: 'adminSettings.coversPath', description: 'adminSettings.coversPathDesc' },
		'storage.ebooks_path': { label: 'adminSettings.ebooksPath', description: 'adminSettings.ebooksPathDesc' },
		'storage.temp_path': { label: 'adminSettings.tempPath', description: 'adminSettings.tempPathDesc' },
		'storage.ebook_path_pattern': { label: 'adminSettings.ebookPattern', description: 'adminSettings.ebookPatternDesc' },
		'storage.cover_path_pattern': { label: 'adminSettings.coverPattern', description: 'adminSettings.coverPatternDesc' },
		'storage.audiobooks_path': { label: 'adminSettings.audiobooksPath', description: 'adminSettings.audiobooksPathDesc' },
		'storage.audiobook_path_pattern': { label: 'adminSettings.audiobookPattern', description: 'adminSettings.audiobookPatternDesc' },
		'storage.auto_organize': { label: 'adminSettings.autoOrganize', description: 'adminSettings.autoOrganizeDesc' },
		'library.name': { label: 'adminSettings.libraryName', description: 'adminSettings.libraryNameDesc' },
		'library.default_status': { label: 'adminSettings.defaultStatus', description: 'adminSettings.defaultStatusDesc' },
		'library.enable_public_library': { label: 'adminSettings.publicLibrarySetting', description: 'adminSettings.publicLibrarySettingDesc' },
		'registration.allow_signup': { label: 'adminSettings.allowSignup', description: 'adminSettings.allowSignupDesc' },
		'registration.require_email_verification': { label: 'adminSettings.requireVerification', description: 'adminSettings.requireVerificationDesc' },
		'registration.default_role': { label: 'adminSettings.defaultRole', description: 'adminSettings.defaultRoleDesc' },
		'registration.require_admin_approval': { label: 'adminSettings.requireApproval', description: 'adminSettings.requireApprovalDesc' },
		'registration.require_invite_code': { label: 'adminSettings.requireInvite', description: 'adminSettings.requireInviteDesc' },
		'display.books_per_page': { label: 'adminSettings.booksPerPage', description: 'adminSettings.booksPerPageDesc' },
		'display.default_sort': { label: 'adminSettings.defaultSort', description: 'adminSettings.defaultSortDesc' },
		'display.default_view': { label: 'adminSettings.defaultView', description: 'adminSettings.defaultViewDesc' },
		'opds.enabled': { label: 'adminSettings.opdsEnabled', description: 'adminSettings.opdsEnabledDesc' },
		'opds.items_per_page': { label: 'adminSettings.opdsPerPage', description: 'adminSettings.opdsPerPageDesc' },
		'import.auto_detect_series': { label: 'adminSettings.detectSeries', description: 'adminSettings.detectSeriesDesc' },
		'import.download_covers': { label: 'adminSettings.downloadCovers', description: 'adminSettings.downloadCoversDesc' },
		'metadata.googlebooks_enabled': { description: 'adminSettings.googleBooksDesc' },
		'metadata.googlebooks_api_key': { label: 'adminSettings.googleBooksKey', description: 'adminSettings.googleBooksKeyDesc' },
		'metadata.openlibrary_enabled': { description: 'adminSettings.openLibraryDesc' },
		'metadata.hardcover_enabled': { description: 'adminSettings.hardcoverDesc' },
		'metadata.hardcover_api_key': { label: 'adminSettings.hardcoverKey', description: 'adminSettings.hardcoverKeyDesc' },
		'metadata.comicvine_enabled': { description: 'adminSettings.comicVineDesc' },
		'metadata.comicvine_api_key': { label: 'adminSettings.comicVineKey', description: 'adminSettings.comicVineKeyDesc' },
		'metadata.audible_enabled': { description: 'adminSettings.audibleDesc' },
		'metadata.audible_domain': { label: 'adminSettings.audibleDomain', description: 'adminSettings.audibleDomainDesc' },
		'ui.show_whats_new_modal': { label: 'adminSettings.whatsNew', description: 'adminSettings.whatsNewDesc' }
	};
	function settingLabel(setting: Setting): string {
		const key = SETTING_KEYS[setting.key]?.label;
		return key ? t(key) : setting.label;
	}
	function settingDescription(setting: Setting): string {
		const key = SETTING_KEYS[setting.key]?.description;
		return key ? t(key) : setting.description;
	}

	// Options of select-type settings, also labelled in English by the server
	const OPTION_KEYS: Record<string, Record<string, MessageKey>> = {
		'registration.default_role': { member: 'account.role.member', viewer: 'account.role.viewer', guest: 'account.role.guest' },
		'display.default_sort': {
			title: 'adminSettings.sortOptionTitle',
			author: 'adminSettings.sortOptionAuthor',
			rating: 'adminSettings.sortOptionRating',
			createdAt: 'adminSettings.sortOptionAdded',
			publishYear: 'adminSettings.sortOptionYear'
		},
		'display.default_view': { grid: 'adminSettings.viewOptionGrid', list: 'adminSettings.viewOptionList', compact: 'adminSettings.viewOptionCompact' }
	};
	// Audible domains are labelled by their country, named in the interface language
	const AUDIBLE_REGIONS: Record<string, string> = {
		com: 'US', 'co.uk': 'GB', de: 'DE', fr: 'FR', it: 'IT', es: 'ES', ca: 'CA', 'com.au': 'AU', 'co.jp': 'JP', in: 'IN'
	};
	function optionLabel(setting: Setting, option: SettingOption): string {
		const key = OPTION_KEYS[setting.key]?.[option.value];
		if (key) return t(key);
		const region = setting.key === 'metadata.audible_domain' ? AUDIBLE_REGIONS[option.value] : undefined;
		if (region) {
			try {
				const country = new Intl.DisplayNames([currentLocale()], { type: 'region' }).of(region);
				if (country) return `${country} (.${option.value})`;
			} catch {
				// no region names in this runtime: keep the server's label
			}
		}
		return option.label;
	}

	// Pattern placeholders, also described in English by the server
	const PLACEHOLDER_KEYS: Record<string, MessageKey> = {
		'{author}': 'adminSettings.phAuthor',
		'{authors}': 'adminSettings.phAuthors',
		'{series}': 'adminSettings.phSeries',
		'{seriesIndex}': 'adminSettings.phSeriesIndex',
		'{title}': 'adminSettings.phTitle',
		'{subtitle}': 'adminSettings.phSubtitle',
		'{year}': 'adminSettings.phYear',
		'{format}': 'adminSettings.phFormat',
		'{genre}': 'adminSettings.phGenre',
		'{publisher}': 'adminSettings.phPublisher',
		'{language}': 'adminSettings.phLanguage',
		'{filename}': 'adminSettings.phFilename'
	};
	function placeholderDescription(ph: Placeholder): string {
		const key = PLACEHOLDER_KEYS[ph.placeholder];
		return key ? t(key) : ph.description;
	}

	// Run modes, triggers and statuses stored by the sync services
	const RUN_WORDS: Record<string, MessageKey> = {
		preview: 'adminSettings.modePreview',
		apply: 'adminSettings.modeApply',
		manual: 'adminSettings.triggerManual',
		scheduled: 'adminSettings.triggerScheduled',
		running: 'adminSettings.statusRunning',
		succeeded: 'adminSettings.statusSucceeded',
		partial: 'adminSettings.statusPartial',
		failed: 'adminSettings.statusFailed',
		abandoned: 'adminSettings.statusAbandoned'
	};
	function runWord(value: string): string {
		const key = RUN_WORDS[value];
		return key ? t(key) : value;
	}

	function roleLabel(role: string | null): string {
		if (role === 'admin') return t('adminSettings.roleAdmin');
		if (role === 'librarian') return t('adminSettings.roleLibrarian');
		return role ?? '';
	}

	// Get settings for a specific tab
	function getSettingsForTab(tabId: TabId): [string, Setting[]][] {
		const result: [string, Setting[]][] = [];
		for (const [category, settings] of Object.entries(data.settings)) {
			if (categoryToTab[category] === tabId) {
				result.push([category, settings as Setting[]]);
			}
		}
		return result;
	}

	function updateSetting(key: string, value: string) {
		editedSettings = { ...editedSettings, [key]: value };
	}

	async function saveSettings() {
		isSaving = true;
		saveSuccess = false;
		saveError = '';

		try {
			// Only send the Audiobookshelf key when a new one was entered
			const newAbsApiKey = absApiKeyInput.trim();
			const payload: Record<string, string> = { ...editedSettings };
			if (newAbsApiKey) payload['integration.abs_api_key'] = newAbsApiKey;

			const response = await fetch('/api/settings', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			});

			if (!response.ok) {
				const err = await response.json();
				throw new Error(err.message || t('adminSettings.saveFailed'));
			}

			if (newAbsApiKey) {
				absApiKeySet = true;
				absApiKeyInput = '';
			}
			saveSuccess = true;
			void refreshAbsSync();
			setTimeout(() => saveSuccess = false, 3000);
		} catch (e) {
			saveError = e instanceof Error ? e.message : t('adminSettings.saveFailed');
		} finally {
			isSaving = false;
		}
	}

	function renderInput(setting: Setting) {
		const value = editedSettings[setting.key] ?? setting.value;

		if (setting.type === 'boolean') {
			return {
				type: 'checkbox',
				checked: value === 'true' || value === '1'
			};
		}

		if (setting.type === 'number') {
			return {
				type: 'number',
				value
			};
		}

		return {
			type: 'text',
			value
		};
	}

	async function sendTestEmail() {
		if (!testEmailAddress.trim()) {
			emailTestResult = { success: false, message: t('adminSettings.enterEmail') };
			return;
		}

		testingEmail = true;
		emailTestResult = null;

		try {
			const res = await fetch('/api/settings/email/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ email: testEmailAddress })
			});

			const result = await res.json();
			emailTestResult = {
				success: result.success,
				message: result.success ? t('adminSettings.testEmailSent') : result.error || t('adminSettings.testEmailFailed')
			};
		} catch {
			emailTestResult = { success: false, message: t('adminSettings.testEmailFailed') };
		} finally {
			testingEmail = false;
		}
	}

	async function sendTestNtfyNotification() {
		testingNtfy = true;
		ntfyTestResult = null;

		try {
			const res = await fetch('/api/notifications/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ type: 'admin' })
			});

			const result = await res.json();
			ntfyTestResult = {
				success: result.success,
				message: result.success ? t('adminSettings.ntfyTestSent') : result.error || t('adminSettings.ntfySendFailed')
			};
		} catch {
			ntfyTestResult = { success: false, message: t('adminSettings.ntfyTestFailed') };
		} finally {
			testingNtfy = false;
		}
	}

	async function testAbsConnection() {
		testingAbs = true;
		absTestResult = null;

		try {
			const res = await fetch('/api/v1/admin/abs/test', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					baseUrl: editedSettings['integration.abs_base_url'] ?? '',
					apiKey: absApiKeyInput.trim() || undefined
				})
			});

			const result = await res.json();
			if (result.ok) {
				const count = tp('adminSettings.absLibraries', result.libraries);
				absTestResult = {
					success: true,
					message: result.libraryName ? t('adminSettings.absConnectedSyncing', { libraries: count, name: result.libraryName }) : t('adminSettings.absConnected', { libraries: count })
				};
			} else {
				absTestResult = { success: false, message: result.error || result.message || t('adminSettings.connectionFailed') };
			}
		} catch {
			absTestResult = { success: false, message: t('adminSettings.testConnectionFailed') };
		} finally {
			testingAbs = false;
		}
	}

	async function runAbsSyncNow() {
		syncingAbs = true;
		absSyncResult = null;

		try {
			const res = await fetch('/api/admin/abs/sync', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ mode: absPreviewOnly ? 'preview' : 'apply' })
			});
			const result = await res.json();
			if (res.status === 202) {
				absSyncResult = { success: true, message: t(absPreviewOnly ? 'adminSettings.absPreviewStarted' : 'adminSettings.absSyncStarted', { id: result.runId }) };
			} else {
				absSyncResult = { success: false, message: result.message || t('adminSettings.absSyncStartFailed') };
			}
		} catch {
			absSyncResult = { success: false, message: t('adminSettings.absSyncStartError') };
		} finally {
			syncingAbs = false;
			await refreshAbsSync();
		}
	}

	async function clearAbsApiKey() {
		try {
			const res = await fetch('/api/settings', {
				method: 'PUT',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ 'integration.abs_api_key': '' })
			});
			if (!res.ok) throw new Error(t('adminSettings.clearKeyFailed'));
			absApiKeySet = false;
			absApiKeyInput = '';
		} catch (e) {
			saveError = e instanceof Error ? e.message : t('adminSettings.clearKeyFailed');
		}
	}

	async function fetchHashStats() {
		try {
			const res = await fetch('/api/admin/rehash-ebooks');
			if (res.ok) {
				hashStats = await res.json();
			}
		} catch (e) {
			console.error('Failed to fetch hash stats:', e);
		}
	}

	async function verifyEbookHashes() {
		generatingHashes = true;
		hashResult = null;

		try {
			const res = await fetch('/api/admin/rehash-ebooks', {
				method: 'POST'
			});

			if (!res.ok) {
				throw new Error(t('adminSettings.verifyFailed'));
			}

			hashResult = await res.json();
			// Refresh stats after generation
			await fetchHashStats();
		} catch (e) {
			hashResult = {
				total: 0,
				updated: 0,
				added: 0,
				unchanged: 0,
				missing: [],
				errors: [{ id: 0, title: t('adminSettings.error'), error: e instanceof Error ? e.message : t('adminSettings.unknownError') }]
			};
		} finally {
			generatingHashes = false;
		}
	}

	// Fetch hash stats when switching to storage tab
	$effect(() => {
		if (activeTab === 'storage' && data.isAdmin) {
			fetchHashStats();
		}
	});
</script>

<svelte:head>
	<title>{t('adminSettings.pageTitle')}</title>
</svelte:head>

<div class="max-w-5xl mx-auto px-4 py-8">
	<!-- Header -->
	<div class="flex items-center justify-between mb-6">
		<div>
			<h1 class="text-2xl font-bold" style="color: var(--text-primary);">{t('adminSettings.title')}</h1>
			<p class="text-sm mt-1" style="color: var(--text-secondary);">{t('adminSettings.subtitle')}</p>
		</div>

		{#if data.isAdmin && activeTab !== 'oidc' && activeTab !== 'backups'}
			<button
				class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors"
				style="background: var(--accent); color: white;"
				onclick={saveSettings}
				disabled={isSaving}
			>
				{#if isSaving}
					<Loader2 class="w-4 h-4 animate-spin" />
					{t('common.saving')}
				{:else if saveSuccess}
					<Check class="w-4 h-4" />
					{t('adminSettings.saved')}
				{:else}
					<Save class="w-4 h-4" />
					{t('adminSettings.saveChanges')}
				{/if}
			</button>
		{/if}
	</div>

	{#if saveError}
		<div class="mb-4 p-3 rounded-lg flex items-center gap-2" style="background: rgba(239, 68, 68, 0.1); color: #ef4444;">
			<AlertCircle class="w-5 h-5" />
			{saveError}
		</div>
	{/if}

	{#if !data.isAdmin}
		<div class="mb-4 p-3 rounded-lg" style="background: rgba(234, 179, 8, 0.1); color: #eab308;">
			<div class="flex items-center gap-2">
				<AlertCircle class="w-5 h-5" />
				<span class="font-medium">{t('adminSettings.viewOnly')}</span>
			</div>
			<p class="mt-1 text-sm">{t('adminSettings.needAdmin')}</p>
		</div>
	{/if}

	<!-- Tabs -->
	<div class="flex gap-1 mb-6 p-1 rounded-xl overflow-x-auto" style="background: var(--bg-secondary);">
		{#each tabs as tab}
			<button
				class="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors"
				class:active-tab={activeTab === tab.id}
				style="color: {activeTab === tab.id ? 'white' : 'var(--text-secondary)'}; background: {activeTab === tab.id ? 'var(--accent)' : 'transparent'};"
				onclick={() => activeTab = tab.id}
			>
				<tab.icon class="w-4 h-4" />
				{tab.label}
			</button>
		{/each}
	</div>

	<!-- Tab Content -->
	<div class="space-y-6">
		{#if activeTab === 'oidc'}
			<!-- OIDC Tab - Link to dedicated page -->
			<div class="rounded-xl p-8 text-center" style="background: var(--bg-secondary);">
				<div class="w-16 h-16 mx-auto rounded-xl flex items-center justify-center mb-4" style="background: var(--bg-tertiary);">
					<KeyRound class="w-8 h-8" style="color: var(--accent);" />
				</div>
				<h2 class="text-xl font-semibold mb-2" style="color: var(--text-primary);">{t('adminSettings.ssoTitle')}</h2>
				<p class="mb-6" style="color: var(--text-muted);">
					{t('adminSettings.ssoIntro')}
				</p>
				<p class="local-login-status text-sm mb-6" style="color: var(--text-secondary);">
					{t('adminSettings.passwordSignIn')} <strong>{data.localLoginDisabled ? t('adminSettings.off') : t('adminSettings.on')}</strong>
					<a href="/admin/settings/oidc" class="hover:underline" style="color: var(--accent);">{t('adminSettings.change')}</a>
				</p>
				<a
					href="/admin/settings/oidc"
					class="inline-flex items-center gap-2 px-6 py-3 rounded-lg font-medium transition-colors"
					style="background: var(--accent); color: white;"
				>
					<Shield class="w-5 h-5" />
					{t('adminSettings.manageSso')}
				</a>
			</div>

		{:else if activeTab === 'backups'}
			<BackupPanel />
		{:else if activeTab === 'email'}
			<!-- Email/SMTP Settings Tab -->
			<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
				<div class="p-4 border-b flex items-center justify-between" style="border-color: var(--border-color);">
					<div class="flex items-center gap-3">
						<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
							<Mail class="w-5 h-5" style="color: var(--accent);" />
						</div>
						<div>
							<h2 class="text-lg font-semibold" style="color: var(--text-primary);">Email / SMTP</h2>
							<p class="text-sm" style="color: var(--text-muted);">{t('adminSettings.emailIntro')}</p>
						</div>
					</div>
					{#if data.emailStatus.configured}
						<span class="flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium" style="background: rgba(34, 197, 94, 0.1); color: #22c55e;">
							<Check class="w-4 h-4" />
							{data.emailStatus.configuredViaEnv ? t('adminSettings.configuredViaEnv') : t('adminSettings.configured')}
						</span>
					{:else}
						<span class="flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium" style="background: rgba(234, 179, 8, 0.1); color: #eab308;">
							<AlertCircle class="w-4 h-4" />
							{t('adminSettings.notConfigured')}
						</span>
					{/if}
				</div>

				{#if data.emailStatus.configuredViaEnv}
					<!-- Environment variable override notice -->
					<div class="p-4 flex items-start gap-3" style="background: rgba(59, 130, 246, 0.05);">
						<AlertCircle class="w-5 h-5 flex-shrink-0 mt-0.5" style="color: #3b82f6;" />
						<div>
							<p class="font-medium" style="color: var(--text-primary);">{t('adminSettings.envTitle')}</p>
							<p class="text-sm mt-1" style="color: var(--text-muted);">
								{t('adminSettings.envText')}
							</p>
							<div class="mt-3 grid grid-cols-2 gap-2 text-sm">
								<div><span style="color: var(--text-muted);">Host:</span> <code class="px-1.5 py-0.5 rounded" style="background: var(--bg-tertiary);">{data.emailStatus.host}</code></div>
								<div><span style="color: var(--text-muted);">{t('adminSettings.port')}</span> <code class="px-1.5 py-0.5 rounded" style="background: var(--bg-tertiary);">{data.emailStatus.port}</code></div>
								<div class="col-span-2"><span style="color: var(--text-muted);">{t('adminSettings.from')}</span> <code class="px-1.5 py-0.5 rounded" style="background: var(--bg-tertiary);">{data.emailStatus.from}</code></div>
							</div>
						</div>
					</div>
				{/if}

				<div class="divide-y" style="border-color: var(--border-color);">
					<!-- SMTP Host -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="email.smtp_host" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.smtpHost')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.smtpHostHelp')}</p>
						</div>
						<div class="w-72">
							<input
								type="text"
								id="email.smtp_host"
								value={editedSettings['email.smtp_host'] ?? ''}
								oninput={(e) => updateSetting('email.smtp_host', (e.target as HTMLInputElement).value)}
								disabled={!data.isAdmin || data.emailStatus.configuredViaEnv}
								placeholder="smtp.example.com"
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color); {data.emailStatus.configuredViaEnv ? 'opacity: 0.5;' : ''}"
							/>
						</div>
					</div>

					<!-- SMTP Port -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="email.smtp_port" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.smtpPort')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.smtpPortHelp')}</p>
						</div>
						<div class="w-72">
							<input
								type="number"
								id="email.smtp_port"
								value={editedSettings['email.smtp_port'] ?? '587'}
								oninput={(e) => updateSetting('email.smtp_port', (e.target as HTMLInputElement).value)}
								disabled={!data.isAdmin || data.emailStatus.configuredViaEnv}
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color); {data.emailStatus.configuredViaEnv ? 'opacity: 0.5;' : ''}"
							/>
						</div>
					</div>

					<!-- Use SSL/TLS -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<span class="font-medium" style="color: var(--text-primary);">{t('adminSettings.useSsl')}</span>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.useSslHelp')}</p>
						</div>
						<div class="w-72">
							<button aria-label={t('adminSettings.useSsl')}
								type="button"
								class="toggle-switch {editedSettings['email.smtp_secure'] === 'true' ? 'active' : ''}"
								onclick={() => updateSetting('email.smtp_secure', editedSettings['email.smtp_secure'] === 'true' ? 'false' : 'true')}
								disabled={!data.isAdmin || data.emailStatus.configuredViaEnv}
								role="switch"
								aria-checked={editedSettings['email.smtp_secure'] === 'true'}
							>
								<span class="toggle-knob"></span>
							</button>
						</div>
					</div>

					<!-- SMTP Username -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="email.smtp_user" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.smtpUser')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.smtpUserHelp')}</p>
						</div>
						<div class="w-72">
							<input
								type="text"
								id="email.smtp_user"
								value={editedSettings['email.smtp_user'] ?? ''}
								oninput={(e) => updateSetting('email.smtp_user', (e.target as HTMLInputElement).value)}
								disabled={!data.isAdmin || data.emailStatus.configuredViaEnv}
								placeholder="user@example.com"
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color); {data.emailStatus.configuredViaEnv ? 'opacity: 0.5;' : ''}"
							/>
						</div>
					</div>

					<!-- SMTP Password -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="email.smtp_pass" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.smtpPass')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.smtpPassHelp')}</p>
						</div>
						<div class="w-72">
							<div class="relative">
								<input
									type={showSmtpPassword ? 'text' : 'password'}
									id="email.smtp_pass"
									value={editedSettings['email.smtp_pass'] ?? ''}
									oninput={(e) => updateSetting('email.smtp_pass', (e.target as HTMLInputElement).value)}
									disabled={!data.isAdmin || data.emailStatus.configuredViaEnv}
									placeholder="••••••••"
									class="w-full px-3 py-2 pr-10 rounded-lg text-sm"
									style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color); {data.emailStatus.configuredViaEnv ? 'opacity: 0.5;' : ''}"
								/>
								<button
									type="button"
									class="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded hover:bg-black/10"
									onclick={() => showSmtpPassword = !showSmtpPassword}
								>
									{#if showSmtpPassword}
										<EyeOff class="w-4 h-4" style="color: var(--text-muted);" />
									{:else}
										<Eye class="w-4 h-4" style="color: var(--text-muted);" />
									{/if}
								</button>
							</div>
						</div>
					</div>

					<!-- From Address -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="email.from_address" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.fromAddress')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.fromAddressHelp')}</p>
						</div>
						<div class="w-72">
							<input
								type="text"
								id="email.from_address"
								value={editedSettings['email.from_address'] ?? 'BookShelf <noreply@bookshelf.local>'}
								oninput={(e) => updateSetting('email.from_address', (e.target as HTMLInputElement).value)}
								disabled={!data.isAdmin || data.emailStatus.configuredViaEnv}
								placeholder="BookShelf <noreply@example.com>"
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color); {data.emailStatus.configuredViaEnv ? 'opacity: 0.5;' : ''}"
							/>
						</div>
					</div>
				</div>

				<!-- Test Email Section -->
				<div class="p-4 border-t" style="border-color: var(--border-color);">
					<h3 class="font-medium mb-3" style="color: var(--text-primary);">{t('adminSettings.testEmailTitle')}</h3>
					<div class="flex gap-3">
						<input
							type="email"
							placeholder={t('adminSettings.testEmailPlaceholder')}
							bind:value={testEmailAddress}
							disabled={!data.isAdmin}
							class="flex-1 px-3 py-2 rounded-lg text-sm"
							style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
						/>
						<button
							type="button"
							class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors"
							style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							onclick={sendTestEmail}
							disabled={testingEmail || !data.isAdmin}
						>
							{#if testingEmail}
								<Loader2 class="w-4 h-4 animate-spin" />
								{t('adminSettings.sending')}
							{:else}
								<Send class="w-4 h-4" />
								{t('adminSettings.sendTest')}
							{/if}
						</button>
					</div>
					{#if emailTestResult}
						<p class="mt-2 text-sm" style="color: {emailTestResult.success ? '#22c55e' : '#ef4444'};">
							{emailTestResult.message}
						</p>
					{/if}
				</div>
			</div>

			<!-- Email info box -->
			<div class="p-4 rounded-lg" style="background: var(--bg-secondary);">
				<h3 class="font-medium mb-2" style="color: var(--text-primary);">{t('adminSettings.emailAboutTitle')}</h3>
				<p class="text-sm" style="color: var(--text-muted);">
					{t('adminSettings.emailAboutText')}
				</p>
			</div>

		{:else if activeTab === 'notifications'}
			<!-- ntfy Notifications Tab -->
			<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
				<div class="p-4 border-b flex items-center gap-3" style="border-color: var(--border-color);">
					<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: linear-gradient(135deg, #f59e0b, #ef4444);">
						<Bell class="w-5 h-5 text-white" />
					</div>
					<div>
						<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('adminSettings.ntfyTitle')}</h2>
						<p class="text-sm" style="color: var(--text-muted);">{t('adminSettings.ntfyIntro')}</p>
					</div>
				</div>

				<div class="divide-y" style="border-color: var(--border-color);">
					<!-- Enable Toggle -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<span class="font-medium" style="color: var(--text-primary);">{t('adminSettings.ntfyEnable')}</span>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.ntfyEnableHelp')}</p>
						</div>
						<div class="w-72">
							<button aria-label={t('adminSettings.ntfyEnable')}
								type="button"
								class="toggle-switch {editedSettings['notifications.ntfy_enabled'] === 'true' ? 'active' : ''}"
								onclick={() => updateSetting('notifications.ntfy_enabled', editedSettings['notifications.ntfy_enabled'] === 'true' ? 'false' : 'true')}
								disabled={!data.isAdmin}
								role="switch"
								aria-checked={editedSettings['notifications.ntfy_enabled'] === 'true'}
							>
								<span class="toggle-knob"></span>
							</button>
						</div>
					</div>

					<!-- ntfy Server URL -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="notifications.ntfy_url" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.ntfyUrl')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.ntfyUrlHelp')}</p>
						</div>
						<div class="w-72">
							<input
								type="url"
								id="notifications.ntfy_url"
								value={editedSettings['notifications.ntfy_url'] ?? 'https://ntfy.sh'}
								oninput={(e) => updateSetting('notifications.ntfy_url', (e.target as HTMLInputElement).value)}
								disabled={!data.isAdmin}
								placeholder="https://ntfy.sh"
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							/>
						</div>
					</div>

					<!-- Admin Topic -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="notifications.ntfy_admin_topic" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.ntfyTopic')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.ntfyTopicHelp')}</p>
						</div>
						<div class="w-72">
							<input
								type="text"
								id="notifications.ntfy_admin_topic"
								value={editedSettings['notifications.ntfy_admin_topic'] ?? ''}
								oninput={(e) => updateSetting('notifications.ntfy_admin_topic', (e.target as HTMLInputElement).value)}
								disabled={!data.isAdmin}
								placeholder="bookshelf-admin"
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							/>
						</div>
					</div>
				</div>

				<!-- Test Notification Section -->
				<div class="p-4 border-t" style="border-color: var(--border-color);">
					<h3 class="font-medium mb-3" style="color: var(--text-primary);">{t('adminSettings.ntfyTestTitle')}</h3>
					<div class="flex gap-3 items-center">
						<button
							type="button"
							class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors"
							style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							onclick={sendTestNtfyNotification}
							disabled={testingNtfy || !data.isAdmin || !editedSettings['notifications.ntfy_admin_topic']}
						>
							{#if testingNtfy}
								<Loader2 class="w-4 h-4 animate-spin" />
								{t('adminSettings.sending')}
							{:else}
								<Send class="w-4 h-4" />
								{t('adminSettings.ntfySendTest')}
							{/if}
						</button>
						{#if !editedSettings['notifications.ntfy_admin_topic']}
							<span class="text-sm" style="color: var(--text-muted);">{t('adminSettings.ntfyTopicFirst')}</span>
						{/if}
					</div>
					{#if ntfyTestResult}
						<p class="mt-2 text-sm" style="color: {ntfyTestResult.success ? '#22c55e' : '#ef4444'};">
							{ntfyTestResult.message}
						</p>
					{/if}
				</div>
			</div>

			<!-- ntfy info box -->
			<div class="p-4 rounded-lg" style="background: var(--bg-secondary);">
				<h3 class="font-medium mb-2" style="color: var(--text-primary);">{t('adminSettings.ntfyAboutTitle')}</h3>
				<p class="text-sm" style="color: var(--text-muted);">
					<a href="https://ntfy.sh" target="_blank" rel="noopener" class="underline" style="color: var(--accent);">ntfy</a>
					{t('adminSettings.ntfyAboutText')}
				</p>
			</div>

		{:else if activeTab === 'integrations'}
			<!-- Integrations Tab -->
			<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
				<div class="p-4 border-b flex items-center justify-between" style="border-color: var(--border-color);">
					<div class="flex items-center gap-3">
						<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
							<Headphones class="w-5 h-5" style="color: var(--accent);" />
						</div>
						<div>
							<h2 class="text-lg font-semibold" style="color: var(--text-primary);">Audiobookshelf</h2>
							<p class="text-sm" style="color: var(--text-muted);">{t('adminSettings.absIntro')}</p>
						</div>
					</div>
					{#if editedSettings['integration.abs_enabled'] === 'true'}
						<span class="flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium" style="background: rgba(34, 197, 94, 0.1); color: #22c55e;">
							<Check class="w-4 h-4" />
							{t('adminSettings.enabled')}
						</span>
					{:else}
						<span class="flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-medium" style="background: var(--bg-tertiary); color: var(--text-muted);">
							{t('adminSettings.disabled')}
						</span>
					{/if}
				</div>

				<div class="divide-y" style="border-color: var(--border-color);">
					<!-- Enable Toggle -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<span class="font-medium" style="color: var(--text-primary);">{t('adminSettings.absEnable')}</span>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.absEnableHelp')}</p>
						</div>
						<div class="w-72">
							<button aria-label={t('adminSettings.absEnable')}
								type="button"
								class="toggle-switch {editedSettings['integration.abs_enabled'] === 'true' ? 'active' : ''}"
								onclick={() => updateSetting('integration.abs_enabled', editedSettings['integration.abs_enabled'] === 'true' ? 'false' : 'true')}
								disabled={!data.isAdmin}
								role="switch"
								aria-checked={editedSettings['integration.abs_enabled'] === 'true'}
							>
								<span class="toggle-knob"></span>
							</button>
						</div>
					</div>

					<!-- Server URL -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="integration.abs_base_url" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.absUrl')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.absUrlHelp')}</p>
						</div>
						<div class="w-72">
							<input
								type="url"
								id="integration.abs_base_url"
								value={editedSettings['integration.abs_base_url'] ?? ''}
								oninput={(e) => updateSetting('integration.abs_base_url', (e.target as HTMLInputElement).value)}
								disabled={!data.isAdmin}
								placeholder="http://192.168.1.10:13378"
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							/>
						</div>
					</div>

					<!-- API Key -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="integration.abs_api_key" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.apiKey')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">
								{t('adminSettings.absKeyHelp')}
								{#if absApiKeySet}
									{t('adminSettings.absKeySaved')}
								{/if}
							</p>
						</div>
						<div class="w-72">
							<div class="relative">
								<input
									type={showAbsApiKey ? 'text' : 'password'}
									id="integration.abs_api_key"
									bind:value={absApiKeyInput}
									disabled={!data.isAdmin}
									autocomplete="off"
									placeholder={absApiKeySet ? t('adminSettings.absKeySavedPlaceholder') : t('adminSettings.absKeyPlaceholder')}
									class="w-full px-3 py-2 pr-10 rounded-lg text-sm font-mono"
									style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
								/>
								<button
									type="button"
									class="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded hover:bg-black/10"
									onclick={() => showAbsApiKey = !showAbsApiKey}
								>
									{#if showAbsApiKey}
										<EyeOff class="w-4 h-4" style="color: var(--text-muted);" />
									{:else}
										<Eye class="w-4 h-4" style="color: var(--text-muted);" />
									{/if}
								</button>
							</div>
							{#if absApiKeySet && data.isAdmin}
								<button
									type="button"
									class="mt-2 text-xs underline"
									style="color: var(--text-muted);"
									onclick={clearAbsApiKey}
								>
									{t('adminSettings.absRemoveKey')}
								</button>
							{/if}
						</div>
					</div>

					<!-- Item sync toggle -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<span class="font-medium" style="color: var(--text-primary);">{t('adminSettings.absSyncItems')}</span>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.absSyncItemsHelp')}</p>
						</div>
						<div class="w-72">
							<button
								type="button"
								class="toggle-switch {editedSettings['integration.abs_sync_enabled'] === 'true' ? 'active' : ''}"
								onclick={() => updateSetting('integration.abs_sync_enabled', editedSettings['integration.abs_sync_enabled'] === 'true' ? 'false' : 'true')}
								disabled={!data.isAdmin}
								role="switch"
								aria-checked={editedSettings['integration.abs_sync_enabled'] === 'true'}
								aria-label={t('adminSettings.absSyncItems')}
							>
								<span class="toggle-knob"></span>
							</button>
						</div>
					</div>

					<!-- Sync owner -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="integration.abs_owner_user_id" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.absOwner')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.absOwnerHelp')}</p>
						</div>
						<div class="w-72">
							<select
								id="integration.abs_owner_user_id"
								value={editedSettings['integration.abs_owner_user_id'] ?? ''}
								onchange={(e) => updateSetting('integration.abs_owner_user_id', (e.target as HTMLSelectElement).value)}
								disabled={!data.isAdmin}
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							>
								<option value="">{t('adminSettings.notSet')}</option>
								{#each data.absStatus.ownerChoices as user (user.id)}
									<option value={String(user.id)}>{user.username} ({roleLabel(user.role)})</option>
								{/each}
							</select>
						</div>
					</div>

					<!-- Where sync-created audiobooks go -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="integration.abs_create_mode" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.absCreateMode')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.absCreateModeHelp')}</p>
						</div>
						<div class="w-72">
							<select
								id="integration.abs_create_mode"
								value={editedSettings['integration.abs_create_mode'] === 'public' ? 'public' : 'personal'}
								onchange={(e) => updateSetting('integration.abs_create_mode', (e.target as HTMLSelectElement).value)}
								disabled={!data.isAdmin}
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							>
								<option value="personal">{t('adminSettings.myLibrary')}</option>
								<option value="public">{t('adminSettings.thePublicLibrary')}</option>
							</select>
						</div>
					</div>

					<!-- Sync interval -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="integration.abs_sync_interval_minutes" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.absSchedule')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.absScheduleHelp')}</p>
						</div>
						<div class="w-72">
							<select
								id="integration.abs_sync_interval_minutes"
								value={editedSettings['integration.abs_sync_interval_minutes'] ?? '360'}
								onchange={(e) => updateSetting('integration.abs_sync_interval_minutes', (e.target as HTMLSelectElement).value)}
								disabled={!data.isAdmin}
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							>
								{#each absIntervalOptions as option (option.value)}
									<option value={option.value}>{option.label}</option>
								{/each}
							</select>
						</div>
					</div>

					<!-- Listening status (2.36.0): per person, no site toggle -->
					<div class="p-4">
						<p class="font-medium" style="color: var(--text-primary);">{t('adminSettings.listeningTitle')}</p>
						<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.listeningBefore')} <strong>{t('adminSettings.listeningToggle')}</strong> {t('adminSettings.listeningMiddle')} <a href="/admin/abs" class="underline">{t('adminSettings.listeningLink')}</a>.</p>
					</div>

					<!-- People pushback -->
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<span class="font-medium" style="color: var(--text-primary);">{t('adminSettings.absPushback')}</span>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.absPushbackHelp')}</p>
						</div>
						<div class="w-72">
							<button
								type="button"
								class="toggle-switch {editedSettings['integration.abs_sync_pushback_people'] === 'true' ? 'active' : ''}"
								onclick={() => updateSetting('integration.abs_sync_pushback_people', editedSettings['integration.abs_sync_pushback_people'] === 'true' ? 'false' : 'true')}
								disabled={!data.isAdmin}
								role="switch"
								aria-checked={editedSettings['integration.abs_sync_pushback_people'] === 'true'}
								aria-label={t('adminSettings.absPushback')}
							>
								<span class="toggle-knob"></span>
							</button>
						</div>
					</div>
				</div>

				<!-- Connection & Sync -->
				<div class="p-4 border-t" style="border-color: var(--border-color);">
					<div class="flex flex-wrap gap-3 items-center">
						<button
							type="button"
							class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors"
							style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							onclick={testAbsConnection}
							disabled={testingAbs || !data.isAdmin}
						>
							{#if testingAbs}
								<Loader2 class="w-4 h-4 animate-spin" />
								{t('adminSettings.testing')}
							{:else}
								<Plug class="w-4 h-4" />
								{t('adminSettings.testConnection')}
							{/if}
						</button>
						<button
							type="button"
							class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors"
							style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							onclick={runAbsSyncNow}
							disabled={absRunning || !data.isAdmin}
							title={t('adminSettings.syncNowTitle')}
						>
							{#if absRunning}
								<Loader2 class="w-4 h-4 animate-spin" />
								{t('adminSettings.syncing')}
							{:else}
								<RefreshCw class="w-4 h-4" />
								{t('adminSettings.syncNow')}
							{/if}
						</button>
						<label class="flex items-center gap-2 text-sm" style="color: var(--text-primary);" title={t('adminSettings.previewOnlyTitle')}>
							<input type="checkbox" bind:checked={absPreviewOnly} disabled={absRunning || !data.isAdmin} />
							{t('adminSettings.previewOnly')}
						</label>
						<a href="/admin/abs" class="text-sm font-medium ml-auto" style="color: var(--accent);">{t('adminSettings.manageSync')}</a>
					</div>
					{#if absPreviewOnly}
						<p class="mt-2 text-xs" style="color: var(--text-muted);">{t('adminSettings.previewOnlyHelp')}</p>
					{/if}

					<!-- Sync status -->
					<dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
						<dt style="color: var(--text-muted);">{t('adminSettings.lastRun')}</dt>
						<dd>
							{#if absSync.running}
								<span class="flex items-center gap-1.5" style="color: var(--text-primary);">
									<Loader2 class="w-4 h-4 animate-spin shrink-0" />
									{t('adminSettings.absRunning', { id: absSync.running.id, mode: runWord(absSync.running.mode), time: new Date(absSync.running.startedAt).toLocaleTimeString(currentLocale()) })}
								</span>
							{:else if !absSync.lastRun}
								<span style="color: var(--text-muted);">{t('adminSettings.noRunYet')}</span>
							{:else}
								{@const run = absSync.lastRun}
								<span class="flex items-start gap-1.5" style="color: {run.status === 'succeeded' ? '#22c55e' : run.status === 'partial' ? '#f59e0b' : '#ef4444'};">
									{#if run.status === 'succeeded'}<Check class="w-4 h-4 mt-0.5 shrink-0" />{:else}<AlertCircle class="w-4 h-4 mt-0.5 shrink-0" />{/if}
									<span>
										{t('adminSettings.runLine', { id: run.id, kind: runWord(run.mode === 'preview' ? 'preview' : run.triggerType), status: runWord(run.status), date: new Date(run.startedAt).toLocaleString(currentLocale()) })}{#if run.error}: {run.error}{/if}
										<span style="color: var(--text-muted);">
											{t('adminSettings.absRunCounts', { linked: run.linked, created: run.created, pushed: run.pushed, queued: run.queued, statusFlips: run.statusFlips, failed: run.failed })}{#if run.durationMs !== null} · {formatSyncDuration(run.durationMs)}{/if}
										</span>
									</span>
								</span>
							{/if}
						</dd>

						<dt style="color: var(--text-muted);">{t('adminSettings.nextRun')}</dt>
						<dd style="color: var(--text-primary);">{absNextRunLabel}</dd>

						{#if absSync.attentionOpen > 0 || absSync.staleLinks > 0 || absSync.consecutiveScheduledFailures >= 2}
							<dt style="color: var(--text-muted);">{t('adminSettings.needsLook')}</dt>
							<dd class="flex flex-wrap gap-2">
								{#if absSync.attentionOpen > 0}
									<a href="/admin/abs" class="px-2 py-0.5 rounded-full text-xs font-medium" style="background: rgba(245, 158, 11, 0.15); color: #f59e0b;">{t('adminSettings.needAttention', { count: absSync.attentionOpen })}</a>
								{/if}
								{#if absSync.staleLinks > 0}
									<a href="/admin/abs" class="px-2 py-0.5 rounded-full text-xs font-medium" style="background: rgba(239, 68, 68, 0.12); color: #ef4444;">{tp('adminSettings.staleLinks', absSync.staleLinks)}</a>
								{/if}
								{#if absSync.consecutiveScheduledFailures >= 2}
									<a href="/admin/abs" class="px-2 py-0.5 rounded-full text-xs font-medium" style="background: rgba(239, 68, 68, 0.12); color: #ef4444;">{t('adminSettings.failedInARow', { count: absSync.consecutiveScheduledFailures })}</a>
								{/if}
							</dd>
						{/if}
					</dl>
					{#if absTestResult}
						<p class="mt-2 text-sm" style="color: {absTestResult.success ? '#22c55e' : '#ef4444'};">
							{absTestResult.message}
						</p>
					{/if}
					{#if absSyncResult}
						<p class="mt-2 text-sm" style="color: {absSyncResult.success ? '#22c55e' : '#ef4444'};">
							{absSyncResult.message}
						</p>
					{/if}
				</div>
			</div>

			<!-- Audible series suggestions -->
			<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
				<div class="p-4 border-b flex items-center gap-3" style="border-color: var(--border-color);">
					<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
						<Headphones class="w-5 h-5" style="color: var(--accent);" />
					</div>
					<div>
						<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('adminSettings.audibleTitle')}</h2>
						<p class="text-sm" style="color: var(--text-muted);">{t('adminSettings.audibleIntro')}</p>
					</div>
				</div>
				<div class="divide-y" style="border-color: var(--border-color);">
					<div class="p-4 flex items-start gap-4">
						<div class="flex-1">
							<label for="integration.audible_suggest_interval_minutes" class="font-medium" style="color: var(--text-primary);">{t('adminSettings.audibleSchedule')}</label>
							<p class="text-sm mt-0.5" style="color: var(--text-muted);">{t('adminSettings.audibleScheduleHelp')}</p>
						</div>
						<div class="w-72">
							<select
								id="integration.audible_suggest_interval_minutes"
								value={editedSettings['integration.audible_suggest_interval_minutes'] ?? '0'}
								onchange={(e) => updateSetting('integration.audible_suggest_interval_minutes', (e.target as HTMLSelectElement).value)}
								disabled={!data.isAdmin}
								class="w-full px-3 py-2 rounded-lg text-sm"
								style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							>
								{#each audibleIntervalOptions as option (option.value)}
									<option value={option.value}>{option.label}</option>
								{/each}
							</select>
						</div>
					</div>
				</div>
				<div class="p-4 border-t" style="border-color: var(--border-color);">
					<div class="flex flex-wrap gap-3 items-center">
						<button
							type="button"
							class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors"
							style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							onclick={runAudibleRefreshNow}
							disabled={audibleRunning || !data.isAdmin}
						>
							{#if audibleRunning}
								<Loader2 class="w-4 h-4 animate-spin" />
								{t('adminSettings.checking')}
							{:else}
								<RefreshCw class="w-4 h-4" />
								{t('adminSettings.refreshNow')}
							{/if}
						</button>
						<span class="text-sm" style="color: var(--text-muted);">
							{t('adminSettings.audibleCounts', { withList: audibleSuggest.counts.withList, series: audibleSuggest.counts.series, noMatch: audibleSuggest.counts.noMatch, unchecked: audibleSuggest.counts.unchecked })}
						</span>
					</div>
					<dl class="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
						<dt style="color: var(--text-muted);">{t('adminSettings.lastRun')}</dt>
						<dd>
							{#if audibleSuggest.running}
								<span class="flex items-center gap-1.5" style="color: var(--text-primary);">
									<Loader2 class="w-4 h-4 animate-spin shrink-0" />
									{t('adminSettings.audibleRunning', { id: audibleSuggest.running.id, time: new Date(audibleSuggest.running.startedAt).toLocaleTimeString(currentLocale()) })}
								</span>
							{:else if !audibleSuggest.lastRun}
								<span style="color: var(--text-muted);">{t('adminSettings.noRunYet')}</span>
							{:else}
								{@const run = audibleSuggest.lastRun}
								<span class="flex items-start gap-1.5" style="color: {run.status === 'succeeded' ? '#22c55e' : run.status === 'partial' ? '#f59e0b' : '#ef4444'};">
									{#if run.status === 'succeeded'}<Check class="w-4 h-4 mt-0.5 shrink-0" />{:else}<AlertCircle class="w-4 h-4 mt-0.5 shrink-0" />{/if}
									<span>
										{t('adminSettings.runLine', { id: run.id, kind: run.scopeSeriesId !== null ? t('adminSettings.oneSeries') : runWord(run.triggerType), status: runWord(run.status), date: new Date(run.startedAt).toLocaleString(currentLocale()) })}{#if run.error}: {run.error}{/if}
										<span style="color: var(--text-muted);">
											{t('adminSettings.audibleRunCounts', { checked: run.seriesChecked, matched: run.seriesMatched, noMatch: run.seriesNoMatch, failed: run.seriesFailed, requests: run.requests })}{#if run.details?.budgetExhausted} · {t('adminSettings.audibleBudget')}{/if}{#if run.durationMs !== null} · {formatSyncDuration(run.durationMs)}{/if}
										</span>
									</span>
								</span>
							{/if}
						</dd>
						<dt style="color: var(--text-muted);">{t('adminSettings.nextRun')}</dt>
						<dd style="color: var(--text-primary);">{audibleNextRunLabel}</dd>
					</dl>
					{#if audibleRefreshResult}
						<p class="mt-2 text-sm" style="color: {audibleRefreshResult.success ? '#22c55e' : '#ef4444'};">
							{audibleRefreshResult.message}
						</p>
					{/if}
				</div>
			</div>

			<!-- Unlinked audiobooks -->
			{#if data.isAdmin}
				<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
					<div class="p-4 border-b flex items-center justify-between gap-3" style="border-color: var(--border-color);">
						<div>
							<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('adminSettings.unlinkedTitle')}</h2>
							<p class="text-sm" style="color: var(--text-muted);">
								{#if absLinkStats}
									{t('adminSettings.unlinkedCounts', { unlinked: absLinkStats.unlinkedCount, linked: absLinkStats.linkedCount })}
								{:else if !absLinkStatsError}
									{t('common.loading')}
								{/if}
							</p>
						</div>
						<button
							type="button"
							class="p-2 rounded-lg"
							style="color: var(--text-muted);"
							onclick={loadAbsLinkStats}
							title={t('adminSettings.refresh')}
							aria-label={t('adminSettings.refreshUnlinked')}
						>
							<RefreshCw class="w-4 h-4" />
						</button>
					</div>
					{#if absLinkStatsError}
						<p class="p-4 text-sm" style="color: #ef4444;">{absLinkStatsError}</p>
					{:else if absLinkStats && absLinkStats.unlinked.length === 0}
						<p class="p-4 text-sm" style="color: var(--text-muted);">{t('adminSettings.allLinked')}</p>
					{:else if absLinkStats}
						<div class="divide-y max-h-[28rem] overflow-y-auto" style="border-color: var(--border-color);">
							{#each absLinkStats.unlinked as book (book.id)}
								<div class="px-4 py-3 flex items-center gap-4">
									<div class="flex-1 min-w-0">
										<a href="/books/{book.id}" class="font-medium truncate block hover:underline" style="color: var(--text-primary);">{book.title}</a>
										<p class="text-sm truncate" style="color: var(--text-muted);">{book.author || t('adminSettings.unknownAuthor')}</p>
									</div>
									<button
										type="button"
										class="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium flex-shrink-0"
										style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
										onclick={() => absLinkTarget = { id: book.id, title: book.title }}
										disabled={editedSettings['integration.abs_enabled'] !== 'true'}
										title={editedSettings['integration.abs_enabled'] === 'true' ? t('adminSettings.findMatchTitle') : t('adminSettings.enableFirst')}
									>
										<Search class="w-4 h-4" />
										{t('adminSettings.findMatch')}
									</button>
								</div>
							{/each}
							{#if absLinkStats.unlinkedCount > absLinkStats.unlinked.length}
								<p class="px-4 py-3 text-sm" style="color: var(--text-muted);">
									{t('adminSettings.showingFirst', { shown: absLinkStats.unlinked.length, total: absLinkStats.unlinkedCount })}
								</p>
							{/if}
						</div>
					{/if}
				</div>

				<AbsLinkModal
					open={absLinkTarget !== null}
					bookId={absLinkTarget?.id ?? null}
					initialQuery={absLinkTarget?.title ?? ''}
					onClose={() => absLinkTarget = null}
					onLinked={(bookId) => {
						if (absLinkStats) {
							absLinkStats = {
								linkedCount: absLinkStats.linkedCount + 1,
								unlinkedCount: absLinkStats.unlinkedCount - 1,
								unlinked: absLinkStats.unlinked.filter((b) => b.id !== bookId)
							};
						}
					}}
				/>
			{/if}

			<!-- Audiobookshelf info box -->
			<div class="p-4 rounded-lg" style="background: var(--bg-secondary);">
				<h3 class="font-medium mb-2" style="color: var(--text-primary);">{t('adminSettings.absAboutTitle')}</h3>
				<p class="text-sm" style="color: var(--text-muted);">
					{t('adminSettings.absAboutBefore')}
					<a href="https://www.audiobookshelf.org" target="_blank" rel="noopener" class="underline" style="color: var(--accent);">Audiobookshelf</a>
					{t('adminSettings.absAboutAfter')}
				</p>
			</div>

		{:else}
			<!-- Dynamic Settings Tabs -->
			{@const tabSettings = getSettingsForTab(activeTab)}

			{#each tabSettings as [category, settings]}
				{@const info = categoryInfo[category] || { icon: Settings, title: category, description: '' }}
				<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
					<div class="p-4 border-b flex items-center gap-3" style="border-color: var(--border-color);">
						<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
							<info.icon class="w-5 h-5" style="color: var(--accent);" />
						</div>
						<div>
							<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{info.title}</h2>
							{#if info.description}
								<p class="text-sm" style="color: var(--text-muted);">{info.description}</p>
							{/if}
						</div>
					</div>

					<div class="divide-y" style="border-color: var(--border-color);">
						{#each settings as setting}
							{@const inputProps = renderInput(setting)}
							{@const isPatternSetting = setting.key.includes('path_pattern')}
							<div class="p-4 flex items-start gap-4">
								<div class="flex-1">
									<label for={setting.key} class="font-medium" style="color: var(--text-primary);">{settingLabel(setting)}</label>
									<p class="text-sm mt-0.5" style="color: var(--text-muted);">{settingDescription(setting)}</p>
									{#if isPatternSetting}
										{@const preview = setting.key === 'storage.ebook_path_pattern' ? ebookPatternPreview : setting.key === 'storage.cover_path_pattern' ? coverPatternPreview : audiobookPatternPreview}
										{#if preview}
											<div class="mt-2 flex items-center gap-2">
												<span class="text-xs font-medium" style="color: var(--text-muted);">{t('adminSettings.preview')}</span>
												<code class="text-xs px-2 py-1 rounded" style="background: var(--bg-tertiary); color: var(--accent);">{preview}</code>
											</div>
										{/if}
									{/if}
								</div>
								<div class="w-72">
									{#if setting.key === 'library.default_status'}
										<select
											id={setting.key}
											value={editedSettings[setting.key] ?? ''}
											onchange={(e) => updateSetting(setting.key, (e.target as HTMLSelectElement).value)}
											disabled={!data.isAdmin}
											class="w-full px-3 py-2 rounded-lg text-sm"
											style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
										>
											<option value="">{t('adminSettings.noDefault')}</option>
											{#each data.statuses as status}
												<option value={String(status.id)}>{status.name}</option>
											{/each}
										</select>
									{:else if setting.type === 'select' && setting.options}
										{@const selected = editedSettings[setting.key] ?? setting.value}
										<select
											id={setting.key}
											value={selected}
											onchange={(e) => updateSetting(setting.key, (e.target as HTMLSelectElement).value)}
											disabled={!data.isAdmin}
											class="w-full px-3 py-2 rounded-lg text-sm"
											style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
										>
											{#if !setting.options.some((o) => o.value === selected)}
												<option value={selected}>{selected}</option>
											{/if}
											{#each setting.options as option}
												<option value={option.value}>{optionLabel(setting, option)}</option>
											{/each}
										</select>
									{:else if setting.type === 'boolean'}
										<button aria-label={settingLabel(setting)}
											type="button"
											class="toggle-switch {editedSettings[setting.key] === 'true' ? 'active' : ''}"
											onclick={() => updateSetting(setting.key, editedSettings[setting.key] === 'true' ? 'false' : 'true')}
											disabled={!data.isAdmin}
											role="switch"
											aria-checked={editedSettings[setting.key] === 'true'}
										>
											<span class="toggle-knob"></span>
										</button>
									{:else if isPatternSetting}
										<div class="flex gap-2">
											<input
												type="text"
												id={setting.key}
												value={editedSettings[setting.key] ?? setting.value}
												oninput={(e) => {
													const value = (e.target as HTMLInputElement).value;
													updateSetting(setting.key, value);
													const patternType = setting.key === 'storage.ebook_path_pattern' ? 'ebook' : setting.key === 'storage.cover_path_pattern' ? 'cover' : 'audiobook';
													updatePatternPreview(value, patternType);
												}}
												disabled={!data.isAdmin}
												class="w-full px-3 py-2 rounded-lg text-sm font-mono"
												style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
											/>
											<button
												type="button"
												class="p-2 rounded-lg transition-colors"
												style="background: var(--bg-tertiary); color: var(--text-muted);"
												onclick={() => showPatternHelp = !showPatternHelp}
												title={t('adminSettings.showPlaceholders')}
											>
												<HelpCircle class="w-4 h-4" />
											</button>
										</div>
									{:else}
										<input
											type={inputProps.type}
											id={setting.key}
											value={editedSettings[setting.key] ?? setting.value}
											oninput={(e) => updateSetting(setting.key, (e.target as HTMLInputElement).value)}
											disabled={!data.isAdmin}
											class="w-full px-3 py-2 rounded-lg text-sm"
											style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
										/>
									{/if}
								</div>
							</div>
						{/each}
					</div>
				</div>

				<!-- Pattern Help Panel - shows after Storage category -->
				{#if category === 'storage' && showPatternHelp}
					<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary); border: 1px solid var(--border-color);">
						<div class="p-4 border-b flex items-center justify-between" style="border-color: var(--border-color);">
							<div class="flex items-center gap-3">
								<FileText class="w-5 h-5" style="color: var(--accent);" />
								<h3 class="font-semibold" style="color: var(--text-primary);">{t('adminSettings.placeholdersTitle')}</h3>
							</div>
							<button
								type="button"
								class="text-sm px-3 py-1 rounded-lg transition-colors"
								style="color: var(--text-muted);"
								onclick={() => showPatternHelp = false}
							>
								{t('common.close')}
							</button>
						</div>
						<div class="p-4">
							<p class="text-sm mb-4" style="color: var(--text-muted);">
								{t('adminSettings.placeholdersBefore')} <code class="px-1 rounded" style="background: var(--bg-tertiary);">&lt;...&gt;</code> {t('adminSettings.placeholdersAfter')}
							</p>
							<div class="grid grid-cols-1 md:grid-cols-2 gap-2">
								{#each placeholders as ph}
									<div class="flex items-start gap-3 p-2 rounded-lg" style="background: var(--bg-tertiary);">
										<code class="text-sm font-bold px-2 py-0.5 rounded" style="background: var(--accent); color: white;">
											{ph.placeholder}
										</code>
										<div class="flex-1 min-w-0">
											<p class="text-sm" style="color: var(--text-primary);">{placeholderDescription(ph)}</p>
											<p class="text-xs truncate" style="color: var(--text-muted);">{t('adminSettings.example', { example: ph.example })}</p>
										</div>
									</div>
								{/each}
							</div>
						</div>
					</div>
				{/if}
			{/each}

			<!-- MD5 Hash Generation Section -->
			{#if activeTab === 'storage' && data.isAdmin}
				<div class="rounded-xl overflow-hidden" style="background: var(--bg-secondary);">
					<div class="p-4 border-b flex items-center gap-3" style="border-color: var(--border-color);">
						<div class="w-10 h-10 rounded-lg flex items-center justify-center" style="background: var(--bg-tertiary);">
							<Hash class="w-5 h-5" style="color: var(--accent);" />
						</div>
						<div>
							<h2 class="text-lg font-semibold" style="color: var(--text-primary);">{t('adminSettings.md5Title')}</h2>
							<p class="text-sm" style="color: var(--text-muted);">{t('adminSettings.md5Intro')}</p>
						</div>
					</div>

					<div class="p-4">
						{#if hashStats}
							<div class="grid grid-cols-3 gap-4 mb-4">
								<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
									<div class="text-2xl font-bold" style="color: var(--text-primary);">{hashStats.withEbook}</div>
									<div class="text-sm" style="color: var(--text-muted);">{t('adminSettings.booksWithEbooks')}</div>
								</div>
								<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
									<div class="text-2xl font-bold" style="color: #22c55e;">{hashStats.withHash}</div>
									<div class="text-sm" style="color: var(--text-muted);">{t('adminSettings.haveHash')}</div>
								</div>
								<div class="p-3 rounded-lg" style="background: var(--bg-tertiary);">
									<div class="text-2xl font-bold" style="color: {hashStats.needsHash > 0 ? '#f59e0b' : 'var(--text-muted)'};">
										{hashStats.needsHash}
									</div>
									<div class="text-sm" style="color: var(--text-muted);">{t('adminSettings.needHash')}</div>
								</div>
							</div>
						{/if}

						<div class="flex flex-wrap items-center gap-3">
							<button
								type="button"
								class="flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors"
								style="background: var(--accent); color: white;"
								onclick={verifyEbookHashes}
								disabled={generatingHashes}
								title={t('adminSettings.verifyTitle')}
							>
								{#if generatingHashes}
									<Loader2 class="w-4 h-4 animate-spin" />
									{t('adminSettings.verifying')}
								{:else}
									<Hash class="w-4 h-4" />
									{t('adminSettings.verifyHashes')}
								{/if}
							</button>
						</div>

						{#if hashResult}
							<div class="mt-4 p-3 rounded-lg" style="background: var(--bg-tertiary);">
								{#if hashResult.added > 0}
									<p class="text-sm" style="color: #22c55e;">
										{tp('adminSettings.hashesAdded', hashResult.added)}
									</p>
								{:else if hashResult.total > 0 && hashResult.errors.length === 0}
									<p class="text-sm" style="color: var(--text-muted);">
										{t('adminSettings.noNewHashes')}
									</p>
								{/if}
								{#if hashResult.missing.length > 0}
									<p class="text-sm mt-2" style="color: #f59e0b;">
										{tp('adminSettings.filesMissing', hashResult.missing.length)}
									</p>
									<ul class="mt-1 text-xs space-y-1" style="color: var(--text-muted);">
										{#each hashResult.missing as book (book.id)}
											<li>{book.title}</li>
										{/each}
									</ul>
								{/if}
								{#if hashResult.errors.length > 0}
									<p class="text-sm mt-2" style="color: #ef4444;">
										{tp('adminSettings.errorsOccurred', hashResult.errors.length)}
									</p>
									<ul class="mt-1 text-xs space-y-1" style="color: var(--text-muted);">
										{#each hashResult.errors.slice(0, 5) as error}
											<li>• {error.title}: {error.error}</li>
										{/each}
										{#if hashResult.errors.length > 5}
											<li>• {t('adminSettings.andMore', { count: hashResult.errors.length - 5 })}</li>
										{/if}
									</ul>
								{/if}
							</div>
						{/if}
					</div>
				</div>
			{/if}

			<!-- Storage info box -->
			{#if activeTab === 'storage'}
				<div class="p-4 rounded-lg" style="background: var(--bg-secondary);">
					<h3 class="font-medium mb-2" style="color: var(--text-primary);">{t('adminSettings.storageAboutTitle')}</h3>
					<p class="text-sm" style="color: var(--text-muted);">
						{t('adminSettings.storageAboutText')}
					</p>
					<div class="mt-3 grid grid-cols-3 gap-4 text-sm">
						<div>
							<span class="font-medium" style="color: var(--text-secondary);">{t('adminSettings.defaultCovers')}</span>
							<code class="ml-2 px-2 py-0.5 rounded" style="background: var(--bg-tertiary);">./static/covers</code>
						</div>
						<div>
							<span class="font-medium" style="color: var(--text-secondary);">{t('adminSettings.defaultEbooks')}</span>
							<code class="ml-2 px-2 py-0.5 rounded" style="background: var(--bg-tertiary);">./static/ebooks</code>
						</div>
						<div>
							<span class="font-medium" style="color: var(--text-secondary);">{t('adminSettings.defaultAudiobooks')}</span>
							<code class="ml-2 px-2 py-0.5 rounded" style="background: var(--bg-tertiary);">./data/audiobooks</code>
						</div>
					</div>
				</div>
			{/if}

			<!-- Empty state for tabs with no settings -->
			{#if tabSettings.length === 0}
				<div class="rounded-xl p-8 text-center" style="background: var(--bg-secondary);">
					<p style="color: var(--text-muted);">{t('adminSettings.noSettings')}</p>
				</div>
			{/if}
		{/if}
	</div>
</div>

<style>
	.toggle-switch {
		position: relative;
		width: 44px;
		height: 24px;
		border-radius: 12px;
		background: var(--bg-tertiary);
		border: none;
		cursor: pointer;
		transition: background-color 0.2s ease;
	}

	.toggle-switch:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.toggle-switch.active {
		background: var(--accent);
	}

	.toggle-knob {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: white;
		transition: transform 0.2s ease;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
	}

	.toggle-switch.active .toggle-knob {
		transform: translateX(20px);
	}
</style>
