import { cleanSku } from "../order-sender";
import { activeSupplier } from "../suppliers/index.server";
import { warehouseKey } from "../suppliers/mapping";
import type {
	ListedOption,
	ProductRef,
	QuoteWarehouse,
	ShippingQuote,
	StockKind,
	Supplier,
	SupplierFailure,
	SupplierProduct,
	SupplierSession,
} from "../suppliers/supplier";
import type { ImportCode } from "./codes";
import {
	cleanTitle,
	FACTS_LIFETIME_MS,
	type Failure,
	type HeroCheck,
	type ImportFacts,
	type ImportRole,
	type ImportVariantFacts,
	type ImportWarehouse,
	type ListedOptionFacts,
	MAX_CJ_VARIANTS,
	MAX_IMAGE_CHOICES,
	MAX_IMAGES,
	MAX_LISTED_OPTIONS,
	PACK_SIZES,
	parseOptions,
	photoKey,
	plainText,
	type PreviewAnswer,
	type QuoteAnswer,
	type QuoteFacts,
	QUOTE_ZIPS,
	SHIP_COUNTRY,
	type ShipsFrom,
} from "./plan";
import { seal, unseal } from "./seal.server";
import { readStore, type StoreRead, whopFailure } from "./store-read.server";

// The importer's supplier reads, each a short server call the page makes in
// turn, through the store's supplier (Supplier interface,
// suppliers/supplier.ts):
// - preview: `lookupProduct` with US stock (CJ: product/query with
//   countryCode US, then getInventoryByPid), and the store's hero and line.
//   It picks the one warehouse the import ships from (`pickWarehouse`): the
//   one holding the most stock, or for an add-on the hero's (refused when
//   the add-on isn't stocked there; for a hero linked before the store kept
//   its warehouse, one of those holding the hero's stock), and each
//   option's stock is its count there. A hero's or an add-on's preview
//   also reads every option the supplier lists, stocked or not
//   (`listOptions`; CJ: product/query with no country), so the importer
//   knows which photos belong to options the store doesn't sell, and the
//   stocked options' own photos join the photos to pick from when the
//   product's don't hold them. Nothing is written.
// - quote: `quoteShipping` US to US for one supplier option times one pack
//   size, from that warehouse, to a near and a far ZIP, each line at the
//   higher price (CJ: freightCalculateTip priced at that warehouse, else
//   freightCalculate).
// What the supplier said is sealed (seal.server.ts) so the create steps use
// it as read. CJ's keyword search and sourcing request are CJ's own
// (suppliers/cj/search.server.ts).
//
// Verified live with CJ Oct 14 to 16 (from a whop.site server and the
// headless importer): product/query, getInventoryByPid and freightCalculate.

const CALL_MS = 10_000;
const LINK_UNITS = 10;

/** A supplier's failure as one of the importer's codes. */
export function importFailure(read: SupplierFailure): ImportCode {
	if (read.kind === "throttled") return read.allowanceUsed ? "quota" : "busy";
	if (read.kind === "auth") return "cj_refused";
	if (read.transient) return "unreachable";
	if (read.kind === "webhook_off") return "webhook_off";
	return "cj_error";
}

/** The importer's name for whose stock a listing is ("cj_warehouse": the supplier's own). */
const SHIPS_FROM: Record<StockKind, ShipsFrom> = {
	own: "cj_warehouse",
	partner: "partner",
	unknown: "unknown",
};

function fail(code: ImportCode): Failure {
	return { ok: false, code };
}

function nonce(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(9));
	return Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 16);
}

async function heroCheck(
	session: SupplierSession,
	product: SupplierProduct,
	store: StoreRead,
	heroFacts: ImportFacts | null,
): Promise<HeroCheck | Failure> {
	const mine = { kind: SHIPS_FROM[product.stockKind], supplier: product.partnerId };
	const same = (kind: string, supplier: string | null) =>
		kind === mine.kind && (kind !== "partner" || (supplier !== null && supplier === mine.supplier));
	const hero = store.hero;
	const heroPid = hero?.pids[0] ?? null;
	if (hero && heroPid) {
		const wh = storeWarehouse(store, "add-on");
		// A hero linked before the store kept its warehouse: read with its
		// stock, for the warehouses holding it.
		const heroProduct = await session.lookupProduct(
			{ pid: heroPid },
			wh ? {} : { country: SHIP_COUNTRY, stock: true },
		);
		const vids = new Set(
			hero.variantMappings.flatMap((entry) => (entry.mapping?.pid === heroPid ? [entry.mapping.vid] : [])),
		);
		return {
			pid: heroPid,
			line: hero.line,
			from: hero.from,
			wh,
			whs: wh || !heroProduct ? null : heroWarehouses(heroProduct, vids),
			sameSource: heroProduct
				? same(SHIPS_FROM[heroProduct.stockKind], heroProduct.partnerId)
				: false,
		};
	}
	// No hero in the store yet: the hero previewed on the same page, if any.
	if (heroFacts && heroFacts.role === "hero") {
		return {
			pid: heroFacts.pid,
			line: null,
			from: null,
			wh: heroFacts.warehouse?.id ?? null,
			sameSource: same(heroFacts.shipsFrom, heroFacts.supplierId),
		};
	}
	return fail("no_hero");
}

