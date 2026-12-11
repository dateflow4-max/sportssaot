import type { Amount } from "../lib/checkout/order";
import type { PlanChoice } from "../lib/storefront-account";
import type { ProductView } from "../lib/variant-selection";
import type { CatalogItem } from "./catalog.server";
import { shopMeta } from "./meta";

// The store's catalog as the blueprint ships it, for `bun run dev` on a
// computer with no Whop login: the pages then show these products instead
// of reading the business's catalog. The live store never reads this file;
// it reads the products on the Whop business (catalog.server.ts).

export type DevProduct = {
	slug: string;
	title: string;
	headline: string;
	description: string;
	metadata: Record<string, string>;
	/** Photo addresses, in gallery order. */
	photos: string[];
	/** Option names and their values, in order (none: one price). */
	options: { name: string; values: string[] }[];
	/** Price for each combination of option values, by its values joined with "|". */
	price: (values: string[]) => number;
	note?: (values: string[]) => string | null;
	/** Option combinations shown as sold out. */
	soldOut?: (values: string[]) => boolean;
};

// One piece per product: one size, one price, stock 1. Photos: the piece
// facing out, then side-on (the rack turns it from one to the other).
type Piece = {
	slug: string;
	title: string;
	era: string;
	condition: string;
	size: string;
	/** Tops: pit to pit and length. Pants: waist and inseam. Inches. */
	measures: Record<"pit_to_pit" | "length", string> | Record<"waist" | "inseam", string>;
	price: number;
	sold?: boolean;
	description: string;
};

const PIECES: Piece[] = [
	{ slug: "pit-crew-racing-jacket", title: "Pit Crew Racing Jacket", era: "Y2K", condition: "8/10", size: "L", measures: { pit_to_pit: "25", length: "27" }, price: 240, description: "Cotton twill and nylon with a checkered band and stitched sponsor patches. Snap-tab collar, ribbed cuffs. Light fading, one loose thread on a patch." },
	{ slug: "ravenhawks-satin-jacket", title: "Ravenhawks Satin Jacket", era: "’90s", condition: "8/10", size: "XL", measures: { pit_to_pit: "26", length: "27" }, price: 140, description: "Quilted satin with chain-stitch script across the chest. Snap front, striped rib trim. Sheen worn soft at the elbows." },
	{ slug: "glass-coyote-tour-tee", title: "Glass Coyote Tour Tee", era: "’90s", condition: "8/10", size: "L", measures: { pit_to_pit: "22", length: "28" }, price: 85, sold: true, description: "Single-stitch cotton, faded to charcoal. Cracked front print, two pinholes by the hem. Boxy fit." },
	{ slug: "faded-duck-work-jacket", title: "Faded Duck Work Jacket", era: "’90s", condition: "7/10", size: "L", measures: { pit_to_pit: "25", length: "25" }, price: 165, description: "Duck canvas sun faded to sand, blanket lining, corduroy collar. Paint marks and frayed cuffs, all original." },
	{ slug: "forest-track-jacket", title: "Forest Track Jacket", era: "’90s", condition: "9/10", size: "M", measures: { pit_to_pit: "23", length: "26" }, price: 85, description: "Shiny nylon with cream yokes and sleeve stripes. Full zip, stand collar, elastic cuffs. Slight fade, no snags." },
	{ slug: "brown-leather-bomber", title: "Brown Leather Bomber", era: "’90s", condition: "7/10", size: "L", measures: { pit_to_pit: "24", length: "25" }, price: 260, description: "Heavy leather worn soft, creased and lighter at the seams. Rib-knit collar, cuffs and hem, brass zip, two flap pockets. Lining intact." },
	{ slug: "striped-mohair-cardigan", title: "Striped Mohair Cardigan", era: "’90s", condition: "8/10", size: "M", measures: { pit_to_pit: "24", length: "27" }, price: 120, description: "Fuzzy mohair blend in faded mustard, olive, burgundy and charcoal stripes. Five mismatched buttons, slouchy fit, light pilling." },
	{ slug: "no-signal-faded-hoodie", title: "No Signal Faded Hoodie", era: "’00s", condition: "7/10", size: "XL", measures: { pit_to_pit: "26", length: "27" }, price: 95, description: "Heavyweight fleece faded from black to brown. Cracked puff print, thrashed cuffs and hem, two small holes." },
	{ slug: "camo-double-knee-pants", title: "Camo Double-Knee Pants", era: "’00s", condition: "7/10", size: "W34", measures: { waist: "34", inseam: "30" }, price: 145, description: "Faded woodland camo duck with double knees, a hammer loop and a utility pocket. Straight wide leg, frayed hems." },
	{ slug: "racing-stripe-leather", title: "Racing Stripe Leather", era: "Y2K", condition: "8/10", size: "M", measures: { pit_to_pit: "21", length: "24" }, price: 175, description: "Black leather with cream and red racing stripes. Snap collar, zip pockets, light cracking at the elbows. Cropped fit." },
];

