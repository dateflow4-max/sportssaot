import type { Whop } from "@whop/sdk";
import { STORE_CONFIG } from "../../custom/store.config";
import { readEach } from "../../lib/checkout/order.handlers";
import { missing, storefrontAccountId, whopClient } from "../../whop.server";
import { dropshipSettings, orderMode } from "../config.server";
import {
	buildOrder,
	type FulfillResult,
	linesOf,
	paymentGate,
	refundCoverage,
	type Route,
	routeOf,
	routeOrder,
	variantMapping,
} from "../fulfill";
import type { HoldReason } from "../holds";
import { orderSender, paidBeforeSwitch, storeSendsOrders } from "../order-sender";
import { activeSupplier } from "../suppliers/index.server";
import type { SupplierMapping } from "../suppliers/mapping";
import { type OrderMode, type SupplierOrder, UNPAID_STAGES } from "../suppliers/supplier";
import {
	type AttentionGroup,
	type AttentionReport,
	type AttentionRow,
	BEFORE_SWITCH_TEXT,
	type CjCheck,
	DETAIL_LIMIT,
	GROUP_ORDER,
	spread,
	type TrackingSpeed,
} from "./hub-shared";

// The hub's Needs attention, rebuilt on every visit to the Orders tab (no
// cron, no storage: Whop's payments and CJ's orders are the record).
//
// 1. Whop: the store's paid payments from the last 30 days, and its
//    shipments from the same days, listed in a few date slices side by side
//    within LIST_MS. A store with more orders than fit is read back as far
//    as the time allows, and the page says so.
// 2. Every paid payment with no shipment runs fulfill's own checks on the
//    listed data (`paymentGate`, `variantMapping`, `buildOrder`), with the
//    variants read in one listing: that sorts out what's held and why
//    without calling CJ.
// 3. The supplier: those payments are looked up by order number (the
//    payment id) with its `readOrders` (CJ: getOrderDetailBatch), 50 at a
//    time, spaced like every CJ call. What it has decides the group: unpaid,
//    paid without tracking, tracking not yet on Whop, or cancelled there.
//    The supplier not answering the store's server leaves them "unchecked",
//    and the page's "Send waiting orders" asks CJ from the owner's browser
//    instead.
// 4. Refunded payments (in full or in part) whose CJ order CJ still holds
//    unpaid: the owner's next MyCJ batch would pay for an order the buyer
//    got back. They're checked with CJ first, and listed on their own with
//    a "Delete at CJ" action.
// 5. Time from payment to tracking: each payment with a shipment, from its
//    paid time to its shipment's creation.
// 6. Postage: each order CJ has shows CJ's postage and warehouse, with the
//    import's estimate (each item's quoted shipping), so the page can flag
//    one that came in higher. CJ's own record is the store's: nothing is
//    kept anywhere else.
// 7. Stock: a store order CJ has but that is still out of its cart
//    (CREATED) is asked about again (fulfill's `routeOrder`, reading only:
//    CJ's getOrderLogisticsInfo, never a move), the newest
//    MOST_STOCK_CHECKED within STOCK_ALL_MS: one no line ships from stock
//    shows as "Out of stock at CJ" (with the line Retry moves it to, when
//    one has the stock), and one whose stocked lines all cost more than it
//    brings in as "Shipping costs more than this order brings in".
//
// With Whop Fulfillment sending the orders (order-sender.ts), steps 2 to 4
// are the store's own sender's and are skipped: every paid payment with no
// shipment that's still owed a parcel is listed as "no_tracking", late or
// not, and CJ isn't asked (`waitingOnWhopFulfillment`).
//
// In either mode, a payment paid before `orderSenderSince` was the other
// sender's: it goes in "before_switch" (`beforeSwitchPlace`) instead of any
// group with an action, with what CJ shows under its order number (looked
// up read only; with Whop Fulfillment, only for these payments, when
// refunded or with no shipment). Nothing here sends, deletes or posts.
//
// Owner only (the Orders tab, through /api/admin/orders). Reads only.
// UNTESTED against a live store: Whop's payment and shipment listings with
// these filters, and CJ's getOrderDetailBatch, have not been run from here.

