import { Link } from "@tanstack/react-router";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SHOP } from "../../custom/shop.config";
import { STORE_CONFIG } from "../../custom/store.config";
import { useCartStore } from "../../lib/cart";
import type { PagePiece, PiecesData } from "../piece.functions";
import { keepPieces } from "../pieces-now";
import { BackLink } from "./Back";
import { priceText, useAddToBag } from "./Cards";
import { Reviews } from "./Home";
import { PhonePhoto } from "./PhonePhoto";

// A piece's own page (/piece/<slug>): where ads, link previews and the grid
// of every piece land. Still and fast, with no rack motion: Back, the gallery,
// the name with its era and condition, the price, its one size and
// measurements, Buy it now and Add to bag, two promises, one Details, and up
// to four pieces still for sale that swap in place.

const PIECE_STYLES = `
.p-root { position: relative; max-width: 1296px; margin: 0 auto; padding: 12px 48px 0; }
.p-back { margin-bottom: 8px; }
.p-top { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: 48px; align-items: start; }

.p-gallery { position: relative; display: grid; grid-template-columns: 64px minmax(0, 1fr); gap: 12px; }
.p-gallery.solo { grid-template-columns: minmax(0, 1fr); }
.p-thumbs { display: flex; flex-direction: column; gap: 8px; }
.dc .p-thumb { width: 64px; height: 80px; padding: 4px; border: 1px solid transparent; border-radius: 4px; background: var(--soft); transition: border-color .2s; }
.p-thumb[aria-current="true"] { border-color: var(--ink); }
.p-thumb img { width: 100%; height: 100%; object-fit: contain; }
.p-thumb.full img { object-fit: cover; }
.p-panel { position: relative; height: clamp(520px, calc(100svh - 140px), 900px); border-radius: 4px; background: var(--soft); overflow: hidden; }
.p-track { display: flex; height: 100%; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; }
.p-track::-webkit-scrollbar { display: none; }
.dc .p-slide { flex: 0 0 100%; height: 100%; padding: 0; border: 0; background: none; scroll-snap-align: start; cursor: zoom-in; }
.p-slide img { width: 100%; height: 100%; object-fit: contain; padding: 4% 6%; user-select: none; -webkit-user-drag: none; transition: filter .3s, opacity .3s; }
.p-slide.full img { object-fit: cover; padding: 0; }
.p-gallery.sold .p-slide img, .p-gallery.sold .p-thumb img { filter: grayscale(1); opacity: .55; }

.p-buy { position: sticky; top: 88px; display: flex; flex-direction: column; }
.p-name { font-size: clamp(26px, 3vw, 44px); line-height: .92; font-weight: 800; font-stretch: 125%; text-transform: uppercase; letter-spacing: -.02em; text-wrap: balance; }
.p-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; }
.p-chip { display: inline-flex; align-items: center; height: 30px; padding: 0 12px; border: 1px solid var(--line); border-radius: 999px; font-size: 13px; font-variant-numeric: tabular-nums; }
.p-price-line { display: flex; align-items: baseline; gap: 10px; margin-top: 20px; }
.p-price { font-size: 26px; font-weight: 700; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.p-buy.sold .p-price { color: var(--muted); text-decoration: line-through; text-decoration-thickness: 1.5px; }
.p-one { font-size: 13px; color: var(--muted); }
.p-fit { display: flex; align-items: center; gap: 12px; margin-top: 12px; }
.p-size { display: inline-grid; place-items: center; min-width: 42px; height: 30px; padding: 0 10px; border-radius: 999px; background: var(--ink); color: var(--paper); font-size: 13px; font-weight: 600; }
.p-measure { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
.p-actions { display: grid; gap: 10px; margin-top: 20px; }
.dc .p-btn { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 52px; padding: 0 24px; border: 1px solid var(--ink); border-radius: 999px; background: transparent; color: var(--ink); font-size: 15px; font-weight: 600; white-space: nowrap; transition: background .25s, color .25s, border-color .25s; }
.dc .p-btn:hover { background: var(--ink); color: var(--paper); }
.dc .p-solid { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
.dc .p-solid:hover { background: var(--ink); border-color: var(--ink); }
.dc .p-btn:disabled { background: transparent; border-color: var(--line); color: var(--muted); cursor: default; }
.p-promises { display: grid; gap: 6px; margin: 16px 0 0; padding: 0; list-style: none; font-size: 13px; line-height: 1.45; color: var(--body); }
.p-promises a { text-decoration: underline; text-decoration-color: var(--line); text-underline-offset: 3px; transition: text-decoration-color .2s; }
.p-promises a:hover { text-decoration-color: currentColor; }
.p-more { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; margin-top: 16px; }
.dc .p-ghost { height: 30px; padding: 0 14px; border: 1px solid var(--line); border-radius: 999px; background: transparent; font-size: 13px; transition: background .25s, color .25s, border-color .25s; }
.dc .p-ghost:hover, .dc .p-ghost[aria-expanded="true"] { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.p-details { display: grid; gap: 10px; font-size: 14px; line-height: 1.5; color: var(--body); }
.p-details[hidden] { display: none; }

.p-strip { margin-top: 28px; }
.p-buy.sold .p-strip { margin-top: 16px; }
.p-strip h2 { font-size: 15px; font-weight: 600; }
.p-strip-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
.p-mini { display: flex; flex-direction: column; gap: 6px; }
.p-mini-photo { position: relative; display: block; aspect-ratio: 3 / 4; border-radius: 4px; transition: background .2s; }
.p-mini:hover .p-mini-photo { background: var(--soft); }
.p-mini-photo img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 6%; }
.p-mini-line { display: flex; justify-content: space-between; gap: 6px; font-size: 13px; font-variant-numeric: tabular-nums; }
.p-mini-line span { color: var(--muted); }
.p-all { display: inline-block; margin-top: 12px; font-size: 13px; border-bottom: 1px solid currentColor; padding-bottom: 1px; }
.p-all:hover { color: var(--accent); }

.p-reviews { margin-top: 24px; }
.p-reviews .m-sec { padding-inline: 0; }

.p-swapped .p-gallery, .p-swapped .p-swap { animation: p-in .23s ease both; }
@keyframes p-in { from { opacity: 0; } to { opacity: 1; } }

.p-zoom { position: fixed; inset: 0; z-index: 80; display: grid; place-items: center; background: var(--paper); overflow: auto; }
.p-zoom img { max-width: 100%; max-height: 100svh; object-fit: contain; padding: 56px 16px 24px; cursor: zoom-in; transition: transform .3s cubic-bezier(.2, .7, .2, 1); }
.p-zoom img.big { transform: scale(2); cursor: zoom-out; }
.dc .p-zoom-close { position: fixed; top: 12px; right: 16px; z-index: 2; height: 40px; padding: 0 18px; border: 1px solid var(--ink); border-radius: 999px; background: var(--paper); font-size: 15px; font-weight: 600; }
.dc .p-zoom-close:hover { background: var(--ink); color: var(--paper); }
.dc .p-zoom-nav { position: fixed; top: 50%; z-index: 2; width: 44px; height: 44px; margin-top: -22px; border: 1px solid var(--ink); border-radius: 50%; background: var(--paper); display: grid; place-items: center; }
.dc .p-zoom-nav:hover { background: var(--ink); color: var(--paper); }
.p-zoom-nav svg { width: 16px; height: 16px; }
.p-zoom-prev { left: 16px; }
.p-zoom-next { right: 16px; }

@media (max-width: 1100px) {
	.p-root { padding-inline: 32px; }
	.p-top { gap: 32px; }
}
@media (max-width: 860px) {
	.p-root { padding: 0 var(--pad); }
	.p-back { position: absolute; top: 6px; left: var(--pad); z-index: 3; margin: 0; }
	.p-top { grid-template-columns: minmax(0, 1fr); gap: 16px; }
	.p-gallery { display: block; margin-inline: calc(-1 * var(--pad)); }
	.p-panel { height: clamp(300px, 46svh, 420px); border-radius: 0; }
	.p-slide img { padding: 3% 8% 60px; }
	.p-slide.full img { padding: 0; }
	.p-thumbs { position: absolute; left: 12px; right: 0; bottom: 12px; z-index: 2; flex-direction: row; overflow-x: auto; scrollbar-width: none; }
	.p-thumbs::-webkit-scrollbar { display: none; }
	.dc .p-thumb { flex: none; width: 44px; height: 44px; padding: 3px; background: var(--paper); }
	.p-buy { position: static; }
	.p-name { font-size: 26px; }
	.p-chips { margin-top: 10px; }
	.p-price-line { margin-top: 14px; }
	.p-fit { margin-top: 10px; }
	.p-actions { margin-top: 16px; }
	.p-strip-row { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; margin-inline: calc(-1 * var(--pad)); padding-inline: var(--pad); scroll-padding-inline: var(--pad); }
	.p-strip-row::-webkit-scrollbar { display: none; }
	.p-mini { flex: 0 0 34%; scroll-snap-align: start; }
	.p-mini-photo { background: transparent; }
}
@media (prefers-reduced-motion: reduce) {
	.p-swapped .p-gallery, .p-swapped .p-swap { animation: none; }
}
`;

