import { WhopError } from "@whop/sdk";
import { STORE_CONFIG } from "../../custom/store.config";
import { whopClient } from "../../whop.server";
import { activeSupplier } from "../suppliers/index.server";
import { readMapping, sameWarehouse, type SupplierMapping } from "../suppliers/mapping";
import { createStoreVariant, updateStoreVariant } from "../variants.server";
import { WhopRestError } from "../whop-rest.server";
import type { ImportCode } from "./codes";
import {
	attributeKey,
	ATTRIBUTE_LIMIT,
	type CheckResult,
	DESCRIPTION_LIMIT,
	descriptorOk,
	headlineText,
	type Failure,
	type ImportFacts,
	landedCost,
	type LinkableProduct,
	MAX_IMAGES,
	optionTitle,
	PACK_SIZES,
	type QuoteFacts,
	type ReadBack,
	SHIP_COUNTRY,
	TITLE_LIMIT,
	type VariantReadBack,
} from "./plan";
import {
	linesInUse,
	productVariants,
	readStore,
	type StoreRead,
	whopFailure,
} from "./store-read.server";
import { importFailure } from "./supplier-read.server";

// The importer's writes, each one short server call the page makes in turn
// (the page keeps what each returned, and can retry a step that failed):
// 1. image: one supplier photo copied to Whop (POST /files, PUT the bytes,
//    poll), only from the supplier's own photo hosts.
//    One upload per place a photo is used.
// 2. product: POST /products (title, description, headline), hidden until
//    its options exist, with collect_shipping_address, the WHOP*<NAME>
//    statement descriptor, the hero or add-on label and one tax category
//    shared by both.
// 3. variant: one per CJ option and pack size (variants.server.ts: one_time,
//    buy_now, visible, allow_multiple_quantity by raw REST, real stock, the
//    private supplier mapping, Idempotency-Key cj-<product>-<pid>-<vid>-<units>
//    for CJ: the supplier's id first). The mapping names the warehouse the
//    preview picked (`wh`) and the stock is CJ's count there; every store
//    option shares one line and one warehouse.
// 4. compare_at: PATCH strike_through_initial_price (custom_fields resent).
// 5. publish: the product turns visible once every visible option ships.
//    Replacing the hero, `replace` archives the current hero and add-on and
//    makes the new hero (made hidden next to them) visible in one step, once
//    it checks out; if it can't go live, the old ones are made visible again.
// 6. subscribe: every mapped pid, so the supplier pushes stock changes (CJ;
//    a supplier whose pushes need no subscription skips it).
//    my_products: each imported supplier product added to the owner's own
//    list at the supplier (CJ's My Products), best effort.
// 7. read_back: every field read again, a check per option.
// Plus Link to CJ for options that already exist: the mapping and real
// stock written onto them.
//
// Every write runs behind the owner gate (actions.server.ts). Money, ids,
// stock and shipping come from the sealed CJ facts (seal.server.ts), never
// from numbers the page sends; the page sends only the owner's choices
// (title, photos, options, prices, the line).
//
// UNTESTED: nothing here has run against Whop or CJ yet. Test the whole
// flow on a scratch business before any real store uses it.

const WRITES = { timeoutInSeconds: 12, maxRetries: 1 };
const READS = { timeoutInSeconds: 6, maxRetries: 1 };
const IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = {
	"image/jpeg": "jpg",
	"image/jpg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
	"image/gif": "gif",
};
const FILE_ID = /^file_[A-Za-z0-9]{1,64}$/;
const PRODUCT_ID = /^prod_[A-Za-z0-9]{1,64}$/;
const VARIANT_ID = /^plan_[A-Za-z0-9]{1,64}$/;

function fail(code: ImportCode): Failure {
	return { ok: false, code };
}

/** A failed Whop call (SDK or raw REST) as one of the importer's codes. */
function writeFailure(failure: unknown): ImportCode {
	if (failure instanceof WhopRestError) {
		if (failure.status === null) return "whop_unreachable";
		return failure.status >= 500 ? "whop_unreachable" : "whop_refused";
	}
	if (failure instanceof RangeError) return "invalid";
	return whopFailure(failure);
}

function supplierCode(failure: unknown): number | string {
	const read = activeSupplier().failure(failure);
	return read.code ?? read.status ?? "no answer";
}