const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
export const ATTENTION_DAYS = 30;
// Date slices listed side by side, for payments and for shipments.
const SLICES = 3;
// How long Whop's listings may take, all slices together.
const LIST_MS = 9_000;
const VARIANTS_MS = 5_000;
const READS = { timeoutInSeconds: 6, maxRetries: 1 };
const PAGE = 100;
// CJ: ids per batch call (CJ suggests 20 to 50), and at most this many
// payments checked per visit (the newest first).
const CJ_BATCH = 50;
const MOST_CHECKED = 300;
// Refunded payments checked with CJ per visit (the newest first).
const MOST_REFUNDED_CHECKED = 100;
const CJ_CALL_MS = 8_000;
const CJ_ALL_MS = 12_000;
// Orders out of CJ's cart asked about their line's stock per visit (the
// newest first), and the time for all of them.
const MOST_STOCK_CHECKED = 3;
const STOCK_ALL_MS = 5_000;
// A store variant missing from the listing is read on its own, at most this
// many per visit.
const MOST_SINGLE_VARIANTS = 20;
const TRACKING_NUMBER = /^[A-Za-z0-9-]{6,40}$/;

type Page<T> = {
	data: T[];
	response: { page_info: { end_cursor: string | null; has_next_page: boolean } };
};

type Listing<T> = {
	items: T[];
	complete: boolean;
	/** When cut short: everything created since this moment was read. */
	readSince?: string | null;
};

// One date slice, paged to its end or until the signal stops it.
async function listSlice<T>(
	list: (after: string | null, signal: AbortSignal) => Promise<Page<T>>,
	signal: AbortSignal,
): Promise<Listing<T>> {
	const items: T[] = [];
	let after: string | null = null;
	try {
		for (;;) {
			if (signal.aborted) return { items, complete: false };
			const page: Page<T> = await list(after, signal);
			items.push(...page.data);
			const { end_cursor: end, has_next_page: more } = page.response.page_info;
			if (!more || !end) return { items, complete: true };
			after = end;
		}
	} catch (failure) {
		if (signal.aborted) return { items, complete: false };
		throw failure;
	}
}

/** `days` back from `now`, split into SLICES windows, each listed in parallel. */
async function listWindow<T>(
	list: (range: { after: string; before: string }, cursor: string | null, signal: AbortSignal) => Promise<Page<T>>,
	now: number,
	days: number,
	signal: AbortSignal,
): Promise<Listing<T>> {
	const start = now - days * DAY_MS;
	const width = (now - start) / SLICES;
	const ranges = Array.from({ length: SLICES }, (_, index) => ({
		after: new Date(start + index * width).toISOString(),
		// The last slice runs a minute past now, for a clock a little behind Whop's.
		before: new Date(index === SLICES - 1 ? now + 60_000 : start + (index + 1) * width).toISOString(),
	}));
	const slices = await Promise.all(
		ranges.map((range) => listSlice<T>((cursor, sliceSignal) => list(range, cursor, sliceSignal), signal)),
	);
	// Each slice reads newest first, so a slice cut short covers from its
	// oldest item read to its end; the newest such point bounds what was read.
	let readSince: number | null = null;
	slices.forEach((slice, index) => {
		if (slice.complete) return;
		const range = ranges[index] as { after: string; before: string };
		const oldest = slice.items.reduce(
			(first, item) => Math.min(first, Date.parse(createdAt(item) ?? range.before)),
			Date.parse(range.before),
		);
		readSince = readSince === null ? oldest : Math.max(readSince, oldest);
	});
	return {
		items: slices.flatMap((slice) => slice.items),
		complete: slices.every((slice) => slice.complete),
		readSince: readSince === null ? null : new Date(readSince).toISOString(),
	};
}

function createdAt(item: unknown): string | null {
	const value = (item as { created_at?: unknown }).created_at;
	return typeof value === "string" ? value : null;
}

