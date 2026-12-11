// The rack's motion: pieces hang side-on along a chrome rail, the one under
// the cursor turns to face you while its neighbours part, the cursor's speed
// swings whatever it brushes through, and a click flies the piece into the
// product view, where its hang tag swings on its string (and flips to SOLD
// when the piece has sold). Plain DOM work on the elements Rack.tsx draws,
// found by their `data-r` names, so the motion runs at the browser's frame
// rate without React in the loop. Phones have no hover, so there the rack
// turns one piece at a time by itself.

export type RackCaption = { era: string; rest: string; price: string };

export type RackOptions = {
	captions: RackCaption[];
	sold: boolean[];
	/** Per piece: its front-to-side frame sequence, or empty for a two-photo piece. */
	frames?: string[][];
	/** Draw piece `index` in the product view, synchronously (the engine measures it next). */
	fill: (index: number) => void;
	/** The piece the product view shows, or null once it closes. */
	onChange: (index: number | null) => void;
};

export type RackEngine = {
	open: (index: number, fromRack: boolean) => Promise<void>;
	close: () => Promise<void>;
	swap: (dir: 1 | -1) => Promise<void>;
	current: () => number | null;
	kick: (amount: number) => void;
	destroy: () => void;
};

type Hanger = { el: HTMLElement; sway: HTMLElement; i: number; angle: number; vel: number; x: number; shift: number };

