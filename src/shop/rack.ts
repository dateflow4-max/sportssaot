import type { Amount } from "../lib/checkout/order";
import { frameSequence } from "../custom/frames";
import type { CatalogItem } from "./catalog.server";

// Browser-safe: the rack's pieces, made from the store's catalog. Every
// visible product with a price is one piece: one of one, one size, one
// option on Whop with a stock of 1. When it sells, Whop's stock reaches 0,
// the option stops selling, and the piece stays on the rack as sold.

export type Piece = {
	id: string;
	slug: string;
	title: string;
	/** The option checkout sells; null when the product has none. */
	planId: string | null;
	price: Amount | null;
	/** False once it sold (stock 0) or when Whop doesn't sell it. */
	available: boolean;
	/** Facing out (the gallery's first photo) and side-on (its second). */
	front: string | null;
	side: string | null;
	/**
	 * The piece's front-to-side frame sequence (public/frames/<slug>/),
	 * when its metadata says `frames: "1"`: the gallery's first photo is
	 * the front frame and its second is the side (last) frame. Empty for
	 * ordinary two-photo pieces.
	 */
	frames: string[];
	era: string | null;
	condition: string | null;
	size: string | null;
	pitToPit: string | null;
	length: string | null;
	/** Pants measure by waist and inseam instead. */
	waist: string | null;
	inseam: string | null;
	details: string | null;
};

/** The most pieces one rail holds; past it, sold pieces leave first. */
export const RACK_MAX = 12;

export function pieceOf(item: CatalogItem): Piece {
	const forSale = item.variants.find((variant) => variant.available);
	const shown = forSale ?? item.variants[0];
	const size = item.meta.size ?? shown?.attributes.size ?? shown?.attributes.Size ?? null;
	const photos = item.photos.length > 0 ? item.photos : item.image ? [item.image] : [];
	const frames = item.meta.frames ? frameSequence(item.slug) : [];
	const front = photos[0] ?? null;
	const side = photos[1] ?? photos[0] ?? null;
	return {
		id: item.id,
		slug: item.slug,
		title: item.title,
		planId: shown?.planId ?? null,
		price: shown?.price ?? null,
		available: Boolean(forSale),
		front,
		side,
		frames,
		era: item.meta.era,
		condition: item.meta.condition,
		size,
		pitToPit: item.meta.pitToPit,
		length: item.meta.length,
		waist: item.meta.waist,
		inseam: item.meta.inseam,
		details: item.description ?? item.headline ?? null,
	};
}

/** The pieces on the rail, in the catalog's order. */
export function onTheRack(items: readonly CatalogItem[]): Piece[] {
	const pieces = items.map(pieceOf).filter((piece) => piece.front);
	for (let at = pieces.length - 1; at >= 0 && pieces.length > RACK_MAX; at -= 1) {
		if (!pieces[at].available) pieces.splice(at, 1);
	}
	return pieces.slice(0, RACK_MAX);
}