function listPayments(accountId: string, now: number, signal: AbortSignal) {
	return listWindow<Whop.Payment>(
		(range, cursor, sliceSignal) =>
			whopClient(READS).payments.list(
				{
					account_id: accountId,
					status: "paid",
					created_after: range.after,
					created_before: range.before,
					first: PAGE,
					...(cursor ? { after: cursor } : {}),
				},
				{ abortSignal: sliceSignal },
			) as Promise<Page<Whop.Payment>>,
		now,
		ATTENTION_DAYS,
		signal,
	);
}

function listShipments(accountId: string, now: number, signal: AbortSignal) {
	return listWindow<Whop.Shipment>(
		(range, cursor, sliceSignal) =>
			whopClient(READS).shipments.list(
				{
					account_id: accountId,
					created_after: range.after,
					created_before: range.before,
					first: PAGE,
					...(cursor ? { after: cursor } : {}),
				},
				{ abortSignal: sliceSignal },
			) as Promise<Page<Whop.Shipment>>,
		now,
		ATTENTION_DAYS,
		signal,
	);
}

type VariantRead = {
	account?: { id?: string | null } | null;
	internal_notes?: string | null;
	visibility?: string | null;
};

/**
 * The variants these payments bought, by id: one listing of the account's
 * variants, then any still missing read one by one (a few). A variant Whop
 * no longer has maps to null.
 */
async function variantsFor(
	accountId: string,
	planIds: string[],
	signal: AbortSignal,
): Promise<Map<string, VariantRead | null>> {
	const found = new Map<string, VariantRead | null>();
	if (planIds.length === 0) return found;
	const listed = await listSlice<Whop.VariantListItem>(
		(after, sliceSignal) =>
			whopClient(READS).variants.list(
				{ account_id: accountId, first: PAGE, ...(after ? { after } : {}) },
				{ abortSignal: sliceSignal },
			) as Promise<Page<Whop.VariantListItem>>,
		signal,
	);
	for (const variant of listed.items) found.set(variant.id, variant as VariantRead);
	const left = planIds.filter((id) => !found.has(id)).slice(0, MOST_SINGLE_VARIANTS);
	await readEach(
		left,
		async (id) => {
			try {
				found.set(id, (await whopClient(READS).variants.retrieve({ id }, { abortSignal: signal })) as VariantRead);
			} catch (failure) {
				if (missing(failure)) found.set(id, null);
				// Any other failure leaves it unknown: the row stays sendable,
				// and Retry gets the real answer.
			}
		},
		4,
	);
	return found;
}

/**
 * Where a payment stands before CJ is asked. `route`: the order's line and
 * the import's shipping quote for it, when its mappings were read.
 */
type Local =
	| { kind: "store"; route: Route | null }
	| { kind: "held"; reason: HoldReason; detail: string | null }
	| { kind: "outside"; detail: string | null };

function heldFrom(result: FulfillResult): Local | null {
	if (result.kind !== "hold") return null;
	if (result.reason === "outside_store") return { kind: "outside", detail: result.detail ?? null };
	return { kind: "held", reason: result.reason, detail: result.detail ?? null };
}

/**
 * fulfill's own checks, run on a listed payment with its variants already
 * read: null for a payment with nothing to do (refunded, other store, not
 * paid), else whether it would go to CJ or is held, and why.
 */
