import { cjProductFromLink, type CjProductRef } from "../suppliers/cj/client";
import type { ImportCode } from "./codes";

// The paste-a-link importer's rules, shared by the page and the server: how
// a pasted link is read, how CJ's text becomes a Whop product, the price
// rule, landed cost and profit, packs, the brand-name check and the shipping
// line every item must share. Pure: it imports nothing server-only.
//
// The numbers:
// - Landed cost = CJ price x units + CJ's US shipping quote + a shipping
//   buffer (POSTAGE_BUFFER). CJ's quote is priced at the warehouse that
//   holds the stock (freightCalculateTip), at the higher of a near and a
//   far ZIP (QUOTE_ZIPS), and CJ can still charge more when it's paid.
// - Suggested price = 2.5 x landed cost, rounded up to .99, and never less
//   than the price that keeps MIN_PROFIT ($8) before ads on a hero's single;
//   each bigger pack keeps at least what the single keeps (import-client.ts
//   `priceCombos`). No compare-at price unless the owner sets a real former
//   price (an invented one is a deceptive former price under US rules).
// - A hero whose chosen single price keeps under THIN_MARGIN ($5) before ads
//   gets a "thin margin" warning in the dry run.
// - Profit before ads = price - landed cost - Whop's fees (about 4.7% +
//   $0.37) - a $2 reserve for refunds and chargebacks. Whop Tax is added on
//   top of the price, so it isn't taken out.
// - An add-on rides in the hero's box: its shipping is what it adds to a
//   hero order (CJ's quote for both together minus the hero alone), and the
//   per-order buffer, Whop's fixed fee and the reserve are counted on the
//   hero, not again on the add-on. For example, a $1.65 item adding $3.72
//   of shipping at $9.99 keeps about $4.15.

export const MAX_IMAGES = 8;
/** Photos offered to pick from; up to MAX_IMAGES are used. */
export const MAX_IMAGE_CHOICES = 20;
export const TITLE_LIMIT = 80;
/** Whop's product headline: the short line the store's home page shows under the title. */
export const HEADLINE_LIMIT = 80;
export const DESCRIPTION_LIMIT = 1_500;
/** CJ options read per product; more are left out and said so. */
export const MAX_CJ_VARIANTS = 30;
/** Whop variants one import creates: options x packs. */
export const MAX_STORE_VARIANTS = 48;
export const PACK_SIZES = [1, 2, 3] as const;
/**
 * The shipping buffer in every hero order's landed cost, USD: a cautious
 * cushion, the largest gap seen live between the postage CJ showed and what
 * it asked. Oct 14, 2026: quoted $6.44, charged $8.54 ($2.10 more, the only
 * paid order so far). Oct 17, 2026: $1.42 on the order when CJ created it,
 * $7.54 at MyCJ's confirmation ($6.12 more; a lone add-on, on a warehouse
 * without its stock, never paid). Revisit it once a CJ sandbox order shows
 * the freight CJ asks at payment for a normal hero order, or more orders
 * are paid.
 */
export const POSTAGE_BUFFER = 6.12;
/**
 * Where quotes are priced to: a New York and a Los Angeles ZIP. US rates go
 * by distance (zone), so one of them is far from any US warehouse, and each
 * line is priced at the higher of the two.
 */
export const QUOTE_ZIPS = ["10001", "90001"] as const;
export const DEFAULT_MARKUP = 2.5;
/** The compare-at multiplier a new draft starts with: 1, none. */
export const DEFAULT_COMPARE_AT = 1;
export const WHOP_FEE_RATE = 0.047;
export const WHOP_FEE_FIXED = 0.37;
export const REFUND_RESERVE = 2;
/** The least a hero's single keeps before ads at the suggested price, USD. */
export const MIN_PROFIT = 8;
/** Below this a hero's single keeps too little before ads: the dry run warns. */
export const THIN_MARGIN = 5;
/** At or below this many in CJ's US warehouse, the preview warns. */
export const LOW_STOCK = 20;
/** Every import ships US to US: the store sells to US addresses only. */
export const SHIP_COUNTRY = "US";
/** How long a preview's CJ facts may be used to create products. */
export const FACTS_LIFETIME_MS = 2 * 60 * 60_000;
export const ATTRIBUTE_LIMIT = 40;
/** A Whop option's title: checkout and receipts show it. */
export const OPTION_TITLE_LIMIT = 30;

export type ImportRole = "hero" | "add-on" | "link";

export type ShipsFrom = "cj_warehouse" | "partner" | "unknown";

export const SHIPS_FROM_TEXT: Record<ShipsFrom, string> = {
	cj_warehouse: "Ships from CJ's US warehouse",
	partner: "Ships from a partner supplier",
	unknown: "Ships from CJ (CJ didn't say whose stock)",
};