export const DEV_PRODUCTS: DevProduct[] = PIECES.map((piece, index) => ({
	slug: piece.slug,
	title: piece.title,
	headline: `${piece.era}, size ${piece.size}, condition ${piece.condition}`,
	description: piece.description,
	metadata: {
		era: piece.era,
		condition: piece.condition,
		size: piece.size,
		...piece.measures,
		sort: String((index + 1) * 10),
		kind: "waist" in piece.measures ? "bottom" : "top",
		starter: "1",
	},
	photos: [`/catalog/${piece.slug}-front.webp`, `/catalog/${piece.slug}-side.webp`],
	options: [{ name: "size", values: [piece.size] }],
	price: () => piece.price,
	soldOut: () => piece.sold === true,
}));

const USD = { currency: "usd", decimals: 2, displayDecimals: 2 };

function amount(dollars: number): Amount {
	return { units: Math.round(dollars * 100), money: USD };
}

function combinations(options: DevProduct["options"]): string[][] {
	return options.reduce<string[][]>(
		(all, option) => all.flatMap((prefix) => option.values.map((value) => [...prefix, value])),
		[[]],
	);
}

function plansOf(product: DevProduct): PlanChoice[] {
	return combinations(product.options).map((values, index) => ({
		id: `dev-${product.slug}-${index}`,
		title: values.length > 0 ? values.join(", ") : null,
		price: amount(product.price(values)),
		shownPrice: amount(product.price(values)),
		attributes:
			product.options.length > 0
				? Object.fromEntries(product.options.map((option, at) => [option.name, values[at] ?? ""]))
				: null,
		available: !product.soldOut?.(values),
		checkout: null,
		note: product.note?.(values) ?? null,
	}));
}

export function devCatalogItems(): CatalogItem[] {
	return DEV_PRODUCTS.map((product) => {
		const plans = plansOf(product);
		const opening = plans[0];
		return {
			id: `dev-${product.slug}`,
			title: product.title,
			slug: product.slug,
			image: product.photos[0] ?? null,
			photos: product.photos,
			headline: product.headline,
			description: product.description,
			priceLabel: opening ? `$${(opening.shownPrice?.units ?? 0) / 100}` : null,
			meta: shopMeta(product.metadata),
			quick: plans.length === 1 && opening ? { planId: opening.id, price: opening.shownPrice } : null,
			variants: plans.map((plan) => ({
				planId: plan.id,
				attributes: plan.attributes ?? {},
				available: plan.available,
				price: plan.shownPrice,
			})),
		};
	}).sort((a, b) => a.meta.sort - b.meta.sort);
}

export function devProductView(slug: string): ProductView | null {
	const product = DEV_PRODUCTS.find((entry) => entry.slug === slug || `dev-${entry.slug}` === slug);
	if (!product) return null;
	const plans = plansOf(product);
	return {
		id: `dev-${product.slug}`,
		title: product.title,
		headline: product.headline,
		description: product.description,
		image: product.photos[0] ?? null,
		gallery: product.photos,
		options: product.options.map((option) => ({
			name: option.name,
			label: option.name.charAt(0).toUpperCase() + option.name.slice(1),
			values: option.values,
		})),
		plans,
		defaultPlanId: plans[0]?.id ?? null,
	};
}

export function devProductMeta(slug: string) {
	const product = DEV_PRODUCTS.find((entry) => entry.slug === slug || `dev-${entry.slug}` === slug);
	return shopMeta(product?.metadata ?? null);
}
