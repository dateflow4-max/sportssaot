import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { SHOP } from "../../custom/shop.config";
import { useCartStore } from "../../lib/cart";
import type { Piece } from "../rack";
import type { RackData } from "../rack.functions";
import { BackLink } from "./Back";
import { priceText, useAddToBag } from "./Cards";
import { Reviews, Signup } from "./Home";
import { type RackEngine, startRack } from "./rack-engine";

// The home page: the rack. Every piece the store sells hangs side-on on a
// chrome rail (rack-engine.ts moves it); a click opens the piece in the
// product view on the same screen, with its one size, measurements, era,
// condition, a swinging hang tag and the buy buttons. A sold piece stays on
// the rack, greyed, its tag flipped to SOLD. Reviews and the email signup
// sit below the rack.


const RACK_STYLES = `
.r-root {
	position: relative; display: grid; grid-template-rows: minmax(0, 1fr);
	height: calc(100svh - 62px); min-height: 600px; max-height: 1100px;
	padding-inline: var(--pad); overflow: hidden;
	--gh: clamp(220px, 45vh, 520px); --r-out: cubic-bezier(0.16, 1, 0.3, 1); --r-io: cubic-bezier(0.65, 0, 0.35, 1);
	font-size: 14px;
}
.r-root .r-g, .r-root .r-nav { background: none; border: 0; padding: 0; }
.r-root .r-pill {
	display: inline-flex; align-items: center; justify-content: center; gap: 8px;
	height: 34px; padding: 0 16px; border: 1px solid var(--ink); border-radius: 999px;
	font-size: 11px; letter-spacing: .14em; text-transform: uppercase; font-weight: 500; font-stretch: 112%;
	transition: background .25s, color .25s, border-color .25s; white-space: nowrap;
}
.r-root .r-pill:hover { background: var(--ink); color: var(--paper); }
.r-root .r-solid { background: var(--accent); color: var(--accent-ink) !important; border-color: var(--accent); }
.r-root .r-solid:hover { background: var(--ink); border-color: var(--ink); }
.r-root .r-pill:disabled { background: transparent; color: var(--muted) !important; border-color: var(--line); cursor: default; }
.r-root .r-era, .r-root .r-chip.r-era { text-transform: none; font-style: normal; }

.r-stage { position: relative; min-height: 0; }
.r-rack { position: absolute; inset: 0; transition: opacity .5s var(--r-io), transform .7s var(--r-io); }
.r-rail {
	position: absolute; left: 50%; top: 18%; width: min(1120px, 90%); height: 9px; transform: translateX(-50%); border-radius: 9px;
	background: linear-gradient(180deg, var(--color-rail-1) 0%, var(--color-rail-2) 35%, var(--color-rail-3) 62%, var(--color-rail-4) 82%, var(--color-rail-5) 100%);
	box-shadow: 0 7px 14px var(--color-shade-10);
}
.r-rail::before, .r-rail::after {
	content: ""; position: absolute; top: 50%; width: 12px; height: 30px; margin-top: -15px; border-radius: 4px;
	background: linear-gradient(90deg, var(--color-rail-end-1), var(--color-rail-end-2) 55%, var(--color-rail-end-3)); box-shadow: 0 4px 10px var(--color-shade-12);
}
.r-rail::before { left: -6px; }
.r-rail::after { right: -6px; }
.r-g {
	position: absolute; top: 0; left: 0; width: 1px; height: var(--gh);
	transform: translate3d(calc(var(--x, 0px) + var(--shift, 0px) + var(--enter, 0px)), var(--y, 0px), 0);
	transition: transform .6s var(--r-out); z-index: 1; outline: none;
}
.r-g.entering { transition: transform 1.25s var(--r-out); }
/* Until the engine has placed them on the rail, the hangers aren't drawn:
   the server's page has no positions, so they would pile up in the corner. */
.r-root:not(.r-placed) .r-g { visibility: hidden; transition: none; }
.r-g.on { z-index: 5; }
.r-sway { position: absolute; inset: 0; transform-origin: 50% 1.6%; will-change: transform; }
.r-lift { position: absolute; inset: 0; transform-origin: 50% 1.6%; transition: transform .55s var(--r-out), opacity .4s, filter .4s; }
.r-g.on .r-lift { transform: scale(var(--lift, 1.3)); }
.r-lift img {
	position: absolute; top: 0; left: 50%; height: 100%; width: auto; max-width: none;
	user-select: none; -webkit-user-drag: none; pointer-events: auto;
	transition: opacity .28s ease, transform .5s var(--r-out);
}
.r-lift .r-side { transform: translateX(-50%); }
.r-lift .r-front { transform: translateX(-50%) scaleX(.22); opacity: 0; filter: drop-shadow(0 18px 22px var(--color-shade-10)); }
.r-g.on .r-side { opacity: 0; transform: translateX(-50%) scaleX(2.6); }
.r-g.on .r-front { opacity: 1; transform: translateX(-50%) scaleX(1); }
/* Frame pieces turn by playing real frames, not by squeezing the front
   photo: no scaleX fake turn on either photo. */
.r-g[data-frames] .r-front { transform: translateX(-50%); }
.r-g[data-frames].on .r-front { transform: translateX(-50%) scaleX(1); }
.r-g[data-frames].on .r-side { transform: translateX(-50%); }
.r-g:focus-visible .r-side { outline: 2px solid var(--accent); outline-offset: 4px; }
.r-g.sold .r-lift { filter: grayscale(1); opacity: .4; }
.r-g.sold.on .r-lift { opacity: .62; }
.r-mini { position: absolute; top: 5.5%; left: calc(50% + 3px); transform-origin: 0 0; transform: rotate(7deg); pointer-events: none; }
.r-mini i { display: block; width: 1px; height: calc(var(--gh) * .07); margin-left: 21px; background: var(--color-string); }
.r-mini b {
	display: block; width: 42px; padding: 6px 0 5px; border-radius: 3px; background: var(--accent); color: var(--accent-ink);
	text-align: center; font-size: 9px; font-weight: 700; letter-spacing: .14em; box-shadow: 0 6px 10px var(--color-shade-14);
}
.r-caption {
	position: absolute; left: 50%; bottom: 32px; transform: translate(-50%, 6px); margin: 0;
	font-size: 11px; letter-spacing: .14em; text-transform: uppercase; font-stretch: 112%;
	opacity: 0; transition: opacity .25s, transform .4s var(--r-out); white-space: nowrap; pointer-events: none; z-index: 6;
}
.r-caption.show { opacity: 1; transform: translate(-50%, 0); }
.r-caption span { color: var(--muted); margin-left: 10px; }

.r-drop { position: absolute; left: 0; bottom: 24px; margin: 0; font-size: 11px; letter-spacing: .14em; font-stretch: 112%; font-weight: 700; text-transform: uppercase; }
.r-empty { position: absolute; left: 0; right: 0; top: 34%; text-align: center; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; font-stretch: 112%; color: var(--muted); }


.r-pdp { position: absolute; inset: 0; z-index: 10; pointer-events: none; }
.r-pdp.open { pointer-events: auto; }
.r-garment { position: absolute; left: 50%; top: 2%; height: min(78%, 132vw); transform-origin: 0 0; z-index: 2; opacity: 0; }
.r-pdp.open .r-garment { opacity: 1; }
.r-garment img.r-hero {
	display: block; height: 100%; width: auto; max-width: none;
	filter: drop-shadow(0 26px 30px var(--color-shade-12)); user-select: none; -webkit-user-drag: none; transition: filter .6s, opacity .6s;
}
.r-garment.sold img.r-hero { filter: grayscale(1) drop-shadow(0 26px 30px var(--color-shade-08)); opacity: .55; }
.r-tag { position: absolute; top: 19%; left: 86%; width: 0; height: 0; transform-origin: 0 0; perspective: 420px; opacity: 0; transition: opacity .35s .35s; }
.r-pdp.open .r-tag { opacity: 1; }
.r-string { position: absolute; left: -.5px; top: 0; width: 1px; height: 64px; background: var(--color-string); }
.r-card { position: absolute; top: 60px; left: -44px; width: 88px; height: 112px; transform-style: preserve-3d; transition: transform .9s var(--r-out); }
.r-card.flipped { transform: rotateY(180deg); }
.r-face {
	position: absolute; inset: 0; padding: 18px 10px 10px; background: var(--color-tag); color: var(--ink); border-radius: 3px;
	box-shadow: 0 10px 18px var(--color-shade-14), inset 0 0 0 1px var(--color-shade-06);
	display: grid; gap: 6px; align-content: start;
	font-size: 8px; letter-spacing: .12em; text-transform: uppercase; line-height: 1.25;
	backface-visibility: hidden; -webkit-backface-visibility: hidden;
}
.r-face::before {
	content: ""; position: absolute; top: 6px; left: 50%; width: 7px; height: 7px; margin-left: -3.5px;
	border-radius: 50%; background: var(--soft); box-shadow: inset 0 0 0 1px var(--color-shade-25);
}
.r-face b { font-family: var(--display); font-weight: 400; color: var(--accent); font-size: 10px; letter-spacing: 0; text-transform: lowercase; line-height: .9; white-space: pre-line; }
.r-face .r-price { font-size: 15px; font-weight: 700; letter-spacing: .02em; font-variant-numeric: tabular-nums; }
.r-face .r-num { color: var(--muted); font-variant-numeric: tabular-nums; }
.r-face.r-back { transform: rotateY(180deg); background: var(--accent); color: var(--accent-ink); align-content: center; justify-items: center; text-align: center; padding-top: 22px; }
.r-face.r-back strong { font-size: 19px; font-weight: 800; font-stretch: 118%; letter-spacing: .06em; }
.r-face.r-back .r-num { color: var(--accent-ink); opacity: .75; }

.r-info, .r-buy { position: absolute; bottom: 22px; z-index: 3; opacity: 0; transform: translateY(14px); transition: opacity .4s, transform .6s var(--r-out); }
.r-pdp.open .r-info, .r-pdp.open .r-buy { opacity: 1; transform: none; transition-delay: .32s; }
.r-info { left: 0; max-width: min(34vw, 440px); }
.r-info h1 { margin: 0; font-size: clamp(26px, 3.3vw, 52px); line-height: .92; font-weight: 800; font-stretch: 125%; text-transform: uppercase; letter-spacing: -.02em; text-wrap: balance; }
.r-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
.r-chip { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border: 1px solid var(--line); border-radius: 999px; font-size: 13px; font-variant-numeric: tabular-nums; }
.r-buy { right: 0; width: min(330px, 30vw); display: grid; gap: 12px; }
.r-price-line { display: flex; justify-content: space-between; align-items: baseline; }
.r-price-line strong { font-size: 26px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.r-buy.sold .r-price-line strong { color: var(--muted); text-decoration: line-through; text-decoration-thickness: 1.5px; }
.r-fit { display: flex; align-items: center; gap: 12px; }
.r-size { display: inline-grid; place-items: center; min-width: 42px; height: 30px; padding: 0 10px; border-radius: 999px; background: var(--ink); color: var(--paper); font-size: 13px; font-weight: 600; }
.r-measure { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; line-height: 1.45; }
.r-root .r-big { height: 46px; font-size: 15px; font-weight: 600; letter-spacing: 0; text-transform: none; font-stretch: 100%; }
.r-more { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
.r-root .r-ghost { height: 30px; padding: 0 14px; border-color: var(--line); font-size: 13px; letter-spacing: 0; text-transform: none; font-stretch: 100%; }
.r-root .r-ghost[aria-expanded="true"] { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.r-details { margin: 0; font-size: 14px; line-height: 1.5; color: var(--body); }
.r-root .r-nav { position: absolute; top: 40%; z-index: 4; width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--ink); background: transparent; display: grid; place-items: center; opacity: 0; transition: opacity .3s, background .2s, color .2s; }
.r-pdp.open .r-nav { opacity: 1; transition-delay: .3s, 0s, 0s; }
.r-root .r-nav:hover { background: var(--ink); color: var(--paper); }
.r-prev { left: 0; }
.r-next { right: 0; }
.r-nav svg { width: 16px; height: 16px; }
.r-close { position: absolute; left: 0; top: 4px; z-index: 4; transform: translateY(-6px); opacity: 0; transition: opacity .3s, transform .5s var(--r-out), background .25s, color .25s; }
.r-pdp.open .r-close { opacity: 1; transform: none; transition-delay: .35s, .35s, 0s, 0s; }

.r-stage.viewing .r-rack { opacity: 0; transform: translateY(-3%) scale(.97); pointer-events: none; }
.r-stage.viewing .r-drop { opacity: 0; pointer-events: none; }
.r-drop { transition: opacity .4s; }

.r-toast {
	position: fixed; left: 50%; bottom: calc(52px + env(safe-area-inset-bottom, 0px)); z-index: 70;
	transform: translate(-50%, 12px); opacity: 0; padding: 10px 16px; border-radius: 999px; background: var(--ink); color: var(--paper);
	font-size: 14px; font-weight: 500;
	transition: opacity .25s, transform .4s var(--r-out); pointer-events: none; white-space: nowrap;
}
.r-toast.show { opacity: 1; transform: translate(-50%, 0); }

@media (max-width: 760px) {
	.r-root { --gh: min(clamp(200px, 44vh, 440px), 72vw); height: calc(100svh - 56px); min-height: 640px; }
	.r-rail { width: 100%; top: 20%; }
	.r-drop { bottom: 22px; left: 50%; transform: translateX(-50%); text-align: center; white-space: nowrap; }
	.r-caption { bottom: 64px; font-size: 10px; }
	.r-mini b { width: 34px; font-size: 7.5px; padding: 5px 0 4px; }
	.r-mini i { margin-left: 17px; }
	.r-pdp.open { overflow-y: auto; -webkit-overflow-scrolling: touch; }
	.r-garment { top: 44px; height: min(50%, 112vw); }
	.r-info, .r-buy { position: absolute; bottom: auto; left: 0; right: 0; max-width: none; width: auto; }
	.r-info { top: calc(min(50%, 112vw) + 60px); }
	.r-info h1 { font-size: 26px; }
	.r-chips { margin-top: 10px; }
	.r-buy { top: calc(min(50%, 112vw) + 184px); padding-bottom: 90px; }
	.r-root .r-nav { top: 24%; width: 38px; height: 38px; }
	.r-close { top: 0; }
	.r-tag { left: 70%; transform: scale(.8); }
}
@media (prefers-reduced-motion: reduce) {
	.r-g, .r-lift, .r-lift img, .r-rack, .r-info, .r-buy, .r-card { transition-duration: .01s !important; }
}
`;