/** Where an import ships from, in words: with CJ's name for the warehouse when it gave one. */
export function shipsFromText(facts: Pick<ImportFacts, "shipsFrom" | "warehouse">): string {
	const name = facts.warehouse?.name;
	return facts.shipsFrom === "cj_warehouse" && name ? `${SHIPS_FROM_TEXT.cj_warehouse} (${name})` : SHIPS_FROM_TEXT[facts.shipsFrom];
}

/** ORDINARY_PRODUCT is CJ's own stock; SUPPLIER_SHIPPED_PRODUCT a partner's. */
export function shipsFromOf(productType: string | null | undefined): ShipsFrom {
	const type = (productType ?? "").trim().toUpperCase();
	if (type === "ORDINARY_PRODUCT") return "cj_warehouse";
	if (type.startsWith("SUPPLIER")) return "partner";
	return "unknown";
}

// --- What the server read from CJ (sealed, so the page can't change it) ----

export type ImportVariantFacts = {
	vid: string;
	/** CJ's variant SKU, whole (order-sender.ts `cleanSku`): what Whop Fulfillment maps the option to. Null when CJ gave none, or one that isn't a plausible SKU. */
	sku: string | null;
	/** CJ's option text for it, like "Black-XXL". */
	key: string;
	/** One value per option name. */
	values: string[];
	image: string | null;
	/** CJ's price per item, USD. */
	cost: number;
	/** Items CJ holds in the import's warehouse (`ImportFacts.warehouse`), else in the US. */
	usStock: number;
};

/** One option CJ lists for the product, stocked or not (`ImportFacts.listed`). */
export type ListedOptionFacts = {
	vid: string;
	/** CJ's option text, like "Black-XXL". */
	key: string;
	/** The option's own photo, from CJ's photo hosts only. */
	image: string | null;
	/** Among `variants`: stocked in the warehouse the import ships from. */
	stocked: boolean;
};

/**
 * Options listed per preview; more are left out, never a stocked one, and
 * first an option for each of the product's photos (`listedOptions`). Kept
 * small: the sealed facts ride along with every importer step
 * (actions.server.ts caps a step at 96 KB, two products' facts in some).
 */
export const MAX_LISTED_OPTIONS = 40;

/** The one CJ warehouse an import ships from: the one holding the stock. */
export type ImportWarehouse = {
	/** CJ's sub-warehouse id: the mapping keeps it as `wh`. */
	id: string;
	/** CJ's name for it, when CJ gave one. */
	name: string | null;
	/** The carriers it ships with, when CJ said: quotes keep only their lines. */
	carriers: string[];
};

export type HeroCheck = {
	/** The hero's CJ product. */
	pid: string;
	/** The hero's CJ shipping line, once the hero exists in the store. */
	line: string | null;
	from: string | null;
	/** The hero's CJ warehouse, when its mapping or preview names one. */
	wh?: string | null;
	/**
	 * For a hero linked before the store kept its warehouse (no `wh`): the
	 * CJ warehouses holding stock of its linked options. The add-on ships
	 * from one of them. Null when CJ didn't say.
	 */
	whs?: string[] | null;
	/** Same kind of stock as the hero (CJ's own, or the same supplier). */
	sameSource: boolean;
};

export type ImportFacts = {
	v: 1;
	/** Ties this preview's writes together (the product's idempotency key). */
	nonce: string;
	at: number;
	role: ImportRole;
	pid: string;
	/** CJ's English name, cleaned and cut to TITLE_LIMIT. */
	name: string;
	description: string;
	images: string[];
	optionNames: string[];
	shipsFrom: ShipsFrom;
	productType: string | null;
	supplierId: string | null;
	supplierName: string | null;
	listedNum: number | null;
	/**
	 * warehouse: CJ's per-country count (getInventoryByPid). listing: the
	 * count on CJ's US product read, when that call didn't answer.
	 */
	stockSource: "warehouse" | "listing";
	variants: ImportVariantFacts[];
	/**
	 * The CJ warehouse every option ships from (the one holding the most
	 * stock, or the hero's for an add-on). Null, or absent from an older
	 * preview: CJ didn't say where its stock is.
	 */
	warehouse?: ImportWarehouse | null;
	/** CJ options with US stock left out past MAX_CJ_VARIANTS. */
	leftOut: number;
	/**
	 * Every option CJ lists, in CJ's order, stocked or not, with its own
	 * photo: a photo that is only the photo of options the store doesn't
	 * sell (another color, a bigger set) is left out unless picked by
	 * hand. `complete` false: CJ's full list didn't load, so only the
	 * stocked options are known. `cut`: options CJ lists that were left
	 * out past MAX_LISTED_OPTIONS (none of them stocked). Absent from an
	 * older preview, and from one that didn't ask.
	 */
	listed?: { complete: boolean; options: ListedOptionFacts[]; cut?: number };
	/** For an add-on: the hero it was checked against. */
	hero: HeroCheck | null;
	/** The title was cut to fit. */
	titleCut: boolean;
	descriptionCut: boolean;
};