function logFailure(step: string, failure: unknown): void {
	const code =
		failure instanceof WhopError
			? (failure.statusCode ?? "no answer")
			: failure instanceof WhopRestError
				? (failure.status ?? "no answer")
				: supplierCode(failure);
	console.error(`[dropship] Import ${step} failed (${code}).`);
}

function idOf(value: unknown): string | null {
	return typeof value === "object" &&
		value !== null &&
		typeof (value as { id?: unknown }).id === "string"
		? (value as { id: string }).id
		: null;
}

function labelFor(role: ImportFacts["role"]): string {
	return role === "add-on" ? STORE_CONFIG.addOnLabel : STORE_CONFIG.heroLabel;
}

const PACK_KEY = attributeKey(STORE_CONFIG.packOption) || "pack";

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// --- 1. Photos -----------------------------------------------------------------

export type ImageSource = { kind: "gallery"; index: number } | { kind: "variant"; vid: string };

async function fileState(id: string): Promise<"ready" | "pending" | "failed"> {
	const file = await whopClient(READS).files.retrieve({ id });
	if (file.upload_status === "ready") return "ready";
	if (file.upload_status === "failed") return "failed";
	return "pending";
}

/**
 * Copies one of the supplier's photos (from the sealed facts) to Whop as a
 * public file. Answers its file id, ready or still processing (then the page
 * asks `image_check`). UNTESTED: Whop's file upload from a whop.site server.
 */
export async function uploadImage(
	facts: ImportFacts,
	source: ImageSource,
	place: number,
): Promise<{ ok: true; fileId: string; ready: boolean } | Failure> {
	const url =
		source.kind === "gallery"
			? facts.images[source.index]
			: (facts.variants.find((variant) => variant.vid === source.vid)?.image ?? null);
	if (!activeSupplier().isImageUrl(url)) return fail("image_host");
	let bytes: ArrayBuffer;
	let extension: string;
	try {
		const response = await fetch(url, {
			headers: { Accept: "image/*" },
			// A redirect could lead off the supplier's hosts: none is followed.
			redirect: "manual",
			signal: AbortSignal.timeout(10_000),
		});
		const type = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
		const declared = Number(response.headers.get("content-length") ?? "0");
		if (!response.ok || !IMAGE_TYPES[type] || declared > IMAGE_BYTES) return fail("image_failed");
		bytes = await response.arrayBuffer();
		extension = IMAGE_TYPES[type] as string;
		if (bytes.byteLength === 0 || bytes.byteLength > IMAGE_BYTES) return fail("image_failed");
	} catch {
		return fail("image_failed");
	}
	try {
		const client = whopClient(WRITES);
		const file = await client.files.create({
			filename: `${source.kind === "gallery" ? "photo" : "option"}-${Math.max(1, Math.floor(place))}.${extension}`,
			visibility: "public",
		});
		if (!FILE_ID.test(file.id) || typeof file.upload_url !== "string" || !file.upload_url.startsWith("https://")) {
			return fail("image_failed");
		}
		const headers: Record<string, string> = {};
		for (const [name, value] of Object.entries(file.upload_headers ?? {})) {
			if (typeof value === "string" || typeof value === "number") headers[name] = String(value);
		}
		const put = await fetch(file.upload_url, {
			method: "PUT",
			headers,
			body: bytes,
			signal: AbortSignal.timeout(20_000),
		});
		if (!put.ok) return fail("image_failed");
		for (let attempt = 0; attempt < 3; attempt += 1) {
			const state = await fileState(file.id);
			if (state === "ready") return { ok: true, fileId: file.id, ready: true };
			if (state === "failed") return fail("image_failed");
			await sleep(800);
		}
		return { ok: true, fileId: file.id, ready: false };
	} catch (failure) {
		logFailure("photo", failure);
		return fail(failure instanceof WhopError ? whopFailure(failure) : "image_failed");
	}
}

/** Whether an uploaded photo is ready yet. */
export async function imageCheck(
	fileId: string,
): Promise<{ ok: true; fileId: string; ready: boolean } | Failure> {
	if (!FILE_ID.test(fileId)) return fail("invalid");
	try {
		const state = await fileState(fileId);
		if (state === "failed") return fail("image_failed");
		return { ok: true, fileId, ready: state === "ready" };
	} catch (failure) {
		return fail(whopFailure(failure));
	}
}