/**
 * The warehouse the store's options already ship from, when their mappings
 * name one, leaving out `exceptVariantId` (the option Link to CJ is
 * linking again, as linkVariant does).
 */
function storeWarehouse(store: StoreRead, role: ImportRole, exceptVariantId?: string): string | null {
	const from = (product: StoreRead["hero"]) =>
		(product?.variantMappings ?? []).find((entry) => entry.id !== exceptVariantId && entry.mapping?.wh)?.mapping
			?.wh ?? null;
	// A hero picks its own (a replace archives the old one); an add-on rides
	// with the hero; Link to CJ joins whatever the store ships from.
	if (role === "hero") return null;
	if (role === "add-on") return from(store.hero);
	return from(store.hero) ?? from(store.addOn);
}

/**
 * The warehouses (as `warehouseKey`s) holding stock of every one of `vids`
 * in `product`, for a hero whose mappings name none. Null when the supplier
 * didn't say where any of it is.
 */
function heroWarehouses(product: SupplierProduct, vids: Set<string>): string[] | null {
	let shared: string[] | null = null;
	for (const variant of product.variants) {
		if (!vids.has(variant.vid) || !variant.warehouses) continue;
		const here = new Set(variant.warehouses.filter((place) => place.stock > 0).map((place) => warehouseKey(place.id)));
		shared = shared === null ? [...here] : shared.filter((key: string) => here.has(key));
	}
	return shared;
}

/**
 * The one warehouse an import ships from, by each option's stock there:
 * `wanted` (the hero's, for an add-on) when it holds any; else the one
 * holding the most, among `among` when given (the warehouses holding a hero
 * that names none). Null when the supplier didn't say where its stock is;
 * "elsewhere" when `wanted`, or every one of `among`, holds none of it.
 * Ids are compared by `warehouseKey`; the supplier's own spelling is kept.
 */
export function pickWarehouse(
	variants: SupplierProduct["variants"],
	wanted: string | null,
	among: string[] | null = null,
): string | null | "elsewhere" {
	const totals = new Map<string, { id: string; count: number }>();
	for (const variant of variants) {
		if (variant.price === null || variant.price <= 0) continue;
		for (const place of variant.warehouses ?? []) {
			const key = warehouseKey(place.id);
			const known = totals.get(key);
			totals.set(key, { id: known?.id ?? place.id, count: (known?.count ?? 0) + place.stock });
		}
	}
	if (totals.size === 0) return null;
	if (wanted) {
		const found = totals.get(warehouseKey(wanted));
		return found && found.count > 0 ? found.id : "elsewhere";
	}
	const allowed = among ? new Set(among.map(warehouseKey)) : null;
	let best: { id: string; count: number } | null = null;
	let anywhere = false;
	for (const [key, entry] of totals) {
		if (entry.count <= 0) continue;
		anywhere = true;
		if (allowed && !allowed.has(key)) continue;
		if (best === null || entry.count > best.count) best = entry;
	}
	if (best) return best.id;
	return allowed && anywhere ? "elsewhere" : null;
}

/** CJ's name and carriers for the warehouse, when it says; never fails the preview. */
async function warehouseFacts(session: SupplierSession, id: string): Promise<ImportWarehouse> {
	try {
		const found = session.warehouse ? await session.warehouse(id) : null;
		return { id, name: found?.name ?? null, carriers: found?.carriers ?? [] };
	} catch {
		return { id, name: null, carriers: [] };
	}
}

/**
 * The photos to pick from: the product's first MAX_IMAGE_CHOICES, then the
 * stocked options' own photos that aren't among them (a separate upload,
 * or one further down), up to MAX_IMAGES more, so the gallery can always
 * show an option the store sells.
 */