export type QuoteOption = { line: string; price: number; aging: string | null };

/**
 * CJ's US-to-US quotes for one CJ option times one pack size. For an add-on,
 * quoted `alongside` the hero: each line's price is what the add-on adds to
 * a hero order on it, and only lines that ship both together are listed.
 */
export type QuoteFacts = {
	v: 1;
	at: number;
	pid: string;
	vid: string;
	units: number;
	alongside: { pid: string; vid: string; units: number } | null;
	/** The warehouse it was quoted from (the facts' `warehouse`), or null. */
	wh?: string | null;
	options: QuoteOption[];
};

/** A server-signed copy of facts: `body` is the JSON, `sig` its HMAC. */
export type Sealed = { body: string; sig: string };

// --- The store as it stands (read fresh by the server) ---------------------

export type StoreProductSummary = {
	id: string;
	title: string;
	/**
	 * Visible variants, how many of them carry a CJ mapping, and how many of
	 * those also use real stock (the selling gate's rule).
	 */
	variants: number;
	mapped: number;
	ready: number;
	line: string | null;
	from: string | null;
	/** The CJ warehouse its options ship from, when their mappings name one. */
	wh?: string | null;
	pids: string[];
};

export type StoreSummary = {
	hero: StoreProductSummary | null;
	addOn: StoreProductSummary | null;
	/** The CJ line and warehouse every store item must share, if set (`wh`: the warehouse, when named). */
	line: { line: string; from: string; wh?: string | null } | null;
	/** The business's name, for the statement descriptor. */
	storeName: string;
	/**
	 * The tax category new products get: the hero's (for an add-on, so both
	 * share one) or the business's default. Null when none is set.
	 */
	taxCode: { name: string; physical: boolean; source: "hero" | "account" } | null;
};

// --- The importer's answers (POST /api/admin/import) ------------------------

export type Failure = { ok: false; code: ImportCode };

export type PreviewAnswer = {
	ok: true;
	facts: ImportFacts;
	sealed: Sealed;
	store: StoreSummary;
};

export type QuoteAnswer = { ok: true; quote: QuoteFacts; sealed: Sealed };

export type SearchHit = {
	pid: string;
	name: string;
	image: string | null;
	price: string | null;
	shipsFrom: ShipsFrom;
	stock: number | null;
	listedNum: number | null;
	days: string | null;
};

export type CheckResult = {
	id: string;
	/** null: sent, but Whop doesn't show it on reads. */
	ok: boolean | null;
};

export type VariantReadBack = {
	variantId: string;
	vid: string;
	units: number;
	checks: CheckResult[];
};

export type ReadBack = {
	productId: string;
	product: CheckResult[];
	variants: VariantReadBack[];
};

export type LinkableVariant = {
	id: string;
	name: string;
	price: number | null;
	oneTime: boolean;
	visibility: string;
	stock: number | null;
	unlimitedStock: boolean;
	mapped: { pid: string; vid: string; units: number; line: string; from: string; wh: string | null } | null;
};

export type LinkableProduct = {
	id: string;
	title: string;
	labels: string[];
	visibility: string | null;
	variants: LinkableVariant[];
};

// --- Links -----------------------------------------------------------------

const OTHER_SITES: [RegExp, string][] = [
	[/(^|\.)aliexpress\./i, "AliExpress"],
	[/(^|\.)(alibaba|1688)\./i, "Alibaba"],
	[/(^|\.)(amazon|amzn)\./i, "Amazon"],
	[/(^|\.)temu\./i, "Temu"],
	[/(^|\.)tiktok\./i, "TikTok Shop"],
	[/(^|\.)shein\./i, "Shein"],
	[/(^|\.)walmart\./i, "Walmart"],
	[/(^|\.)ebay\./i, "eBay"],
	[/(^|\.)etsy\./i, "Etsy"],
	[/(^|\.)dhgate\./i, "DHgate"],
	[/(^|\.)wish\./i, "Wish"],
];

const SKIP_WORDS = new Set([
	"dp", "gp", "item", "items", "product", "products", "p", "i", "html", "htm",
	"www", "com", "s", "ref", "detail", "goods", "shop", "view", "en", "us",
	"wholesale", "pc", "pcs", "hot", "sale", "new",
	// Route words of item-number links (eBay /itm/, Walmart /ip/, Amazon's
	// mobile /gp/aw/d/, Etsy /listing/, AliExpress /store/).
	"itm", "ip", "aw", "listing", "store", "stores", "page",
]);

// A path part that is only a language or region (/-/es/, /en-us/): never
// the product's words. Left out of SKIP_WORDS so a slug or a search can
// still use those letters as a word.
const LOCALE_PART = /^[a-z]{2}([-_][a-z]{2})?$/i;

