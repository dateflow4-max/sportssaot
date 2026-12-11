import type { Whop } from "@whop/sdk";
import { STORE_CONFIG } from "../custom/store.config";
import { storefrontAccountId, whopClient } from "../whop.server";
import { afterAnswerRunner } from "./after-answer.server";
import { within } from "./http";
import { productVariants } from "./import/store-read.server";
import { cleanSku, type PackLine } from "./order-sender";
import { activeSupplier } from "./suppliers/index.server";

// What the store can tell about Whop Fulfillment's side while it sends the
// orders (order-sender.ts), for the hub's Setup tab and /api/setup-status.
// Whop Fulfillment keeps its own records (installed, mapped, paused), which
// the store can't read, so only this:
//
// - `firstOrders`: whether the current hero product has a paid order (what
//   makes it show up in Whop Fulfillment for mapping: a sale of another or
//   an older product doesn't), and whether one of those has its tracking on
//   Whop. Read from Whop on the store's own key. With the store's own
//   sender, a paid order of the add-on counts too (`withAddOn`): any order
//   the store sends proves the path.
// - `packLines`: the lines the owner confirms in Whop Fulfillment's Map
//   products: each visible option of the hero and add-on, as Whop names it,
//   the supplier's SKU for its item and how many it ships. The option and
//   item come from its private mapping; the SKU from the supplier's product
//   read (CJ's product/query, one call per product, spaced like every CJ
//   call), only when the Setup tab opens, kept a while.
//
// The Setup tab never waits on the supplier: the SKU read gets
// SKU_BUDGET_MS, then the page shows the lines it has (one without a SKU
// says to open the CJ link) while the read finishes after the answer, for
// the next load. A failed read isn't tried again for SKU_FAILED_MS.
//
// UNTESTED against a live store.

const READS = { timeoutInSeconds: 4, maxRetries: 0 };
const SUPPLIER_CALL_MS = 8_000;
const SUPPLIER_ALL_MS = 15_000;
// How long the Setup tab waits for the SKU read.
const SKU_BUDGET_MS = 3_000;
// After a failed SKU read, the next one waits this long.
const SKU_FAILED_MS = 2 * 60_000;
// Products whose SKUs are read per visit: the hero's and the add-on's.
const MOST_PRODUCTS = 4;
const SKU_KEPT_MS = 10 * 60_000;
// Recent paid payments looked through for the hero's (newest first).
const RECENT_PAYMENTS = 50;

// Each supplier variant's SKU as last read, by variant id.
const skusKept = new Map<string, { sku: string | null; until: number }>();
// The SKU read running now (shared by every load meanwhile), and until when
// a failed one isn't tried again.
let skuRead: Promise<void> | null = null;
let skuFailedUntil = 0;

/** The store's visible product with this label, or null. */
async function labeled(accountId: string, label: string): Promise<{ id: string; title: string } | null> {
	const page = await whopClient(READS).products.list({
		account_id: accountId,
		visibilities: ["visible"],
		labels: [label.toLowerCase()],
		first: 1,
	});
	const product = page.data[0];
	return product ? { id: product.id, title: product.title } : null;
}

// A payment that bought an option of `productId`.
function boughtFrom(payment: Whop.Payment, productId: string): boolean {
	return payment.product_id === productId || payment.line_items.some((line) => line.product_id === productId);
}

/**
 * Whether the current hero product (the visible product labeled hero) has a
 * paid order, and whether one of those has tracking on Whop (a shipment).
 * `withAddOn` (the store's own sender): an order of the visible add-on
 * counts too. Read from the newest RECENT_PAYMENTS paid payments, by their
 * items' product. Both false with no hero; null when Whop didn't answer.
 */
export async function firstOrders(
	options: { withAddOn?: boolean } = {},
): Promise<{ paid: boolean | null; tracked: boolean | null }> {
	const accountId = storefrontAccountId();
	try {
		const [hero, addOn, page] = await Promise.all([
			labeled(accountId, STORE_CONFIG.heroLabel),
			options.withAddOn ? labeled(accountId, STORE_CONFIG.addOnLabel) : Promise.resolve(null),
			whopClient(READS).payments.list({
				account_id: accountId,
				status: "paid",
				order: "created_at",
				direction: "desc",
				first: RECENT_PAYMENTS,
			}),
		]);
		if (!hero) return { paid: false, tracked: false };
		const products = [hero.id, ...(addOn ? [addOn.id] : [])];
		const sold = page.data.filter(
			(payment) =>
				(!payment.account_id || payment.account_id === accountId) &&
				products.some((productId) => boughtFrom(payment, productId)),
		);
		return { paid: sold.length > 0, tracked: sold.some((payment) => Boolean(payment.shipment_id)) };
	} catch {
		console.error("[dropship] Reading the store's first orders failed.");
		return { paid: null, tracked: null };
	}
}

