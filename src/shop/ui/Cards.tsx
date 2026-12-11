import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { CartLine } from "../../lib/cart";
import { useCartStore } from "../../lib/cart";
import { type Amount, money } from "../../lib/checkout/order";
import type { CatalogItem } from "../catalog.server";
import { type Kind, kindOf, packCount, photosFor, sortSizes, swatchOf, valueOf, valuesOf } from "../pieces";

/** Adds one of an option to the bag and opens it. */
export function useAddToBag() {
	const addLine = useCartStore((state) => state.addLine);
	const openCart = useCartStore((state) => state.openCart);
	return (
		line: { planId: string; title: string; image: string | null; price: Amount | null } & Pick<CartLine, "detail" | "slug" | "color" | "size"> & { kind?: Kind },
		options: { open?: boolean } = {},
	) => {
		addLine({
			planId: line.planId,
			title: line.title,
			quantity: 1,
			image: line.image ?? undefined,
			shown: line.price ?? undefined,
			detail: line.detail,
			kind: line.kind,
			slug: line.slug,
			color: line.color,
			size: line.size,
		});
		if (options.open !== false) openCart();
	};
}

/** "$34.00" shows as "$34"; "$34.50" stays. */
export function cleanPrice(label: string | null | undefined): string | null {
	return label ? label.replace(/([.,])00(?!\d)/, "") : null;
}

export function priceText(price: Amount | null | undefined): string | null {
	return price ? cleanPrice(money(price.units, price.money)) : null;
}

export function Stars(props: { size: number }) {
	return (
		<span className="m-stars" role="img" aria-label="5 out of 5 stars">
			{[0, 1, 2, 3, 4].map((at) => (
				<svg key={at} width={props.size} height={props.size} viewBox="0 0 24 24" aria-hidden="true">
					<path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill="currentColor" />
				</svg>
			))}
		</span>
	);
}

/** The length a card's quick add uses: the middle one, the most worn. */
export function standardLength(lengths: readonly string[]): string | null {
	return lengths.length > 0 ? (lengths[Math.floor((lengths.length - 1) / 2)] ?? null) : null;
}

export function ProductCard(props: { item: CatalogItem; color?: string | null; at?: number }) {
	const { item } = props;
	const add = useAddToBag();
	const colors = valuesOf(item.variants, "color");
	const [picked, setPicked] = useState<string | null>(null);
	// Without a color asked for, each card in a grid opens on a different
	// color, so a page shows the whole range.
	const opening = props.color && colors.includes(props.color) ? props.color : (colors[(props.at ?? 0) % Math.max(colors.length, 1)] ?? null);
	const color = picked ?? opening;
	const photos = photosFor(item.slug, color, item.image ? [item.image] : []);
	const sizes = sortSizes(valuesOf(item.variants, "size"));
	const length = standardLength(valuesOf(item.variants, "length"));
	// Quick add takes a single (the pack of 1) when the product sells packs.
	const packs = valuesOf(item.variants, "pack");
	const pack = packs.find((value) => packCount(value) === 1) ?? packs[0] ?? null;
	const kind = kindOf(item.slug, item.meta);
	const inColor = item.variants.filter(
		(variant) =>
			(!color || valueOf(variant.attributes, "color") === color) &&
			(!length || valueOf(variant.attributes, "length") === length) &&
			(!pack || valueOf(variant.attributes, "pack") === pack),
	);
	const addSize = (size: string) => {
		const variant = inColor.find((entry) => valueOf(entry.attributes, "size") === size);
		if (!variant?.available) return;
		add({
			planId: variant.planId,
			title: item.title,
			detail: [color, size, length, pack].filter(Boolean).join(" · "),
			image: photos[0] ?? item.image,
			price: variant.price,
			kind,
			slug: item.slug,
			color: color ?? undefined,
			size,
		});
	};
	const quick = item.quick;
	const search = color ? { color } : {};

	return (
		<div className="m-card">
			<div className="m-card-photo">
				<Link to="/products/$slug" params={{ slug: item.slug }} search={search} tabIndex={-1} aria-hidden="true">
					{photos[0] ? <img className="m-a" src={photos[0]} alt="" loading="lazy" /> : null}
					{photos[1] ? <img className="m-b" src={photos[1]} alt="" loading="lazy" /> : null}
				</Link>
				{sizes.length > 0 ? (
					<div className="m-qa">
						<div className="m-qa-sizes">
							{sizes.map((size) => {
								const variant = inColor.find((entry) => valueOf(entry.attributes, "size") === size);
								return (
									<button
										key={size}
										type="button"
										disabled={!variant?.available}
										aria-label={`Add ${item.title}${color ? ` in ${color}` : ""}, size ${size}${variant?.available ? "" : ", sold out"}`}
										onClick={() => addSize(size)}
									>
										{size}
									</button>
								);
							})}
						</div>
					</div>
				) : quick ? (
					<div className="m-qa">
						<button
							type="button"
							className="m-btn m-btn-block"
							onClick={() => add({ planId: quick.planId, title: item.title, image: photos[0] ?? item.image, price: quick.price, kind, slug: item.slug })}
						>
							Add to bag
						</button>
					</div>
				) : null}
			</div>
			<div className="m-card-row">
				<Link to="/products/$slug" params={{ slug: item.slug }} search={search}>
					{item.title}
				</Link>
				{item.priceLabel ? <span>{cleanPrice(item.priceLabel)}</span> : null}
			</div>
			{colors.length > 1 ? (
				<div className="m-dots">
					{colors.map((value) => (
						<button key={value} type="button" className="m-dot" aria-pressed={value === color} aria-label={`Show ${item.title} in ${value}`} onClick={() => setPicked(value)}>
							<span style={{ background: swatchOf(value) }} />
						</button>
					))}
				</div>
			) : item.meta.line ? (
				<span className="m-card-line">{item.meta.line}</span>
			) : null}
		</div>
	);
}

export function ProductGrid(props: { items: readonly CatalogItem[]; color?: string | null }) {
	return (
		<div className="m-grid">
			{props.items.map((item, at) => (
				<ProductCard key={item.id} item={item} color={props.color} at={at} />
			))}
		</div>
	);
}
