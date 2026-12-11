import { WhopError } from "@whop/sdk";
import { storefrontAccountId, whopClient } from "../../whop.server";
import { dropshipSettings } from "../config.server";
import { cancelAtCj, type FulfillResult, fulfill, prepareCjOrder } from "../fulfill";
import { readEach } from "../../lib/checkout/order.handlers";
import { paidBeforeSwitch, storeSendsOrders } from "../order-sender";
import { postTracking } from "../supplier-webhook.server";
import { cjConnection } from "../suppliers/cj/connection.server";
import { activeSupplier } from "../suppliers/index.server";
import { lookUpAtCj } from "./attention.server";
import {
	type BrowserBatch,
	type CjCancelCode,
	type CjCheck,
	DETAIL_LIMIT,
	type RetryAnswer,
} from "./hub-shared";

// The Orders tab's actions (/api/admin/orders, /api/admin/refund). Owner
// only: every function here runs behind gate.server.ts `ownerOnly`.
//
// - Retry: fulfill(), with no webhook deadline. The page sends one payment
//   per call and waits between calls, so "Retry all" keeps CJ's one call a
//   second and shows its progress.
// - Post missing tracking: the supplier's tracking number for each payment,
//   added as its Whop shipment (supplier-webhook.server.ts `postTracking`:
//   only this store's paid payment with no shipment yet).
// - Send waiting orders: when CJ refuses the store's server, the server
//   builds each CJ order (fulfill.ts `prepareCjOrder`, every check included)
//   and hands the orders and the saved CJ token to the owner's own browser,
//   which makes the CJ calls from the owner's own address (CJ allows
//   browser calls) and sends back only the tracking numbers it found.
// - Refund: a full refund on Whop, then the unpaid CJ order deleted
//   (fulfill.ts `cancelAtCj`); the refund webhook would do the same. With
//   Whop Fulfillment sending the orders (order-sender.ts), the Whop refund
//   only: Whop Fulfillment cancels its own CJ order on a refund.
// - Delete at CJ: for a payment refunded in full or in part whose CJ order
//   is still unpaid (Needs attention's "Refunded, still unpaid at CJ"), the
//   CJ order deleted while CJ allows.
// CJ's wallet for the Money tab is suppliers/cj/wallet.server.ts.
// Retry, Post missing tracking, Send waiting orders and Delete at CJ are the
// store's own sender's: actions.server.ts refuses them while Whop
// Fulfillment sends the orders, and for any payment paid before
// `orderSenderSince` (`beforeSwitchAmong`), which was the other sender's.
// A refund of one is the Whop refund only.
//
// UNTESTED against a live store or CJ account.

const PAYMENT_ID = /^pay_[A-Za-z0-9]{1,64}$/;
const TRACKING_NUMBER = /^[A-Za-z0-9-]{6,40}$/;
// One Retry: Whop's reads, the CJ create, the routing (up to three CJ
// calls), the cart and, with Auto-pay, three more, a CJ call a second.
const RETRY_MS = 30_000;
const TRACKING_MS = 15_000;
const MOST_PER_CALL = 50;
const MOST_BROWSER = 25;
const WRITES = { timeoutInSeconds: 15, maxRetries: 0 };
const READS = { timeoutInSeconds: 6, maxRetries: 1 };

export function paymentIds(value: unknown, most = MOST_PER_CALL): string[] | null {
	if (!Array.isArray(value) || value.length === 0 || value.length > most) return null;
	const ids = value.filter((entry): entry is string => typeof entry === "string" && PAYMENT_ID.test(entry));
	return ids.length === value.length ? [...new Set(ids)] : null;
}

export function isPaymentId(value: unknown): value is string {
	return typeof value === "string" && PAYMENT_ID.test(value);
}

const BEFORE_SWITCH_MS = 10_000;

/**
 * Which of these payments were paid before `orderSenderSince`, read from
 * Whop, so an action naming one is refused before anything is sent or
 * written. Null when Whop couldn't be read for every one: the action then
 * waits, rather than guess. A payment Whop doesn't have counts as neither.
 */
export async function beforeSwitchAmong(ids: string[]): Promise<string[] | null> {
	const signal = AbortSignal.timeout(BEFORE_SWITCH_MS);
	try {
		const found = await readEach(
			ids,
			async (id) => {
				try {
					return await whopClient(READS).payments.retrieve({ id }, { abortSignal: signal });
				} catch (failure) {
					if (failure instanceof WhopError && failure.statusCode === 404) return null;
					throw failure;
				}
			},
			4,
		);
		return found.flatMap((payment) => (payment && paidBeforeSwitch(payment) ? [payment.id] : []));
	} catch (failure) {
		console.error(
			"[dropship] Reading payments for the switch date failed.",
			failure instanceof Error ? failure.message : String(failure),
		);
		return null;
	}
}