function productImages(supplier: Supplier, listed: readonly string[], variants: ImportVariantFacts[]): string[] {
	const images = listed.filter((image) => supplier.isImageUrl(image)).slice(0, MAX_IMAGE_CHOICES);
	const known = new Set(images.map(photoKey));
	const own: string[] = [];
	for (const variant of variants) {
		if (own.length === MAX_IMAGES || !variant.image) continue;
		const key = photoKey(variant.image);
		if (known.has(key)) continue;
		known.add(key);
		own.push(variant.image);
	}
	return [...images, ...own];
}

/**
 * Every option the supplier lists for the product, stocked or not, with its
 * own photo (`ImportFacts.listed`), in the supplier's order. When the full
 * list can't be read, the options the stocked read gave, marked
 * incomplete; never fails the preview. Past MAX_LISTED_OPTIONS, every
 * stocked option stays, then one option for each of `images` (so each
 * photo's owner is known), then the rest in order; `cut` counts the others.
 */
async function listedOptions(
	session: SupplierSession,
	supplier: Supplier,
	product: SupplierProduct,
	stocked: ReadonlySet<string>,
	images: readonly string[],
): Promise<NonNullable<ImportFacts["listed"]>> {
	let all: ListedOption[] | null = null;
	if (session.listOptions) {
		try {
			all = await session.listOptions({ pid: product.pid });
		} catch {
			all = null;
		}
	}
	const options: ListedOptionFacts[] = [];
	const seen = new Set<string>();
	for (const option of [...(all ?? []), ...product.variants]) {
		if (seen.has(option.vid)) continue;
		seen.add(option.vid);
		options.push({
			vid: option.vid,
			key: (option.key ?? option.name ?? "").slice(0, 80),
			image: supplier.isImageUrl(option.image) ? option.image : null,
			stocked: stocked.has(option.vid),
		});
	}
	if (options.length <= MAX_LISTED_OPTIONS) return { complete: all !== null, options, cut: 0 };
	const keep = new Set<number>();
	const owned = new Set<string>();
	options.forEach((option, index) => {
		if (!option.stocked) return;
		keep.add(index);
		if (option.image) owned.add(photoKey(option.image));
	});
	const shown = new Set(images.map(photoKey));
	options.forEach((option, index) => {
		if (keep.size >= MAX_LISTED_OPTIONS || option.stocked || !option.image) return;
		const key = photoKey(option.image);
		if (!shown.has(key) || owned.has(key)) return;
		owned.add(key);
		keep.add(index);
	});
	for (let index = 0; index < options.length && keep.size < MAX_LISTED_OPTIONS; index += 1) keep.add(index);
	const kept = options.filter((_, index) => keep.has(index));
	return { complete: all !== null, options: kept, cut: options.length - kept.length };
}

/** Sealed facts that are this store's and less than FACTS_LIFETIME_MS old. */
export async function openFacts(sealed: unknown): Promise<ImportFacts | null> {
	const value = (await unseal(sealed)) as ImportFacts | null;
	if (!value || value.v !== 1 || typeof value.pid !== "string" || !Array.isArray(value.variants)) {
		return null;
	}
	return Date.now() - value.at < FACTS_LIFETIME_MS ? value : null;
}

export async function openQuote(sealed: unknown): Promise<QuoteFacts | null> {
	const value = (await unseal(sealed)) as QuoteFacts | null;
	if (!value || value.v !== 1 || !Array.isArray(value.options)) return null;
	return Date.now() - value.at < FACTS_LIFETIME_MS ? value : null;
}

function logPreviewFailure(supplier: Supplier, read: SupplierFailure): void {
	console.error(
		`[dropship] Import preview: ${supplier.name} refused or didn't answer (${read.code ?? read.status ?? "no answer"}).`,
	);
}

/**
 * Reads one supplier product for the store: its US options, stock, text and
 * photos, and (for an add-on) whether it ships with the hero.
 */