const CM_PER_INCH = 2.54;

/** "Pit to pit 25 in · Length 27 in", or the waist and inseam for pants. */
export function fitLine(piece: PagePiece): string | null {
	const parts = [
		piece.pitToPit ? `Pit to pit ${piece.pitToPit} in` : null,
		piece.length ? `Length ${piece.length} in` : null,
		piece.waist ? `Waist ${piece.waist} in` : null,
		piece.inseam ? `Inseam ${piece.inseam} in` : null,
	].filter((part): part is string => Boolean(part));
	return parts.length > 0 ? parts.join(" · ") : null;
}

function withCm(inches: string): string {
	const value = Number(inches);
	return Number.isFinite(value) ? `${inches} in (${Math.round(value * CM_PER_INCH)} cm)` : `${inches} in`;
}

/** Details' line: the measurements in cm too, and how they were taken. */
function measuredLine(piece: PagePiece): string | null {
	const parts = [
		piece.pitToPit ? `pit to pit ${withCm(piece.pitToPit)}` : null,
		piece.length ? `length ${withCm(piece.length)} from collar seam to hem` : null,
		piece.waist ? `waist ${withCm(piece.waist)} around` : null,
		piece.inseam ? `inseam ${withCm(piece.inseam)} from crotch seam to hem` : null,
	].filter((part): part is string => Boolean(part));
	return parts.length > 0 ? `Measured flat: ${parts.join(", ")}.` : null;
}

