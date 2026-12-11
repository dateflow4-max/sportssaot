// How each product looks on the store, beyond what Whop holds. Edit freely.
//
// Whop holds each product's title, headline, description, options (color,
// size, pack), prices and stock. This file holds, by the product's slug
// (its `source_slug` metadata on Whop): its photos for each color, what kind
// of piece it is, its fit, fabric and care notes, and which size guide it
// uses. The photos live in public/catalog/.
//
// A product on Whop with no entry here still shows: with its Whop gallery
// photos for every color, its `kind` metadata (else "top") and the tops size
// guide.
//
// Public: it ships in the site's source archive. Before the store takes real
// orders, every photo, claim and fit note must be true of what the owner
// ships (AGENTS.md, "Before you open the store").

import { BRAND } from "../blueprint/brand";

export type Kind = "top" | "bottom" | "layer";

export type ProductStyle = {
	kind: Kind;
	/** One line on how it fits. */
	fit: string;
	/** Photos by color value, in gallery order. The first is the main photo. */
	photos: Record<string, string[]>;
	/** The short list under the buy buttons. */
	points?: string[];
	/** Folded sections under the list. */
	details?: { title: string; body: string }[];
	guide: "tops" | "bottoms";
};

/** Each color value's swatch (src/blueprint/brand.ts `swatches`). A color with no entry shows a neutral swatch. */
export const COLOR_SWATCHES: Record<string, string> = BRAND.swatches;

// The rack reads each piece from Whop (its photos, metadata and
// description: src/shop/meta.ts), so pieces need no entry here. An entry
// only matters to the Shop page (/collections/all).
export const PRODUCT_STYLES: Record<string, ProductStyle> = {};

type GuideRow = { size: string; us: string; a: [number, number]; b: [number, number]; c: [number, number] };

/** Body measurements in inches. `labels` names the three columns. */
export const SIZE_GUIDES: Record<"tops" | "bottoms", { labels: [string, string, string]; rows: GuideRow[]; note: string }> = {
	tops: {
		labels: ["Bust", "Underbust", "Waist"],
		rows: [
			{ size: "XS", us: "0 to 2", a: [31, 32], b: [26, 27], c: [24, 25] },
			{ size: "S", us: "4 to 6", a: [33, 34], b: [28, 29], c: [26, 27] },
			{ size: "M", us: "8 to 10", a: [35, 36], b: [30, 31], c: [28, 30] },
			{ size: "L", us: "12 to 14", a: [37, 39], b: [32, 33], c: [31, 33] },
			{ size: "XL", us: "16", a: [40, 42], b: [34, 36], c: [34, 36] },
		],
		note: "Between sizes? Size up for more room, down for more support.",
	},
	bottoms: {
		labels: ["Waist", "Hips", "Thigh"],
		rows: [
			{ size: "XS", us: "0 to 2", a: [24, 25], b: [34, 35], c: [19, 20] },
			{ size: "S", us: "4 to 6", a: [26, 27], b: [36, 37], c: [21, 22] },
			{ size: "M", us: "8 to 10", a: [28, 30], b: [38, 40], c: [23, 24] },
			{ size: "L", us: "12 to 14", a: [31, 33], b: [41, 43], c: [25, 26] },
			{ size: "XL", us: "16", a: [34, 36], b: [44, 46], c: [27, 28] },
		],
		note: "True to size, high compression. Between sizes, go down for more hold.",
	},
};

/** Length options, by value: who each one is for. */
export const LENGTH_NOTES: Record<string, string> = {
	"25 in": "5'0\" to 5'3\"",
	"28 in": "5'4\" to 5'7\"",
	"31 in": "5'8\" and up",
};