// The path part before a shop's product slug (Shopify's
// /collections/<handle>/products/<slug>).
const PRODUCT_PARTS = new Set(["products", "product"]);

// Query keys another shop's search page puts its words in (Amazon's `k`,
// AliExpress's `SearchText`, ...), read only when the path has none.
const QUERY_WORDS = new Set(["k", "q", "query", "keyword", "keywords", "search", "searchtext", "search_key", "kw"]);

// Short links carry a code, not the product's words.
const SHORT_LINK_HOSTS = /^(amzn\.to|a\.co|amzn\.eu|s\.click\.aliexpress\.com|a\.aliexpress\.com|temu\.to|share\.temu\.com)$/i;

/** The plain words in one part of an address. */
function wordsOf(text: string): string[] {
	let decoded = text;
	try {
		decoded = decodeURIComponent(text);
	} catch {
		// A broken %-escape: read it as it is.
	}
	return decoded
		.replace(/\.(html?|php)$/i, "")
		.split(/[-_+\s.,/]+/)
		.map((token) => token.trim())
		.filter(
			(token) =>
				/^[A-Za-z][A-Za-z']*$/.test(token) &&
				token.length > 1 &&
				!SKIP_WORDS.has(token.toLowerCase()),
		);
}

/**
 * Search words in a link's address, like "retractable gap duster": the
 * slug after a /products/ part when it has words, else the path part with
 * the most words (a product's slug; a part that is only a language code is
 * skipped), else a search page's words. Only the address is read: the
 * other site is never opened. Empty for a short link or an address with
 * no words (an item number).
 */
export function keywordFromUrl(url: URL): string {
	if (SHORT_LINK_HOSTS.test(url.hostname)) return "";
	const parts = url.pathname.split("/");
	for (let index = 0; index < parts.length - 1; index += 1) {
		if (!PRODUCT_PARTS.has(parts[index].toLowerCase())) continue;
		const slug = wordsOf(parts[index + 1]);
		if (slug.length > 0) return slug.slice(0, 6).join(" ").toLowerCase();
	}
	let words: string[] = [];
	for (const part of parts) {
		if (LOCALE_PART.test(part)) continue;
		const tokens = wordsOf(part);
		if (tokens.length > words.length) words = tokens;
	}
	if (words.length === 0) {
		for (const [key, value] of url.searchParams) {
			if (!QUERY_WORDS.has(key.toLowerCase())) continue;
			const tokens = wordsOf(value);
			if (tokens.length > words.length) words = tokens;
		}
	}
	return words.slice(0, 6).join(" ").toLowerCase();
}

export type LinkKind =
	| { kind: "empty" }
	| { kind: "cj"; ref: CjProductRef }
	| { kind: "other"; site: string; keyword: string }
	/** A cjdropshipping.com page that isn't one product's page. */
	| { kind: "cj_page"; keyword: string }
	| { kind: "words"; keyword: string };

/**
 * What the owner pasted: a CJ product (link, pid or SKU), another shop's
 * link (the store can't ship from it), or words to search CJ for.
 */
export function readLink(input: string): LinkKind {
	const value = input.trim();
	if (!value) return { kind: "empty" };
	const ref = cjProductFromLink(value);
	if (ref) return { kind: "cj", ref };
	let url: URL | null = null;
	try {
		url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
	} catch {
		url = null;
	}
	if (url && /\./.test(url.hostname) && !/\s/.test(value)) {
		const host = url.hostname.toLowerCase();
		if (/(^|\.)cjdropshipping\.com$/.test(host)) {
			return { kind: "cj_page", keyword: keywordFromUrl(url) };
		}
		const known = OTHER_SITES.find(([pattern]) => pattern.test(host));
		return {
			kind: "other",
			site: known?.[1] ?? host.replace(/^www\./, "").slice(0, 60),
			keyword: keywordFromUrl(url),
		};
	}
	return { kind: "words", keyword: value.replace(/\s+/g, " ").slice(0, 100) };
}

// --- Text ------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	ndash: "-",
	mdash: ",",
	hellip: "...",
	deg: "°",
	times: "x",
	rsquo: "'",
	lsquo: "'",
	rdquo: '"',
	ldquo: '"',
	bull: "-",
};

function decodeEntities(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
		if (name[0] === "#") {
			const code =
				name[1] === "x" || name[1] === "X"
					? Number.parseInt(name.slice(2), 16)
					: Number.parseInt(name.slice(1), 10);
			return Number.isFinite(code) && code > 31 && code < 0x110000
				? String.fromCodePoint(code)
				: " ";
		}
		return ENTITIES[name.toLowerCase()] ?? whole;
	});
}

// Long dashes become commas: the store's own text never uses them.
function plainDashes(text: string): string {
	return text.replace(/\s*[\u2014\u2015]\s*/g, ", ").replace(/\u2013/g, "-");
}