function shipsLine(): string {
	const days = Math.max(1, Math.round(STORE_CONFIG.shipWithinDays));
	return `${SHOP.piece.shipping} Ships in ${days === 1 ? "1 business day" : `1 to ${days} business days`}.`;
}

function pieceLabel(piece: PagePiece): string {
	return `${piece.era ? `${piece.era} ` : ""}${piece.title}${piece.size ? `, size ${piece.size}` : ""}`;
}

/** Up to four other pieces still for sale: the same size first, then the closest price. */
function stillOnTheRack(pieces: readonly PagePiece[], piece: PagePiece): PagePiece[] {
	const size = piece.size?.toLowerCase() ?? null;
	const price = piece.price?.units ?? 0;
	return pieces
		.filter((other) => other.id !== piece.id && other.available && other.planId)
		.map((other, at) => ({ other, at, same: size !== null && other.size?.toLowerCase() === size ? 0 : 1, gap: Math.abs((other.price?.units ?? 0) - price) }))
		.sort((a, b) => a.same - b.same || a.gap - b.gap || a.at - b.at)
		.slice(0, 4)
		.map((entry) => entry.other);
}

const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

function reducedMotion(): boolean {
	return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Set when a piece under the buy box is tapped, so the next piece fades in
// where the last one was instead of arriving as a new page.
let swapping = false;

function Zoom(props: { photos: string[]; at: number; alt: string; onClose: () => void }) {
	const [at, setAt] = useState(props.at);
	const [big, setBig] = useState(false);
	const [origin, setOrigin] = useState("50% 50%");
	const close = useRef<HTMLButtonElement>(null);
	const { photos, onClose } = props;
	useEffect(() => {
		const before = document.activeElement as HTMLElement | null;
		close.current?.focus();
		const overflow = document.documentElement.style.overflow;
		document.documentElement.style.overflow = "hidden";
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
			if (event.key === "ArrowRight") setAt((now) => (now + 1) % photos.length);
			if (event.key === "ArrowLeft") setAt((now) => (now - 1 + photos.length) % photos.length);
		};
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("keydown", onKey);
			document.documentElement.style.overflow = overflow;
			before?.focus();
		};
	}, [onClose, photos.length]);
	const step = (by: number) => {
		setBig(false);
		setAt((now) => (now + by + photos.length) % photos.length);
	};
	return (
		<div className="p-zoom" role="dialog" aria-modal="true" aria-label={props.alt}>
			<button ref={close} type="button" className="p-zoom-close" onClick={onClose}>
				Close
			</button>
			{photos.length > 1 ? (
				<>
					<button type="button" className="p-zoom-nav p-zoom-prev" aria-label="Previous photo" onClick={() => step(-1)}>
						<svg viewBox="0 0 16 16" aria-hidden="true">
							<path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
						</svg>
					</button>
					<button type="button" className="p-zoom-nav p-zoom-next" aria-label="Next photo" onClick={() => step(1)}>
						<svg viewBox="0 0 16 16" aria-hidden="true">
							<path d="m6 3 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.4" />
						</svg>
					</button>
				</>
			) : null}
			{/* A click zooms in where it lands; on a phone, pinch zooms. */}
			{/* biome-ignore lint/a11y/useKeyWithClickEvents: zoom is a pointer extra; the keys page through photos */}
			<img
				src={photos[at]}
				alt={at === 0 ? props.alt : ""}
				className={big ? "big" : undefined}
				style={{ transformOrigin: origin }}
				draggable={false}
				onClick={(event) => {
					const box = event.currentTarget.getBoundingClientRect();
					setOrigin(`${((event.clientX - box.left) / box.width) * 100}% ${((event.clientY - box.top) / box.height) * 100}%`);
					setBig(!big);
				}}
			/>
		</div>
	);
}

