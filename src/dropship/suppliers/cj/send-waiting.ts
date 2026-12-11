import {
	CJ_DUPLICATE_ORDER,
	CjAuthError,
	CjClient,
	CjError,
	type CjOrderDetail,
	type CjOrderInput,
	cjTransient,
	describeCjError,
} from "./client";
import type { BrowserBatch } from "../../admin/hub-shared";
import { type MoneyGuard, type OrderCheck, postageBudget } from "../supplier";
import { payCjOrder, routeCjOrder, submitCjOrder } from "./order-route";

// "Send waiting orders": the CJ calls made from the owner's own browser,
// for when CJ refuses the store's server (CJ limits how many accounts one
// address may serve, and whop.site's addresses are shared). CJ allows calls
// from browsers. The store's server built each order with every check
// fulfill makes (orders.server.ts `prepareBrowserBatch`) and handed over the
// saved CJ token; this keeps the token in memory for the run only, and
// sends nothing back but the tracking numbers CJ already has.
//
// For each order: if CJ has it (looked up by its order number, the payment
// id), its tracking is collected, and an order still out of CJ's cart goes
// on; if CJ doesn't, it's created (unpaid). Then the same steps fulfill
// takes on the server, one CJ call a second (order-route.ts): each order is
// routed to a line whose warehouse has the stock, within what it brings in,
// and one that can't ship stays out of the cart ("no_stock", "too_costly"),
// as does one whose line check CJ didn't answer ("busy": CJ moves a line
// only before the cart, so the next run or Retry routes it); the rest go in
// CJ's cart. With Auto-pay, each is then submitted (one CJ refuses is
// deleted at CJ, never paid: "refused") and paid from the CJ wallet.
//
// UNTESTED against CJ from a browser: these calls were run from a server
// and a script only.

const CJ_CALL_MS = 15_000;
const BATCH = 50;
const TRACKING_NUMBER = /^[A-Za-z0-9-]{6,40}$/;

export type SentResult = {
	paymentId: string;
	outcome:
		| "created"
		| "already_at_cj"
		| "tracking_found"
		| "refused"
		| "busy"
		| "connection_refused"
		/** At CJ, kept out of CJ's cart: no line ships it from stock. */
		| "no_stock"
		/** At CJ, kept out of CJ's cart: only lines that cost more than it brings in have the stock. */
		| "too_costly"
		/** Auto-pay: in CJ's cart, but the wallet payment didn't go through. */
		| "not_paid";
	/** CJ's code, for a refused order. */
	code: number | null;
	/** For "no_stock", "too_costly", "not_paid", a refusal at payment and a line check CJ didn't answer: what CJ said. */
	detail?: string;
	/** This run created the order at CJ (it may still have been held after). */
	createdNow?: boolean;
	/** Auto-pay: paid from the CJ wallet in this run. */
	paid?: boolean;
};

export type SendWaitingResult = {
	results: SentResult[];
	/** CJ orders put in CJ's cart this run. */
	carted: number;
	/** Auto-pay: CJ orders paid from the wallet this run. */
	paid: number;
	/** Tracking numbers CJ has, for the store to add on Whop. */
	tracking: { paymentId: string; trackingNumber: string }[];
	/** CJ stopped answering partway (throttled or refused): the rest wait. */
	stopped: "busy" | "connection_refused" | null;
};

export type Progress = { done: number; total: number; step: string };

/** The shipping line an order body goes by (createOrderV2's `logisticName`). */
function lineOf(input: Record<string, unknown>): string {
	return typeof input.logisticName === "string" ? input.logisticName : "";
}

const dollars = (value: number | null) => (value === null ? "" : ` for $${value.toFixed(2)}`);

/** Why a routed order can't go on, as the hub shows it; null when it goes on. */
function heldFor(cjId: string, check: OrderCheck): Pick<SentResult, "outcome" | "detail"> | null {
	if (check.kind === "over_budget") {
		const lines = check.stocked.map((line) => `${line.line}${dollars(line.postage)}`).join(", ");
		return {
			outcome: "too_costly",
			detail: `CJ order ${cjId}: only ${lines} ship it from stock, more than the $${check.budget.toFixed(2)} it brings in after CJ's price for the items.`,
		};
	}
	if (check.kind !== "no_stock") return null;
	const on = check.line ? ` on ${check.line}` : "";
	return {
		outcome: "no_stock",
		detail: check.other
			? `CJ order ${cjId}: no stock${on}, and it couldn't be moved to ${check.other.line}, which ships it from stock${dollars(check.other.postage)}${check.note ? ` (${check.note})` : ""}.`
			: `CJ order ${cjId}: no shipping line ships it from stock.`,
	};
}

