import type { Refusal } from "../lib/checkout/charge-attempt";
import { STORE_UNAVAILABLE_CODE } from "../lib/checkout/charge-attempt";
import { createExpiringMap } from "../lib/checkout/expiring-map";
import type { OrderItem } from "../lib/checkout/order";
import { readEach } from "../lib/checkout/order.handlers";
import { missing, whopClient } from "../whop.server";
import { storeSendsOrders } from "./order-sender";
import { orderWebhookReady } from "./order-webhook.server";
import { afterAnswerRunner } from "./after-answer.server";
import { hasSigningKey } from "./server-key.server";
import { ensureSigningKey } from "./store-app.server";
import { activeSupplier } from "./suppliers/index.server";

// Whether the store may sell. The store sells whatever it shows, from its
// first deploy, on the source and on every copy; a supplier is an optional
// add-on.
//
// - The store needs its signing key (checkout signs every order's marker
//   with it), and makes it itself the first time it needs one
//   (`signingReady`), so no owner step comes before the first sale. Each
//   line must be a visible option of a visible product.
// - With CJ connected (the add-on), paid orders must also reach the store
//   (Whop's order webhook): an option mapped to CJ ships on its own, an
//   option with no mapping waits in Needs attention for the owner to ship.
//
// Only finished answers are kept across requests, never a promise: a Worker
// can't wait on I/O another request started.

const READS = { timeoutInSeconds: 3, maxRetries: 0 };
// A ready answer is kept a minute; a not-ready one briefly, so a product
// just imported sells within seconds.
const READY_KEPT_MS = 60_000;
const NOT_READY_KEPT_MS = 10_000;
const MOST_KEPT = 1_000;
const READS_AT_ONCE = 4;

// The checkout's refusal while the store can't sell (CJ not connected or
// expired, no signing key, paid orders wouldn't reach it): plain, never the
// home page's preview line (`NOT_OPEN_YET` in src/custom/store.ts), since a
// set-up store can refuse for a moment too (a signing key read that got no
// answer). The owner's log says why.
export const NOT_TAKING_ORDERS = "This store isn't taking orders yet.";
export const ITEM_NOT_SHIPPABLE =
	"An item in this order isn't for sale right now. Please remove it and try again.";

type PlanRead = { ships: boolean };

const products = createExpiringMap<boolean>(MOST_KEPT);
const plans = createExpiringMap<PlanRead>(MOST_KEPT);

/** True when the supplier's connection is saved and hasn't expired. */
export function supplierConnected(now = Date.now()): boolean {
	return activeSupplier().connection(now).state === "connected";
}

/**
 * Paid orders reach the store: always with Whop Fulfillment (it sends them
 * itself); with the store's own sender, once Whop's order webhook is set up
 * (order-webhook.server.ts `orderWebhookReady`: kept a few minutes, and one
 * failed check never closes a working store).
 */
export async function ordersReachStore(now = Date.now()): Promise<boolean> {
	return !storeSendsOrders() || (await orderWebhookReady(now));
}

/**
 * The product is on sale: it has at least one visible option. Stock is the
 * owner's (Whop's own stock count, or unlimited). A read Whop doesn't answer
 * is thrown, never taken as "not for sale".
 */
export async function productOnSale(
	accountId: string,
	productId: string,
): Promise<boolean> {
	const now = Date.now();
	const kept = products.get(productId, now);
	if (kept !== undefined) return kept;
	const variants = await whopClient(READS).variants.list({
		account_id: accountId,
		product_ids: [productId],
		visibilities: ["visible"],
		first: 1,
	});
	const ready = variants.data.length > 0;
	const at = Date.now();
	products.set(
		productId,
		ready,
		at + (ready ? READY_KEPT_MS : NOT_READY_KEPT_MS),
		at,
	);
	return ready;
}

/**
 * Whether the store takes orders for this product now: it has its signing
 * key, paid orders reach it when the CJ add-on is on, and the product has an
 * option on sale.
 */
export async function readyToSell(
	accountId: string,
	productId: string,
): Promise<boolean> {
	if (!(await storeTakesOrders())) return false;
	return productOnSale(accountId, productId);
}