const NARROW = 760;
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function startRack(root: HTMLElement, options: RackOptions): RackEngine {
	const pick = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-r="${name}"]`) as T;
	const stage = pick("stage");
	const rail = pick("rail");
	const hangersEl = pick("hangers");
	const caption = pick("caption");
	const pdp = pick("pdp");
	const pdpGarment = pick("garment");
	const hero = pick<HTMLImageElement>("hero");
	const tag = pick("tag");
	const tagCard = pick("card");
	const cursor = root.querySelector<HTMLElement>('[data-r="cursor"]');
	const closeButton = pick<HTMLButtonElement>("close");

	const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
	const finePointer = matchMedia("(hover: hover) and (pointer: fine)").matches;
	const cleanups: (() => void)[] = [];
	const listen = <K extends keyof WindowEventMap>(target: Window | HTMLElement | Document, type: K | string, handler: (event: never) => void, opts?: AddEventListenerOptions) => {
		target.addEventListener(type, handler as EventListener, opts);
		cleanups.push(() => target.removeEventListener(type, handler as EventListener, opts));
	};

	const garments: Hanger[] = [...hangersEl.querySelectorAll<HTMLElement>("[data-piece]")].map((el, i) => ({
		el,
		sway: el.querySelector<HTMLElement>(".r-sway") as HTMLElement,
		i,
		angle: 0,
		vel: 0,
		x: 0,
		shift: 0,
	}));

	// Frame sequences (metadata `frames: "1"`): the piece's gallery is a
	// garment turning front-to-side. On the rack it plays through the frames
	// while turned to face you, side first then ping-ponging; in the product
	// view it turns slowly front-to-side and back. Ordinary two-photo pieces
	// keep the side/front cross-fade. Frames preload in the background (and
	// on first hover), never blocking the rack's first paint.
	const preloadedFrames = new Set<number>();
	function preloadFrames(i: number) {
		if (preloadedFrames.has(i)) return;
		preloadedFrames.add(i);
		for (const url of options.frames?.[i] ?? []) {
			const img = new Image();
			img.src = url;
			void img.decode().catch(() => {});
		}
	}
	let rackFrameTimer = 0;
	let rackFrameHanger = -1;
	function stopRackFrames(restore = true) {
		if (rackFrameTimer) window.clearInterval(rackFrameTimer);
		rackFrameTimer = 0;
		if (restore && rackFrameHanger >= 0) {
			const front = garments[rackFrameHanger]?.el.querySelector<HTMLImageElement>(".r-front");
			const first = (options.frames?.[rackFrameHanger] ?? [])[0];
			if (front && first) front.src = first;
		}
		rackFrameHanger = -1;
	}
	function playRackFrames(i: number) {
		stopRackFrames(false);
		if (reduce) return;
		const frames = options.frames?.[i] ?? [];
		if (frames.length < 3) return;
		preloadFrames(i);
		const front = garments[i].el.querySelector<HTMLImageElement>(".r-front");
		if (!front) return;
		front.src = frames[frames.length - 1];
		let at = frames.length - 1;
		let dir = -1;
		const stepMs = Math.max(12, Math.min(33, Math.round(700 / frames.length)));
		rackFrameHanger = i;
		rackFrameTimer = window.setInterval(() => {
			at += dir;
			if (at <= 0) {
				at = 0;
				dir = 1;
			} else if (at >= frames.length - 1) {
				at = frames.length - 1;
				dir = -1;
			}
			front.src = frames[at];
		}, stepMs);
	}
	let heroFrameTimer = 0;
	function stopHeroFrames() {
		if (heroFrameTimer) window.clearInterval(heroFrameTimer);
		heroFrameTimer = 0;
	}
	function playHeroFrames(i: number) {
		stopHeroFrames();
		if (reduce) return;
		const frames = options.frames?.[i] ?? [];
		if (frames.length < 3) return;
		preloadFrames(i);
		let at = 0;
		let dir = 1;
		const stepMs = Math.max(16, Math.min(40, Math.round(1400 / frames.length)));
		heroFrameTimer = window.setInterval(() => {
			at += dir;
			if (at >= frames.length - 1) {
				at = frames.length - 1;
				dir = -1;
			} else if (at <= 0) {
				at = 0;
				dir = 1;
			}
			hero.src = frames[at];
		}, stepMs);
	}

	let layout = { railLeft: 0, railTop: 0, railW: 0, spacing: 0, gh: 0, stageLeft: 0, stageTop: 0, inset: 0, gap: 0 };
	function measure() {
		if (garments.length === 0) return;
		const sr = stage.getBoundingClientRect();
		const rr = rail.getBoundingClientRect();
		const gh = parseFloat(getComputedStyle(garments[0].el).height);
		const n = garments.length;
		const inset = Math.min(70, rr.width * 0.06);
		const spacing = n > 1 ? (rr.width - inset * 2) / (n - 1) : 0;
		layout = { ...layout, railLeft: rr.left - sr.left, railTop: rr.top - sr.top + rr.height / 2, railW: rr.width, spacing, gh, stageLeft: sr.left, stageTop: sr.top, inset };
		garments.forEach((g, i) => {
			g.x = n > 1 ? layout.railLeft + inset + spacing * i : layout.railLeft + rr.width / 2;
			g.el.style.setProperty("--x", `${g.x}px`);
			g.el.style.setProperty("--y", `${layout.railTop - gh * 0.026}px`);
		});
		// how far neighbours step aside so the turned garment has room
		const frontW = gh * 0.74 * 1.24;
		const sideW = gh * 0.2;
		layout.gap = Math.max(0, frontW / 2 + sideW / 2 + 6 - spacing);
		const lift = spacing < 70 ? 1.08 : 1.24;
		garments.forEach((g) => g.el.style.setProperty("--lift", String(lift)));
		applyShift();
	}
	// The page scrolls (the rack sits above reviews and the footer), so the
	// stage's place on screen is read again on scroll.
	function place() {
		const sr = stage.getBoundingClientRect();
		layout.stageLeft = sr.left;
		layout.stageTop = sr.top;
	}

	// hover: turn to face, neighbours part
	let hovered = -1;
	function applyShift() {
		garments.forEach((g, i) => {
			let s = 0;
			if (hovered >= 0 && i !== hovered) {
				const d = Math.abs(i - hovered);
				// the nearest piece moves most; the rest bunch up behind it like hangers pushed along a rail
				const room = i < hovered ? garments[i].x - (layout.railLeft + 18) : layout.railLeft + layout.railW - 18 - garments[i].x;
				const want = layout.gap * Math.max(0.3, 1 - (d - 1) * 0.24);
				s = (i < hovered ? -1 : 1) * Math.min(want, Math.max(0, room)) * (finePointer ? 1 : 0.4);
			}
			if (s !== g.shift) {
				g.vel += (s - g.shift) * -0.00055;
				g.shift = s;
			}
			g.el.style.setProperty("--shift", `${s}px`);
		});
	}
	function setHover(i: number) {
		if (i === hovered) return;
		if (hovered >= 0) garments[hovered]?.el.classList.remove("on");
		stopRackFrames();
		hovered = i;
		if (i >= 0) {
			const g = garments[i];
			g.el.classList.add("on");
			playRackFrames(i);
			g.vel *= 0.3;
			const words = options.captions[i];
			caption.replaceChildren();
			if (words) {
				const era = document.createElement("em");
				era.className = "r-era";
				era.textContent = words.era;
				const price = document.createElement("span");
				price.textContent = words.price;
				caption.append(...(words.era ? [era, " "] : []), words.rest, price);
			}
			caption.classList.add("show");
			if (cursor) cursor.textContent = options.sold[i] ? "Sold" : "View";
			stage.classList.add("hovering");
		} else {
			caption.classList.remove("show");
			stage.classList.remove("hovering");
		}
		applyShift();
	}
	garments.forEach((g, i) => {
		listen(g.el, "pointerenter", (e: PointerEvent) => {
			if (e.pointerType === "mouse") setHover(i);
		});
		listen(g.el, "pointerleave", (e: PointerEvent) => {
			if (e.pointerType === "mouse" && hovered === i) setHover(-1);
		});
		listen(g.el, "focus", () => {
			if (g.el.matches(":focus-visible")) setHover(i);
		});
		listen(g.el, "blur", () => {
			if (hovered === i) setHover(-1);
		});
		listen(g.el, "click", () => void open(i, true));
	});

	// pointer: velocity nudges any garment the cursor brushes through
	let px = -999;
	let py = -999;
	let pvx = 0;
	let lastMove = 0;
	listen(
		window,
		"pointermove",
		(e: PointerEvent) => {
			const now = performance.now();
			if (px > -999) {
				const dt = Math.max(8, now - lastMove);
				pvx = pvx * 0.5 + ((e.clientX - px) / dt) * 16 * 0.5;
			}
			px = e.clientX;
			py = e.clientY;
			lastMove = now;
			if (finePointer && cursor) {
				cursor.style.left = `${px}px`;
				cursor.style.top = `${py}px`;
			}
		},
		{ passive: true },
	);
	listen(window, "scroll", place, { passive: true });

	function brush() {
		if (performance.now() - lastMove > 60) {
			pvx *= 0.8;
			return;
		}
		const lx = px - layout.stageLeft;
		const ly = py - layout.stageTop;
		if (ly < layout.railTop || ly > layout.railTop + layout.gh) return;
		garments.forEach((g, i) => {
			const cx = g.x + g.shift;
			const half = i === hovered ? layout.gh * 0.42 : layout.gh * 0.12;
			if (Math.abs(lx - cx) < half) {
				const depth = (ly - layout.railTop) / layout.gh;
				g.vel += -pvx * 0.0009 * (0.35 + depth) * (i === hovered ? 0.25 : 1);
			}
		});
	}

	// pendulum physics, angles in radians
	let frame = 0;
	let running = false;
	function step() {
		brush();
		for (const g of garments) {
			const k = g.i === hovered ? 0.09 : 0.035;
			g.vel += -k * g.angle;
			g.vel *= g.i === hovered ? 0.8 : 0.935;
			g.angle += g.vel;
			g.angle = Math.max(-0.28, Math.min(0.28, g.angle));
			g.sway.style.transform = `rotate(${g.angle}rad)`;
		}
		swingTag();
		frame = requestAnimationFrame(step);
	}
	function run(on: boolean) {
		if (on === running) return;
		running = on;
		if (on) frame = requestAnimationFrame(step);
		else cancelAnimationFrame(frame);
	}
	// the loop rests while the rack is scrolled out of sight
	const seen = new IntersectionObserver((entries) => run(entries.some((entry) => entry.isIntersecting)));
	seen.observe(stage);
	cleanups.push(() => seen.disconnect());

	// product view
	let current: number | null = null;
	let viewing = false;
	let busy = false;
	let flipTimer = 0;
	const tagState = { angle: 0, vel: 0 };

	function resetTag() {
		window.clearTimeout(flipTimer);
		tagCard.style.transition = "none";
		tagCard.classList.remove("flipped");
		void tagCard.offsetWidth;
		tagCard.style.transition = "";
	}
	function flipIfSold(delay: number) {
		if (current === null || !options.sold[current]) return;
		flipTimer = window.setTimeout(
			() => {
				tagCard.classList.add("flipped");
				tagState.vel += 0.08;
			},
			reduce ? 0 : delay,
		);
	}
	function fill(i: number) {
		options.fill(i);
		resetTag();
	}
	function rectOfFront(i: number) {
		const front = garments[i]?.el.querySelector(".r-front");
		return (front ?? garments[i].el).getBoundingClientRect();
	}
	function placeGarment() {
		// centre the hero image horizontally once its width is known
		const w = hero.getBoundingClientRect().width || hero.naturalWidth * (pdpGarment.getBoundingClientRect().height / (hero.naturalHeight || 1));
		pdpGarment.style.marginLeft = `${-w / 2}px`;
	}
	function show(on: boolean) {
		pdp.classList.toggle("open", on);
		pdp.setAttribute("aria-hidden", on ? "false" : "true");
		stage.classList.toggle("viewing", on);
		viewing = on;
	}

	async function open(i: number, fromRack: boolean) {
		if (busy || !garments[i]) return;
		if (viewing && current === i) return;
		busy = true;
		current = i;
		fill(i);
		await hero.decode().catch(() => {});
		placeGarment();
		let from: DOMRect | null = null;
		if (fromRack && !viewing) {
			setHover(i);
			await wait(hovered === i && finePointer ? 0 : 260);
			from = rectOfFront(i);
		}
		show(true);
		if (from && !reduce) {
			const to = pdpGarment.getBoundingClientRect();
			garments[i].el.style.visibility = "hidden";
			const dx = from.left - to.left;
			const dy = from.top - to.top;
			const s = from.height / to.height;
			await pdpGarment.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: "translate(0, 0) scale(1)" }], { duration: 820, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }).finished.catch(() => {});
			garments[i].el.style.visibility = "";
		}
		tagState.vel += 0.05;
		flipIfSold(380);
		setHover(-1);
		playHeroFrames(i);
		busy = false;
		options.onChange(i);
		closeButton.focus({ preventScroll: true });
	}

	async function close() {
		if (busy || !viewing || current === null) return;
		busy = true;
		const i = current;
		stopHeroFrames();
		const firstFrame = (options.frames?.[i] ?? [])[0];
		if (firstFrame) hero.src = firstFrame;
		const g = garments[i];
		g.el.classList.add("on");
		hovered = i;
		applyShift();
		await wait(30);
		const to = rectOfFront(i);
		const from = pdpGarment.getBoundingClientRect();
		show(false);
		if (!reduce) {
			g.el.style.visibility = "hidden";
			const anim = pdpGarment.animate(
				[
					{ transform: "translate(0, 0) scale(1)", opacity: 1 },
					{ transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.height / from.height})`, opacity: 1 },
				],
				{ duration: 700, easing: "cubic-bezier(0.65, 0, 0.35, 1)" },
			);
			pdpGarment.style.opacity = "1";
			await anim.finished.catch(() => {});
			g.el.style.visibility = "";
		}
		pdpGarment.style.opacity = "";
		g.vel += 0.03;
		setHover(-1);
		current = null;
		busy = false;
		options.onChange(null);
		g.el.focus({ preventScroll: true });
	}

	async function swap(dir: 1 | -1) {
		if (busy || current === null) return;
		busy = true;
		stopHeroFrames();
		const next = (current + dir + garments.length) % garments.length;
		if (!reduce) {
			await pdpGarment.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${-dir * 90}px) rotate(${-dir * 4}deg)`, opacity: 0 }], { duration: 260, easing: "cubic-bezier(0.65, 0, 0.35, 1)" }).finished.catch(() => {});
		}
		current = next;
		fill(next);
		await hero.decode().catch(() => {});
		placeGarment();
		if (!reduce) {
			await pdpGarment.animate([{ transform: `translateX(${dir * 90}px) rotate(${dir * 4}deg)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 520, easing: "cubic-bezier(0.16, 1, 0.3, 1)" }).finished.catch(() => {});
		}
		tagState.vel += dir * 0.09;
		flipIfSold(160);
		playHeroFrames(next);
		busy = false;
		options.onChange(next);
	}

	listen(document, "keydown", (e: KeyboardEvent) => {
		if (!viewing) return;
		if (e.key === "Escape") void close();
		if (e.key === "ArrowRight") void swap(1);
		if (e.key === "ArrowLeft") void swap(-1);
	});
	listen(pdp, "click", (e: MouseEvent) => {
		if (e.target === pdp) void close();
	});

	// hang tag: a pendulum that answers the cursor
	function swingTag() {
		if (!viewing) return;
		tagState.vel += -pvx * 0.00045;
		tagState.vel += -0.05 * tagState.angle;
		tagState.vel *= 0.94;
		tagState.angle = Math.max(-0.6, Math.min(0.6, tagState.angle + tagState.vel));
		tag.style.transform = `rotate(${tagState.angle}rad)${innerWidth <= NARROW ? " scale(0.8)" : ""}`;
	}

	// cursor tag over garments
	if (finePointer && cursor) {
		listen(hangersEl, "pointerover", () => cursor.classList.add("show"));
		listen(hangersEl, "pointerout", (e: PointerEvent) => {
			if (!hangersEl.contains(e.relatedTarget as Node | null)) cursor.classList.remove("show");
		});
	}

	// entrance: the rack gets pushed along the rail
	const timers: number[] = [];
	function enter() {
		if (reduce) return;
		garments.forEach((g, i) => {
			g.el.style.setProperty("--enter", `${innerWidth * 0.75 + i * 40}px`);
		});
		requestAnimationFrame(() =>
			requestAnimationFrame(() => {
				garments.forEach((g, i) => {
					timers.push(
						window.setTimeout(
							() => {
								g.el.classList.add("entering");
								g.el.style.setProperty("--enter", "0px");
								timers.push(
									window.setTimeout(() => {
										g.vel += 0.06 + i * 0.004;
										g.el.classList.remove("entering");
									}, 820),
								);
							},
							120 + i * 85,
						),
					);
				});
			}),
		);
	}

	// phones have no hover, so the rack shows itself off: one piece turns to face you at a time
	if (!finePointer && !reduce && garments.length > 0) {
		let k = 0;
		const turn = window.setInterval(() => {
			if (viewing || busy || document.hidden || !running) return;
			if (hovered >= 0) {
				setHover(-1);
				return;
			}
			// the next piece turns once its front photo is in
			const front = garments[k % garments.length].el.querySelector<HTMLImageElement>(".r-front");
			if (front && !front.complete) return;
			setHover(k % garments.length);
			k += 1;
		}, 1600);
		cleanups.push(() => window.clearInterval(turn));
	}

	const resize = new ResizeObserver(() => {
		measure();
		if (viewing) placeGarment();
	});
	resize.observe(stage);
	cleanups.push(() => resize.disconnect());
	// A piece's front photo shows only once it turns, so it isn't in the
	// page's first load (Rack.tsx gives it no src): it loads now, piece 0
	// first.
	for (const g of garments) {
		const front = g.el.querySelector<HTMLImageElement>(".r-front");
		if (front?.dataset.src && !front.getAttribute("src")) front.src = front.dataset.src;
	}
	// Frame pieces: warm every frame in the background, one piece at a time,
	// so a first hover turns smoothly instead of waiting on the network.
	garments.forEach((_g, i) => {
		if ((options.frames?.[i] ?? []).length < 3) return;
		const warm = window.setTimeout(() => preloadFrames(i), 1000 + i * 500);
		cleanups.push(() => window.clearTimeout(warm));
	});
	void document.fonts?.ready.then(measure);
	measure();
	enter();
	// Shown only once placed (Rack.tsx hides them until then), so they start
	// at their entrance positions instead of sliding there from the corner.
	void root.offsetWidth;
	root.classList.add("r-placed");
	run(true);

	return {
		open,
		close,
		swap,
		current: () => (viewing ? current : null),
		kick: (amount) => {
			tagState.vel += amount;
		},
		destroy: () => {
			run(false);
			stopRackFrames(false);
			stopHeroFrames();
			window.clearTimeout(flipTimer);
			for (const timer of timers) window.clearTimeout(timer);
			for (const undo of cleanups) undo();
			root.classList.remove("r-placed");
		},
	};
}