// --- 2. The product ----------------------------------------------------------------

/** The tax category the new product gets: the hero's for an add-on. */
function taxCodeFor(role: ImportFacts["role"], store: StoreRead): string | null {
	if (role === "add-on") return store.hero?.taxCodeId ?? null;
	return store.accountTax?.physical ? store.accountTax.id : null;
}

export async function createProduct(
	facts: ImportFacts,
	input: {
		title: string;
		description: string;
		/** Whop's headline, cut to HEADLINE_LIMIT at a word; empty: none. */
		headline?: string;
		descriptor: string;
		imageIds: string[];
		/**
		 * A new hero that will replace the store's current one: made hidden
		 * next to it, and the current one is archived only once this one
		 * checks out (`retireForReplace`).
		 */
		replace?: boolean;
	},
): Promise<{ ok: true; productId: string } | Failure> {
	if (facts.role !== "hero" && facts.role !== "add-on") return fail("invalid");
	const title = input.title.replace(/\s+/g, " ").trim();
	const description = input.description.replace(/\r/g, "").trim();
	const headline = headlineText(input.headline);
	if (
		!title ||
		title.length > TITLE_LIMIT ||
		description.length > DESCRIPTION_LIMIT ||
		!descriptorOk(input.descriptor) ||
		input.imageIds.length > MAX_IMAGES ||
		!input.imageIds.every((id) => FILE_ID.test(id))
	) {
		return fail("invalid");
	}
	let store: StoreRead;
	try {
		store = await readStore();
	} catch (failure) {
		return fail(whopFailure(failure));
	}
	if (facts.role === "hero" && store.hero && !input.replace) return fail("hero_exists");
	if (facts.role === "add-on") {
		if (!store.hero) return fail("no_hero");
		if (store.addOn) return fail("add_on_exists");
		if (!facts.hero?.sameSource) return fail("source_mismatch");
		if (!sameWarehouse(facts.hero.wh, facts.warehouse?.id)) return fail("warehouse_mismatch");
		// Checked against another hero than the store's: preview again.
		if (store.hero.pids.length > 0 && !store.hero.pids.includes(facts.hero.pid)) return fail("expired");
	}
	const taxCodeId = taxCodeFor(facts.role, store);
	try {
		const product = await whopClient(WRITES).products.create(
			{
				account_id: store.accountId,
				title,
				description: description || null,
				...(headline ? { headline } : {}),
				gallery_images: input.imageIds.map((id) => ({ id })),
				collect_shipping_address: true,
				custom_statement_descriptor: input.descriptor,
				labels: [labelFor(facts.role)],
				...(taxCodeId ? { product_tax_code_id: taxCodeId } : {}),
				// Hidden until every option exists and ships (publish).
				visibility: "hidden",
			},
			// One product per preview, however often this step is retried.
			{ idempotencyKey: `${activeSupplier().id}-product-${facts.pid}-${facts.nonce}` },
		);
		if (!PRODUCT_ID.test(product.id)) return fail("whop_unreachable");
		return { ok: true, productId: product.id };
	} catch (failure) {
		logFailure("product", failure);
		return fail(writeFailure(failure));
	}
}

/** The product, when it's this store's and carries the role's label. */
async function storeProduct(
	store: StoreRead,
	productId: string,
	role: ImportFacts["role"],
): Promise<{ id: string; visibility: string | null; raw: Record<string, unknown> } | null> {
	if (!PRODUCT_ID.test(productId)) return null;
	const product = await whopClient(READS).products.retrieve({ id: productId });
	const account = idOf(product.account);
	if (account !== null && account !== store.accountId) return null;
	if (role !== "link" && !product.labels.map((label) => label.toLowerCase()).includes(labelFor(role).toLowerCase())) {
		return null;
	}
	return {
		id: product.id,
		visibility: product.visibility,
		raw: product as unknown as Record<string, unknown>,
	};
}

// --- 3. Options ---------------------------------------------------------------------

export type VariantChoice = {
	productId: string;
	vid: string;
	units: number;
	price: number;
	compareAt: number | null;
	line: string;
	optionNames: string[];
	values: string[];
	packs: boolean;
	imageId: string | null;
	/**
	 * A new hero replacing the store's current one: the current hero's and
	 * add-on's lines don't bind it, since both are archived before it shows.
	 */
	replace?: boolean;
};

