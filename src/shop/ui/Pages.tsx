import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { BusyRegion } from "../../components/checkout/BusyRegion";
import { ExpressBuy } from "../../components/checkout/ExpressBuy";
import { LENGTH_NOTES, SIZE_GUIDES } from "../../custom/catalog.config";
import { SHOP } from "../../custom/shop.config";
import { STORE_CONFIG } from "../../custom/store.config";
import { type Amount, type PageQuote, quotedPrice } from "../../lib/checkout/order";
import type { PlanChoice } from "../../lib/storefront-account";
import { type ProductView, useVariantSelection } from "../../lib/variant-selection";
import type { Catalog, CatalogItem } from "../catalog.server";
import type { ProductPageData } from "../catalog.functions";
import { KIND_NAMES, type Kind, kindOf, packCount, photosFor, roleOf, sortSizes, styleOf, swatchOf, valueOf, valuesOf } from "../pieces";
import { priceText, ProductGrid, standardLength, Stars, useAddToBag } from "./Cards";

export type ShopSearch = { type?: Kind | "set"; q?: string; tag?: string; color?: string };

/** The products a Shop filter shows. */
export function filtered(items: readonly CatalogItem[], filter: ShopSearch): CatalogItem[] {
	const words = filter.q?.trim().toLowerCase();
	return items.filter((item) => {
		const kind = kindOf(item.slug, item.meta);
		if (filter.type === "set" && kind !== "top" && kind !== "bottom") return false;
		if (filter.type && filter.type !== "set" && kind !== filter.type) return false;
		if (filter.tag && item.meta.tag?.toLowerCase() !== filter.tag.toLowerCase()) return false;
		if (words && !`${item.title} ${item.meta.line ?? ""}`.toLowerCase().includes(words)) return false;
		if (filter.color && !item.variants.some((variant) => valueOf(variant.attributes, "color") === filter.color)) return false;
		return true;
	});
}

// The Shop page (/collections/all): every product the store shows. The store
// sells one product from its home page, so nothing links here; it is for an
// owner who adds more.
export function ShopView(props: { catalog: Catalog; search: ShopSearch }) {
	const { items, unread } = props.catalog;
	const search = props.search;
	const shown = filtered(items, search);
	return (
		<>
			<div className="m-shop-head">
				<h1>{search.q ? `Results for “${search.q}”` : search.type ? KIND_NAMES[search.type] : "Shop all"}</h1>
			</div>
			<section className="m-sec" style={{ paddingTop: 28, paddingBottom: 112 }}>
				{unread ? (
					<p role="alert">The collection didn't load. Refresh the page to try again.</p>
				) : shown.length === 0 ? (
					<p className="m-muted">
						Nothing matches that yet.{" "}
						<Link className="m-under" to="/">
							Back to the shop
						</Link>
					</p>
				) : (
					<ProductGrid items={shown} color={search.color ?? null} />
				)}
			</section>
		</>
	);
}

// The plan a page opens on: the color the shopper came from (else the
// first in stock), size S where it's in stock, the standard length and the
// pack store.config.ts `bundles.preselect` names.
function openingPlan(view: ProductView, color: string | null): string | null {
	const plans = view.plans.filter((plan) => plan.available);
	if (plans.length === 0 || view.options.length === 0) return view.defaultPlanId;
	const tiles = view.plans.map(tileOf);
	const length = standardLength(valuesOf(tiles, "length"));
	const hasPacks = valuesOf(tiles, "pack").length > 0;
	const score = (plan: PlanChoice) =>
		(color && valueOf(plan.attributes, "color") === color ? 8 : 0) +
		(hasPacks && packCount(valueOf(plan.attributes, "pack")) === STORE_CONFIG.bundles.preselect ? 4 : 0) +
		(valueOf(plan.attributes, "size") === "S" ? 2 : 0) +
		(length && valueOf(plan.attributes, "length") === length ? 1 : 0);
	return [...plans].sort((a, b) => score(b) - score(a))[0]?.id ?? view.defaultPlanId;
}

const PICKER_ORDER = ["color", "size", "length", "pack"] as const;