/** Cuts `text` to `limit` at a word, never mid-word. */
export function cutAtWord(text: string, limit: number): { text: string; cut: boolean } {
	if (text.length <= limit) return { text, cut: false };
	const slice = text.slice(0, limit);
	const end = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("\n"));
	const kept = (end > limit * 0.6 ? slice.slice(0, end) : slice).replace(/[\s,;:-]+$/, "");
	return { text: kept, cut: true };
}

/** CJ's HTML description as plain text: tags out, one line per block. */
export function plainText(html: string | null | undefined, limit = DESCRIPTION_LIMIT): {
	text: string;
	cut: boolean;
} {
	const source = (html ?? "")
		.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
		.replace(/<img[^>]*>/gi, " ")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<li[^>]*>/gi, "\n- ")
		.replace(/<\/(p|div|li|h[1-6]|tr|ul|ol|table|section)>/gi, "\n")
		.replace(/<[^>]*>/g, " ");
	const lines = plainDashes(decodeEntities(source))
		.replace(/\r/g, "")
		.split("\n")
		.map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
		.filter((line) => line && line !== "-");
	const text = lines.join("\n").replace(/\n{3,}/g, "\n\n");
	return cutAtWord(text, limit);
}

/** CJ's English product name as a store title. */
export function cleanTitle(name: string | null | undefined): { text: string; cut: boolean } {
	const text = plainDashes(decodeEntities(name ?? ""))
		.replace(/<[^>]*>/g, " ")
		.replace(/\s+/g, " ")
		.replace(/^[\s,;:.-]+|[\s,;:-]+$/g, "")
		.trim();
	return cutAtWord(text, TITLE_LIMIT);
}

function cleanValue(value: string): string {
	return plainDashes(decodeEntities(value)).replace(/\s+/g, " ").trim().slice(0, ATTRIBUTE_LIMIT);
}

/**
 * "Black, 2 pack": the title the importer gives a Whop option, which
 * checkout, receipts and Whop Fulfillment show. Null when there's nothing to
 * name (one CJ option, no packs).
 */
export function optionTitle(values: string[], packs: boolean, units: number): string | null {
	const parts = [
		...values.map((value) => value.replace(/\s+/g, " ").trim()).filter(Boolean),
		...(packs ? [`${units} pack`] : []),
	];
	return cutAtWord(parts.join(", "), OPTION_TITLE_LIMIT).text || null;
}

/** A name as Whop stores attribute names: lowercase snake_case. */
export function attributeKey(name: string): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "")
		.slice(0, ATTRIBUTE_LIMIT);
}

// --- Options ---------------------------------------------------------------

const NO_OPTION = /^(default( title)?|as (pic|picture|shown)|one size|standard)$/i;

/**
 * Option names and each variant's values from CJ's productKeyEn ("Color" or
 * "Color-Size") and variantKey ("Black-XXL"). When a key doesn't split into
 * one value per name, or two variants would end up the same, every variant
 * gets one "Option" holding its whole key. A lone variant with no real
 * option gets none.
 */
export function parseOptions(
	names: { list: string[]; joined: string | null },
	keys: string[],
): { names: string[]; values: string[][] } {
	const optionNames = (names.list.length ? names.list : (names.joined ?? "").split("-"))
		.map(cleanValue)
		.filter(Boolean);
	const cleanKeys = keys.map((key) => cleanValue(key));
	if (keys.length === 1 && (!cleanKeys[0] || NO_OPTION.test(cleanKeys[0]))) {
		return { names: [], values: [[]] };
	}
	const distinct = (values: string[][]) =>
		new Set(values.map((entry) => entry.join("\u0000").toLowerCase())).size === values.length;
	if (optionNames.length === 1) {
		const values = cleanKeys.map((key) => [key || "Default"]);
		if (distinct(values)) return { names: optionNames, values };
	} else if (optionNames.length > 1) {
		const values = keys.map((key) => key.split("-").map(cleanValue));
		if (
			values.every(
				(entry) => entry.length === optionNames.length && entry.every(Boolean),
			) &&
			distinct(values)
		) {
			return { names: optionNames, values };
		}
	}
	const values = cleanKeys.map((key, index) => [key || `Option ${index + 1}`]);
	if (distinct(values)) return { names: ["Option"], values };
	return { names: ["Option"], values: cleanKeys.map((key, index) => [`${key} ${index + 1}`.trim()]) };
}

// --- Photos ----------------------------------------------------------------

/**
 * What two photo addresses share when they're one file: CJ serves the same
 * photo from more than one host and folder, under the same file name.
 */
export function photoKey(url: string): string {
	try {
		const path = new URL(url.trim()).pathname.toLowerCase();
		const file = path.slice(path.lastIndexOf("/") + 1);
		return file.length >= 12 ? file : path;
	} catch {
		return url.trim().toLowerCase();
	}
}