// shop: the store makes its own signing key the first time a page or the
// checkout needs one (store-app.server.ts `ensureSigningKey`: read the app's
// secrets, make a key only when they have none, save it with the store's own
// key, read it back so two makers end on the last one saved, and sign with
// it). A try that didn't end with a key waits before the next, so a busy
// page doesn't ask Whop each time; only the time is kept, never a promise.
const KEY_RETRY_MS = 15_000;
let keyTriedAt = 0;

async function signingReady(): Promise<boolean> {
	if (await hasSigningKey()) return true;
	const now = Date.now();
	if (now - keyTriedAt < KEY_RETRY_MS) return false;
	keyTriedAt = now;
	const made = await ensureSigningKey();
	if (made === "made") {
		// A store that just made its key is new: let buyers order more than
		// one of each option too (src/shop/quantities.server.ts).
		const after = await afterAnswerRunner();
		after("Allowing more than one of each option", async () => {
			const [{ allowQuantities }, { storefrontAccountId }] = await Promise.all([
				import("../shop/quantities.server"),
				import("../whop.server"),
			]);
			await allowQuantities(storefrontAccountId());
		});
	}
	if (made === "ready" || made === "made") return true;
	console.error(`[shop] The store couldn't make its signing key (${made}), so checkout waits. It tries again within a minute.`);
	return false;
}

/** The store takes orders: signed, and (with CJ on) reached by paid orders. */
export async function storeTakesOrders(): Promise<boolean> {
	if (!(await signingReady())) return false;
	if (supplierConnected() && !(await ordersReachStore())) return false;
	return true;
}

// The variant's product id, from a variant read (`{id, title}`), or null.
function productIdOf(product: unknown): string | null {
	const id =
		typeof product === "object" && product !== null
			? (product as { id?: unknown }).id
			: null;
	return typeof id === "string" && id ? id : null;
}

// One variant: whether it's on sale (this store's, visible, on a visible
// product). A variant or product Whop doesn't have isn't; any other failed
// read is thrown.
async function planRead(accountId: string, planId: string): Promise<PlanRead> {
	const now = Date.now();
	const kept = plans.get(planId, now);
	if (kept !== undefined) return kept;
	let read: PlanRead;
	try {
		const variant = await whopClient(READS).variants.retrieve({ id: planId });
		const productId = productIdOf(variant.product);
		let ships =
			(!variant.account?.id || variant.account.id === accountId) &&
			variant.visibility === "visible" &&
			productId !== null;
		if (ships && productId) {
			const product = await whopClient(READS).products.retrieve({ id: productId });
			ships = product.visibility === "visible";
		}
		read = { ships };
	} catch (failure) {
		if (!missing(failure)) throw failure;
		read = { ships: false };
	}
	const at = Date.now();
	plans.set(planId, read, at + (read.ships ? READY_KEPT_MS : NOT_READY_KEPT_MS), at);
	return read;
}

/**
 * Why the checkout must not price these lines, or null when it may: the
 * store has no signing key, paid orders wouldn't reach the
 * store while the CJ add-on is on, or a line's option isn't on sale (hidden
 * or archived, or on a hidden product). Runs after the kit's own sale check,
 * so every id here is already one of the store's.
 */
export async function sellingRefusal(
	accountId: string,
	items: readonly OrderItem[],
): Promise<Refusal | null> {
	if (!(await signingReady())) {
		return { code: STORE_UNAVAILABLE_CODE, message: NOT_TAKING_ORDERS, status: null };
	}
	if (supplierConnected() && !(await ordersReachStore())) {
		// The buyer gets the plain line; the owner's log says why.
		console.error(
			"[shop] Checkout refused: CJ is connected but Whop's order notifications (the order webhook) aren't set up, so a paid order wouldn't reach CJ. Open /admin/connect and tap Run the checks.",
		);
		return { code: STORE_UNAVAILABLE_CODE, message: NOT_TAKING_ORDERS, status: null };
	}
	const planIds = [...new Set(items.map((item) => item.planId))];
	const reads = await readEach(
		planIds,
		(planId) => planRead(accountId, planId),
		READS_AT_ONCE,
	);
	if (!reads.every((read) => read.ships)) {
		return { code: STORE_UNAVAILABLE_CODE, message: ITEM_NOT_SHIPPABLE, status: null };
	}
	return null;
}