function pickerRank(name: string): number {
	const role = roleOf(name);
	const at = role ? PICKER_ORDER.indexOf(role) : -1;
	return at === -1 ? PICKER_ORDER.length : at;
}

function tileOf(plan: PlanChoice) {
	return { planId: plan.id, attributes: plan.attributes ?? {}, available: plan.available, price: plan.shownPrice };
}

function SizeGuide(props: { guide: "tops" | "bottoms" }) {
	const guide = SIZE_GUIDES[props.guide];
	const [unit, setUnit] = useState<"in" | "cm">("in");
	const show = ([low, high]: [number, number]) =>
		unit === "in" ? `${low} to ${high}` : `${Math.round(low * 2.54)} to ${Math.round(high * 2.54)}`;
	return (
		<div className="m-guide">
			<div className="m-pick-head">
				<span>Body measurements, {unit === "in" ? "inches" : "centimeters"}</span>
				<div className="m-units">
					{(["in", "cm"] as const).map((value) => (
						<button key={value} type="button" aria-pressed={unit === value} onClick={() => setUnit(value)}>
							{value}
						</button>
					))}
				</div>
			</div>
			<div className="m-guide-row m-guide-labels">
				<span>Size</span>
				<span>US</span>
				{guide.labels.map((label) => (
					<span key={label}>{label}</span>
				))}
			</div>
			{guide.rows.map((row) => (
				<div key={row.size} className="m-guide-row">
					<span>{row.size}</span>
					<span>{row.us}</span>
					<span>{show(row.a)}</span>
					<span>{show(row.b)}</span>
					<span>{show(row.c)}</span>
				</div>
			))}
			<span className="m-note">{guide.note}</span>
		</div>
	);
}

/**
 * The main photo and its thumbnails: the color's own photos, then the other
 * colors' first photos, which switch the color.
 */
function Gallery(props: {
	title: string;
	slug: string;
	color: string | null;
	colors: readonly string[];
	fallback: readonly string[];
	onColor: (color: string) => void;
}) {
	const own = photosFor(props.slug, props.color, props.fallback);
	const [state, setState] = useState({ color: props.color, at: 0 });
	const at = state.color === props.color ? Math.min(state.at, Math.max(own.length - 1, 0)) : 0;
	const others = props.colors
		.filter((color) => color !== props.color)
		.map((color) => ({ color, src: photosFor(props.slug, color, [])[0] }))
		.filter((entry): entry is { color: string; src: string } => Boolean(entry.src));
	const main = own[at];
	return (
		<div className="m-gallery">
			<div className="m-gallery-main">
				{main ? <img src={main} alt={`${props.title}${props.color ? ` in ${props.color}` : ""}`} /> : null}
			</div>
			{own.length + others.length > 1 ? (
				<div className="m-gallery-thumbs">
					{own.map((src, index) => (
						<button key={src} type="button" aria-pressed={index === at} aria-label={`Photo ${index + 1}${props.color ? ` in ${props.color}` : ""}`} onClick={() => setState({ color: props.color, at: index })}>
							<img src={src} alt="" loading="lazy" />
						</button>
					))}
					{others.map((entry) => (
						<button key={entry.src} type="button" aria-pressed={false} aria-label={`See it in ${entry.color}`} onClick={() => props.onColor(entry.color)}>
							<img src={entry.src} alt="" loading="lazy" />
						</button>
					))}
				</div>
			) : null}
		</div>
	);
}