function cleanAttribute(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

/**
 * The option's attributes, or null when the choice doesn't fit the facts.
 * No option names at all is allowed: the page sends none when only one CJ
 * option is sold, so the store shows no one-choice picker.
 */
function attributesFor(facts: ImportFacts, choice: VariantChoice): Record<string, string> | null {
	if (choice.optionNames.length !== 0 && choice.optionNames.length !== facts.optionNames.length) return null;
	if (choice.values.length !== choice.optionNames.length) return null;
	const attributes: Record<string, string> = {};
	for (const [index, name] of choice.optionNames.entries()) {
		const key = attributeKey(name);
		const value = cleanAttribute(choice.values[index] ?? "");
		if (!key || key === PACK_KEY || key in attributes || !value || value.length > ATTRIBUTE_LIMIT) {
			return null;
		}
		attributes[key] = value;
	}
	if (choice.packs) attributes[PACK_KEY] = String(choice.units);
	return attributes;
}

/** "Black, 2 pack": what checkout and receipts call the option (plan.ts `optionTitle`). */
function variantTitle(choice: VariantChoice): string | null {
	return optionTitle(choice.values, choice.packs, choice.units);
}

/** The mapping and stock one option gets, from the sealed facts. */
function mappingFor(
	facts: ImportFacts,
	quote: QuoteFacts,
	vid: string,
	units: number,
	line: string,
): { mapping: SupplierMapping; stock: number; landed: number } | null {
	const variant = facts.variants.find((entry) => entry.vid === vid);
	const option = quote.options.find((entry) => entry.line === line);
	if (!variant || !option || quote.pid !== facts.pid || quote.vid !== vid || quote.units !== units) {
		return null;
	}
	// An add-on is quoted with the hero, anything else on its own.
	if ((facts.role === "add-on") !== (quote.alongside !== null)) return null;
	// Quoted from the preview's own warehouse.
	const wh = facts.warehouse?.id ?? null;
	if ((quote.wh ?? null) !== wh) return null;
	return {
		mapping: {
			pid: facts.pid,
			vid,
			units,
			cost: variant.cost,
			ship: option.price,
			from: SHIP_COUNTRY,
			line,
			...(wh ? { wh } : {}),
		},
		stock: Math.floor(variant.usStock / units),
		landed: landedCost(variant.cost, units, option.price, facts.role === "add-on"),
	};
}

function priceOk(value: number): boolean {
	return Number.isFinite(value) && value >= 1 && value <= 100_000;
}

/**
 * Whether an option on `line` from warehouse `wh` can join the store's
 * other options: the same line and country, and the same warehouse wherever
 * both name one. The failure says which differs.
 */
function routeProblem(
	lines: { line: string; from: string; wh?: string | null }[],
	line: string,
	wh: string | null,
): "line_mismatch" | "warehouse_mismatch" | null {
	if (!lines.every((entry) => entry.line === line && entry.from === SHIP_COUNTRY)) return "line_mismatch";
	if (!lines.every((entry) => sameWarehouse(entry.wh, wh))) return "warehouse_mismatch";
	return null;
}

export async function createVariant(
	facts: ImportFacts,
	quote: QuoteFacts,
	choice: VariantChoice,
): Promise<{ ok: true; variantId: string } | Failure> {
	if (facts.role !== "hero" && facts.role !== "add-on") return fail("invalid");
	const packUnits: readonly number[] = PACK_SIZES;
	if (choice.packs ? !packUnits.includes(choice.units) : choice.units !== 1) return fail("invalid");
	const planned = mappingFor(facts, quote, choice.vid, choice.units, choice.line);
	const attributes = attributesFor(facts, choice);
	if (!planned || !attributes || planned.stock < 1) return fail("invalid");
	if (!priceOk(choice.price)) return fail("invalid");
	if (choice.price < planned.landed) return fail("below_cost");
	if (choice.compareAt !== null && (!priceOk(choice.compareAt) || choice.compareAt <= choice.price)) {
		return fail("invalid");
	}
	if (choice.imageId !== null && !FILE_ID.test(choice.imageId)) return fail("invalid");
	try {
		const store = await readStore();
		if (!(await storeProduct(store, choice.productId, facts.role))) return fail("not_store_product");
		const replacing = choice.replace === true && facts.role === "hero" && store.hero?.id !== choice.productId;
		const bound = replacing ? { ...store, hero: null, addOn: null } : store;
		const route = routeProblem(await linesInUse(bound, choice.productId), choice.line, planned.mapping.wh ?? null);
		if (route) return fail(route);
		// Quoted with another hero than the store's: quote again.
		if (quote.alongside && !(store.hero?.pids ?? []).includes(quote.alongside.pid)) return fail("expired");
		const created = await createStoreVariant(
			{
				productId: choice.productId,
				attributes,
				...(variantTitle(choice) ? { title: variantTitle(choice) as string } : {}),
				price: choice.price,
				stock: planned.stock,
				...(choice.imageId ? { imageId: choice.imageId } : {}),
				mapping: planned.mapping,
			},
			store.accountId,
		);
		// The Idempotency-Key answered with an earlier import's option.
		if (created.productId !== null && created.productId !== choice.productId) {
			return fail("earlier_import");
		}
		return { ok: true, variantId: created.id };
	} catch (failure) {
		logFailure("option", failure);
		return fail(writeFailure(failure));
	}
}

// --- 4. Compare-at ---------------------------------------------------------------------

export async function setCompareAt(input: {
	productId: string;
	variantId: string;
	compareAt: number | null;
}): Promise<{ ok: true } | Failure> {
	if (!PRODUCT_ID.test(input.productId) || !VARIANT_ID.test(input.variantId)) return fail("invalid");
	if (input.compareAt !== null && !priceOk(input.compareAt)) return fail("invalid");
	try {
		await updateStoreVariant(
			input.variantId,
			{ compareAt: input.compareAt },
			{ productId: input.productId },
		);
		return { ok: true };
	} catch (failure) {
		logFailure("compare-at price", failure);
		return fail(failure instanceof RangeError ? "not_store_variant" : writeFailure(failure));
	}
}

// --- 5. Publish ---------------------------------------------------------------------

/** Makes the product visible once every visible option of it ships. */
export async function publish(
	productId: string,
	role: ImportFacts["role"],
): Promise<{ ok: true } | Failure> {
	if (role !== "hero" && role !== "add-on") return fail("invalid");
	try {
		const store = await readStore();
		const product = await storeProduct(store, productId, role);
		if (!product) return fail("not_store_product");
		const other = role === "hero" ? store.hero : store.addOn;
		if (other && other.id !== productId) return fail(role === "hero" ? "hero_exists" : "add_on_exists");
		if (!(await ships(store.accountId, productId))) return fail("not_ready");
		if (product.visibility !== "visible") {
			await whopClient(WRITES).products.update({ id: productId, visibility: "visible" });
		}
		return { ok: true };
	} catch (failure) {
		logFailure("publish", failure);
		return fail(writeFailure(failure));
	}
}

// --- 5b. Replace ------------------------------------------------------------------

/** Every visible option of the product is CJ-mapped with real stock. */
async function ships(accountId: string, productId: string): Promise<boolean> {
	const variants = await productVariants(accountId, productId);
	return (
		variants.length > 0 &&
		variants.every((variant) => variant.mapping !== null && variant.raw.unlimited_stock === false)
	);
}

/** Every visible hero and add-on product of the store but `exceptId`. */
async function visibleStoreProducts(accountId: string, exceptId: string): Promise<string[]> {
	const ids: string[] = [];
	// One label per read, as readStore reads them.
	for (const label of [STORE_CONFIG.heroLabel, STORE_CONFIG.addOnLabel]) {
		const page = await whopClient(READS).products.list({
			account_id: accountId,
			visibilities: ["visible"],
			labels: [label.toLowerCase()],
			first: 10,
		});
		ids.push(...page.data.map((product) => product.id));
	}
	return [...new Set(ids)].filter((id) => id !== exceptId);
}

/** The product is visible on Whop now (a write that timed out may have landed). */
async function isVisible(productId: string): Promise<boolean> {
	try {
		const product = await whopClient(READS).products.retrieve({ id: productId });
		return product.visibility === "visible";
	} catch {
		return false;
	}
}

/**
 * Replacing the hero, in one step so the store is never left with nothing
 * to sell: once the new hero (`productId`, made with `replace`) exists, is
 * this store's and has every visible option mapped to the supplier with
 * real stock, archives every other visible hero and add-on, then makes the
 * new hero visible. If the new hero can't go live, the archived products are
 * made visible again; any that can't be are named in the failure
 * (`archived`), so the owner can restore them in Whop. Archived products stay
 * in Whop; the selling gate holds any order for them. Answers what was
 * archived.
 */
export async function retireForReplace(
	productId: string,
): Promise<{ ok: true; archived: string[] } | (Failure & { archived?: string[] })> {
	// Named before each write, so an archive that timed out but landed is
	// put back too (making a visible product visible changes nothing).
	const touched: string[] = [];
	try {
		const store = await readStore();
		const product = await storeProduct(store, productId, "hero");
		if (!product) return fail("not_store_product");
		if (!(await ships(store.accountId, productId))) return fail("not_ready");
		for (const id of await visibleStoreProducts(store.accountId, productId)) {
			touched.push(id);
			await whopClient(WRITES).products.update({ id, visibility: "archived" });
		}
		if (product.visibility !== "visible") {
			await whopClient(WRITES).products.update({ id: productId, visibility: "visible" });
		}
		return { ok: true, archived: touched };
	} catch (failure) {
		logFailure("replace", failure);
		const code = writeFailure(failure);
		if (touched.length === 0) return fail(code);
		// The new hero went live after all: the replace is done.
		if (await isVisible(productId)) return { ok: true, archived: touched };
		const left: string[] = [];
		for (const id of touched) {
			try {
				await whopClient(WRITES).products.update({ id, visibility: "visible" });
			} catch (again) {
				logFailure("replace undo", again);
				left.push(id);
			}
		}
		return left.length > 0 ? { ok: false, code, archived: left } : fail(code);
	}
}

// --- 6. Stock pushes ------------------------------------------------------------------

/**
 * Subscribes every supplier product the hero and add-on map to, in one call
 * (CJ may replace the list with each call). UNTESTED.
 */
export async function subscribe(): Promise<{ ok: true; products: number } | Failure> {
	const supplier = activeSupplier();
	const session = supplier.session({ timeoutMs: 10_000 });
	if (!session) return fail("not_connected");
	let pids: string[];
	try {
		const store = await readStore();
		pids = [...new Set([...(store.hero?.pids ?? []), ...(store.addOn?.pids ?? [])])];
	} catch (failure) {
		return fail(whopFailure(failure));
	}
	if (pids.length === 0) return { ok: true, products: 0 };
	// A supplier that pushes stock without a subscription has nothing to do.
	if (!session.subscribeStock) return { ok: true, products: 0 };
	try {
		// CJ lists an id already subscribed among its "failures" too, so the
		// answer's list isn't an error.
		await session.subscribeStock(pids.slice(0, 100));
		return { ok: true, products: pids.length };
	} catch (failure) {
		logFailure("stock subscription", failure);
		return fail(importFailure(supplier.failure(failure)));
	}
}

/**
 * Adds each imported supplier product to the owner's own product list at
 * the supplier (CJ: My Products), where Whop Fulfillment's CJ product picker
 * appears to list items from. Whichever sender the store uses. Best
 * effort: a product the supplier didn't add (one already there, say) or a
 * call that failed is only counted, never a failed import. UNTESTED.
 */
export async function addToMyProducts(
	pids: string[],
): Promise<{ ok: true; added: number; notAdded: number }> {
	const session = activeSupplier().session({ timeoutMs: 10_000 });
	if (!session) return { ok: true, added: 0, notAdded: pids.length };
	// A supplier with no such list has nothing to do.
	if (!session.addToCatalog) return { ok: true, added: 0, notAdded: 0 };
	let added = 0;
	for (const pid of pids) {
		try {
			if (await session.addToCatalog(pid)) added += 1;
		} catch (failure) {
			logFailure("My Products", failure);
		}
	}
	return { ok: true, added, notAdded: pids.length - added };
}

// --- 7. Read back -----------------------------------------------------------------------

export type ExpectedVariant = {
	variantId: string;
	vid: string;
	units: number;
	price: number;
	compareAt: number | null;
	line: string;
	image: boolean;
};

function check(id: string, ok: boolean | null): CheckResult {
	return { id, ok };
}

function sameMapping(found: SupplierMapping, wanted: SupplierMapping): boolean {
	return (
		found.pid === wanted.pid &&
		found.vid === wanted.vid &&
		found.units === wanted.units &&
		found.line === wanted.line &&
		found.from === wanted.from &&
		(found.wh ?? null) === (wanted.wh ?? null)
	);
}

/** Reads the product and each option again, field by field. */
export async function readBack(
	facts: ImportFacts,
	input: {
		productId: string;
		descriptor: string;
		/** The headline sent at create (null: not checked). */
		headline?: string | null;
		galleryCount: number;
		packs: boolean;
		expected: ExpectedVariant[];
	},
): Promise<{ ok: true; readBack: ReadBack } | Failure> {
	if (facts.role !== "hero" && facts.role !== "add-on") return fail("invalid");
	try {
		const store = await readStore();
		const product = await storeProduct(store, input.productId, facts.role);
		if (!product) return fail("not_store_product");
		const raw = product.raw;
		const variants = await productVariants(store.accountId, input.productId);
		const byId = new Map(variants.map((variant) => [variant.id, variant]));
		const labels = Array.isArray(raw.labels) ? (raw.labels as unknown[]).map(String) : [];
		const taxId = idOf(raw.product_tax_code);
		const wantedTax = facts.role === "add-on" ? (store.hero?.taxCodeId ?? null) : taxCodeFor("hero", store);
		const gallery = Array.isArray(raw.gallery_images) ? raw.gallery_images.length : 0;
		const expectedIds = new Set(input.expected.map((entry) => entry.variantId));
		const productChecks: CheckResult[] = [
			check("label", labels.map((label) => label.toLowerCase()).includes(labelFor(facts.role).toLowerCase())),
			check("descriptor", raw.custom_statement_descriptor === input.descriptor),
			...(typeof input.headline === "string"
				? [check("headline", (raw.headline ?? "") === headlineText(input.headline))]
				: []),
			check(
				"shipping_address",
				typeof raw.collect_shipping_address === "boolean" ? raw.collect_shipping_address : null,
			),
			check("gallery", gallery >= Math.min(input.galleryCount, MAX_IMAGES)),
			check("tax_code", facts.role === "add-on" ? taxId === wantedTax : wantedTax === null || taxId === wantedTax),
			check("product_visible", raw.visibility === "visible"),
			check("extra_variants", variants.every((variant) => expectedIds.has(variant.id))),
		];
		const results: VariantReadBack[] = input.expected.map((wanted) => {
			const found = byId.get(wanted.variantId);
			if (!found) {
				return {
					variantId: wanted.variantId,
					vid: wanted.vid,
					units: wanted.units,
					checks: [check("exists", false)],
				};
			}
			const variant = found.raw;
			const usStock = facts.variants.find((entry) => entry.vid === wanted.vid)?.usStock ?? -1;
			const attributes =
				typeof variant.attributes === "object" && variant.attributes !== null
					? (variant.attributes as Record<string, unknown>)
					: {};
			const wantedMapping: SupplierMapping = {
				pid: facts.pid,
				vid: wanted.vid,
				units: wanted.units,
				cost: 0,
				ship: 0,
				from: SHIP_COUNTRY,
				line: wanted.line,
				...(facts.warehouse?.id ? { wh: facts.warehouse.id } : {}),
			};
			const checks: CheckResult[] = [
				check("exists", true),
				check("one_time", variant.plan_type === "one_time"),
				check("buy_now", variant.release_method === "buy_now"),
				check("visible", variant.visibility === "visible"),
				check("real_stock", variant.unlimited_stock === false),
				check("stock", variant.stock === Math.floor(usStock / wanted.units)),
				check("price", variant.initial_price === wanted.price),
				check(
					"compare_at",
					(variant.strike_through_initial_price ?? null) === wanted.compareAt,
				),
				check("mapping", found.mapping !== null && sameMapping(found.mapping, wantedMapping)),
				...(input.packs ? [check("pack", attributes[PACK_KEY] === String(wanted.units))] : []),
				...(wanted.image ? [check("image", variant.image !== null && variant.image !== undefined)] : []),
				check(
					"shared_cart",
					(variant.payment_method_configuration ?? null) === null && (variant.three_ds_level ?? null) === null,
				),
				check("multiple_quantity", null),
			];
			return { variantId: wanted.variantId, vid: wanted.vid, units: wanted.units, checks };
		});
		return { ok: true, readBack: { productId: input.productId, product: productChecks, variants: results } };
	} catch (failure) {
		logFailure("read-back", failure);
		return fail(whopFailure(failure));
	}
}

// --- Link to CJ ------------------------------------------------------------------------

function variantName(variant: Record<string, unknown>): string {
	if (typeof variant.title === "string" && variant.title.trim()) return variant.title.trim();
	const attributes =
		typeof variant.attributes === "object" && variant.attributes !== null
			? Object.values(variant.attributes as Record<string, unknown>).filter(
					(value): value is string => typeof value === "string",
				)
			: [];
	return attributes.join(" / ") || "Option";
}

/** The store's products and their options, with each option's CJ link. */
export async function linkableProducts(): Promise<{ ok: true; products: LinkableProduct[] } | Failure> {
	try {
		const store = await readStore();
		const client = whopClient(READS);
		const products = await client.products.list({
			account_id: store.accountId,
			visibilities: ["visible", "hidden"],
			first: 25,
		});
		if (products.data.length === 0) return { ok: true, products: [] };
		const variants = await client.variants.list({
			account_id: store.accountId,
			product_ids: products.data.map((product) => product.id),
			visibilities: ["visible", "hidden"],
			first: 100,
		});
		const byProduct = new Map<string, LinkableProduct["variants"]>();
		for (const variant of variants.data) {
			const productId = idOf(variant.product);
			if (!productId) continue;
			const read = readMapping(variant.internal_notes);
			const list = byProduct.get(productId) ?? [];
			list.push({
				id: variant.id,
				name: variantName(variant as unknown as Record<string, unknown>),
				price: typeof variant.initial_price === "number" ? variant.initial_price : null,
				oneTime: variant.plan_type === "one_time",
				visibility: variant.visibility,
				stock: variant.stock,
				unlimitedStock: variant.unlimited_stock,
				mapped: read.ok
					? {
							pid: read.mapping.pid,
							vid: read.mapping.vid,
							units: read.mapping.units,
							line: read.mapping.line,
							from: read.mapping.from,
							wh: read.mapping.wh ?? null,
						}
					: null,
			});
			byProduct.set(productId, list);
		}
		return {
			ok: true,
			products: products.data.map((product) => ({
				id: product.id,
				title: product.title,
				labels: product.labels,
				visibility: product.visibility,
				variants: byProduct.get(product.id) ?? [],
			})),
		};
	} catch (failure) {
		logFailure("product list", failure);
		return fail(whopFailure(failure));
	}
}

/**
 * Link to CJ: writes the CJ mapping and real stock onto an option that
 * already exists (for example one Whop AI built), after the same checks as
 * an import: a one-time option of this store, on the store's one CJ line.
 */
export async function linkVariant(
	facts: ImportFacts,
	quote: QuoteFacts,
	input: { variantId: string; vid: string; units: number; line: string },
): Promise<{ ok: true; checks: CheckResult[] } | Failure> {
	if (facts.role !== "link" || !VARIANT_ID.test(input.variantId)) return fail("invalid");
	const planned = mappingFor(facts, quote, input.vid, input.units, input.line);
	if (!planned) return fail("invalid");
	try {
		const store = await readStore();
		const variant = await whopClient(READS).variants.retrieve({ id: input.variantId });
		const account = variant.account?.id ?? null;
		if (account !== null && account !== store.accountId) return fail("not_store_variant");
		if (variant.plan_type !== "one_time") return fail("not_one_time");
		if (variant.visibility === "archived") return fail("not_store_variant");
		const productId = idOf(variant.product);
		const route = routeProblem(await linesInUse(store, productId, input.variantId), input.line, planned.mapping.wh ?? null);
		if (route) return fail(route);
		await updateStoreVariant(
			input.variantId,
			{ mapping: planned.mapping, stock: planned.stock },
			{ accountId: store.accountId },
		);
		const after = await whopClient(READS).variants.retrieve({ id: input.variantId });
		const read = readMapping(after.internal_notes);
		return {
			ok: true,
			checks: [
				check("mapping", read.ok && sameMapping(read.mapping, planned.mapping)),
				check("real_stock", after.unlimited_stock === false),
				check("stock", after.stock === planned.stock),
				check("multiple_quantity", null),
			],
		};
	} catch (failure) {
		logFailure("link", failure);
		return fail(failure instanceof RangeError ? "not_store_variant" : writeFailure(failure));
	}
}
