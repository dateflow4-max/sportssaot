import { todayText } from "../custom/products";
import { STORE_CONFIG } from "../custom/store.config";
import WHOP_FULFILLMENT from "../../whop-fulfillment.json";

// Who sends the store's paid orders to its supplier: `orderSender` in
// src/custom/store.config.ts. Exactly one sender at a time, so the supplier
// never gets an order twice.
//
// - "store" (the blueprint's setting): the store's built-in sender
//   (fulfill.ts), with the option to auto-pay from a funded CJ wallet. Whop
//   Fulfillment, if the owner has it, must be uninstalled or paused.
// - "whop-fulfillment": an option for owners who already use Whop
//   Fulfillment, Whop's own order app, installed on the business. It sends
//   each paid order to CJ unpaid, the owner pays it in MyCJ, and it posts
//   the tracking to Whop. The store sends, retries, pays and cancels nothing
//   at the supplier, and ignores the supplier's tracking pushes; it still
//   reads the supplier for the importer and keeps Whop's stock real.
//
// `orderSenderSince` (YYYY-MM-DD, US Eastern, read like products.config.ts
// reads `until`) is the day the current sender took over. A paid order from
// before it was the other sender's: in either mode the store never sends,
// deletes or adds tracking for it, and the hub lists it as "Paid before the
// switch" (`paidBeforeSwitch`).
//
// Pure: the hub's pages and the headless importer read it too. The build
// guard (scripts/guard.mjs) refuses a missing, repeated or other value for
// either line.

/** Every sender the store knows. */
export const ORDER_SENDERS = ["whop-fulfillment", "store"] as const;
export type OrderSender = (typeof ORDER_SENDERS)[number];

export function isOrderSender(value: unknown): value is OrderSender {
	return typeof value === "string" && (ORDER_SENDERS as readonly string[]).includes(value);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** True for a real calendar date written YYYY-MM-DD. */
export function isDay(value: unknown): value is string {
	if (typeof value !== "string" || !DAY.test(value)) return false;
	const at = Date.parse(`${value}T00:00:00Z`);
	return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
}

/**
 * The day the current sender took over: `orderSenderSince` in
 * store.config.ts. Null when it isn't a real YYYY-MM-DD date.
 */
export function orderSenderSince(): string | null {
	const named: unknown = (STORE_CONFIG as { orderSenderSince?: unknown }).orderSenderSince;
	return isDay(named) ? named : null;
}

/**
 * The sender `orderSender` in store.config.ts names. Anything but "store"
 * with a valid `orderSenderSince` (a line gone included) reads as Whop
 * Fulfillment, the mode in which the store sends nothing: the store sends an
 * order only when told to, so a mistake never sends one twice. The build
 * guard is what stops such a store building.
 */
export function orderSender(): OrderSender {
	const named: unknown = (STORE_CONFIG as { orderSender?: unknown }).orderSender;
	return named === "store" && orderSenderSince() !== null ? "store" : "whop-fulfillment";
}

/**
 * True for a payment paid before `orderSenderSince` (its US Eastern date):
 * the other sender's, which the store never sends, deletes or adds tracking
 * for. One whose time can't be read counts as before, so it's never sent on
 * a guess. False for every payment when the date isn't set.
 */
export function paidBeforeSwitch(payment: { paid_at?: string | null; created_at?: string | null }): boolean {
	const since = orderSenderSince();
	if (!since) return false;
	const at = Date.parse(payment.paid_at ?? payment.created_at ?? "");
	return !Number.isFinite(at) || todayText(new Date(at)) < since;
}

/** True when the store's own code sends paid orders to the supplier. */
export function storeSendsOrders(): boolean {
	return orderSender() === "store";
}

// Whop Fulfillment's install link, kept in whop-fulfillment.json at the
// project's root. Its app id is a public app listing that anyone can open,
// the same for every store, not this store's (or anyone's business) id: the
// one Whop id the build guard lets ship, and only there, inside this link.
export const WHOP_FULFILLMENT_INSTALL_URL: string = WHOP_FULFILLMENT.installUrl;

/**
 * One line the owner confirms in Whop Fulfillment's Map products: the Whop
 * option, the supplier's item for it and how many of that item one of it
 * ships. Whop Fulfillment keeps its own mapping and never reads the
 * store's.
 */
export type PackLine = {
	/** The Whop product's title. */
	product: string;
	/** The option's title in Whop ("2 pack", "Black, 2 pack"); null when it has none. */
	option: string | null;
	/** The supplier's SKU for the item (CJ's variant SKU, `cleanSku`); null when it wasn't read. */
	sku: string | null;
	/** The supplier's product id, for its page (`cjProductPage`). */
	pid: string;
	/** The supplier's variant id, to find the SKU by hand. */
	vid: string;
	/** "Ships N per order" in Whop Fulfillment. */
	units: number;
};

// A CJ variant SKU is CJ's product SKU plus the option text: printable
// characters, well under this many.
const SKU_MOST = 120;

/**
 * CJ's variant SKU as the importer and the hub both use it: the whole SKU,
 * trimmed. One that doesn't look like a SKU (longer than SKU_MOST, or with
 * anything but printable ASCII) is dropped, never cut: a cut SKU would name
 * an item CJ doesn't have, so the line says to open the CJ link instead.
 */
export function cleanSku(raw: string | null | undefined): string | null {
	const sku = raw?.trim() ?? "";
	return sku.length > 0 && sku.length <= SKU_MOST && /^[\x20-\x7e]+$/.test(sku) ? sku : null;
}

/** A cjdropshipping.com product page, the shape the importer reads (`-p-<pid>.html`). */
export function cjProductPage(pid: string, name: string | null = null): string {
	const slug =
		(name ?? "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 80) || "product";
	return `https://www.cjdropshipping.com/product/${slug}-p-${encodeURIComponent(pid)}.html`;
}

/**
 * "Gap Duster, 2 pack: CJ SKU CJ123, ships 2 per order." Without a SKU, the
 * line says to open the CJ link (`cjProductPage`, which the page shows as a
 * link and the headless importer prints after the line).
 */
export function packLineText(line: PackLine): string {
	const name = [line.product, line.option].filter(Boolean).join(", ");
	const sku = line.sku ? `CJ SKU ${line.sku}` : `SKU: open the CJ link (CJ variant ${line.vid})`;
	return `${name}: ${sku}, ships ${line.units} per order`;
}