/** An option a photo belongs to. */
export type PhotoOwner = { vid: string; key: string; stocked: boolean };

/**
 * For each of `facts.images`, in order: the options whose own photo it is.
 * Empty: the product's own photo (its main gallery). The stocked options
 * (`facts.variants`) always count, listed or not.
 */
export function photoOwners(facts: Pick<ImportFacts, "images" | "listed" | "variants">): PhotoOwner[][] {
	const options = [
		...facts.variants.map((variant) => ({ vid: variant.vid, key: variant.key, image: variant.image, stocked: true })),
		...(facts.listed?.options ?? []),
	];
	const byPhoto = new Map<string, PhotoOwner[]>();
	for (const option of options) {
		if (!option.image) continue;
		const key = photoKey(option.image);
		const owners = byPhoto.get(key) ?? [];
		if (!owners.some((owner) => owner.vid === option.vid)) {
			owners.push({ vid: option.vid, key: option.key, stocked: option.stocked });
		}
		byPhoto.set(key, owners);
	}
	return facts.images.map((url) => byPhoto.get(photoKey(url)) ?? []);
}

/**
 * The photos (indexes into `facts.images`) that belong only to options
 * outside `sold`: another color, a bigger set. The importer leaves them out
 * for a store that doesn't sell those options, unless they're picked by
 * hand (`--photos`, a block's `images`, the page's ticks).
 */
export function otherOptionPhotos(
	facts: Pick<ImportFacts, "images" | "listed" | "variants">,
	sold: ReadonlySet<string>,
): Set<number> {
	const found = new Set<number>();
	photoOwners(facts).forEach((owners, index) => {
		if (owners.length > 0 && !owners.some((owner) => sold.has(owner.vid))) found.add(index);
	});
	return found;
}

// --- Money -----------------------------------------------------------------

export function money(value: number): number {
	return Math.round(value * 100) / 100;
}

/** The first price ending in .99 at or above `value` (at least 1.99). */
export function upTo99(value: number): number {
	if (!Number.isFinite(value) || value <= 1.99) return 1.99;
	const candidate = Math.ceil(value) - 0.01;
	return money(candidate >= value - 0.0001 ? candidate : candidate + 1);
}

/**
 * CJ's price for every item in the pack, its shipping quote and the buffer.
 * An add-on's shipping is what it adds to a hero order, and its order's
 * buffer is on the hero.
 */
export function landedCost(cost: number, units: number, shipping: number, addOn = false): number {
	return money(cost * units + shipping + (addOn ? 0 : POSTAGE_BUFFER));
}

/**
 * The lowest price ending in .99 that keeps at least `profit` before ads
 * (profitBeforeAds) on `landed`.
 */
export function priceForProfit(landed: number, profit: number, addOn = false): number {
	const fixed = (addOn ? 0 : WHOP_FEE_FIXED) + (addOn ? 0 : REFUND_RESERVE);
	let price = upTo99((landed + profit + fixed) / (1 - WHOP_FEE_RATE));
	// Cents rounding in the fees can leave it a few cents short.
	while (profitBeforeAds(price, landed, addOn) < profit) price = money(price + 1);
	return price;
}

/**
 * The importer's price: `markup` x landed cost, rounded up to .99, and at
 * least the price that keeps `minProfit` before ads (MIN_PROFIT for a hero;
 * an add-on, which rides in the hero's parcel, has no floor by default).
 */
export function suggestedPrice(
	landed: number,
	markup = DEFAULT_MARKUP,
	minProfit: number | null = MIN_PROFIT,
	addOn = false,
): number {
	const rule = upTo99(landed * markup);
	if (minProfit === null || !Number.isFinite(landed)) return rule;
	return Math.max(rule, priceForProfit(landed, minProfit, addOn));
}

/** A product's headline for Whop: one line, at most HEADLINE_LIMIT characters, cut at a word. */
export function headlineText(text: string | null | undefined): string {
	return cutAtWord((text ?? "").replace(/\s+/g, " ").trim(), HEADLINE_LIMIT).text;
}

export function compareAtFor(price: number, factor = DEFAULT_COMPARE_AT): number | null {
	if (!(factor > 1)) return null;
	const value = upTo99(price * factor);
	return value > price ? value : null;
}

/** Whop's fees on a price; an add-on's order pays the fixed part on the hero. */
export function whopFees(price: number, addOn = false): number {
	return money(price * WHOP_FEE_RATE + (addOn ? 0 : WHOP_FEE_FIXED));
}

/** What one sale keeps before ad spend (an add-on: what it adds to an order). */
export function profitBeforeAds(price: number, landed: number, addOn = false): number {
	return money(price - landed - whopFees(price, addOn) - (addOn ? 0 : REFUND_RESERVE));
}