function cut(text: string | null | undefined): string | null {
	if (!text) return null;
	return text.length > DETAIL_LIMIT ? `${text.slice(0, DETAIL_LIMIT - 1)}…` : text;
}

/** A fulfill result as the page shows it: codes, and a short detail for a hold. */
export function answerOf(result: FulfillResult): RetryAnswer {
	switch (result.kind) {
		case "sent":
			return { kind: "sent", cart: result.cart === "after_answer" ? "added" : result.cart };
		case "already_at_cj":
			return { kind: "already_at_cj", action: result.action, cjStatus: result.cjStatus };
		case "skipped":
			return { kind: "skipped", reason: result.reason };
		case "hold":
			return { kind: "hold", reason: result.reason, detail: cut(result.detail) };
		case "retry":
			return { kind: "retry", reason: result.reason };
	}
}

/** Retry: one payment through fulfill, with no webhook deadline. */
export async function retryOrder(paymentId: string): Promise<RetryAnswer> {
	const result = await fulfill(paymentId, { signal: AbortSignal.timeout(RETRY_MS) });
	if (result.kind === "sent" || result.kind === "hold") {
		console.log(`[dropship] ${paymentId}: Retry from the hub: ${result.kind}${result.kind === "hold" ? ` (${result.reason})` : ""}.`);
	}
	return answerOf(result);
}

export type TrackingAnswer = {
	posted: string[];
	/** none: CJ has no tracking yet. not_open: refunded, shipped already or not this store's. failed: Whop didn't take it. */
	notPosted: { paymentId: string; code: "none" | "not_open" | "failed" }[];
	cj: CjCheck;
};

async function postEach(
	items: { paymentId: string; trackingNumber: string }[],
	signal: AbortSignal,
): Promise<{ posted: string[]; notPosted: TrackingAnswer["notPosted"] }> {
	const posted: string[] = [];
	const notPosted: TrackingAnswer["notPosted"] = [];
	const from = activeSupplier().name;
	for (const item of items) {
		try {
			if (await postTracking(item.paymentId, item.trackingNumber, signal, from)) {
				posted.push(item.paymentId);
			} else {
				notPosted.push({ paymentId: item.paymentId, code: "not_open" });
			}
		} catch (failure) {
			console.error(
				`[dropship] ${item.paymentId}: tracking not added from the hub.`,
				failure instanceof Error ? failure.message : String(failure),
			);
			notPosted.push({ paymentId: item.paymentId, code: "failed" });
		}
	}
	return { posted, notPosted };
}

/** Post missing tracking: the supplier's numbers for these payments, added on Whop. */
export async function postMissingTracking(ids: string[]): Promise<TrackingAnswer> {
	const atCj = await lookUpAtCj(ids);
	const items: { paymentId: string; trackingNumber: string }[] = [];
	const notPosted: TrackingAnswer["notPosted"] = [];
	for (const id of ids) {
		const tracking = atCj.found.get(id)?.trackingNumber?.trim() ?? "";
		if (tracking && TRACKING_NUMBER.test(tracking)) items.push({ paymentId: id, trackingNumber: tracking });
		else if (atCj.checked.has(id)) notPosted.push({ paymentId: id, code: "none" });
	}
	const done = await postEach(items, AbortSignal.timeout(TRACKING_MS));
	return { posted: done.posted, notPosted: [...notPosted, ...done.notPosted], cj: atCj.state };
}

/**
 * Tracking numbers the owner's browser read from CJ ("Send waiting
 * orders"), when CJ refused the store's server. The same rules as CJ's own
 * pushes: only this store's paid payment with no shipment yet.
 */
export async function postTrackingFromBrowser(value: unknown): Promise<TrackingAnswer | null> {
	if (!Array.isArray(value) || value.length === 0 || value.length > MOST_PER_CALL) return null;
	const items: { paymentId: string; trackingNumber: string }[] = [];
	for (const entry of value) {
		if (typeof entry !== "object" || entry === null) return null;
		const { paymentId, trackingNumber } = entry as Record<string, unknown>;
		if (!isPaymentId(paymentId) || typeof trackingNumber !== "string") return null;
		const number = trackingNumber.trim();
		if (!TRACKING_NUMBER.test(number)) return null;
		items.push({ paymentId, trackingNumber: number });
	}
	const done = await postEach(items, AbortSignal.timeout(TRACKING_MS));
	return { ...done, cj: "checked" };
}

export type BrowserBatchAnswer = BrowserBatch | { error: "cj_not_connected" | "cj_expired" };

/**
 * Send waiting orders, server side: each payment through every check
 * fulfill makes, built into its CJ order, and the saved CJ token, for the
 * owner's browser to send. Nothing is sent from here.
 */
