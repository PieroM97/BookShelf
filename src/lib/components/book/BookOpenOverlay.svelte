<script lang="ts">
	import { beforeNavigate } from '$app/navigation';
	import { tick } from 'svelte';
	import {
		containedRect,
		coverFitRect,
		landingPath,
		liftTransform,
		shouldAnimateBookOpen,
		unfoldHinge,
		type Rect,
		type Transform
	} from '#lib/utils/bookOpen.ts';

	/**
	 * "The book opens into its page": when a card cover (data-book-card / data-book-cover) leads to
	 * its book page, the cover lifts toward the reader, lands on the page's own cover
	 * (data-book-page-cover, hidden until then, so there is only ever one cover), and the details
	 * column (data-book-page-details) swings open from it like the right-hand page of a book while
	 * the rest of the left column (data-book-page-aside) fades in. Mounted once in the root layout.
	 */

	const LIFT = 1.15;
	const LIFT_MS = 600;
	const LAND_MS = 520;
	const OVERSHOOT = 1.08;
	const FADE_DELAY_MS = 290;
	const FADE_MS = 320;
	const UNFOLD_DELAY_MS = 310;
	const UNFOLD_MS = 560;
	const ABORT_MS = 160;
	/** A double-click or the Enter that opened the book must not skip its own animation */
	const SKIP_GRACE_MS = 300;
	const ACTIVATION_TTL_MS = 1000;
	const SAFETY_TIMEOUT_MS = 10_000;

	interface Activation {
		target: Element;
		modified: boolean;
		at: number;
	}

	interface Flight {
		rect: Rect;
		/** Image covers are redrawn from their URL; generated covers are cloned */
		src: string | null;
		clone: Node | null;
	}

	let flight = $state.raw<Flight | null>(null);
	let flyerEl = $state<HTMLElement>();
	let coverEl = $state<HTMLElement>();
	let frontEl = $state<HTMLElement>();

	// Bookkeeping, not rendered
	let activation: Activation | null = null;
	let runId = 0;
	let startedAt = 0;
	let hiddenSource: HTMLElement | null = null;
	let hiddenTarget: HTMLElement | null = null;
	let safetyTimer: ReturnType<typeof setTimeout> | undefined;
	let flyerAnimations: Animation[] = [];
	let pageAnimations: Animation[] = [];

	function isModified(e: MouseEvent | KeyboardEvent): boolean {
		return e.metaKey || e.ctrlKey || e.shiftKey || e.altKey;
	}

	// Remember what the user just activated: beforeNavigate doesn't say which card a goto came from
	$effect(() => {
		const onClick = (e: MouseEvent) => {
			if (e.target instanceof Element) activation = { target: e.target, modified: isModified(e), at: performance.now() };
		};
		const onKeydown = (e: KeyboardEvent) => {
			if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof Element) {
				activation = { target: e.target, modified: isModified(e), at: performance.now() };
			}
		};
		document.addEventListener('click', onClick, true);
		document.addEventListener('keydown', onKeydown, true);
		return () => {
			document.removeEventListener('click', onClick, true);
			document.removeEventListener('keydown', onKeydown, true);
		};
	});

	function toRect(r: DOMRect): Rect {
		return { x: r.left, y: r.top, width: r.width, height: r.height };
	}

	function toTransform(t: Transform): string {
		return `translate(${t.x}px, ${t.y}px) scale(${t.scale})`;
	}

	/** Visible on screen and inside the scrolling <main>, not clipped away under the navbar */
	function isVisible(el: Element): boolean {
		const r = el.getBoundingClientRect();
		if (r.width === 0 || r.height === 0) return false;
		const clip = el.closest('main')?.getBoundingClientRect();
		const top = Math.max(0, clip?.top ?? 0);
		const bottom = Math.min(innerHeight, clip?.bottom ?? innerHeight);
		return r.bottom > top && r.top < bottom && r.right > 0 && r.left < innerWidth;
	}

	/** The cover of the card the activation came from, if it's that book's, drawn and on screen */
	function findCover(from: Element | null, bookId: string | undefined): HTMLElement | null {
		if (!from || !bookId) return null;
		const card = from.closest(`[data-book-card="${CSS.escape(bookId)}"]`);
		const cover = card?.querySelector<HTMLElement>('[data-book-cover]');
		if (!cover) return null;
		// Not loaded or broken: it would fly as an empty box
		if (cover instanceof HTMLImageElement && (!cover.complete || cover.naturalWidth === 0)) return null;
		return isVisible(cover) ? cover : null;
	}

	function restoreSource() {
		hiddenSource?.style.removeProperty('visibility');
		hiddenSource = null;
	}

	function restoreTarget() {
		hiddenTarget?.style.removeProperty('visibility');
		hiddenTarget = null;
	}

	function cancelAll(list: Animation[]) {
		for (const a of list) a.cancel();
	}

	/** Drop the flying cover: the page's own cover shows; the page keeps opening */
	function endFlight() {
		clearTimeout(safetyTimer);
		cancelAll(flyerAnimations);
		flyerAnimations = [];
		restoreTarget();
		restoreSource();
		removeSkipListeners();
		flight = null;
	}

	/** Skip, abort, timeout, Back, or a new navigation: everything back to normal at once */
	function finish() {
		runId++;
		endFlight();
		cancelAll(pageAnimations);
		pageAnimations = [];
	}

	function skip(e: Event) {
		if (performance.now() - startedAt < SKIP_GRACE_MS) return;
		if (e instanceof KeyboardEvent && e.repeat) return;
		finish();
	}

	// Back/Forward during a slow load skips beforeNavigate (SvelteKit is still navigating)
	const onPopstate = () => finish();

	function addSkipListeners() {
		window.addEventListener('pointerdown', skip, true);
		window.addEventListener('keydown', skip, true);
		window.addEventListener('popstate', onPopstate);
	}

	function removeSkipListeners() {
		window.removeEventListener('pointerdown', skip, true);
		window.removeEventListener('keydown', skip, true);
		window.removeEventListener('popstate', onPopstate);
	}

	function play(list: Animation[], el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
		const a = el.animate(keyframes, options);
		list.push(a);
		return a;
	}

	/** Toward the reader while the page loads; usually cut short by the landing after a few ms */
	function lift(rect: Rect) {
		if (!flyerEl || !coverEl || !frontEl) return;
		const opts: KeyframeAnimationOptions = { duration: LIFT_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' };
		play(flyerAnimations, flyerEl, [{ transform: 'translate(0px, 0px) scale(1)' }, { transform: toTransform(liftTransform(rect, LIFT)) }], opts);
		play(flyerAnimations, coverEl, [{ transform: 'rotateX(0deg) rotateY(0deg)' }, { transform: 'rotateX(4deg) rotateY(-10deg)' }], opts);
		play(
			flyerAnimations,
			frontEl,
			[{ boxShadow: '0 2px 4px rgb(0 0 0 / 0.25)' }, { boxShadow: `0 ${18 / LIFT}px ${36 / LIFT}px rgb(0 0 0 / 0.4)` }],
			opts
		);
	}

	/** From wherever the lift got to, over the page cover (closer), then settled exactly on it */
	function land(rect: Rect, target: Rect): Promise<unknown> {
		if (!flyerEl || !coverEl || !frontEl) return Promise.resolve();
		const from = {
			flyer: getComputedStyle(flyerEl).transform,
			cover: getComputedStyle(coverEl).transform,
			shadow: getComputedStyle(frontEl).boxShadow
		};
		cancelAll(flyerAnimations);
		flyerAnimations = [];

		const { mid, end } = landingPath(rect, target, OVERSHOOT);
		const opts: KeyframeAnimationOptions = { duration: LAND_MS, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' };
		const moved = play(
			flyerAnimations,
			flyerEl,
			[
				{ transform: from.flyer === 'none' ? 'translate(0px, 0px) scale(1)' : from.flyer },
				{ transform: toTransform(mid), offset: 0.6 },
				{ transform: toTransform(end) }
			],
			opts
		);
		play(
			flyerAnimations,
			coverEl,
			[
				{ transform: from.cover === 'none' ? 'rotateX(0deg) rotateY(0deg)' : from.cover },
				{ transform: 'rotateX(3deg) rotateY(-10deg)', offset: 0.5 },
				{ transform: 'rotateX(0deg) rotateY(0deg)' }
			],
			opts
		);
		// Shadow sizes are divided by the scale so they read the same at any size
		play(
			flyerAnimations,
			frontEl,
			[
				{ boxShadow: from.shadow === 'none' ? '0 2px 4px rgb(0 0 0 / 0.25)' : from.shadow },
				{ boxShadow: `0 ${22 / mid.scale}px ${44 / mid.scale}px rgb(0 0 0 / 0.45)`, offset: 0.6 },
				{ boxShadow: `0 ${6 / end.scale}px ${12 / end.scale}px rgb(0 0 0 / 0.3)` }
			],
			opts
		);
		return moved.finished;
	}

	/** Every element of `root` that doesn't contain `keep`, walking up from `keep`: the cover stays, the rest fades */
	function aroundPath(keep: Element, root: Element): Element[] {
		const out: Element[] = [];
		let node: Element = keep;
		while (node !== root && node.parentElement) {
			const parent: Element = node.parentElement;
			for (const child of parent.children) if (child !== node) out.push(child);
			node = parent;
		}
		return out;
	}

	/** The page opens around the landing cover: details swing open from it, the left column fades in */
	function openPage(target: HTMLElement) {
		const aside = document.querySelector('[data-book-page-aside]');
		if (aside?.contains(target)) {
			for (const el of aroundPath(target, aside)) {
				play(pageAnimations, el, [{ opacity: 0 }, { opacity: 1 }], {
					duration: FADE_MS,
					delay: FADE_DELAY_MS,
					easing: 'ease-out',
					fill: 'backwards'
				});
			}
		}

		const details = document.querySelector('[data-book-page-details]');
		const box = target.parentElement;
		if (!details || !box) return;
		const d = toRect(details.getBoundingClientRect());
		// Hinge around the part of the column that is on screen, not the middle of a long page
		const top = Math.max(d.y, 0);
		const bottom = Math.min(d.y + d.height, innerHeight);
		const sideBySide = unfoldHinge(toRect(box.getBoundingClientRect()), d) === 'left';
		const origin = sideBySide ? `0px ${(top + bottom) / 2 - d.y}px` : `${d.width / 2}px ${top - d.y}px`;
		const perspective = `perspective(${Math.max(1600, (sideBySide ? d.width : bottom - top) * 2.5)}px)`;
		const [from, to] = sideBySide ? ['rotateY(-70deg)', 'rotateY(0deg)'] : ['rotateX(70deg)', 'rotateX(0deg)'];
		play(
			pageAnimations,
			details,
			[
				{ transformOrigin: origin, transform: `${perspective} ${from}`, opacity: 0 },
				{ transformOrigin: origin, opacity: 1, offset: 0.3 },
				{ transformOrigin: origin, transform: `${perspective} ${to}`, opacity: 1 }
			],
			{ duration: UNFOLD_MS, delay: UNFOLD_DELAY_MS, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'backwards' }
		);
	}

	/** Cancelled, failed, or no cover to land on: fade out from wherever it is */
	async function fadeAway(): Promise<void> {
		if (!flyerEl) return;
		await play(flyerAnimations, flyerEl, [{ opacity: 0 }], { duration: ABORT_MS, fill: 'forwards' }).finished;
	}

	/** Measure and lift the cover now: with preloaded data the new page replaces this one within a frame */
	function start(source: HTMLElement, complete: Promise<void>) {
		const id = ++runId;
		startedAt = performance.now();
		const box = toRect(source.getBoundingClientRect());
		let rect = box;
		let aspect = box.width / box.height;
		let src: string | null = null;
		let clone: Node | null = null;
		if (source instanceof HTMLImageElement) {
			src = source.currentSrc || source.src;
			aspect = source.naturalWidth / source.naturalHeight;
			// Fly the whole image at its own shape, as the page will show it
			rect =
				getComputedStyle(source).objectFit === 'contain'
					? containedRect(box, source.naturalWidth, source.naturalHeight)
					: coverFitRect(box, aspect);
		} else {
			clone = source.cloneNode(true);
		}

		flight = { rect, src, clone };
		// The book has left its place on the shelf
		source.style.visibility = 'hidden';
		hiddenSource = source;
		safetyTimer = setTimeout(finish, SAFETY_TIMEOUT_MS);
		void run(id, rect, aspect, complete);
	}

	async function run(id: number, rect: Rect, aspect: number, complete: Promise<void>) {
		// Set from the rejection callback, so it must not narrow to false
		let failed = false as boolean;
		const arrived = complete.then(
			() => true,
			() => {
				failed = true;
				return false;
			}
		);

		await tick();
		// A later beforeNavigate (unsaved changes) cancelled before the first paint: drop it unseen
		if (id !== runId) return;
		if (failed) {
			finish();
			return;
		}

		addSkipListeners();
		lift(rect);
		const ok = await arrived;
		if (id !== runId) return;

		const target = ok ? document.querySelector<HTMLElement>('[data-book-page-cover]') : null;
		if (!target || !isVisible(target)) {
			// The card cover comes back only once the flying one is gone
			await fadeAway().catch(() => {});
			if (id === runId) finish();
			return;
		}

		// The old page is gone: the page cover takes over from the card cover, hidden until the landing
		restoreSource();
		target.style.visibility = 'hidden';
		hiddenTarget = target;
		const landingRect = containedRect(toRect(target.getBoundingClientRect()), aspect, 1);
		openPage(target);

		await land(rect, landingRect).catch(() => {});
		if (id !== runId) return;
		// Same place, same image: swapping the flying cover for the page's is invisible
		endFlight();
	}

	beforeNavigate((nav) => {
		finish();

		const act = activation && performance.now() - activation.at < ACTIVATION_TTL_MS ? activation : null;
		activation = null;
		const to = nav.to;
		if (!to) return;

		const animate = shouldAnimateBookOpen({
			type: nav.type,
			toRouteId: to.route.id,
			fromPath: nav.from?.url.pathname ?? null,
			toPath: to.url.pathname,
			willUnload: nav.willUnload,
			reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
			modifiedClick: act?.modified ?? false
		});
		if (!animate) return;

		const source = findCover(act?.target ?? document.activeElement, to.params?.id);
		if (source) start(source, nav.complete);
	});

	function mountClone(el: HTMLElement) {
		if (flight?.clone) el.replaceChildren(flight.clone);
	}
</script>

{#if flight}
	<div
		class="book-open-flyer"
		bind:this={flyerEl}
		aria-hidden="true"
		inert
		style:left="{flight.rect.x}px"
		style:top="{flight.rect.y}px"
		style:width="{flight.rect.width}px"
		style:height="{flight.rect.height}px"
		style:perspective="{flight.rect.height * 4}px"
	>
		<div class="book-open-cover" bind:this={coverEl}>
			<div class="front" bind:this={frontEl}>
				{#if flight.src}
					<img src={flight.src} alt="" />
				{:else}
					<div class="clone" {@attach mountClone}></div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.book-open-flyer {
		position: fixed;
		z-index: 100;
		transform-origin: 0 0;
		pointer-events: none;
	}

	.book-open-cover {
		position: absolute;
		inset: 0;
		transform-origin: left center;
	}

	.front {
		position: absolute;
		inset: 0;
		overflow: hidden;
		border-radius: 2px 4px 4px 2px;
	}

	.front img,
	.front .clone {
		display: block;
		width: 100%;
		height: 100%;
	}

	.front img {
		object-fit: cover;
	}
</style>