export async function localState(
	payment: Whop.Payment,
	accountId: string,
	variants: Map<string, VariantRead | null>,
	mode: OrderMode,
): Promise<Local | null> {
	const gate = await paymentGate(payment, accountId);
	if (gate.kind === "skipped") return null;
	if (gate.kind === "hold") return heldFrom(gate);
	const mappings = new Map<string, SupplierMapping>();
	for (const line of linesOf(payment)) {
		if (!line.planId) {
			return { kind: "held", reason: "unmapped_line", detail: "An item's variant was deleted." };
		}
		if (mappings.has(line.planId)) continue;
		const variant = variants.get(line.planId);
		if (variant === null) {
			return { kind: "held", reason: "unmapped_line", detail: `Variant ${line.planId} no longer exists.` };
		}
		// Not read just now: leave it to Retry, which reads it.
		if (variant === undefined) return { kind: "store", route: null };
		const mapping = variantMapping(payment.id, line.planId, variant, accountId);
		if (!mapping.ok) return heldFrom(mapping.result);
		mappings.set(line.planId, mapping.mapping);
	}
	const built = buildOrder(payment, gate.lines, mappings, mode, gate.phone);
	if (!built.ok) return heldFrom(built.result);
	return { kind: "store", route: routeOf(payment, gate.lines, mappings) };
}

type Placed = { group: AttentionGroup; reason: HoldReason | null; detail: string | null; tracking: string | null };

/**
 * The group a payment goes in once the supplier's copy (if any) is known.
 * The supplier's copy wins: an order the owner placed by hand under the
 * payment's number shows as the supplier has it.
 */
export function groupFor(local: Local, cj: SupplierOrder | null | undefined): Placed {
	if (cj) {
		const tracking = cj.trackingNumber?.trim() ?? "";
		if (tracking && TRACKING_NUMBER.test(tracking)) {
			return { group: "tracking_not_on_whop", reason: null, detail: null, tracking };
		}
		if (cj.stage === "cancelled") {
			return { group: "held", reason: "cancelled_at_cj", detail: null, tracking: null };
		}
		if (UNPAID_STAGES.has(cj.stage)) {
			return { group: "unpaid_at_cj", reason: null, detail: null, tracking: null };
		}
		return { group: "paid_no_tracking", reason: null, detail: null, tracking: null };
	}
	if (local.kind === "outside") {
		return { group: "outside_store", reason: "outside_store", detail: local.detail, tracking: null };
	}
	if (local.kind === "held") {
		return { group: "held", reason: local.reason, detail: local.detail, tracking: null };
	}
	// The store's own order: not at CJ when CJ answered, else unchecked.
	return { group: cj === null ? "not_at_cj" : "unchecked", reason: null, detail: null, tracking: null };
}

// Payments no parcel is owed for.
const NOTHING_SHIPS = new Set(["refunded", "auto_refunded", "canceled"]);

/**
 * A payment paid before `orderSenderSince`, placed by what the supplier has
 * under its order number: refunded while the supplier holds it unpaid
 * (cancel it there), or still owed a parcel (with the supplier's tracking
 * when it shows one). Null when there's nothing to do: shipped, or refunded
 * with nothing unpaid at the supplier.
 */
export function beforeSwitchPlace(
	payment: Whop.Payment,
	cj: SupplierOrder | null | undefined,
	refund: "full" | "partial" | "none",
): Placed | null {
	const place = (detail: string | null): Placed => ({ group: "before_switch", reason: null, detail, tracking: null });
	if (refund !== "none" && cj && UNPAID_STAGES.has(cj.stage)) return place(BEFORE_SWITCH_TEXT.refunded_unpaid);
	if (payment.shipment_id || refund === "full" || NOTHING_SHIPS.has(payment.substatus)) return null;
	const tracking = cj?.trackingNumber?.trim() ?? "";
	return place(tracking && TRACKING_NUMBER.test(tracking) ? BEFORE_SWITCH_TEXT.tracking(tracking) : null);
}

function moneyText(money: Whop.Money | null): string | null {
	if (!money) return null;
	const value = Number(money.amount);
	if (!Number.isFinite(value)) return null;
	try {
		return new Intl.NumberFormat("en-US", {
			style: "currency",
			currency: money.currency.toUpperCase(),
			minimumFractionDigits: money.display_decimals,
			maximumFractionDigits: money.display_decimals,
		}).format(value);
	} catch {
		return `${value.toFixed(money.display_decimals)} ${money.currency.toUpperCase()}`;
	}
}

function cut(text: string | null | undefined): string | null {
	if (!text) return null;
	return text.length > DETAIL_LIMIT ? `${text.slice(0, DETAIL_LIMIT - 1)}…` : text;
}