export async function prepareBrowserBatch(ids: string[]): Promise<BrowserBatchAnswer> {
	// CJ's own tool: the browser sends CJ's order bodies with CJ's token, so
	// it never runs for a store another supplier ships (SUPPLIERS.md).
	if (activeSupplier().id !== "cj") return { error: "cj_not_connected" };
	const connection = cjConnection();
	if (connection.state === "missing") return { error: "cj_not_connected" };
	if (connection.state === "expired") return { error: "cj_expired" };
	const prepared = await readEach(
		ids.slice(0, MOST_BROWSER),
		(id) => prepareCjOrder(id, { signal: AbortSignal.timeout(RETRY_MS) }),
		4,
	);
	const batch: BrowserBatch = {
		token: connection.token,
		autoPay: dropshipSettings().payMode === "auto_pay",
		orders: [],
		notSent: [],
	};
	for (const entry of prepared) {
		if (entry.ok) {
			batch.orders.push({
				paymentId: entry.payment.id,
				input: entry.input as unknown as Record<string, unknown>,
				guard: entry.route.guard,
			});
		} else {
			batch.notSent.push({ paymentId: entry.result.paymentId, answer: answerOf(entry.result) });
		}
	}
	console.log(
		`[dropship] Send waiting orders: ${batch.orders.length} handed to the owner's browser, ${batch.notSent.length} held back.`,
	);
	return batch;
}

export type RefundAnswer = {
	code: "refunded" | "not_refundable" | "not_found" | "whop_refused" | "whop_unreachable";
	/** What happened to the CJ order (fulfill.ts CancelResult kinds). */
	cj: CjCancelCode | null;
};

function whopCode(failure: unknown): "not_found" | "whop_refused" | "whop_unreachable" {
	const status = failure instanceof WhopError ? (failure.statusCode ?? null) : null;
	if (status === 404) return "not_found";
	if (status !== null && status >= 400 && status < 500 && status !== 429) return "whop_refused";
	return "whop_unreachable";
}

/**
 * A full refund of one of the store's payments, then its CJ order deleted
 * while CJ hasn't been paid for it. A CJ order already paid can only be
 * cancelled on MyCJ (`too_late`). A payment paid before `orderSenderSince`
 * gets the Whop refund only (`before_switch`): its CJ order, if any, was the
 * other sender's.
 */
export async function refundOrder(paymentId: string): Promise<RefundAnswer> {
	let refundable: boolean;
	let beforeSwitch: boolean;
	try {
		const payment = await whopClient(READS).payments.retrieve({ id: paymentId });
		if (payment.account_id && payment.account_id !== storefrontAccountId()) {
			return { code: "not_found", cj: null };
		}
		refundable = payment.refundable;
		beforeSwitch = paidBeforeSwitch(payment);
	} catch (failure) {
		return { code: whopCode(failure), cj: null };
	}
	if (!refundable) return { code: "not_refundable", cj: null };
	try {
		await whopClient(WRITES).payments.refund({ id: paymentId });
	} catch (failure) {
		console.error(
			`[dropship] ${paymentId}: refund from the hub failed.`,
			failure instanceof Error ? failure.message : String(failure),
		);
		return { code: whopCode(failure), cj: null };
	}
	console.log(`[dropship] ${paymentId}: refunded from the hub.`);
	// The other sender's order, from before the switch: left alone.
	if (beforeSwitch) return { code: "refunded", cj: "before_switch" };
	// Exactly one sender: Whop Fulfillment cancels its own CJ order.
	if (!storeSendsOrders()) return { code: "refunded", cj: null };
	// Whop took the full refund, though the payment may read "succeeded"
	// until the refund settles: the CJ order goes now, not after.
	const cancelled = await cancelAtCj(paymentId, {
		signal: AbortSignal.timeout(RETRY_MS),
		fullRefundMade: true,
	});
	if (cancelled.kind === "failed") {
		console.error(`[dropship] ${paymentId}: CJ order not deleted after the refund: ${cancelled.detail}`);
	}
	return { code: "refunded", cj: cancelled.kind };
}

/**
 * Delete at CJ: the CJ order of a payment Whop shows refunded, in full or
 * in part, deleted while CJ hasn't been paid for it. The owner chose it for
 * this one payment in the hub; a payment with no refund is left alone.
 */
export async function deleteAtCj(paymentId: string): Promise<{ cj: CjCancelCode }> {
	const cancelled = await cancelAtCj(paymentId, {
		signal: AbortSignal.timeout(RETRY_MS),
		ownerChose: true,
	});
	if (cancelled.kind === "deleted") {
		console.log(`[dropship] ${paymentId}: refunded order deleted at CJ from the hub.`);
	} else if (cancelled.kind === "failed") {
		console.error(`[dropship] ${paymentId}: refunded order not deleted at CJ: ${cancelled.detail}`);
	}
	return { cj: cancelled.kind };
}