function Gallery(props: { piece: PagePiece; galleryRef: RefObject<HTMLDivElement | null> }) {
	const { piece } = props;
	const photos = piece.photos;
	const track = useRef<HTMLDivElement>(null);
	const [at, setAt] = useState(0);
	const [zoom, setZoom] = useState<number | null>(null);
	const sold = !piece.available;
	const alt = pieceLabel(piece);
	// The front and the side are cutouts on the panel; later photos (back,
	// label, flaws) fill it.
	const fill = (index: number) => (index < 2 ? "" : " full");
	const go = (index: number) => {
		const el = track.current;
		if (!el) return;
		el.scrollTo({ left: index * el.clientWidth, behavior: reducedMotion() ? "auto" : "smooth" });
	};
	return (
		<div ref={props.galleryRef} className={`p-gallery${photos.length > 1 ? "" : " solo"}${sold ? " sold" : ""}`}>
			{photos.length > 1 ? (
				<div className="p-thumbs">
					{photos.map((src, index) => (
						<button key={src} type="button" className={`p-thumb${fill(index)}`} aria-label={`Photo ${index + 1} of ${photos.length}`} aria-current={index === at} onClick={() => go(index)}>
							<img src={src} alt="" loading="lazy" draggable={false} />
						</button>
					))}
				</div>
			) : null}
			<div className="p-panel">
				<div
					ref={track}
					className="p-track"
					onScroll={(event) => {
						const el = event.currentTarget;
						setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
					}}
				>
					{photos.map((src, index) => (
						<button key={src} type="button" className={`p-slide${fill(index)}`} aria-label={`Open photo ${index + 1} full screen`} onClick={() => setZoom(index)}>
							<img src={src} alt={index === 0 ? alt : ""} loading={index === 0 ? "eager" : "lazy"} fetchPriority={index === 0 ? "high" : undefined} draggable={false} />
						</button>
					))}
				</div>
			</div>
			{zoom !== null ? <Zoom photos={photos} at={zoom} alt={alt} onClose={() => setZoom(null)} /> : null}
		</div>
	);
}

function Strip(props: { pieces: PagePiece[]; onSwap: () => void }) {
	if (props.pieces.length === 0) return null;
	return (
		<section className="p-strip" aria-label={SHOP.piece.more}>
			<h2>{SHOP.piece.more}</h2>
			<div className="p-strip-row">
				{props.pieces.map((other) => (
					<Link
						key={other.id}
						className="p-mini"
						to="/piece/$slug"
						params={{ slug: other.slug }}
						replace
						resetScroll={false}
						aria-label={`${pieceLabel(other)}, ${priceText(other.price) ?? ""}`}
						onClick={props.onSwap}
					>
						<span className="p-mini-photo">
							<PhonePhoto src={other.front ?? ""} loading="lazy" />
						</span>
						<span className="p-mini-line" aria-hidden="true">
							<b>{priceText(other.price)}</b>
							<span>{other.size}</span>
						</span>
					</Link>
				))}
			</div>
			<Link className="p-all" to="/collections/$label" params={{ label: "all" }}>
				{SHOP.piece.all}
			</Link>
		</section>
	);
}