type CjLookup = { found: Map<string, SupplierOrder>; checked: Set<string>; state: CjCheck };

/** The supplier's copies of these payments' orders, by payment id, within CJ_ALL_MS. */
export async function lookUpAtCj(paymentIds: string[], now = Date.now()): Promise<CjLookup> {
	const found = new Map<string, SupplierOrder>();
	const checked = new Set<string>();
	if (paymentIds.length === 0) return { found, checked, state: "nothing_to_check" };
	const supplier = activeSupplier();
	const connection = supplier.connection(now);
	if (connection.state === "missing") return { found, checked, state: "not_connected" };
	if (connection.state === "expired") return { found, checked, state: "expired" };
	const session = supplier.session({
		timeoutMs: CJ_CALL_MS,
		signal: AbortSignal.timeout(CJ_ALL_MS),
	});
	if (!session) return { found, checked, state: "not_connected" };
	let state: CjCheck = "checked";
	for (let start = 0; start < paymentIds.length; start += CJ_BATCH) {
		const batch = paymentIds.slice(start, start + CJ_BATCH);
		try {
			for (const order of await session.readOrders(batch)) {
				const id = order.orderNumber;
				if (id && batch.includes(id)) found.set(id, order);
			}
			for (const id of batch) checked.add(id);
		} catch (failure) {
			const read = supplier.failure(failure);
			console.error(`[dropship] Needs attention: ${supplier.name} lookup stopped. ${read.detail}`);
			state = read.kind === "auth" ? "refused" : checked.size > 0 ? "partly" : "unreachable";
			break;
		}
	}
	return { found, checked, state };
}

type OutOfCart = { paymentId: string; order: SupplierOrder & { orderId: string }; route: Route };

/**
 * The store's orders CJ has but that are still out of its cart, asked
 * whether a line ships them from stock at a profit (reads only, never a
 * move): the hold, by payment id, for each one that can't ship now. Asks
 * nothing when CJ wasn't reached just now.
 */
async function shortAtCj(
	orders: OutOfCart[],
	now: number,
): Promise<Map<string, { reason: HoldReason; detail: string | null }>> {
	const short = new Map<string, { reason: HoldReason; detail: string | null }>();
	if (orders.length === 0) return short;
	const supplier = activeSupplier();
	if (supplier.connection(now).state !== "connected") return short;
	const session = supplier.session({ timeoutMs: CJ_CALL_MS, signal: AbortSignal.timeout(STOCK_ALL_MS) });
	if (!session?.checkOrder) return short;
	for (const { paymentId, order, route } of orders.slice(0, MOST_STOCK_CHECKED)) {
		// routeOrder never throws: a check that fails reads as no hold
		// (`move` false).
		const checked = await routeOrder(
			supplier,
			session,
			paymentId,
			{ orderId: order.orderId, line: order.line, productCost: order.productCost },
			route,
			false,
		);
		if (checked.held?.kind === "hold") short.set(paymentId, { reason: checked.held.reason, detail: checked.held.detail ?? null });
	}
	return short;
}

function shipBy(paidAt: string | null): string | null {
	const paid = Date.parse(paidAt ?? "");
	return Number.isFinite(paid)
		? new Date(paid + STORE_CONFIG.shipWithinDays * DAY_MS).toISOString()
		: null;
}

