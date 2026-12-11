import type { DefaultProduct } from "../../custom/products";
import { STORE_CONFIG } from "../../custom/store.config";
import { draftHeadline } from "../import/block-draft";
import { type ImportCode, importCode, retryable } from "../import/codes";
import {
	attributeKey,
	commonLines,
	compareAtFor,
	cutAtWord,
	DEFAULT_COMPARE_AT,
	DEFAULT_MARKUP,
	DESCRIPTION_LIMIT,
	headlineText,
	type ImportFacts,
	type ImportVariantFacts,
	landedCost,
	MAX_IMAGES,
	MAX_STORE_VARIANTS,
	MIN_PROFIT,
	otherOptionPhotos,
	PACK_SIZES,
	priceForProfit,
	profitBeforeAds,
	type QuoteFacts,
	type Sealed,
	suggestedPrice,
	TITLE_LIMIT,
} from "../import/plan";
import { postAdmin } from "./AdminFrame";

// The importer's client side: calling the store's import steps (with a
// short wait and retry when CJ is busy), the draft of each product, and its
// prices. The server re-checks everything; this only shows it. Shared by
// the importer page (/admin/import, which calls the steps through
// /api/admin/import) and the headless importer (`bun run import`, which
// calls the same steps in its own process): the transport is the only
// difference.

/** The attribute pack sizes are stored under (store.config.ts `packOption`). */
export const PACK_KEY = attributeKey(STORE_CONFIG.packOption) || "pack";

export type StepFailure = {
	ok: false;
	code: ImportCode | "http";
	status?: number;
	/** The replace step only: products it archived and couldn't make visible again. */
	archived?: string[];
};

const PRODUCT_ID = /^prod_[A-Za-z0-9]{1,64}$/;

/** A failure's `archived` list, when it holds only product ids. */
function archivedOf(body: unknown): string[] | undefined {
	const list = (body as { archived?: unknown } | null)?.archived;
	return Array.isArray(list) && list.length > 0 && list.every((id) => typeof id === "string" && PRODUCT_ID.test(id))
		? (list as string[])
		: undefined;
}

/**
 * How a step reaches the server's `importStep`: the page posts it to
 * /api/admin/import (behind the owner gate); the headless importer calls
 * `importStep` directly.
 */
