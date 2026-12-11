import { BRAND } from "../blueprint/brand";
import { COLOR_SWATCHES, type Kind, PRODUCT_STYLES, type ProductStyle } from "../custom/catalog.config";
import type { TileVariant } from "../whop.server";
import type { ShopMeta } from "./meta";

// Browser-safe helpers for clothing: a product's colors, sizes, lengths and
// packs from its Whop variants, its photos for each color and its kind (top,
// bottom or layer) from src/custom/catalog.config.ts.

export type { Kind };

const NAMES = {
	color: ["color", "colour"],
	size: ["size"],
	length: ["length", "inseam"],
	pack: ["pack", "packs", "bundle"],
} as const;

export type OptionRole = keyof typeof NAMES;

/** Which of a product's option names is its color, size or length (any case). */
export function roleOf(name: string): OptionRole | null {
	const lower = name.trim().toLowerCase();
	for (const role of Object.keys(NAMES) as OptionRole[]) {
		if ((NAMES[role] as readonly string[]).includes(lower)) return role;
	}
	return null;
}

/** A variant's value for one role, whatever its option is called. */
export function valueOf(attributes: Record<string, string> | null | undefined, role: OptionRole): string | null {
	if (!attributes) return null;
	for (const [name, value] of Object.entries(attributes)) {
		if (roleOf(name) === role) return value;
	}
	return null;
}

/** Every value of one role across the variants, in their order. */
export function valuesOf(variants: readonly TileVariant[], role: OptionRole): string[] {
	const seen: string[] = [];
	for (const variant of variants) {
		const value = valueOf(variant.attributes, role);
		if (value && !seen.includes(value)) seen.push(value);
	}
	return seen;
}

export function styleOf(slug: string | null | undefined): ProductStyle | null {
	return slug ? (PRODUCT_STYLES[slug] ?? null) : null;
}

export function kindOf(slug: string | null | undefined, meta: Pick<ShopMeta, "kind"> | null): Kind {
	return styleOf(slug)?.kind ?? meta?.kind ?? "top";
}

/** How many pieces a pack value holds: "2 tanks" is 2; no number is 1. */
export function packCount(value: string | null | undefined): number {
	const found = value ? /\d+/.exec(value) : null;
	const count = found ? Number(found[0]) : 1;
	return Number.isFinite(count) && count > 0 ? count : 1;
}

export function swatchOf(color: string): string {
	return COLOR_SWATCHES[color] ?? BRAND.swatchFallback;
}

/** A product's photos in one color: catalog.config.ts, else its Whop gallery. */
export function photosFor(slug: string | null | undefined, color: string | null, fallback: readonly string[]): string[] {
	const photos = styleOf(slug)?.photos;
	if (photos) {
		const own = color ? photos[color] : undefined;
		if (own && own.length > 0) return own;
		const first = Object.values(photos)[0];
		if (first && first.length > 0 && fallback.length === 0) return first;
	}
	return [...fallback];
}

/** The size order shoppers expect; any other size keeps its own place after. */
const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "1X", "2X", "3X"];

export function sortSizes(sizes: readonly string[]): string[] {
	const rank = (size: string) => {
		const at = SIZE_ORDER.indexOf(size.toUpperCase());
		return at === -1 ? SIZE_ORDER.length : at;
	};
	return [...sizes].sort((a, b) => rank(a) - rank(b));
}

/** What the store calls a kind on the Shop page. */
export const KIND_NAMES: Record<Kind | "set", string> = {
	set: "Sets",
	top: "Tops",
	bottom: "Bottoms",
	layer: "Layers",
};