/** One payment's row, placed. */
function rowOf(
	payment: Whop.Payment,
	cj: SupplierOrder | null | undefined,
	placed: Placed,
	refund: "full" | "partial" | null,
	now: number,
	estimate: number | null = null,
): AttentionRow {
	const address = payment.shipping_address;
	const place = [address?.city?.trim(), address?.state?.trim()].filter(Boolean).join(", ");
	const due = shipBy(payment.paid_at);
	return {
		paymentId: payment.id,
		paidAt: payment.paid_at,
		total: moneyText(payment.total),
		buyer: address?.name?.trim() || null,
		place: place || null,
		items: payment.line_items.reduce((sum, line) => sum + (Number.isFinite(line.quantity) ? line.quantity : 0), 0),
		group: placed.group,
		reason: placed.reason,
		detail: cut(placed.detail),
		cjStatus: cj?.status ?? null,
		cjOrderCode: cj?.orderId ?? null,
		cjWarehouse: cj?.warehouse ?? null,
		postage: cj?.postage ?? null,
		estimate,
		tracking: placed.tracking,
		refund,
		late:
			placed.group !== "tracking_not_on_whop" &&
			placed.group !== "refunded_unpaid_at_cj" &&
			!(placed.group === "before_switch" && refund === "full") &&
			due !== null &&
			Date.parse(due) < now,
		shipBy: due,
	};
}

/**
 * Needs attention while Whop Fulfillment sends the orders: each paid
 * payment with no shipment that's still owed a parcel, newest late ones
 * first. None of the store's own sender's checks or CJ reads.
 */
function waitingOnWhopFulfillment(payments: Whop.Payment[], now: number): AttentionRow[] {
	const rows: AttentionRow[] = [];
	for (const payment of payments) {
		if (payment.shipment_id || payment.status !== "paid" || NOTHING_SHIPS.has(payment.substatus)) continue;
		const refund = refundCoverage(payment);
		if (refund === "full") continue;
		const address = payment.shipping_address;
		const place = [address?.city?.trim(), address?.state?.trim()].filter(Boolean).join(", ");
		const due = shipBy(payment.paid_at);
		rows.push({
			paymentId: payment.id,
			paidAt: payment.paid_at,
			total: moneyText(payment.total),
			buyer: address?.name?.trim() || null,
			place: place || null,
			items: payment.line_items.reduce((sum, line) => sum + (Number.isFinite(line.quantity) ? line.quantity : 0), 0),
			group: "no_tracking",
			reason: null,
			detail: null,
			cjStatus: null,
			cjOrderCode: null,
			cjWarehouse: null,
			postage: null,
			estimate: null,
			tracking: null,
			refund: refund === "partial" ? "partial" : null,
			late: due !== null && Date.parse(due) < now,
			shipBy: due,
		});
	}
	return rows.sort(
		(a, b) => Number(b.late) - Number(a.late) || Date.parse(a.paidAt ?? "") - Date.parse(b.paidAt ?? ""),
	);
}

// Rows still owed a parcel, for the speed figure.
function stillWaiting(row: AttentionRow): boolean {
	return (
		row.group !== "outside_store" &&
		row.group !== "refunded_unpaid_at_cj" &&
		!(row.group === "before_switch" && row.refund === "full")
	);
}

const newestFirst = (a: Whop.Payment, b: Whop.Payment) =>
	Date.parse(b.paid_at ?? b.created_at) - Date.parse(a.paid_at ?? a.created_at);

function sortRows(rows: AttentionRow[]): AttentionRow[] {
	const rank = new Map(GROUP_ORDER.map((group, index) => [group, index]));
	return rows.sort(
		(a, b) =>
			(rank.get(a.group) ?? 99) - (rank.get(b.group) ?? 99) ||
			Number(b.late) - Number(a.late) ||
			Date.parse(a.paidAt ?? "") - Date.parse(b.paidAt ?? ""),
	);
}