export function PiecePage(props: { data: PiecesData; slug: string }) {
	const { data } = props;
	const piece = data.pieces.find((entry) => entry.slug === props.slug || entry.id === props.slug) ?? null;
	const rootRef = useRef<HTMLDivElement>(null);
	const galleryRef = useRef<HTMLDivElement>(null);
	const [detailsOpen, setDetailsOpen] = useState(false);
	const lines = useCartStore((state) => state.lines);
	const openCart = useCartStore((state) => state.openCart);
	const add = useAddToBag();

	useEffect(() => keepPieces(data), [data]);

	// A swapped-in piece fades in where the last one was. On a phone the page
	// eases up only as far as the photo; on a desktop nothing moves.
	useBeforePaint(() => {
		setDetailsOpen(false);
		if (!swapping) return;
		swapping = false;
		const root = rootRef.current;
		if (root) {
			root.classList.remove("p-swapped");
			void root.offsetWidth;
			root.classList.add("p-swapped");
		}
		const photo = galleryRef.current;
		if (!photo || !window.matchMedia("(max-width: 860px)").matches) return;
		const header = document.querySelector(".m-head")?.getBoundingClientRect().height ?? 0;
		const top = photo.getBoundingClientRect().top + window.scrollY - header;
		if (window.scrollY > top) window.scrollTo({ top, behavior: reducedMotion() ? "auto" : "smooth" });
	}, [props.slug]);

	if (!piece) {
		return (
			<div className="p-root" style={{ paddingBlock: 96 }}>
				<p role="alert">This piece didn't load. Refresh the page to try again.</p>
			</div>
		);
	}

	const sold = !piece.available || !piece.planId;
	const inBag = piece.planId ? lines.some((line) => line.planId === piece.planId) : false;
	const fit = fitLine(piece);
	const measured = measuredLine(piece);
	const tagSays = piece.tagSize && piece.tagSize.toLowerCase() !== piece.size?.toLowerCase() ? `Tag says ${piece.tagSize}.` : null;
	const others = stillOnTheRack(data.pieces, piece);
	const strip = <Strip pieces={others} onSwap={() => (swapping = true)} />;

	return (
		<>
			<style>{PIECE_STYLES}</style>
			<div className="p-root" ref={rootRef}>
				<BackLink className="m-back p-back" />
				<div className="p-top">
					<Gallery key={piece.id} piece={piece} galleryRef={galleryRef} />
					<div className={sold ? "p-buy sold" : "p-buy"}>
						<div className="p-swap">
							<h1 className="p-name">{piece.title}</h1>
							{piece.era || piece.condition ? (
								<div className="p-chips">
									{piece.era ? <span className="p-chip">{piece.era}</span> : null}
									{piece.condition ? <span className="p-chip">Condition {piece.condition}</span> : null}
								</div>
							) : null}
							<div className="p-price-line">
								<strong className="p-price">{priceText(piece.price)}</strong>
								<span className="p-one">{SHOP.piece.oneOfOne}</span>
							</div>
							{piece.size || fit ? (
								<div className="p-fit">
									{piece.size ? <span className="p-size">{piece.size}</span> : null}
									{fit ? <span className="p-measure">{fit}</span> : null}
								</div>
							) : null}
							<div className="p-actions">
								{sold || !piece.planId ? (
									<button className="p-btn" type="button" disabled>
										Sold
									</button>
								) : (
									<>
										<Link className="p-btn p-solid" to="/checkout/$planId" params={{ planId: piece.planId }} search={{ quantity: 1, items: `${piece.planId}:1` }}>
											{SHOP.buyLabel}
										</Link>
										<button
											className="p-btn"
											type="button"
											onClick={() => {
												if (!piece.planId) return;
												if (inBag) {
													openCart();
													return;
												}
												add(
													{ planId: piece.planId, title: piece.title, detail: piece.size ? `Size ${piece.size}` : "", image: piece.front, price: piece.price, slug: piece.slug, size: piece.size ?? undefined },
													{ open: false },
												);
											}}
										>
											{inBag ? "In your bag" : SHOP.addLabel}
										</button>
									</>
								)}
							</div>
						</div>
						{sold ? strip : null}
						<ul className="p-promises">
							<li>
								<a href="/policies/shipping-policy">{shipsLine()}</a>
							</li>
							<li>
								<a href="/policies/refund-policy">{STORE_CONFIG.guarantee.title}</a>
							</li>
							{sold ? <li>{SHOP.rack.drop}.</li> : null}
						</ul>
						<div className="p-more p-swap">
							<button className="p-ghost" type="button" aria-expanded={detailsOpen} aria-controls="p-details" onClick={() => setDetailsOpen(!detailsOpen)}>
								Details
							</button>
							<div className="p-details" id="p-details" hidden={!detailsOpen}>
								{piece.details ? <p>{piece.details}</p> : null}
								{tagSays ? <p>{tagSays}</p> : null}
								{measured ? <p>{measured}</p> : null}
								<p>{SHOP.piece.grade}</p>
							</div>
						</div>
						{sold ? null : strip}
					</div>
				</div>
				{SHOP.reviews.items.length > 0 ? (
					<div className="p-reviews">
						<Reviews />
					</div>
				) : null}
			</div>
		</>
	);
}