function Measurements(props: { piece: Piece }) {
	const { pitToPit, length, waist, inseam } = props.piece;
	const lines = [
		pitToPit ? `Pit to pit ${pitToPit} in` : null,
		length ? `Length ${length} in` : null,
		waist ? `Waist ${waist} in` : null,
		inseam ? `Inseam ${inseam} in` : null,
	].filter((line): line is string => Boolean(line));
	if (lines.length === 0) return null;
	return (
		<span className="r-measure">
			{lines.map((line, at) => (
				<span key={line}>
					{at > 0 ? <br /> : null}
					{line}
				</span>
			))}
		</span>
	);
}

export function RackView(props: {
	data: RackData;
	storeName: string;
	/** The piece the product view shows (from the address), or null. */
	openSlug: string | null;
	/** Called when the shopper opens, swaps or closes a piece. */
	onOpenSlug?: (slug: string | null, swapped: boolean) => void;
}) {
	const { pieces, unread } = props.data;
	const rootRef = useRef<HTMLDivElement>(null);
	const engineRef = useRef<RackEngine | null>(null);
	const toastRef = useRef<HTMLDivElement>(null);
	const toastTimer = useRef(0);
	const opened = useRef<number | null>(null);
	const firstOpen = props.openSlug ? pieces.findIndex((piece) => piece.slug === props.openSlug) : -1;
	const [shown, setShown] = useState(Math.max(0, firstOpen));
	const [detailsOpen, setDetailsOpen] = useState(false);
	// Whether the product view is open: while it's closed, its Back is no tab stop.
	const [viewOpen, setViewOpen] = useState(false);
	const lines = useCartStore((state) => state.lines);
	const add = useAddToBag();
	const onOpenSlug = useRef(props.onOpenSlug);
	onOpenSlug.current = props.onOpenSlug;

	const wordmark = props.storeName.toLowerCase().replace(" ", "\n");

	function toast(message: string) {
		const el = toastRef.current;
		if (!el) return;
		el.textContent = message;
		el.classList.add("show");
		window.clearTimeout(toastTimer.current);
		toastTimer.current = window.setTimeout(() => el.classList.remove("show"), 2200);
	}

	// The engine starts once per set of pieces and owns every moving part.
	const pieceKey = pieces.map((piece) => `${piece.id}:${piece.available ? 1 : 0}`).join(",");
	useEffect(() => {
		const root = rootRef.current;
		if (!root || pieces.length === 0) return;
		const engine = startRack(root, {
			captions: pieces.map((piece) => ({
				era: piece.era ?? "",
				rest: `${piece.title}${piece.size ? `, size ${piece.size}` : ""}`,
				price: piece.available ? (priceText(piece.price) ?? "") : "Sold",
			})),
			sold: pieces.map((piece) => !piece.available),
			frames: pieces.map((piece) => piece.frames),
			fill: (index) => {
				flushSync(() => {
					setShown(index);
					setDetailsOpen(false);
				});
			},
			onChange: (index) => {
				const before = opened.current;
				opened.current = index;
				setViewOpen(index !== null);
				onOpenSlug.current?.(index === null ? null : (pieces[index]?.slug ?? null), before !== null && index !== null);
			},
		});
		engineRef.current = engine;
		// Opened from a task of its own: the engine draws the piece at once
		// (flushSync), which React refuses inside an effect.
		const opening = firstOpen >= 0 ? window.setTimeout(() => void engine.open(firstOpen, false), 0) : 0;
		return () => {
			window.clearTimeout(opening);
			engine.destroy();
			engineRef.current = null;
		};
		// biome-ignore lint/correctness/useExhaustiveDependencies: the engine restarts only when the pieces change
	}, [pieceKey]);

	// Back and forward move between the rack and a piece.
	useEffect(() => {
		const engine = engineRef.current;
		if (!engine) return;
		const want = props.openSlug ? pieces.findIndex((piece) => piece.slug === props.openSlug) : -1;
		const now = engine.current();
		const move = window.setTimeout(() => {
			if (want >= 0 && now !== want) void engine.open(want, false);
			if (want < 0 && now !== null) void engine.close();
		}, 0);
		return () => window.clearTimeout(move);
	}, [props.openSlug, pieces]);

	const piece = pieces[shown] ?? null;
	const inBag = piece?.planId ? lines.some((line) => line.planId === piece.planId) : false;
	const sold = piece ? !piece.available : false;

	return (
		<>
			<style>{RACK_STYLES}</style>
			<div className="r-root" ref={rootRef}>
				<div className="r-stage" data-r="stage">
					<div className="r-rack">
						<div className="r-rail" data-r="rail" />
						<div data-r="hangers">
							{pieces.map((entry) => (
								<button
									key={entry.id}
									type="button"
									className={entry.available ? "r-g" : "r-g sold"}
									data-piece={entry.slug}
									data-frames={entry.frames.length > 2 ? "1" : undefined}
									aria-label={`${entry.era ? `${entry.era} ` : ""}${entry.title}${entry.size ? `, size ${entry.size}` : ""}, ${entry.available ? (priceText(entry.price) ?? "") : "sold"}`}
								>
									<span className="r-sway">
										<span className="r-lift">
											<img className="r-side" src={entry.side ?? entry.front ?? ""} alt="" draggable={false} />
											<img className="r-front" data-src={entry.front ?? undefined} alt="" draggable={false} fetchPriority="low" />
										</span>
										{entry.available ? null : (
											<span className="r-mini" aria-hidden="true">
												<i />
												<b>SOLD</b>
											</span>
										)}
									</span>
								</button>
							))}
						</div>
						<p className="r-caption" data-r="caption" aria-live="polite" />
						{pieces.length === 0 ? (
							<p className="r-empty" role={unread ? "alert" : undefined}>
								{unread ? "The rack didn't load. Refresh the page to try again." : `${SHOP.rack.drop}. Check back soon.`}
							</p>
						) : null}
					</div>

					{pieces.length > 0 ? <p className="r-drop">{SHOP.rack.drop}</p> : null}

					<section className="r-pdp" data-r="pdp" aria-label="Piece" aria-hidden="true">
						<BackLink className="m-back r-close" data-r="close" tabIndex={viewOpen ? undefined : -1} />
						<button className="r-nav r-prev" type="button" aria-label="Previous piece" onClick={() => void engineRef.current?.swap(-1)}>
							<svg viewBox="0 0 16 16" aria-hidden="true">
								<path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
							</svg>
						</button>
						<button className="r-nav r-next" type="button" aria-label="Next piece" onClick={() => void engineRef.current?.swap(1)}>
							<svg viewBox="0 0 16 16" aria-hidden="true">
								<path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
							</svg>
						</button>
						{piece ? (
							<>
								<div className={sold ? "r-garment sold" : "r-garment"} data-r="garment">
									<img className="r-hero" data-r="hero" src={piece.front ?? ""} alt={`${piece.era ? `${piece.era} ` : ""}${piece.title}${piece.size ? `, size ${piece.size}` : ""}`} />
									<div className="r-tag" data-r="tag">
										<div className="r-string" />
										<div className="r-card" data-r="card">
											<div className="r-face r-front-face">
												<b>{wordmark}</b>
												<span className="r-price">{priceText(piece.price)}</span>
												<span className="r-num">1 of 1</span>
											</div>
											<div className="r-face r-back" aria-hidden="true">
												<strong>SOLD</strong>
											</div>
										</div>
									</div>
								</div>
								<div className="r-info">
									<h1>{piece.title}</h1>
									<div className="r-chips">
										{piece.era ? <span className="r-chip r-era">{piece.era}</span> : null}
										{piece.condition ? <span className="r-chip">Condition {piece.condition}</span> : null}
									</div>
								</div>
								<div className={sold ? "r-buy sold" : "r-buy"}>
									<div className="r-price-line">
										<strong>{priceText(piece.price)}</strong>
									</div>
									{piece.size || piece.pitToPit || piece.length || piece.waist || piece.inseam ? (
										<div className="r-fit">
											{piece.size ? <span className="r-size">{piece.size}</span> : null}
											<Measurements piece={piece} />
										</div>
									) : null}
									{sold || !piece.planId ? (
										<button className="r-pill r-big" type="button" disabled>
											Sold
										</button>
									) : (
										<>
											<Link className="r-pill r-solid r-big" to="/checkout/$planId" params={{ planId: piece.planId }} search={{ quantity: 1, items: `${piece.planId}:1` }}>
												{SHOP.buyLabel}
											</Link>
											<button
												className="r-pill r-big"
												type="button"
												onClick={() => {
													if (!piece.planId) return;
													if (inBag) {
														useCartStore.getState().openCart();
														return;
													}
													add(
														{ planId: piece.planId, title: piece.title, detail: piece.size ? `Size ${piece.size}` : "", image: piece.front, price: piece.price, slug: piece.slug, size: piece.size ?? undefined },
														{ open: false },
													);
													engineRef.current?.kick(0.12);
													toast(`Added: ${piece.title}`);
												}}
											>
												{inBag ? "In your bag" : SHOP.addLabel}
											</button>
										</>
									)}
									{piece.details ? (
										<div className="r-more">
											<button className="r-pill r-ghost" type="button" aria-expanded={detailsOpen} aria-controls="r-details" onClick={() => setDetailsOpen(!detailsOpen)}>
												Details
											</button>
											<p className="r-details" id="r-details" hidden={!detailsOpen}>
												{piece.details}
											</p>
										</div>
									) : null}
								</div>
							</>
						) : null}
					</section>
				</div>

			</div>
			<div className="r-toast" ref={toastRef} role="status" />
			<Reviews />
			<Signup />
		</>
	);
}
