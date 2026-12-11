import type { Whop } from "@whop/sdk";
import { storefrontAccountId, whopClient } from "../whop.server";
import { activeSupplier } from "./suppliers/index.server";

// /track's lookup: the buyer's email plus their order number, in any form
// (Whop's receipt shows the payment id upper-cased without `pay_`).
//
// Every miss (an unknown email, a wrong number, another buyer's order, an
// unpaid payment) gets the same answer, so the page can't be used to learn
// whether an email has ordered. Only the buyer's own items and tracking come
// back: never the address, the name or the phone.

const READS = { timeoutInSeconds: 4, maxRetries: 1 };
const PAGE = 50;
const PAGES = 2;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}$/;
const ORDER = /^[a-z0-9]{6,40}$/;
const SUPPLIER_LOOKUP_MS = 2_500;

export type TrackedOrder = {
	/** As the receipt shows it: upper-cased, without `pay_`. */
	order: string;
	placedAt: string;
	items: { title: string; quantity: number }[];
	shipment: {
		trackingNumber: string;
		carrier: string | null;
		status: string;
		url: string | null;
	} | null;
};

export type TrackAnswer =
	| { kind: "found"; order: TrackedOrder }
	| { kind: "miss" }
	| { kind: "unavailable" };

/** "#ABC123", "pay_ABC123", " abc 123 " all become "abc123". */
export function orderKey(raw: string): string {
	return raw
		.trim()
		.toLowerCase()
		.replace(/[\s#-]/g, "")
		.replace(/^pay_/, "");
}

function displayOrder(paymentId: string): string {
	return paymentId.replace(/^pay_/, "").toUpperCase();
}

// The supplier's tracking link per payment, found or not, kept a while so a
// page reloaded (or looped) doesn't spend the store's supplier calls, which
// fulfillment shares. Only finished answers are kept. TODO(M5): save the
// link when the supplier's tracking push arrives, and take the supplier off
// this public path.
const LINK_KEPT_MS = 15 * 60_000;
const LINKS_KEPT = 500;
const links = new Map<string, { url: string | null; until: number }>();

async function supplierTrackingUrl(paymentId: string): Promise<string | null> {
	const now = Date.now();
	const kept = links.get(paymentId);
	if (kept && kept.until > now) return kept.url;
	let url: string | null = null;
	try {
		const order = await activeSupplier()
			.session({
				timeoutMs: SUPPLIER_LOOKUP_MS,
				signal: AbortSignal.timeout(SUPPLIER_LOOKUP_MS),
			})
			?.readOrder(paymentId);
		if (order?.trackingUrl?.startsWith("https://")) url = order.trackingUrl;
	} catch {
		// Whop's link stays.
	}
	if (links.size >= LINKS_KEPT) {
		for (const [key, entry] of links) {
			if (entry.until <= now) links.delete(key);
		}
		const oldest = links.keys().next().value;
		if (links.size >= LINKS_KEPT && oldest !== undefined) {
			links.delete(oldest);
		}
	}
	links.delete(paymentId);
	links.set(paymentId, { url, until: now + LINK_KEPT_MS });
	return url;
}

async function trackingFor(
	payment: Whop.Payment,
): Promise<TrackedOrder["shipment"]> {
	if (!payment.shipment_id) return null;
	const shipment = await whopClient(READS).shipments.retrieve({
		id: payment.shipment_id,
	});
	let url: string | null = shipment.tracking_url || null;
	// Whop's tracking page can't follow a carrier it doesn't know; the
	// supplier's own tracking link can. UNTESTED: CJ's trackingUrl hasn't
	// been seen filled.
	if (!shipment.carrier) url = (await supplierTrackingUrl(payment.id)) ?? url;
	return {
		trackingNumber: shipment.tracking_number,
		carrier: shipment.carrier,
		status: shipment.status,
		url,
	};
}

/** Looks up one order by its buyer's email and its number. */
export async function lookUpOrder(
	rawEmail: unknown,
	rawOrder: unknown,
): Promise<TrackAnswer> {
	if (typeof rawEmail !== "string" || typeof rawOrder !== "string") {
		return { kind: "miss" };
	}
	const email = rawEmail.trim().toLowerCase();
	const key = orderKey(rawOrder);
	if (!EMAIL.test(email) || !ORDER.test(key)) return { kind: "miss" };

	let accountId: string;
	let payment: Whop.Payment | undefined;
	try {
		accountId = storefrontAccountId();
		let after: string | undefined;
		for (let read = 0; read < PAGES && !payment; read += 1) {
			const page = await whopClient(READS).payments.list({
				account_id: accountId,
				query: email,
				first: PAGE,
				...(after ? { after } : {}),
			});
			payment = page.data.find(
				(entry) =>
					orderKey(entry.id) === key &&
					(entry.customer_email ?? "").trim().toLowerCase() === email,
			);
			const info = page.response.page_info;
			if (!info.has_next_page || !info.end_cursor) break;
			after = info.end_cursor;
		}
	} catch (failure) {
		console.error(
			"[dropship] Looking up an order for /track failed.",
			failure instanceof Error ? failure.message : String(failure),
		);
		return { kind: "unavailable" };
	}
	if (
		!payment ||
		payment.status !== "paid" ||
		(payment.account_id && payment.account_id !== accountId)
	) {
		return { kind: "miss" };
	}

	let shipment: TrackedOrder["shipment"] = null;
	try {
		shipment = await trackingFor(payment);
	} catch (failure) {
		console.error(
			"[dropship] Reading a shipment for /track failed.",
			failure instanceof Error ? failure.message : String(failure),
		);
		return { kind: "unavailable" };
	}
	return {
		kind: "found",
		order: {
			order: displayOrder(payment.id),
			placedAt: payment.paid_at ?? payment.created_at,
			items: payment.line_items.map((item) => ({
				title:
					[item.product_title, item.plan_title]
						.filter((part): part is string => Boolean(part))
						.join(" - ") || item.label || "Item",
				quantity: item.quantity,
			})),
			shipment,
		},
	};
}
