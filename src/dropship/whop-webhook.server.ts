import { unwrapWebhook, WebhookVerificationError } from "@whop/sdk/helpers";
import { storefrontAccountId } from "../whop.server";
import { type AfterAnswer, afterAnswerRunner } from "./after-answer.server";
import {
	askWhopToRetry,
	cancelAtCj,
	type CancelResult,
	type FulfillResult,
	fulfill,
	HOLD_TITLE,
	RETRY_WINDOW_MS,
	type RefundSeen,
} from "./fulfill";
import { bodyText, isRecord, json, within } from "./http";
import { storeSendsOrders } from "./order-sender";
import { activeSupplier } from "./suppliers/index.server";

// The order webhook: Whop's deliveries to /api/webhooks/whop. Deploy mirrors
// it into every copy of the store, with its secret as WHOP_WEBHOOK_SECRET.
//
// Who sends the orders (order-sender.ts): with Whop Fulfillment, every
// verified delivery is answered 200 at once. The store then creates,
// retries and cancels nothing at the supplier, and never asks Whop to
// deliver again for it: Whop Fulfillment sends the order, and cancels it on
// a refund. Everything below is the store's own sender (`orderSender:
// "store"`, the blueprint's setting).
//
// Timing: Whop's sender gives up on a delivery after 5 seconds, so every
// answer is sent within ANSWER_MS of the delivery arriving. A paid order's
// one CJ create runs inside that time (aborted after about 3 seconds, see
// fulfill.ts), so a failure can still ask Whop to deliver again; follow-up
// CJ calls such as adding the order to CJ's cart run after the answer
// (after-answer.server.ts). Whop's retries are the store's only queue: 13
// attempts over about 70 hours, the first 5 within about 41 minutes.
//
// Answers:
// - 401 for a delivery whose signature doesn't verify, and 500 while
//   WHOP_WEBHOOK_SECRET isn't set (setup-status shows it).
// - 503 only while a transient failure (CJ throttled, aborted or not
//   answering, Whop not answering, out of time, or an unexpected error) is
//   within 40 minutes of the payment (or the refund), so Whop delivers it
//   again (`askWhopToRetry`). A payment whose time can't be read is past the
//   window. A refund Whop doesn't show on the payment yet counts as
//   transient too.
//
// Refunds: refund.created and refund.updated both run `cancelAtCj`, which
// deletes the payment's unpaid CJ order once the refunds cover the whole
// payment (a pending refund for the full amount counts). A partial refund
// leaves the order alone, and the hub's Needs attention lists it under
// "Refunded, still unpaid at CJ" for the owner to decide.
// - 200 for everything else, business failures and unexpected errors
//   included. Those wait in the hub's Needs attention ("parked"), and so does
//   a paid order made outside the store's own checkout, which is never sent
//   to CJ on its own. Whop disables an endpoint after 10 or more failures in
//   a row spanning 72 hours, and a long CJ outage must never switch off the
//   order webhook.
//
// UNTESTED: not yet run against a real delivery.

const BODY_LIMIT = 1_000_000;

/** Every answer is sent within this long of the delivery arriving. */
export const ANSWER_MS = 4_500;

function eventAccount(event: Record<string, unknown>): string | null {
	const data = isRecord(event.data) ? event.data : {};
	for (const value of [event.account_id, event.company_id, data.account_id]) {
		if (typeof value === "string" && value) return value;
	}
	return null;
}