// The option's title as Whop shows it: its title, else its values.
function optionName(variant: Record<string, unknown>): string | null {
	if (typeof variant.title === "string" && variant.title.trim()) return variant.title.trim();
	const values =
		typeof variant.attributes === "object" && variant.attributes !== null
			? Object.values(variant.attributes as Record<string, unknown>).filter(
					(value): value is string => typeof value === "string" && Boolean(value.trim()),
				)
			: [];
	return values.join(" / ") || null;
}

/** The store's visible hero and add-on products, the hero first, read side by side. */
async function storeProducts(accountId: string): Promise<{ id: string; title: string }[]> {
	const found: { id: string; title: string }[] = [];
	const products = await Promise.all(
		[STORE_CONFIG.heroLabel, STORE_CONFIG.addOnLabel].map((label) => labeled(accountId, label)),
	);
	for (const product of products) {
		if (product && !found.some((entry) => entry.id === product.id)) found.push(product);
	}
	return found;
}

/**
 * Reads the SKUs of these supplier products' variants into `skusKept`. A
 * failure stops the read and holds the next one off for SKU_FAILED_MS.
 */
async function readSkus(pids: string[]): Promise<void> {
	if (pids.length === 0) return;
	const supplier = activeSupplier();
	const session = supplier.session({
		timeoutMs: SUPPLIER_CALL_MS,
		signal: AbortSignal.timeout(SUPPLIER_ALL_MS),
	});
	if (!session) return;
	for (const pid of pids.slice(0, MOST_PRODUCTS)) {
		try {
			// No country: every option, not only those in US stock.
			const product = await session.lookupProduct({ pid });
			const until = Date.now() + SKU_KEPT_MS;
			for (const variant of product?.variants ?? []) {
				skusKept.set(variant.vid, { sku: cleanSku(variant.sku), until });
			}
		} catch (failure) {
			skuFailedUntil = Date.now() + SKU_FAILED_MS;
			console.error(`[dropship] Setup: reading SKUs from ${supplier.name} stopped. ${supplier.failure(failure).detail}`);
			return;
		}
	}
	if (skusKept.size > 500) {
		const now = Date.now();
		for (const [vid, kept] of skusKept) if (kept.until <= now) skusKept.delete(vid);
	}
}

/**
 * The lines to confirm in Whop Fulfillment's Map products, one per visible
 * mapped option of the hero and add-on. `no_product`: nothing is imported
 * yet. `unread`: Whop didn't answer. A SKU the supplier didn't give, or
 * didn't give within SKU_BUDGET_MS, stays null (the line then says to open
 * the CJ link); the read goes on after the answer, for the next load.
 */
export async function packLines(
	now = Date.now(),
): Promise<{ state: "ok" | "no_product" | "unread"; lines: PackLine[] }> {
	const later = await afterAnswerRunner();
	const accountId = storefrontAccountId();
	const options: Omit<PackLine, "sku">[] = [];
	try {
		const products = await storeProducts(accountId);
		const variants = await Promise.all(products.map((product) => productVariants(accountId, product.id)));
		products.forEach((product, index) => {
			for (const variant of variants[index] ?? []) {
				if (!variant.mapping) continue;
				options.push({
					product: product.title,
					option: optionName(variant.raw),
					pid: variant.mapping.pid,
					vid: variant.mapping.vid,
					units: variant.mapping.units,
				});
			}
		});
	} catch {
		console.error("[dropship] Setup: reading the store's options for Whop Fulfillment failed.");
		return { state: "unread", lines: [] };
	}
	if (options.length === 0) return { state: "no_product", lines: [] };
	const stale = options.filter((entry) => (skusKept.get(entry.vid)?.until ?? 0) <= now);
	if (stale.length > 0 && now >= skuFailedUntil) {
		if (!skuRead) {
			const read = readSkus([...new Set(stale.map((entry) => entry.pid))]).finally(() => {
				skuRead = null;
			});
			skuRead = read;
			// Kept running after the answer, so the next load has them.
			later("Reading SKUs for Setup", () => read);
		}
		await within(skuRead, SKU_BUDGET_MS, undefined);
	}
	return {
		state: "ok",
		lines: options.map((entry) => ({ ...entry, sku: skusKept.get(entry.vid)?.sku ?? null })),
	};
}
