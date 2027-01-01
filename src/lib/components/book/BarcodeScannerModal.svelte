<script lang="ts">
	/**
	 * Reads one book's ISBN: live from the camera when the page is in a secure context
	 * (HTTPS or localhost), else from a photo; typing it always works. Emits an ISBN-13.
	 */
	import { X, ScanBarcode, Camera, Loader2 } from '@lucide/svelte';
	import { fade, scale } from 'svelte/transition';
	import { pushLayer } from '#lib/utils/layers.ts';
	import { t, type MessageKey } from '#lib/i18n/index.ts';
	import { createIsbnReader, type IsbnReader } from '#lib/utils/barcodeDecoder.ts';
	import { toIsbn13 } from '#lib/utils/isbn.ts';

	interface Props {
		open: boolean;
		onClose: () => void;
		onDetected: (isbn13: string) => void;
	}

	let { open, onClose, onDetected }: Props = $props();
	const uid = $props.id();

	const READ_INTERVAL_MS = 250;

	let video = $state<HTMLVideoElement | null>(null);
	let photoInput = $state<HTMLInputElement | null>(null);
	let camera = $state<'off' | 'starting' | 'live'>('off');
	let message = $state<MessageKey | null>(null);
	let readingPhoto = $state(false);
	let typedIsbn = $state('');
	let typedError = $state(false);

	let stream: MediaStream | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	// Bumped on every open and close, so a camera or a read that resolves late is dropped
	let session = 0;

	$effect(() => {
		if (open) return pushLayer(() => onClose());
	});

	$effect(() => {
		if (!open) return;
		const mine = ++session;
		start(mine);
		return () => {
			session++;
			stopCamera();
		};
	});

	function reader(): Promise<IsbnReader | null> {
		return createIsbnReader().catch(() => {
			message = 'barcodeScan.decoderFailed';
			return null;
		});
	}

	async function start(mine: number) {
		camera = 'off';
		message = null;
		readingPhoto = false;
		typedIsbn = '';
		typedError = false;

		if (!window.isSecureContext) {
			message = 'barcodeScan.needsHttps';
			reader(); // start loading the decoder for the photo
			return;
		}
		if (!navigator.mediaDevices?.getUserMedia) {
			message = 'barcodeScan.noCamera';
			reader();
			return;
		}

		camera = 'starting';
		const [isbnReader, media] = await Promise.all([
			reader(),
			navigator.mediaDevices
				.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
				.catch((e: unknown) => e as Error)
		]);

		if (mine !== session) {
			if (media instanceof MediaStream) media.getTracks().forEach((track) => track.stop());
			return;
		}
		if (!(media instanceof MediaStream)) {
			camera = 'off';
			message = media.name === 'NotAllowedError' || media.name === 'SecurityError' ? 'barcodeScan.denied' : 'barcodeScan.noCamera';
			return;
		}

		stream = media;
		if (!isbnReader || !video) {
			stopCamera();
			return;
		}
		video.srcObject = media;
		try {
			await video.play();
		} catch {
			// A muted inline video is allowed to play; if a browser refuses, reads just find no frame
		}
		if (mine !== session) return;
		camera = 'live';
		scan(mine, isbnReader);
	}

	function scan(mine: number, isbnReader: IsbnReader) {
		timer = setTimeout(async () => {
			if (mine !== session || !video) return;
			let isbn: string | null = null;
			if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
				isbn = await isbnReader.read(video).catch(() => null);
			}
			if (mine !== session) return;
			if (isbn) detected(isbn);
			else scan(mine, isbnReader);
		}, READ_INTERVAL_MS);
	}

	function stopCamera() {
		if (timer) clearTimeout(timer);
		timer = null;
		stream?.getTracks().forEach((track) => track.stop());
		stream = null;
		if (video) video.srcObject = null;
		camera = 'off';
	}

	function detected(isbn: string) {
		navigator.vibrate?.(80);
		session++;
		stopCamera();
		onDetected(isbn);
	}

	async function handlePhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;

		const mine = session;
		readingPhoto = true;
		const isbnReader = await reader();
		const isbn = isbnReader ? await isbnReader.read(file).catch(() => null) : null;
		if (mine !== session) return;
		readingPhoto = false;
		if (isbn) detected(isbn);
		else if (isbnReader) message = 'barcodeScan.notFound';
	}

	function submitTyped(e: SubmitEvent) {
		e.preventDefault();
		const isbn = toIsbn13(typedIsbn);
		typedError = !isbn;
		if (isbn) detected(isbn);
	}

	// A drag that starts in an input and ends on the backdrop isn't a backdrop click
	let pressStartedOnBackdrop = false;