// One log line per outcome worth seeing in the store's logs: ids and
// reasons only, never an address, a name or a phone.
function logResult(result: FulfillResult) {
	const { name } = activeSupplier();
	switch (result.kind) {
		case "sent":
			console.log(
				`[dropship] ${result.paymentId} sent to ${name} as ${result.cjOrderId} (${result.mode}${result.cart === "none" ? "" : `, cart: ${result.cart.replaceAll("_", " ")}`}).${result.notes.length ? ` ${result.notes.join(" ")}` : ""}`,
			);
			return;
		case "already_at_cj":
			console.log(
				result.action === "after_answer"
					? `[dropship] ${result.paymentId} already at ${name}; finishing it after the answer.`
					: `[dropship] ${result.paymentId} already at ${name} (${result.cjStatus ?? "unknown"}); ${result.action.replaceAll("_", " ")}.`,
			);
			return;
		case "hold":
			console.error(
				`[dropship] ${result.paymentId} needs attention: ${HOLD_TITLE[result.reason]} (${result.reason}).${result.detail ? ` ${result.detail}` : ""}`,
			);
			return;
		case "retry":
			console.error(
				`[dropship] ${result.paymentId} not sent yet (${result.reason}): ${result.detail}`,
			);
			return;
		case "skipped":
			return;
	}
}

function message(failure: unknown): string {
	return failure instanceof Error ? failure.message : String(failure);
}

// When the event's object happened: a payment's paid_at (when the buyer
// paid), else its created_at (a refund's), else the event's own time. Null
// when none can be read.
function eventPaidAt(
	event: Record<string, unknown>,
	data: Record<string, unknown>,
): string | null {
	for (const value of [data.paid_at, data.created_at, event.timestamp]) {
		if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
			return value;
		}
	}
	return null;
}

export async function handleWhopWebhook(request: Request): Promise<Response> {
	const deadline = Date.now() + ANSWER_MS;
	try {
		// Ready before anything else, so after-answer work is handed to the
		// platform while the request is still open.
		const later = await afterAnswerRunner();
		return await handle(request, deadline, later);
	} catch (failure) {
		// Nothing may escape as a 500: a run of them switches the webhook off.
		console.error(
			"[dropship] An order webhook delivery failed unexpectedly.",
			message(failure),
		);
		return json({ ok: false, error: "unexpected" });
	}
}