export type ImportTransport = (body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;

/** The page's transport: /api/admin/import, as the signed-in owner. */
export const pageTransport: ImportTransport = (body) => postAdmin("/api/admin/import", body);

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * One import step. CJ allows one call a second, so a "busy" answer is
 * asked again after a short wait, twice at most.
 */
export async function importCall<T extends { ok: true }>(
	body: Record<string, unknown>,
	options: { retries?: number; transport?: ImportTransport } = {},
): Promise<T | StepFailure> {
	const retries = options.retries ?? 2;
	const transport = options.transport ?? pageTransport;
	for (let attempt = 0; ; attempt += 1) {
		let answer: { status: number; body: unknown };
		try {
			answer = await transport(body);
		} catch {
			if (attempt < retries) {
				await sleep(1_500 * (attempt + 1));
				continue;
			}
			return { ok: false, code: "whop_unreachable" };
		}
		const parsed = answer.body as { ok?: unknown; code?: unknown } | null;
		if (answer.status === 200 && parsed?.ok === true) return parsed as T;
		const code = importCode(parsed?.code);
		// A failure that left something behind (`archived`) is answered as is:
		// another try couldn't see it.
		if (code && retryable(code) && attempt < retries && !archivedOf(parsed)) {
			await sleep(1_500 * (attempt + 1));
			continue;
		}
		if (answer.status === 200 || answer.status === 400) {
			const archived = archivedOf(parsed);
			return { ok: false, code: code ?? "invalid", ...(archived ? { archived } : {}) };
		}
		return { ok: false, code: "http", status: answer.status };
	}
}

// --- Drafts -------------------------------------------------------------------

export type DraftRow = {
	vid: string;
	include: boolean;
	values: string[];
	photo: boolean;
};

export type Draft = {
	facts: ImportFacts;
	sealed: Sealed;
	title: string;
	description: string;
	/**
	 * Whop's product headline (at most HEADLINE_LIMIT characters): the
	 * line the store's home page shows under the title. A block's
	 * `headline`, else CJ's first sentence about the product (the dry
	 * run's draft headline). Empty for an add-on.
	 */
	headline: string;
	/** Which of facts.images are used, in order. */
	photos: boolean[];
	optionNames: string[];
	rows: DraftRow[];
	packs: boolean;
	/** As typed: the price rule's multipliers. */
	markup: string;
	compareFactor: string;
	/** As typed, per option and pack (comboKey). Empty: the rule's price. */
	prices: Record<string, string>;
	compares: Record<string, string>;
	/** The owner chose a partner supplier's product as the hero anyway. */
	partnerOk: boolean;
	/**
	 * An add-on's quotes are for the add-on in the hero's parcel: the hero's
	 * CJ option they're quoted with ("store" for the store's own hero).
	 * Null for a hero, or an add-on with no hero to quote with yet.
	 */
	alongside: string | null;
	/**
	 * The photos' order (indexes into facts.images), when it isn't CJ's: a
	 * default product's block sets it. Null: CJ's order.
	 */
	order: number[] | null;
	/** The products.config.ts block this draft was set from, if any. */
	configured: string | null;
};

export function newDraft(facts: ImportFacts, sealed: Sealed): Draft {
	// One CJ option alone sells in packs; several start without.
	const packs = facts.role !== "add-on" && facts.variants.length === 1;
	// CJ's first photos, leaving out those of options CJ doesn't stock here
	// (another color, a bigger set): the draft sells only the stocked ones.
	// When every photo is another option's, CJ's first ones, for the owner
	// to check.
	const others = otherOptionPhotos(facts, new Set(facts.variants.map((variant) => variant.vid)));
	const every = facts.images.map((_, index) => index);
	const own = every.filter((index) => !others.has(index));
	const picked = (own.length > 0 ? own : every).slice(0, MAX_IMAGES);
	return {
		facts,
		sealed,
		title: facts.name,
		description: facts.description,
		headline: facts.role === "add-on" ? "" : headlineText(draftHeadline(facts)),
		photos: facts.images.map((_, index) => picked.includes(index)),
		optionNames: [...facts.optionNames],
		rows: facts.variants.map((variant) => ({
			vid: variant.vid,
			include: true,
			values: [...variant.values],
			photo: variant.image !== null,
		})),
		packs,
		markup: String(DEFAULT_MARKUP),
		// No compare-at price unless the owner types a real former price.
		compareFactor: String(DEFAULT_COMPARE_AT),
		prices: {},
		compares: {},
		partnerOk: false,
		alongside: null,
		order: null,
		configured: null,
	};
}

/** Every photo's index, in the order the gallery uses them. */
export function photoSequence(draft: Draft): number[] {
	const all = draft.facts.images.map((_, index) => index);
	const first = (draft.order ?? []).filter((index) => index >= 0 && index < all.length);
	return [...new Set([...first, ...all])];
}

/** The CJ options a draft sells (their `vid`s). */
export function soldVids(draft: Draft): Set<string> {
	return new Set(draft.rows.filter((row) => row.include).map((row) => row.vid));
}

/** The photos Create copies to the product, in gallery order. */
export function chosenPhotos(draft: Draft): number[] {
	return photoSequence(draft)
		.filter((index) => draft.photos[index])
		.slice(0, MAX_IMAGES);
}

/** The product's text in Whop for a default product: its headline and facts. */
export function configuredDescription(product: DefaultProduct): string {
	const facts = product.highlights.map((fact) => fact.trim()).filter(Boolean);
	const text = [product.headline.trim(), facts.map((fact) => `- ${fact}`).join("\n")]
		.filter(Boolean)
		.join("\n\n");
	return cutAtWord(text, DESCRIPTION_LIMIT).text;
}

/** The CJ photos a block names, as indexes into facts.images, in its order. */
function photoIndexes(facts: ImportFacts, images: readonly string[]): { order: number[]; missing: number } {
	const order: number[] = [];
	let missing = 0;
	for (const url of images) {
		const index = facts.images.indexOf(url.trim());
		if (index < 0) missing += 1;
		else if (!order.includes(index)) order.push(index);
	}
	return { order: order.slice(0, MAX_IMAGES), missing };
}

/**
 * A hero draft set from its products.config.ts block: only the block's CJ
 * option, sold in packs of 1 to 3 at the block's prices with no compare-at
 * price, its name and facts as the title and text, its photos in its order,
 * and (for a partner supplier's product the block names as one) the
 * partner question answered. `notes` says what couldn't follow the block.
 * `stalePhotos`: fewer than half of the block's photos are among CJ's now
 * (CJ moved or renamed them), so no photo is picked: CJ's own first photos
 * may be ones the block left out on purpose. Null when CJ no longer lists
 * the block's option in US stock.
 */
export function applyConfigured(
	draft: Draft,
	product: DefaultProduct,
): { draft: Draft; notes: string[]; stalePhotos: boolean } | null {
	const row = draft.rows.find((entry) => entry.vid === product.vid);
	if (!row) return null;
	const notes: string[] = [];
	const photos = photoIndexes(draft.facts, product.images);
	const listed = product.images.filter((url) => url.trim()).length;
	const stalePhotos = listed > 0 && photos.order.length * 2 < listed;
	if (stalePhotos) {
		notes.push(
			`Only ${photos.order.length} of the ${listed} photos products.config.ts lists for ${product.name} are among CJ's photos for it now, so none were picked. Update its \`images\` in products.config.ts, or pick the photos by hand.`,
		);
	} else if (photos.missing > 0) {
		notes.push(
			`${photos.missing} of the block's photos ${photos.missing === 1 ? "isn't" : "aren't"} among CJ's photos for this product now, so ${photos.missing === 1 ? "it was" : "they were"} left out.`,
		);
	}
	const prices: Record<string, string> = {};
	PACK_SIZES.forEach((units, index) => {
		const price = product.prices[index];
		if (typeof price === "number" && Number.isFinite(price)) prices[comboKey(product.vid, units)] = price.toFixed(2);
	});
	const usePhotos = !stalePhotos && photos.order.length > 0;
	return {
		draft: {
			...draft,
			title: cutAtWord(product.name.trim() || draft.title, TITLE_LIMIT).text,
			description: configuredDescription(product) || draft.description,
			headline: headlineText(product.headline) || draft.headline,
			photos: stalePhotos
				? draft.facts.images.map(() => false)
				: usePhotos
					? draft.facts.images.map((_, index) => photos.order.includes(index))
					: draft.photos,
			order: usePhotos ? photos.order : null,
			rows: draft.rows.map((entry) => ({ ...entry, include: entry.vid === product.vid, photo: false })),
			packs: true,
			prices,
			compares: {},
			// No compare-at price: compareAtFor makes none at 1.
			compareFactor: "1",
			partnerOk: draft.facts.shipsFrom === "partner" ? product.partnerSupplier : draft.partnerOk,
			configured: product.key,
		},
		notes,
		stalePhotos,
	};
}

/**
 * An add-on draft set from its block's `addOn`: only its CJ option, at its
 * price with no compare-at, its name and text. Null when CJ no longer lists
 * that option in US stock.
 */
export function applyConfiguredAddOn(
	draft: Draft,
	product: DefaultProduct,
): { draft: Draft; notes: string[] } | null {
	const addOn = product.addOn;
	if (!addOn) return null;
	const row = draft.rows.find((entry) => entry.vid === addOn.vid);
	if (!row) return null;
	return {
		draft: {
			...draft,
			title: cutAtWord(addOn.name.trim() || draft.title, TITLE_LIMIT).text,
			description: cutAtWord(addOn.description.trim(), DESCRIPTION_LIMIT).text || draft.description,
			headline: "",
			rows: draft.rows.map((entry) => ({ ...entry, include: entry.vid === addOn.vid })),
			packs: false,
			prices: { [comboKey(addOn.vid, 1)]: addOn.price.toFixed(2) },
			compares: {},
			compareFactor: "1",
			configured: product.key,
		},
		notes: [],
	};
}

export type Combo = {
	key: string;
	quoteKey: string;
	vid: string;
	units: number;
	row: DraftRow;
	variant: ImportVariantFacts;
	/** Whop stock: CJ's US count divided by the pack size. */
	stock: number;
};

export function comboKey(vid: string, units: number): string {
	return `${vid}:${units}`;
}

export function quoteKey(pid: string, vid: string, units: number, alongside: string | null = null): string {
	return `${pid}:${vid}:${units}${alongside ? `@${alongside}` : ""}`;
}

/** The Whop variants the draft makes: included options x pack sizes. */
export function combosOf(draft: Draft): Combo[] {
	const combos: Combo[] = [];
	const sizes = draft.packs ? PACK_SIZES : [1];
	for (const row of draft.rows) {
		if (!row.include) continue;
		const variant = draft.facts.variants.find((entry) => entry.vid === row.vid);
		if (!variant) continue;
		for (const units of sizes) {
			const stock = Math.floor(variant.usStock / units);
			if (stock < 1) continue;
			combos.push({
				key: comboKey(row.vid, units),
				quoteKey: quoteKey(draft.facts.pid, row.vid, units, draft.facts.role === "add-on" ? draft.alongside : null),
				vid: row.vid,
				units,
				row,
				variant,
				stock,
			});
		}
	}
	return combos.slice(0, MAX_STORE_VARIANTS);
}

export type QuoteState =
	| { status: "loading" }
	| { status: "ready"; quote: QuoteFacts; sealed: Sealed }
	| { status: "failed"; code: ImportCode | "http" };

export type Quotes = Record<string, QuoteState>;

/** Lines every combo of every draft can ship on, cheapest overall first. */
export function linesFor(drafts: (Draft | null)[], quotes: Quotes): {
	lines: string[];
	waiting: boolean;
	missing: boolean;
} {
	const lists = [];
	let waiting = false;
	let missing = false;
	for (const draft of drafts) {
		if (!draft) continue;
		for (const combo of combosOf(draft)) {
			const state = quotes[combo.quoteKey];
			if (!state || state.status === "loading") waiting = true;
			else if (state.status === "failed") missing = true;
			else lists.push(state.quote.options);
		}
	}
	return { lines: waiting || lists.length === 0 ? [] : commonLines(lists), waiting, missing };
}

function typedNumber(text: string | undefined): number | null {
	if (text === undefined || !text.trim()) return null;
	const value = Number(text.replace(/[$,\s]/g, ""));
	return Number.isFinite(value) ? Math.round(value * 100) / 100 : Number.NaN;
}

export type Priced = {
	combo: Combo;
	ship: number | null;
	aging: string | null;
	landed: number | null;
	suggested: number | null;
	/** NaN when what was typed isn't a number. */
	price: number | null;
	compareAt: number | null;
	profit: number | null;
	problem: string | null;
};

export function multipliers(draft: Draft): { markup: number; compare: number } {
	const markup = Number(draft.markup);
	const compare = Number(draft.compareFactor);
	return {
		markup: Number.isFinite(markup) && markup >= 1 && markup <= 20 ? markup : DEFAULT_MARKUP,
		compare: Number.isFinite(compare) && compare >= 1 && compare <= 5 ? compare : DEFAULT_COMPARE_AT,
	};
}

/**
 * Each combo's shipping on `line`, landed cost, price, compare-at and profit.
 * The suggested price is the rule's (plan.ts `suggestedPrice`: the markup,
 * and for a hero at least MIN_PROFIT before ads), and a hero's bigger pack
 * is suggested at no less than what that option's single keeps.
 */
export function priceCombos(draft: Draft, quotes: Quotes, line: string | null): Priced[] {
	const { markup, compare } = multipliers(draft);
	const addOn = draft.facts.role === "add-on";
	const shipOf = (combo: Combo) => {
		const state = quotes[combo.quoteKey];
		return state?.status === "ready" && line
			? state.quote.options.find((entry) => entry.line === line)
			: undefined;
	};
	const landedOf = (combo: Combo, ship: number | null) =>
		ship === null ? null : landedCost(combo.variant.cost, combo.units, ship, addOn);
	const combos = combosOf(draft);
	// What each option's single keeps at its suggested price.
	const singleKeeps = new Map<string, number>();
	if (!addOn) {
		for (const combo of combos.filter((entry) => entry.units === 1)) {
			const landed = landedOf(combo, shipOf(combo)?.price ?? null);
			if (landed !== null) singleKeeps.set(combo.vid, profitBeforeAds(suggestedPrice(landed, markup), landed));
		}
	}
	return combos.map((combo) => {
		const option = shipOf(combo);
		const ship = option?.price ?? null;
		const landed = landedOf(combo, ship);
		const floor = addOn ? null : Math.max(MIN_PROFIT, combo.units > 1 ? (singleKeeps.get(combo.vid) ?? 0) : 0);
		const suggested =
			landed === null
				? null
				: addOn
					? suggestedPrice(landed, markup, null, true)
					: Math.max(suggestedPrice(landed, markup), priceForProfit(landed, floor ?? MIN_PROFIT));
		const typed = typedNumber(draft.prices[combo.key]);
		const price = typed ?? suggested;
		const typedCompare = typedNumber(draft.compares[combo.key]);
		const compareAt =
			typedCompare !== null
				? typedCompare
				: price !== null && Number.isFinite(price)
					? compareAtFor(price, compare)
					: null;
		const profit =
			price !== null && Number.isFinite(price) && landed !== null ? profitBeforeAds(price, landed, addOn) : null;
		let problem: string | null = null;
		if (price !== null && !Number.isFinite(price)) problem = "The price isn't a number.";
		else if (price !== null && price < 1) problem = "Whop's lowest price is $1.00.";
		else if (price !== null && landed !== null && price < landed) problem = "Below landed cost.";
		else if (compareAt !== null && !Number.isFinite(compareAt)) problem = "The compare-at price isn't a number.";
		else if (compareAt !== null && price !== null && compareAt <= price) {
			problem = "Compare-at must be above the price, or empty.";
		}
		return {
			combo,
			ship,
			aging: option?.aging ?? null,
			landed,
			suggested,
			price,
			compareAt,
			profit,
			problem,
		};
	});
}

/** Option names and values as typed: every one filled, names distinct. */
export function optionProblem(draft: Draft): string | null {
	// Whop keeps attribute names as snake_case, so "Color" and "color" are one.
	const names = draft.optionNames.map(attributeKey);
	if (names.some((name) => !name)) return "Every option needs a name with a letter or number.";
	if (new Set(names).size !== names.length) return "Two options have the same name.";
	if (names.includes(PACK_KEY)) return `Rename the option called "${STORE_CONFIG.packOption}": pack sizes use that name.`;
	const included = draft.rows.filter((row) => row.include);
	if (included.length === 0) return "Pick at least one option.";
	if (included.length * (draft.packs ? PACK_SIZES.length : 1) > MAX_STORE_VARIANTS) {
		return `One import makes at most ${MAX_STORE_VARIANTS} options (each pack size counts). Untick some, or turn packs off.`;
	}
	if (included.some((row) => row.values.some((value) => !value.trim()))) return "Every option needs a value.";
	const sets = included.map((row) => row.values.map((value) => value.trim().toLowerCase()).join("\u0000"));
	if (new Set(sets).size !== sets.length) return "Two options have the same values.";
	return null;
}