/** The hub's Needs attention and the time from payment to tracking. */
export async function buildAttention(now = Date.now()): Promise<AttentionReport> {
	const accountId = storefrontAccountId();
	const payMode = dropshipSettings().payMode;
	const mode = orderMode();
	const signal = AbortSignal.timeout(LIST_MS);
	const [payments, shipments] = await Promise.all([
		listPayments(accountId, now, signal),
		// The speed figure only: a failed listing leaves it empty.
		listShipments(accountId, now, signal).catch((failure: unknown) => {
			console.error(
				"[dropship] Needs attention: listing shipments failed.",
				failure instanceof Error ? failure.message : String(failure),
			);
			return { items: [] as Whop.Shipment[], complete: false };
		}),
	]);
	const ours = payments.items.filter(
		(payment) => !payment.account_id || payment.account_id === accountId,
	);

	// Time from payment to tracking: payments with a shipment.
	const shippedAt = new Map(shipments.items.map((shipment) => [shipment.payment_id, shipment.created_at]));
	const hours: number[] = [];
	for (const payment of ours) {
		if (!payment.shipment_id) continue;
		const paid = Date.parse(payment.paid_at ?? "");
		const shipped = Date.parse(shippedAt.get(payment.id) ?? "");
		if (Number.isFinite(paid) && Number.isFinite(shipped) && shipped >= paid) {
			hours.push((shipped - paid) / HOUR_MS);
		}
	}

	// Whop Fulfillment sends the orders: what's paid with no tracking, no
	// more, and the store's own sender's orders from before the switch,
	// looked up at CJ (read only). The store's own sender's checks and CJ
	// reads are below.
	if (!storeSendsOrders()) {
		const rows = waitingOnWhopFulfillment(
			ours.filter((payment) => !paidBeforeSwitch(payment)),
			now,
		);
		const before = ours
			.filter(
				(payment) =>
					paidBeforeSwitch(payment) && (refundCoverage(payment) !== "none" || !payment.shipment_id),
			)
			.sort(newestFirst)
			.slice(0, MOST_CHECKED);
		if (before.length > 0) {
			const atCj = await lookUpAtCj(
				before.map((payment) => payment.id),
				now,
			);
			for (const payment of before) {
				const cj = atCj.found.get(payment.id);
				const refund = refundCoverage(payment);
				const placed = beforeSwitchPlace(payment, cj, refund);
				if (placed) rows.push(rowOf(payment, cj, placed, refund === "none" ? null : refund, now));
			}
			sortRows(rows);
		}
		const { median, p90 } = spread(hours);
		return {
			checkedAt: new Date(now).toISOString(),
			days: ATTENTION_DAYS,
			rows,
			speed: { tracked: hours.length, waiting: rows.filter(stillWaiting).length, medianHours: median, p90Hours: p90 },
			cj: "whop_fulfillment",
			complete: payments.complete,
			readBackTo: payments.complete ? null : (payments.readSince ?? null),
			payMode,
			shipWithinDays: STORE_CONFIG.shipWithinDays,
			sender: orderSender(),
		};
	}

	// Paid with no shipment: fulfill's checks, on what was listed.
	const waiting = ours.filter((payment) => !payment.shipment_id);
	const planIds = [
		...new Set(waiting.flatMap((payment) => payment.line_items.flatMap((line) => (line.plan_id ? [line.plan_id] : [])))),
	];
	const variants = await variantsFor(accountId, planIds, AbortSignal.timeout(VARIANTS_MS)).catch(
		(failure: unknown) => {
			console.error(
				"[dropship] Needs attention: reading variants failed.",
				failure instanceof Error ? failure.message : String(failure),
			);
			return new Map<string, VariantRead | null>();
		},
	);
	const local = new Map<string, Local>();
	const states = await Promise.all(
		waiting.map((payment) => localState(payment, accountId, variants, mode)),
	);
	waiting.forEach((payment, index) => {
		const state = states[index];
		if (state) local.set(payment.id, state);
	});
	const open = waiting.filter((payment) => local.has(payment.id));

	// Refunded in full or in part: checked with CJ first, since paying for
	// one on MyCJ loses the order's whole cost.
	const refundedBy = new Map<string, "full" | "partial">();
	for (const payment of ours) {
		const coverage = refundCoverage(payment);
		if (coverage !== "none") refundedBy.set(payment.id, coverage);
	}
	const refunded = ours
		.filter((payment) => refundedBy.has(payment.id))
		.sort(newestFirst)
		.slice(0, MOST_REFUNDED_CHECKED);

	// CJ: the refunded ones, then the newest MOST_CHECKED waiting ones.
	const toCheck = [
		...new Set([
			...refunded.map((payment) => payment.id),
			...[...open].sort(newestFirst).slice(0, MOST_CHECKED).map((payment) => payment.id),
		]),
	];
	const atCj = await lookUpAtCj(toCheck, now);
	const cjState: CjCheck =
		atCj.state === "checked" && open.length > MOST_CHECKED ? "partly" : atCj.state;

	const rowFor = (payment: Whop.Payment, cj: SupplierOrder | null | undefined, placed: Placed) => {
		const state = local.get(payment.id);
		return rowOf(
			payment,
			cj,
			placed,
			refundedBy.get(payment.id) ?? null,
			now,
			state?.kind === "store" ? (state.route?.estimate ?? null) : null,
		);
	};
	// A refunded payment whose supplier order is still unpaid, whatever else it is.
	const unpaidRefunded = (payment: Whop.Payment, cj: SupplierOrder | null | undefined) =>
		refundedBy.has(payment.id) && Boolean(cj && UNPAID_STAGES.has(cj.stage));
	const refundedPlace = {
		group: "refunded_unpaid_at_cj" as const,
		reason: null,
		detail: null,
		tracking: null,
	};

	// Paid before the switch: the other sender's, held with what CJ shows,
	// in place of any group with an action.
	const placeBefore = (payment: Whop.Payment, cj: SupplierOrder | null | undefined): Placed =>
		beforeSwitchPlace(payment, cj, refundedBy.get(payment.id) ?? "none") ?? {
			group: "before_switch",
			reason: null,
			detail: null,
			tracking: null,
		};

	// The store's orders CJ has out of its cart: still short of stock?
	const outOfCart = new Map<string, OutOfCart>();
	for (const payment of [...open].sort(newestFirst)) {
		const state = local.get(payment.id);
		const cj = atCj.found.get(payment.id);
		if (paidBeforeSwitch(payment) || unpaidRefunded(payment, cj) || state?.kind !== "store" || !state.route) continue;
		if (cj?.stage === "new" && cj.orderId) {
			outOfCart.set(payment.id, { paymentId: payment.id, order: { ...cj, orderId: cj.orderId }, route: state.route });
		}
	}
	const short = await shortAtCj([...outOfCart.values()], now);

	const rows: AttentionRow[] = open.map((payment) => {
		const state = local.get(payment.id) as Local;
		const cj = atCj.found.get(payment.id) ?? (atCj.checked.has(payment.id) ? null : undefined);
		if (paidBeforeSwitch(payment)) return rowFor(payment, cj, placeBefore(payment, cj));
		if (unpaidRefunded(payment, cj)) return rowFor(payment, cj, refundedPlace);
		const placed = groupFor(state, cj);
		const held = short.get(payment.id);
		return rowFor(
			payment,
			cj,
			held && placed.group === "unpaid_at_cj" ? { ...placed, reason: held.reason, detail: held.detail } : placed,
		);
	});
	for (const payment of refunded) {
		if (local.has(payment.id)) continue;
		const cj = atCj.found.get(payment.id);
		if (paidBeforeSwitch(payment)) {
			const placed = beforeSwitchPlace(payment, cj, refundedBy.get(payment.id) ?? "none");
			if (placed) rows.push(rowFor(payment, cj, placed));
		} else if (unpaidRefunded(payment, cj)) {
			rows.push(rowFor(payment, cj, refundedPlace));
		}
	}
	sortRows(rows);

	const { median, p90 } = spread(hours);
	const speed: TrackingSpeed = {
		tracked: hours.length,
		waiting: rows.filter(stillWaiting).length,
		medianHours: median,
		p90Hours: p90,
	};
	return {
		checkedAt: new Date(now).toISOString(),
		days: ATTENTION_DAYS,
		rows,
		speed,
		cj: toCheck.length === 0 ? "nothing_to_check" : cjState,
		complete: payments.complete,
		readBackTo: payments.complete ? null : (payments.readSince ?? null),
		payMode,
		shipWithinDays: STORE_CONFIG.shipWithinDays,
		sender: orderSender(),
	};
}
