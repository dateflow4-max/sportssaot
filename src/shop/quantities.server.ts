import { updateStoreVariant } from "../dropship/variants.server";
import type { OrderItem } from "../lib/checkout/order";
import { logFailure, readEach } from "../lib/checkout/order.handlers";
import { listAllVariants } from "../whop.server";
import { loadCatalog } from "./catalog.server";

// Lets a buyer order more than one of an option (the bag's + button). Whop
// takes `allow_multiple_quantity` only on raw REST and never shows it on
// reads, so every visible option of every product the store shows gets it
// again (variants.server.ts writes it on every write). It runs when the
// owner opens /admin (the Setup checklist asks for it), at most every ten
// minutes per isolate, so an option added on whop.com gets it the next time
// the owner looks in. Whop's copy keeps the flag, so a copied store already
// has it on every option that came with it.

const WRITES_AT_ONCE = 4;
const AGAIN_AFTER_MS = 10 * 60_000;

let lastRun = 0;

export async function allowQuantities(accountId: string): Promise<number> {
	const now = Date.now();
	if (now - lastRun < AGAIN_AFTER_MS) return 0;
	lastRun = now;
	const catalog = await loadCatalog();
	const ids = catalog.items.map((item) => item.id);
	if (ids.length === 0) return 0;
	const variants = (await listAllVariants(accountId, ids)).filter(
		(variant) => variant.visibility === "visible" && variant.plan_type === "one_time",
	);
	const done = await readEach(
		variants,
		async (variant) => {
			try {
				await updateStoreVariant(variant.id, {}, { accountId });
				return true;
			} catch (failure) {
				logFailure("Allowing more than one of an option", failure);
				return false;
			}
		},
		WRITES_AT_ONCE,
	);
	return done.filter(Boolean).length;
}

// Options this isolate has already let sell more than one.
const allowed = new Set<string>();

/**
 * The checkout's own fix: the first time a buyer asks for more than one of
 * an option that sells one per order (an option made on whop.com or with the
 * CLI after the last sweep above), the store lets that option sell more and
 * the checkout prices the order again (src/lib/checkout/order.functions.ts).
 * True when at least one option was just changed. No owner step.
 */
export async function allowMoreThanOne(accountId: string, items: readonly OrderItem[]): Promise<boolean> {
	const wanted = [...new Set(items.filter((item) => item.quantity > 1).map((item) => item.planId))].filter(
		(planId) => !allowed.has(planId),
	);
	let changed = false;
	for (const planId of wanted) {
		try {
			await updateStoreVariant(planId, {}, { accountId });
			allowed.add(planId);
			changed = true;
		} catch (failure) {
			logFailure("Letting an option sell more than one per order", failure);
		}
	}
	return changed;
}