export function ProductPageView(props: { data: ProductPageData; color: string | null; home?: boolean }) {
	const { detail, slug } = props.data;
	const { meta, selling } = detail;
	const opening = openingPlan(detail.view, props.color);
	// Pickers in the order shoppers expect, whatever order Whop lists them in
	// (it sorts them by name): color, size, length, pack, then any other.
	const view = useMemo(
		() => ({
			...detail.view,
			options: [...detail.view.options].sort((a, b) => pickerRank(a.name) - pickerRank(b.name)),
			defaultPlanId: opening,
		}),
		[detail.view, opening],
	);
	const { options, selected, select, plan, isBuyable } = useVariantSelection(view);
	const [buying, setBuying] = useState(false);
	const [quote, setQuote] = useState<PageQuote | null>(null);
	const [guideOpen, setGuideOpen] = useState(false);
	const add = useAddToBag();
	const style = styleOf(slug);
	const kind = kindOf(slug, meta);
	const nameOf = (role: "color" | "size" | "pack") => options.find((option) => roleOf(option.name) === role)?.name;
	const colorName = nameOf("color");
	const color = colorName ? (selected[colorName] ?? null) : null;
	const sizeName = nameOf("size");
	const size = sizeName ? (selected[sizeName] ?? null) : null;
	const fallback = view.gallery.length > 0 ? view.gallery : view.image ? [view.image] : [];
	const photo = photosFor(slug, color, fallback)[0] ?? view.image;
	const quoted = plan ? quotedPrice(quote, plan.id) : null;
	const price = quoted ? quoted.price : plan?.shownPrice;
	const detailText = options.map((option) => selected[option.name]).filter(Boolean).join(" · ");
	const lineTitle = detailText ? `${view.title}, ${detailText}` : view.title;
	const guide = SIZE_GUIDES[style?.guide ?? (kind === "bottom" ? "bottoms" : "tops")];
	const usFor = (value: string) => guide.rows.find((row) => row.size === value)?.us ?? null;
	const line = view.headline ?? view.description;
	const details = style?.details ?? [];

	// A plan with the shopper's other picks and `value` for option `name`.
	const planWith = (name: string, value: string): PlanChoice | undefined =>
		view.plans.find((entry) =>
			options.every((option) => entry.attributes?.[option.name] === (option.name === name ? value : selected[option.name])),
		);
	const packSaving = (name: string, value: string, packPrice: Amount | null): number => {
		const single = options.find((option) => option.name === name)?.values.find((entry) => packCount(entry) === 1);
		const singlePrice = single ? planWith(name, single)?.shownPrice : null;
		if (!singlePrice || !packPrice || singlePrice.money.currency !== packPrice.money.currency) return 0;
		return singlePrice.units * packCount(value) - packPrice.units;
	};

	return (
		<>
			{props.home ? null : (
				<div className="m-crumbs">
					<Link to="/">Home</Link> / {view.title.replace(/^The /, "")}
				</div>
			)}
			<section className={props.home ? "m-pdp m-pdp-home" : "m-pdp"}>
				<Gallery
					title={view.title}
					slug={slug}
					color={color}
					colors={colorName ? (options.find((option) => option.name === colorName)?.values ?? []) : []}
					fallback={fallback}
					onColor={(value) => colorName && select(colorName, value)}
				/>
				<div className="m-buy">
					<div className="m-buy-top">
						<h1>{view.title}</h1>
						{line ? <p className="m-line">{line}</p> : null}
						<div className="m-price-row">
							{price ? (
								<span className="m-price">
									{quoted?.struck ? <span className="m-was">{priceText(quoted.struck)}</span> : null}
									{priceText(price)}
								</span>
							) : null}
							{SHOP.reviews.rating ? (
								<a href="#reviews" style={{ fontSize: 14, display: "inline-flex", gap: 6, alignItems: "center" }}>
									<Stars size={13} /> {SHOP.reviews.rating}
									{SHOP.reviews.count ? ` (${SHOP.reviews.count})` : ""}
								</a>
							) : null}
						</div>
					</div>
					<BusyRegion busy={buying} style={{ display: "flex", flexDirection: "column", gap: 24 }}>
						{options.map((option, index) => {
							const role = roleOf(option.name);
							const current = selected[option.name];
							if (role === "color") {
								return (
									<div key={option.name} className="m-pick">
										<span className="m-pick-head">
											<span>
												{option.label}: {current}
											</span>
										</span>
										<div className="m-swatches" role="group" aria-label={option.label}>
											{option.values.map((value) => (
												<button key={value} type="button" className="m-swatch" aria-pressed={current === value} aria-label={value} title={value} data-gone={!isBuyable(index, value)} onClick={() => select(option.name, value)}>
													<span style={{ background: swatchOf(value) }} />
												</button>
											))}
										</div>
									</div>
								);
							}
							if (role === "pack") {
								return (
									<div key={option.name} className="m-packs" role="radiogroup" aria-label={option.label}>
										{option.values.map((value) => {
											const choice = planWith(option.name, value);
											const saving = packSaving(option.name, value, choice?.shownPrice ?? null);
											const gone = !isBuyable(index, value);
											return (
												<button key={value} type="button" role="radio" className="m-pack" aria-checked={current === value} data-gone={gone} onClick={() => select(option.name, value)}>
													<span className="m-pack-name">
														<span className="m-radio" aria-hidden="true" />
														{value}
														{saving > 0 && choice?.shownPrice ? <span className="m-muted">Save {priceText({ units: saving, money: choice.shownPrice.money })}</span> : null}
													</span>
													<span>{choice?.shownPrice ? priceText(choice.shownPrice) : ""}</span>
												</button>
											);
										})}
									</div>
								);
							}
							const values = role === "size" ? sortSizes(option.values) : option.values;
							return (
								<div key={option.name} className="m-pick">
									<span className="m-pick-head">
										<span>
											{option.label}: {current}
										</span>
										{role === "size" ? (
											<button type="button" aria-expanded={guideOpen} onClick={() => setGuideOpen(!guideOpen)}>
												Size guide
											</button>
										) : null}
									</span>
									<div className={role === "length" ? "m-boxes m-lengths" : "m-boxes"} role="group" aria-label={option.label}>
										{values.map((value) => {
											const note = role === "length" ? LENGTH_NOTES[value] : role === "size" ? usFor(value) : null;
											return (
												<button key={value} type="button" className="m-box" aria-pressed={current === value} data-gone={!isBuyable(index, value)} onClick={() => select(option.name, value)}>
													<span style={{ fontSize: 14 }}>{value}</span>
													{note ? <small>{note}</small> : null}
												</button>
											);
										})}
									</div>
									{role === "size" && plan && !plan.available ? <span className="m-note">Sold out in this size. Pick another size or color.</span> : null}
									{role === "size" && guideOpen ? <SizeGuide guide={style?.guide ?? (kind === "bottom" ? "bottoms" : "tops")} /> : null}
								</div>
							);
						})}
						{plan ? (
							plan.available ? (
								<div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
									<button
										type="button"
										className="m-btn m-btn-block m-add"
										onClick={() =>
											add({
												planId: plan.id,
												title: view.title,
												detail: detailText,
												image: photo,
												price: plan.shownPrice,
												kind,
												slug,
												color: color ?? undefined,
												size: size ?? undefined,
											})
										}
									>
										{SHOP.addLabel}
										{price ? ` · ${priceText(price)}` : ""}
									</button>
									{selling && plan.checkout ? (
										<ExpressBuy planId={plan.id} title={lineTitle} plan={plan.checkout} onBusyChange={setBuying} onQuote={setQuote} />
									) : null}
								</div>
							) : (
								<button type="button" className="m-btn m-btn-block m-add" disabled>
									Sold out
								</button>
							)
						) : options.length > 0 ? (
							<p className="m-note">This combination isn't available.</p>
						) : null}
					</BusyRegion>
					{style?.points?.length ? (
						<ul className="m-points">
							{style.points.map((point) => (
								<li key={point}>{point}</li>
							))}
						</ul>
					) : null}
					{details.length > 0 ? (
						<div className="m-details">
							{details.map((entry) => (
								<details key={entry.title}>
									<summary>{entry.title}</summary>
									<p>{entry.body}</p>
								</details>
							))}
						</div>
					) : null}
				</div>
			</section>
			{props.data.more.length > 0 ? (
				<section className="m-sec" style={{ paddingTop: 0, paddingBottom: 112 }}>
					<div className="m-sec-head">
						<h2 className="m-h2">More from the studio</h2>
					</div>
					<ProductGrid items={props.data.more} color={color} />
				</section>
			) : null}
		</>
	);
}