/** "$24.99". */
export function usd(value: number): string {
	const sign = value < 0 ? "-" : "";
	return `${sign}$${Math.abs(value).toFixed(2)}`;
}

// --- Shipping lines ---------------------------------------------------------

/**
 * The CJ lines every quote list offers, cheapest overall first. One store
 * order goes to CJ as one order on one line from one warehouse, so the hero,
 * its packs and the add-on must all share one.
 */
export function commonLines(quotes: QuoteOption[][]): string[] {
	if (quotes.length === 0) return [];
	const totals = new Map<string, number>();
	for (const option of quotes[0] ?? []) totals.set(option.line, 0);
	for (const list of quotes) {
		const here = new Map(list.map((option) => [option.line, option.price]));
		for (const line of [...totals.keys()]) {
			const price = here.get(line);
			if (price === undefined) totals.delete(line);
			else totals.set(line, (totals.get(line) ?? 0) + price);
		}
	}
	const cheapestFirst = [...totals.entries()].sort((a, b) => a[1] - b[1]).map(([line]) => line);
	// USPS+ first when CJ offers it: CJ's quotes list lines (like GOFO+) that it
	// then doesn't offer on real orders, and in CJ sandbox orders on Oct 17,
	// 2026 USPS+ was offered with stock for every product tried. The store
	// still checks each order's line and moves it when needed
	// (suppliers/cj/order-route.ts); this keeps the estimate close to the
	// line orders end up on.
	const preferred = cheapestFirst.indexOf(PREFERRED_LINE);
	return preferred > 0
		? [PREFERRED_LINE, ...cheapestFirst.filter((line) => line !== PREFERRED_LINE)]
		: cheapestFirst;
}

const PREFERRED_LINE = "USPS+";

// --- Brand names -----------------------------------------------------------

// Names a store must not sell under: brands, teams, characters and leagues
// that show up in CJ listings. Matched as whole words, any case.
const BRANDS = [
	"Adidas", "AirPods", "Apple", "Balenciaga", "Barbie", "Batman", "Beats", "Birkenstock",
	"Bluey", "BMW", "Bose", "Burberry", "Carhartt", "Cartier", "Chanel", "Coca-Cola",
	"Cocomelon", "Converse", "Crocs", "Disney", "Dyson", "Ferrari", "Fisher-Price",
	"Fortnite", "Frisbee", "GoPro", "Gucci", "Harry Potter", "Hasbro", "Hello Kitty",
	"Hermes", "Hot Wheels", "Hydro Flask", "iPhone", "iPad", "iRobot", "JBL", "KitchenAid",
	"Labubu", "Lakers", "Lamborghini", "LEGO", "Louis Vuitton", "Lululemon", "MagSafe",
	"Marvel", "Mattel", "Mercedes", "Minecraft", "MLB", "NBA", "Nerf", "NFL", "NHL", "Nike",
	"Nintendo", "Oakley", "Off-White", "Owala", "Patagonia", "Paw Patrol", "Peppa Pig",
	"Pixar", "PlayStation", "Pokemon", "Pokémon", "Polaroid", "Porsche", "Prada", "Ray-Ban",
	"Roblox", "Rolex", "Roomba", "Sanrio", "Spider-Man", "Spiderman", "SpongeBob",
	"Squishmallow", "Squishmallows", "Stanley", "Star Wars", "Starbucks", "Superman",
	"Supreme", "Swiffer", "Tesla", "The North Face", "Transformers", "Tupperware", "UGG",
	"Under Armour", "Velcro", "Xbox", "Yeti", "Zelda",
];

const BRAND_PATTERNS = BRANDS.map((brand) => ({
	brand,
	pattern: new RegExp(
		`(^|[^\\p{L}\\p{N}])${brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[ -]/g, "[ -]?")}(?=$|[^\\p{L}\\p{N}])`,
		"iu",
	),
}));

/** Brand names found in any of `texts`, each once. */
export function brandNames(texts: (string | null | undefined)[]): string[] {
	const joined = texts.filter(Boolean).join("\n");
	const found = BRAND_PATTERNS.filter(({ pattern }) => pattern.test(joined)).map(
		({ brand }) => brand,
	);
	// "Pokémon" and "Pokemon" are one name.
	return [...new Set(found.map((brand) => (brand === "Pokémon" ? "Pokemon" : brand)))];
}

/** `text` with every brand name taken out, and the gaps it leaves closed. */
export function withoutBrandNames(text: string): string {
	let kept = text;
	for (const { pattern } of BRAND_PATTERNS) {
		const every = new RegExp(pattern.source, "giu");
		kept = kept.replace(every, (_whole, before: string) => before);
	}
	return kept
		.replace(/\s+/g, " ")
		.replace(/\s+([,.;:])/g, "$1")
		.replace(/^[\s,;:.-]+|[\s,;:-]+$/g, "")
		.trim();
}