export async function preview(
	ref: ProductRef,
	role: ImportRole,
	heroSealed: unknown,
	/** For Link to CJ: the option being linked, left out of the store's warehouse. */
	linkVariantId?: string,
	/**
	 * Also read every option the supplier lists, stocked or not (one more
	 * call), for which photos are another option's. A hero's or an add-on's
	 * preview asks unless told not to (pricing CJ's search hits doesn't).
	 */
	listed = role !== "link",
): Promise<PreviewAnswer | Failure> {
	const supplier = activeSupplier();
	const session = supplier.session({ timeoutMs: CALL_MS });
	if (!session) return fail("not_connected");
	let store: StoreRead;
	try {
		store = await readStore();
	} catch (failure) {
		return fail(whopFailure(failure));
	}
	try {
		const product = await session.lookupProduct(ref, { country: SHIP_COUNTRY, stock: true });
		if (!product) return fail("not_found");
		if (!product.onSale) return fail("not_on_sale");
		let hero: HeroCheck | null = null;
		if (role === "add-on") {
			const heroFacts = heroSealed ? await openFacts(heroSealed) : null;
			const checked = await heroCheck(session, product, store, heroFacts);
			if ("ok" in checked) return checked;
			hero = checked;
		}
		// One warehouse for the whole store: an add-on must be stocked where
		// the hero is, and Link to CJ joins the store's.
		const wanted = role === "add-on" ? (hero?.wh ?? null) : storeWarehouse(store, role, linkVariantId);
		const picked = pickWarehouse(product.variants, wanted, role === "add-on" ? (hero?.whs ?? null) : null);
		if (picked === "elsewhere") return fail("warehouse_mismatch");
		// Each option's stock: CJ's count in that warehouse, else in the US.
		const pickedKey = picked ? warehouseKey(picked) : null;
		const stockOf = (variant: SupplierProduct["variants"][number]) =>
			pickedKey
				? (variant.warehouses?.find((place) => warehouseKey(place.id) === pickedKey)?.stock ?? 0)
				: (variant.stock ?? 0);
		const usable = product.variants.filter(
			(variant) => stockOf(variant) > 0 && variant.price !== null && variant.price > 0,
		);
		if (usable.length === 0) {
			// Stock CJ lists but doesn't hold (the factory's) can't ship.
			return fail(product.variants.some((variant) => (variant.notHeld ?? 0) > 0) ? "factory_stock" : "no_us_stock");
		}
		const kept = usable.slice(0, MAX_CJ_VARIANTS);
		const options = parseOptions(
			product.optionNames,
			kept.map((variant) => variant.key ?? variant.name ?? ""),
		);
		const variants: ImportVariantFacts[] = kept.map((variant, index) => ({
			vid: variant.vid,
			sku: cleanSku(variant.sku),
			key: (variant.key ?? variant.name ?? "").slice(0, 120),
			values: options.values[index] ?? [],
			image: supplier.isImageUrl(variant.image) ? variant.image : null,
			cost: Math.round((variant.price ?? 0) * 100) / 100,
			usStock: stockOf(variant),
		}));
		const warehouse = picked ? await warehouseFacts(session, picked) : null;
		const images = productImages(supplier, product.images, variants);
		const everyOption = listed
			? await listedOptions(session, supplier, product, new Set(kept.map((variant) => variant.vid)), images)
			: null;
		const title = cleanTitle(product.name);
		const description = plainText(product.description);
		const facts: ImportFacts = {
			v: 1,
			nonce: nonce(),
			at: Date.now(),
			role,
			pid: product.pid,
			name: title.text,
			description: description.text,
			images,
			optionNames: options.names,
			shipsFrom: SHIPS_FROM[product.stockKind],
			productType: product.productType,
			supplierId: product.partnerId,
			supplierName: product.partnerName,
			listedNum: product.listedNum,
			stockSource: product.stockSource ?? "listing",
			variants,
			warehouse,
			leftOut: usable.length - kept.length,
			...(everyOption ? { listed: everyOption } : {}),
			hero,
			titleCut: title.cut,
			descriptionCut: description.cut,
		};
		const sealed = await seal(facts);
		if (!sealed) return fail("no_key");
		return { ok: true, facts, sealed, store: store.summary };
	} catch (failure) {
		const read = supplier.failure(failure);
		logPreviewFailure(supplier, read);
		return fail(importFailure(read));
	}
}

type Alongside = { pid: string; vid: string; units: number };

/**
 * The hero an add-on is quoted with: the store's hero (its first option,
 * a single item where there is one), else the hero previewed on the same
 * page and the option the owner sells first.
 */
async function heroAlongside(
	heroSealed: unknown,
	heroVid: string | null,
): Promise<Alongside | Failure> {
	let store: StoreRead;
	try {
		store = await readStore();
	} catch (failure) {
		return fail(whopFailure(failure));
	}
	const mapped = (store.hero?.variantMappings ?? []).flatMap((entry) => (entry.mapping ? [entry.mapping] : []));
	const pick = mapped.find((mapping) => mapping.units === 1) ?? mapped[0];
	if (pick) return { pid: pick.pid, vid: pick.vid, units: pick.units };
	if (store.hero) return fail("no_hero");
	const heroFacts = heroSealed ? await openFacts(heroSealed) : null;
	if (!heroFacts || heroFacts.role !== "hero" || !heroVid) return fail("no_hero");
	if (!heroFacts.variants.some((variant) => variant.vid === heroVid)) return fail("invalid");
	return { pid: heroFacts.pid, vid: heroVid, units: 1 };
}