// A refund event's amount: Money ({amount: "10.00"}) in the pinned version,
// a plain number in older shapes. Null when it can't be read.
function refundAmount(value: unknown): number | null {
	const raw = isRecord(value) ? value.amount : value;
	const amount = typeof raw === "string" || typeof raw === "number" ? Number(raw) : Number.NaN;
	return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

// A transient failure answers 503 (Whop delivers again) only within the
// retry window of `at`, the payment's or the refund's time.
function retryable(at: string | null, now = Date.now()): boolean {
	const time = Date.parse(at ?? "");
	return Number.isFinite(time) && now - time < RETRY_WINDOW_MS;
}

function logCancel(paymentId: string, result: CancelResult) {
	const { name, dashboard } = activeSupplier();
	switch (result.kind) {
		case "deleted":
			console.log(`[dropship] ${paymentId} refunded: ${name} order ${result.cjOrderId} deleted.`);
			return;
		case "already_gone":
			console.log(`[dropship] ${paymentId} refunded: its ${name} order is already ${result.cjStatus}.`);
			return;
		case "too_late":
			console.error(
				`[dropship] ${paymentId} refunded, but its ${name} order is ${result.cjStatus ?? "past the cart"}: cancel it on ${dashboard}.`,
			);
			return;
		case "failed":
			console.error(`[dropship] ${paymentId} refunded; ${name} order not checked: ${result.detail}`);
			return;
		case "not_refunded":
			console.error(
				result.partial
					? `[dropship] ${paymentId} is partly refunded; its ${name} order was left as it is (the hub lists it).`
					: `[dropship] ${paymentId} has a refund Whop doesn't show on the payment yet; its ${name} order was left as it is for now.`,
			);
			return;
		case "before_switch":
			console.log(`[dropship] ${paymentId} refunded; paid before the switch, so its ${name} order is left alone.`);
			return;
		case "not_at_cj":
			return;
	}
}

async function handle(
	request: Request,
	deadline: number,
	later: AfterAnswer,
): Promise<Response> {
	const raw = await bodyText(request, BODY_LIMIT);
	if (raw === null) return json({ error: "too_large" }, 413);
	const secret = process.env.WHOP_WEBHOOK_SECRET;
	if (!secret) {
		console.error(
			"[dropship] WHOP_WEBHOOK_SECRET is not set, so order webhooks can't be verified. Deploy sets it; a copy made another way needs the order webhook created again (see AGENTS.md).",
		);
		return json({ error: "not_configured" }, 500);
	}
	let event: unknown;
	try {
		event = unwrapWebhook(raw, {
			headers: Object.fromEntries(request.headers.entries()),
			key: secret,
		});
	} catch (failure) {
		if (!(failure instanceof WebhookVerificationError)) {
			console.error("[dropship] Couldn't read an order webhook delivery.");
		}
		return json({ error: "unverified" }, 401);
	}
	if (!isRecord(event) || typeof event.type !== "string") {
		return json({ ok: true, ignored: "shape" });
	}
	const account = eventAccount(event);
	if (account && account !== storefrontAccountId()) {
		return json({ ok: true, ignored: "other_store" });
	}
	// Exactly one sender: with Whop Fulfillment sending the orders, the
	// store touches nothing at the supplier, for an order or a refund.
	if (!storeSendsOrders()) return json({ ok: true, ignored: "whop_fulfillment" });
	const data = isRecord(event.data) ? event.data : {};

	switch (event.type) {
		case "payment.succeeded": {
			const paymentId = typeof data.id === "string" ? data.id : "";
			const paidAt = eventPaidAt(event, data);
			const unexpected = (detail: string): FulfillResult => ({
				kind: "retry",
				paymentId,
				reason: "unexpected",
				detail,
				paidAt,
			});
			// Every call inside is cut short to keep the deadline; the race is
			// only a backstop, so the answer is never late.
			const stop = AbortSignal.timeout(Math.max(0, deadline - Date.now()));
			let result: FulfillResult;
			try {
				result = await within(
					fulfill(paymentId, { deadline, signal: stop, later }),
					Math.max(0, deadline - Date.now()),
					unexpected("The answer was due before fulfillment finished."),
				);
			} catch (failure) {
				// A bug or an answer nobody expected: retried like a transient
				// failure while the payment is recent, then left for the hub.
				result = unexpected(message(failure));
			}
			logResult(result);
			if (askWhopToRetry(result, paidAt)) {
				return json({ ok: false, retry: true }, 503);
			}
			return json({ ok: true, outcome: result.kind });
		}
		case "refund.created":
		case "refund.updated": {
			// An unpaid CJ order for a fully refunded payment is deleted, so it
			// can't be paid for in the next MyCJ batch. Like an order, it's done
			// inside the answer, so a transient failure can be delivered again.
			// The refund's own status and amount count: Whop's payment can
			// still read "succeeded" while a full refund is pending.
			const paymentId = typeof data.payment_id === "string" ? data.payment_id : "";
			const status = typeof data.status === "string" ? data.status : null;
			if (status === "failed" || status === "canceled") {
				return json({ ok: true, ignored: `refund_${status}` });
			}
			const refund: RefundSeen = { status, amount: refundAmount(data.amount) };
			// The window runs from the refund's latest change.
			const refundedAt =
				event.type === "refund.updated" &&
				typeof data.updated_at === "string" &&
				Number.isFinite(Date.parse(data.updated_at))
					? data.updated_at
					: eventPaidAt(event, data);
			const stop = AbortSignal.timeout(Math.max(0, deadline - Date.now()));
			const result = await within(
				cancelAtCj(paymentId, { deadline, signal: stop, refund }),
				Math.max(0, deadline - Date.now()),
				{ kind: "failed", detail: "Out of time.", transient: true } as CancelResult,
			);
			logCancel(paymentId, result);
			const again =
				(result.kind === "failed" && result.transient) ||
				(result.kind === "not_refunded" && !result.partial);
			if (again && retryable(refundedAt)) {
				return json({ ok: false, retry: true }, 503);
			}
			return json({ ok: true });
		}
		default:
			// dispute.*, dispute_alert.created, resolution_center_case.created and
			// shipment.*: the hub reads these live; nothing to do here yet.
			return json({ ok: true, ignored: event.type });
	}
}