// --- The statement descriptor ----------------------------------------------

const DESCRIPTOR_NAME = 17;

/** "WHOP*" and the store's name: what buyers see on their card statement. */
export function descriptorFor(name: string): string {
	const cleaned = name
		.normalize("NFKD")
		.toUpperCase()
		.replace(/[^A-Z0-9 ]/g, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, DESCRIPTOR_NAME)
		.trim();
	return `WHOP*${/[A-Z]/.test(cleaned) ? cleaned : "STORE"}`;
}

/** Whop's rule (5 to 22 characters, a letter, no < > \ ' ") plus "WHOP*". */
export function descriptorOk(value: string): boolean {
	return /^WHOP\*[A-Z0-9 ]{1,17}$/.test(value) && /[A-Z]/.test(value.slice(5)) && value.trim() === value;
}

// --- Warnings ----------------------------------------------------------------

export type FactWarning = { tone: "bad" | "caution"; text: string };

/**
 * What the owner should know about these CJ facts before creating. `texts`
 * is what the store will show (the title, description and option values as
 * the owner edited them), checked for brand names.
 */
export function factWarnings(
	facts: ImportFacts,
	texts: (string | null | undefined)[] = [facts.name, facts.description, ...facts.variants.map((variant) => variant.key)],
): FactWarning[] {
	const warnings: FactWarning[] = [];
	if (facts.shipsFrom === "partner") {
		warnings.push({
			tone: "caution",
			text: `Ships from a partner supplier${facts.supplierName ? ` (${facts.supplierName})` : ""}, not CJ's own warehouse. Its stock count is the supplier's feed, not a real count, and it ships in its own parcel, never in one box with CJ-warehouse items. For the hero, prefer a product CJ ships from its own US warehouse.`,
		});
	} else if (facts.shipsFrom === "unknown") {
		warnings.push({
			tone: "caution",
			text: "CJ didn't say whether this is its own stock or a partner supplier's. Check the listing on CJ before you sell it.",
		});
	}
	const low = facts.variants.filter((variant) => variant.usStock <= LOW_STOCK);
	if (low.length > 0) {
		warnings.push({
			tone: "caution",
			text: `Low US stock on ${low.length === facts.variants.length ? "every option" : `${low.length} option${low.length === 1 ? "" : "s"}`}: ${LOW_STOCK} or fewer left at CJ.`,
		});
	}
	if (facts.stockSource === "listing") {
		warnings.push({
			tone: "caution",
			text: "CJ's warehouse count didn't load, so stock comes from CJ's US listing count. Check it on CJ.",
		});
	} else if (facts.shipsFrom !== "partner" && !facts.warehouse) {
		warnings.push({
			tone: "caution",
			text: "CJ didn't say which of its US warehouses holds this, so CJ picks one by the shipping line. If MyCJ ever says a warehouse is out of stock, change the order's shipping line there.",
		});
	}
	if (facts.leftOut > 0) {
		warnings.push({
			tone: "caution",
			text: `${facts.leftOut} more option${facts.leftOut === 1 ? " is" : "s are"} in CJ's US warehouse; only the first ${MAX_CJ_VARIANTS} are shown.`,
		});
	}
	const brands = brandNames(texts);
	if (brands.length > 0) {
		warnings.push({
			tone: "bad",
			text: `Brand names: ${brands.join(", ")}. Take them out of the title, options and description, and don't use photos that show them: selling under another brand's name gets listings taken down and orders disputed.`,
		});
	}
	warnings.push({
		tone: "caution",
		text: "Check every photo for logos, watermarks or another shop's text before you use it, and that the photos match the text (counts, sizes, what's in the box).",
	});
	if (facts.titleCut) {
		warnings.push({ tone: "caution", text: `CJ's name was cut to ${TITLE_LIMIT} characters. Check the title.` });
	}
	if (facts.descriptionCut) {
		warnings.push({
			tone: "caution",
			text: `CJ's description was cut to ${DESCRIPTION_LIMIT.toLocaleString("en-US")} characters, Whop's limit. Check how it ends.`,
		});
	}
	if (facts.hero && !facts.hero.wh && facts.hero.line !== null && facts.warehouse) {
		warnings.push({
			tone: "caution",
			text: `Your product was linked to CJ before the store kept CJ's warehouse, so CJ picks its warehouse by the shipping line. This add-on ships from ${facts.warehouse.name ?? "a CJ warehouse"}, which also holds your product. Afterwards, link each of your product's options again (on the importer page, under Advanced: link products made elsewhere) so both stay in that warehouse.`,
		});
	}
	if (facts.hero && !facts.hero.sameSource) {
		warnings.push({
			tone: "bad",
			text: "This ships from a different place than the hero (CJ's own warehouse vs a partner supplier, or another supplier), so it would arrive in its own parcel. An add-on must ship with the hero.",
		});
	}
	return warnings;
}