/** Each line at its highest price across `quotes` (one per ZIP); only lines every one of them offers. */
function higherOf(quotes: Map<string, { price: number; aging: string | null }>[]) {
	const [first, ...rest] = quotes;
	const lines = new Map<string, { price: number; aging: string | null }>();
	for (const [line, entry] of first ?? []) {
		let kept = entry;
		for (const other of rest) {
			const there = other.get(line);
			if (!there) {
				kept = { price: Number.NaN, aging: null };
				break;
			}
			if (there.price > kept.price) kept = there;
		}
		if (Number.isFinite(kept.price)) lines.set(line, kept);
	}
	return lines;
}

function lineQuotes(options: ShippingQuote[]) {
	const lines = new Map<string, { price: number; aging: string | null }>();
	for (const option of options) {
		const line = option.line.trim();
		if (option.price === null || option.price < 0 || !line || line.length > 50) continue;
		const known = lines.get(line);
		if (!known || option.price < known.price) lines.set(line, { price: option.price, aging: option.days });
	}
	return lines;
}

/**
 * The supplier's US-to-US shipping lines for `units` of one option, from
 * the preview's warehouse, each at the higher of its prices to a near and a
 * far ZIP. An add-on is quoted with the hero in the same parcel: the quote
 * for both, minus the hero alone, on the lines that ship both.
 */
export async function quote(
	factsSealed: unknown,
	vid: string,
	units: number,
	hero: { sealed: unknown; vid: string | null } = { sealed: null, vid: null },
): Promise<QuoteAnswer | Failure> {
	const facts = await openFacts(factsSealed);
	if (!facts) return fail("expired");
	const most = facts.role === "link" ? LINK_UNITS : Math.max(...PACK_SIZES);
	if (!Number.isInteger(units) || units < 1 || units > most) return fail("invalid");
	if (!facts.variants.some((variant) => variant.vid === vid)) return fail("invalid");
	const supplier = activeSupplier();
	const session = supplier.session({ timeoutMs: CALL_MS });
	if (!session) return fail("not_connected");
	let alongside: Alongside | null = null;
	if (facts.role === "add-on") {
		const found = await heroAlongside(hero.sealed, hero.vid);
		if ("ok" in found) return found;
		alongside = found;
	}
	const warehouse: QuoteWarehouse | null = facts.warehouse
		? { id: facts.warehouse.id, carriers: facts.warehouse.carriers }
		: null;
	try {
		// One ZIP's lines: what the option costs to ship there (for an
		// add-on, what it adds to the hero's parcel).
		const atZip = async (zip: string) => {
			const ask = async (items: { vid: string; quantity: number; pid: string }[]) =>
				lineQuotes(await session.quoteShipping({ from: SHIP_COUNTRY, to: SHIP_COUNTRY, zip, warehouse, items }));
			const quoted = await ask([
				...(alongside ? [{ vid: alongside.vid, quantity: alongside.units, pid: alongside.pid }] : []),
				{ vid, quantity: units, pid: facts.pid },
			]);
			if (!alongside) return quoted;
			const heroAlone = await ask([{ vid: alongside.vid, quantity: alongside.units, pid: alongside.pid }]);
			const added = new Map<string, { price: number; aging: string | null }>();
			for (const [line, entry] of quoted) {
				const alone = heroAlone.get(line);
				if (alone) added.set(line, { price: Math.max(0, entry.price - alone.price), aging: entry.aging });
			}
			return added;
		};
		const byZip = [];
		for (const zip of QUOTE_ZIPS) byZip.push(await atZip(zip));
		const options = [...higherOf(byZip).entries()]
			.map(([line, entry]) => ({ line, price: Math.round(entry.price * 100) / 100, aging: entry.aging }))
			.sort((a, b) => a.price - b.price)
			.slice(0, 12);
		if (options.length === 0) return fail("no_shipping");
		const quoteFacts: QuoteFacts = {
			v: 1,
			at: Date.now(),
			pid: facts.pid,
			vid,
			units,
			alongside,
			wh: warehouse?.id ?? null,
			options,
		};
		const sealed = await seal(quoteFacts);
		if (!sealed) return fail("no_key");
		return { ok: true, quote: quoteFacts, sealed };
	} catch (failure) {
		return fail(importFailure(supplier.failure(failure)));
	}
}