</script>

{#if open}
	<div
		class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
		transition:fade={{ duration: 150 }}
		onmousedown={(e) => { pressStartedOnBackdrop = e.target === e.currentTarget; }}
		onclick={(e) => { if (e.target === e.currentTarget && pressStartedOnBackdrop) onClose(); }}
		role="presentation"
	>
		<div
			class="rounded-xl shadow-2xl w-full max-w-lg max-h-[95vh] flex flex-col overflow-hidden"
			style="background-color: var(--bg-secondary);"
			transition:scale={{ duration: 150, start: 0.95 }}
			role="dialog"
			aria-modal="true"
			aria-labelledby="{uid}-title"
		>
			<div class="flex items-center justify-between px-5 py-3 border-b" style="border-color: var(--border-color);">
				<div class="flex items-center gap-3">
					<ScanBarcode class="w-5 h-5" style="color: var(--accent);" />
					<h2 id="{uid}-title" class="text-lg font-semibold" style="color: var(--text-primary);">{t('barcodeScan.title')}</h2>
				</div>
				<button
					type="button"
					class="p-2 rounded-lg transition-colors hover:bg-black/10"
					style="color: var(--text-muted);"
					aria-label={t('common.close')}
					onclick={onClose}
				>
					<X class="w-5 h-5" />
				</button>
			</div>

			<div class="p-5 space-y-4 overflow-y-auto">
				{#if camera !== 'off'}
					<div class="relative rounded-lg overflow-hidden bg-black aspect-[4/3]">
						<!-- svelte-ignore a11y_media_has_caption -->
						<video bind:this={video} class="w-full h-full object-cover" playsinline muted></video>
						{#if camera === 'starting'}
							<div class="absolute inset-0 flex items-center justify-center gap-2 text-white text-sm">
								<Loader2 class="w-5 h-5 animate-spin" />
								{t('barcodeScan.starting')}
							</div>
						{:else}
							<div class="absolute inset-x-8 top-1/2 -translate-y-1/2 h-24 rounded-md border-2 border-white/80 pointer-events-none"></div>
						{/if}
					</div>
					<p class="text-sm text-center" style="color: var(--text-muted);">{t('barcodeScan.hint')}</p>
				{/if}

				{#if message}
					<p class="text-sm px-3 py-2 rounded-lg" role="status" style="background: var(--bg-tertiary); color: var(--text-secondary);">
						{t(message)}
					</p>
				{/if}

				<input
					bind:this={photoInput}
					type="file"
					accept="image/*"
					capture="environment"
					class="hidden"
					onchange={handlePhoto}
				/>
				<button
					type="button"
					class="w-full px-4 py-2.5 rounded-lg flex items-center justify-center gap-2 transition-colors"
					style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
					disabled={readingPhoto}
					onclick={() => photoInput?.click()}
				>
					{#if readingPhoto}
						<Loader2 class="w-4 h-4 animate-spin" />
						{t('barcodeScan.reading')}
					{:else}
						<Camera class="w-4 h-4" />
						{t('barcodeScan.takePhoto')}
					{/if}
				</button>

				<form class="space-y-1" onsubmit={submitTyped}>
					<label for="{uid}-isbn" class="block text-xs font-medium" style="color: var(--text-muted);">{t('barcodeScan.typeIsbn')}</label>
					<div class="flex gap-2">
						<input
							id="{uid}-isbn"
							type="text"
							autocomplete="off"
							autocapitalize="characters"
							spellcheck="false"
							class="flex-1 px-3 py-2 rounded-lg text-sm"
							style="background: var(--bg-tertiary); color: var(--text-primary); border: 1px solid var(--border-color);"
							placeholder={t('barcodeScan.isbnPlaceholder')}
							aria-invalid={typedError}
							bind:value={typedIsbn}
							oninput={() => { typedError = false; }}
						/>
						<button
							type="submit"
							class="px-4 py-2 rounded-lg text-sm font-medium"
							style="background: var(--accent); color: var(--accent-contrast, white);"
							disabled={!typedIsbn.trim()}
						>
							{t('barcodeScan.use')}
						</button>
					</div>
					{#if typedError}
						<p class="text-xs" style="color: #ef4444;">{t('barcodeScan.invalidIsbn')}</p>
					{/if}
				</form>
			</div>
		</div>
	</div>
{/if}