/** Runs one batch from this browser. `fetch` is for tests. */
export async function sendWaitingOrders(
	batch: BrowserBatch,
	onProgress: (progress: Progress) => void = () => {},
	transport: { fetch?: typeof fetch } = {},
): Promise<SendWaitingResult> {
	const client = new CjClient({
		token: batch.token,
		timeoutMs: CJ_CALL_MS,
		...(transport.fetch ? { fetch: transport.fetch } : {}),
	});
	const results: SentResult[] = [];
	const tracking: SendWaitingResult["tracking"] = [];
	// Orders still out of CJ's cart, to route and cart: the line each is on
	// (null: none), CJ's price for its items, and its money guard.
	type Waiting = {
		cjId: string;
		paymentId: string;
		line: string | null;
		productCost: number | null;
		guard: MoneyGuard;
	};
	const toRoute: Waiting[] = [];
	// Auto-pay: orders already in CJ's cart, to submit and pay.
	const inCart: { cjId: string; paymentId: string }[] = [];
	const total = batch.orders.length;
	let stopped: SendWaitingResult["stopped"] = null;

	const stopFor = (failure: unknown): "busy" | "connection_refused" =>
		failure instanceof CjAuthError ? "connection_refused" : "busy";
	const resultOf = (paymentId: string) => results.find((found) => found.paymentId === paymentId);

	// What CJ already has.
	const known = new Map<string, CjOrderDetail>();
	onProgress({ done: 0, total, step: "Checking CJ" });
	try {
		for (let start = 0; start < total; start += BATCH) {
			const ids = batch.orders.slice(start, start + BATCH).map((order) => order.paymentId);
			for (const order of await client.getOrderDetailBatch(ids)) {
				if (order.orderNumber && ids.includes(order.orderNumber)) known.set(order.orderNumber, order);
			}
		}
	} catch (failure) {
		return {
			results: batch.orders.map((order) => ({
				paymentId: order.paymentId,
				outcome: failure instanceof CjAuthError ? "connection_refused" : "busy",
				code: failure instanceof CjError ? failure.code : null,
			})),
			carted: 0,
			paid: 0,
			tracking,
			stopped: stopFor(failure),
		};
	}

	for (const [index, order] of batch.orders.entries()) {
		if (stopped) {
			results.push({ paymentId: order.paymentId, outcome: stopped, code: null });
			continue;
		}
		onProgress({ done: index, total, step: "Sending to CJ" });
		const atCj = known.get(order.paymentId);
		if (atCj) {
			const number = atCj.trackNumber?.trim() ?? "";
			if (number && TRACKING_NUMBER.test(number)) {
				tracking.push({ paymentId: order.paymentId, trackingNumber: number });
				results.push({ paymentId: order.paymentId, outcome: "tracking_found", code: null });
				continue;
			}
			const cjId = atCj.cjOrderCode ?? atCj.orderId;
			const status = atCj.orderStatus?.toUpperCase();
			if (cjId && status === "CREATED") {
				toRoute.push({
					cjId,
					paymentId: order.paymentId,
					line: atCj.logisticName,
					productCost: atCj.productAmount,
					guard: order.guard,
				});
			} else if (cjId && status === "IN_CART" && batch.autoPay) {
				inCart.push({ cjId, paymentId: order.paymentId });
			}
			results.push({ paymentId: order.paymentId, outcome: "already_at_cj", code: null });
			continue;
		}
		try {
			const created = await client.createOrderV2(order.input as unknown as CjOrderInput);
			toRoute.push({
				cjId: created.orderId,
				paymentId: order.paymentId,
				line: created.logisticsMiss ? null : lineOf(order.input),
				productCost: created.productAmount,
				guard: order.guard,
			});
			results.push({ paymentId: order.paymentId, outcome: "created", code: null, createdNow: true });
		} catch (failure) {
			if (failure instanceof CjError && failure.code === CJ_DUPLICATE_ORDER) {
				// Made a moment ago (a webhook retry, or another tab).
				results.push({ paymentId: order.paymentId, outcome: "already_at_cj", code: null });
				continue;
			}
			if (failure instanceof CjAuthError || cjTransient(failure) || !(failure instanceof CjError)) {
				const reason = stopFor(failure);
				stopped = reason;
				results.push({ paymentId: order.paymentId, outcome: reason, code: null });
				continue;
			}
			results.push({ paymentId: order.paymentId, outcome: "refused", code: failure.code });
		}
	}

	let carted = 0;
	let paid = 0;
	if (!stopped) {
		// Each order to a line whose warehouse has the stock, within what it
		// brings in. A check CJ doesn't answer keeps the order out of the
		// cart: once in it, CJ won't move its line.
		const ready: Waiting[] = [];
		if (toRoute.length > 0) onProgress({ done: total, total, step: "Checking CJ's stock" });
		for (const entry of toRoute) {
			let check: OrderCheck;
			const result = resultOf(entry.paymentId);
			try {
				check = await routeCjOrder(client, entry.cjId, {
					line: entry.line,
					budget: postageBudget(entry.guard, entry.productCost),
					move: true,
				});
			} catch (failure) {
				if (result) {
					result.outcome = stopFor(failure);
					result.code = failure instanceof CjError ? failure.code : null;
					result.detail = `CJ order ${entry.cjId}: CJ didn't say which shipping line ships it from stock (${describeCjError(failure)}), so it stayed out of CJ's cart, not paid. Wait a minute, then send it again or tap Retry.`;
				}
				continue;
			}
			const held = heldFor(entry.cjId, check);
			if (held && result) {
				Object.assign(result, held);
				continue;
			}
			ready.push(entry);
		}
		let added: string[] = [];
		if (ready.length > 0) {
			onProgress({ done: total, total, step: "Adding to CJ's cart" });
			try {
				added = (await client.addCart(ready.map((entry) => entry.cjId))).added;
			} catch {
				// The orders exist; they wait in MyCJ under Imported, and the next
				// run (or Retry) adds them.
				added = [];
			}
			carted = added.length;
		}
		if (batch.autoPay) {
			const toPay = [
				...ready.filter((entry) => added.includes(entry.cjId)),
				...inCart,
			];
			if (toPay.length > 0) onProgress({ done: total, total, step: "Paying from the CJ wallet" });
			for (const entry of toPay) {
				const result = resultOf(entry.paymentId);
				try {
					const submitted = await submitCjOrder(client, entry.cjId);
					if (submitted.refused.length > 0) {
						let deleted = false;
						try {
							await client.deleteOrder(entry.cjId);
							deleted = true;
						} catch {
							// Left in CJ's cart, unpaid.
						}
						const reasons = submitted.refused.join("; ");
						if (result) {
							// Deleted: CJ won't take the same order number again, so it's
							// the owner's to refund or place by hand. Not deleted: in CJ's
							// cart, where its line can't be moved any more.
							result.outcome = deleted ? "refused" : "not_paid";
							result.detail = deleted
								? `CJ order ${entry.cjId}: CJ refused it for payment (${reasons}). Deleted at CJ, not paid. Refund the buyer, or place the order again in MyCJ by hand.`
								: `CJ order ${entry.cjId}: CJ refused it for payment (${reasons}). Still in CJ's cart, not paid: check it in MyCJ, or refund the buyer (the hub's refund deletes it at CJ).`;
						}
						continue;
					}
					await payCjOrder(client, entry.cjId, submitted.payment);
					paid += 1;
					if (result) result.paid = true;
				} catch (failure) {
					if (result) {
						result.outcome = "not_paid";
						result.detail = `CJ order ${entry.cjId}: not paid from the CJ wallet (${describeCjError(failure)}). Pay it in MyCJ.`;
					}
				}
			}
		}
	}
	onProgress({ done: total, total, step: "Done" });
	return { results, carted, paid, tracking, stopped };
}
