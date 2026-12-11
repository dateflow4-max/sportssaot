import { type Whop, WhopError, WhopTimeoutError } from "@whop/sdk";
import { shipCountries, shipsTo } from "../lib/checkout/settings";
import { storefrontAccountId, whopClient } from "../whop.server";
import { POSTAGE_OVER_ESTIMATE } from "./admin/hub-shared";
import type { AfterAnswer } from "./after-answer.server";
import { orderMode } from "./config.server";
import { HOLD_FIX, type HoldReason } from "./holds";
import { POSTAGE_BUFFER, usd } from "./import/plan";
import { paidBeforeSwitch } from "./order-sender";
import { storeMarkerSigned } from "./store-mark.server";
import { readStoreOrder } from "./store-order";
import { activeSupplier } from "./suppliers/index.server";
import { readMapping, type SupplierMapping } from "./suppliers/mapping";
import {
	type CreatedOrder,
	type MoneyGuard,
	type OrderBody,
	type OrderCheck,
	type OrderMode,
	postageBudget,
	type Submitted,
	type Supplier,
	type SupplierOrder,
	type SupplierSession,
	UNPAID_STAGES,
} from "./suppliers/supplier";

// Sends one paid Whop order to the store's supplier (CJ unless
// store.config.ts names another): the store's whole fulfillment step. Every
// supplier call goes through the Supplier interface (suppliers/supplier.ts);
// the result and hold codes keep their `cj` names for every supplier, since
// the hub reads them.
//
// Called by the order webhook (/api/webhooks/whop) and by the hub's Retry and
// Retry all (admin/orders.server.ts), only while the store sends its own
// orders (`orderSender: "store"`, order-sender.ts): with Whop Fulfillment
// sending them, those callers stop before reaching it, so a supplier never
// gets an order twice. It keeps no state of its own: the Whop
// payment is the record. The hub's Needs attention reuses its checks
// (`paymentGate`, `variantMapping`, `buildOrder`) on listed payments, and
// "Send waiting orders" reuses `prepareCjOrder` to make the CJ calls from the
// owner's browser.
// The supplier order's number is the payment id, so a second call for the
// same payment finds the supplier's copy (CJ's code 1603003: a `duplicate`
// failure) instead of ordering twice, and a payment with a Whop shipment is
// done.
//
// A payment paid before `orderSenderSince` (order-sender.ts) was the other
// sender's: it is held ("before_switch"), and never sent, deleted at the
// supplier or given tracking by the store.
//
// Only the store's own orders are sent: a paid order whose metadata lacks
// the store's signed marker or the buyer's phone, or whose marker wasn't
// signed for this payment's quote, was made outside the store (Whop's hosted
// checkout and checkout element can buy any variant, with any metadata), and
// waits in Needs attention instead (store-order.ts, store-mark.server.ts).
// So does an order for a hidden or archived option, which the store's own
// checkout never sells.
//
// Timing (the order webhook): Whop's sender gives up on a delivery after 5
// seconds, so with a `deadline` every Whop read is cut short enough to leave
// the supplier's create its time, the create is aborted after CJ_CREATE_MS,
// and follow-up calls (adding to the cart, finishing an order the supplier
// already has) run after the answer (`later`). A create that was aborted may
// still have reached the supplier: the retried delivery then finds its copy
// by the order number. These numbers are the same for every supplier.
//
// After the create, before the cart, in both pay modes: the order is routed
// to a warehouse that has its stock (`routeOrder`, the supplier's
// `checkOrder`; CJ put the first real order, Oct 17, on a warehouse without
// the item, and MyCJ refused the payment). Its own line is kept when that
// line's warehouse has the stock; else the order moves to the cheapest line
// that does. Never to a line whose postage would lose money on the
// supplier's costs (postage plus the supplier's product cost over what the
// buyer paid, before Whop's fees: `postageBudget`). With no such line the
// order is held, out of the cart and unpaid ("Out of stock at CJ", or
// "Shipping costs more than this order brings in"), in MyCJ under Imported.
// The owner never picks a warehouse. The postage of the line it ships on
// is logged as its real postage, against the import estimate. A check CJ
// doesn't answer (a timeout, a throttle, an error) keeps the order out of
// the cart, still CREATED, since CJ moves an order's line only before the
// cart: Retry routes it. One CJ answers without saying which line has the
// stock goes on to the cart.
// Pay in CJ: the order then waits in the cart (IN_CART), so a refund can
// still delete it. Auto-pay: the order is submitted for payment (CJ:
// addCartConfirm); one CJ refuses there is deleted at CJ and held as
// "Cancelled at CJ" (refund the buyer, or place it again in MyCJ), never
// paid; only a clean submit is paid from the wallet.
// Nothing keeps a hold: the hub's Needs attention asks the supplier again
// on each visit (reads only, for a few such orders), and Retry and Send
// waiting orders route the order again. Running any of it twice does no
// harm: a moved order is read back on its new line and kept there, and an
// order already in the cart is never routed again.
//
// Seen live Oct 17: a paid order reached CJ 2 seconds after the payment,
// unpaid and in the owner's cart. Seen on CJ sandbox orders Oct 17: the
// routing, the move and Auto-pay's submit and payment.

// Hold reasons and their text live in holds.ts, which the hub's page reads too.
export { HOLD_TITLE, type HoldReason } from "./holds";

/** Nothing to send, and nothing for the owner to do. */
export type SkipReason =
	| "not_found"
	| "other_store"
	| "not_paid"
	| "refunded"
	| "already_shipped";

export type FulfillResult =
	| {
			kind: "sent";
			paymentId: string;
			/** The supplier's order id (CJ's "SD..." code). */
			cjOrderId: string;
			/** unpaid: Pay in CJ. paid: Auto-pay. */
			mode: OrderMode;
				/**
			 * "added" is in MyCJ's Orders Picking, ready to pay (Pay in CJ);
			 * "paid": Auto-pay paid it from the wallet; "after_answer": the
			 * routing, the cart and any payment run after the webhook
			 * answered; "missed" waits in MyCJ's Imported until the hub adds
			 * it. A supplier with no cart step: "none".
			 */
			cart: "added" | "paid" | "after_answer" | "missed" | "none";
			/** What the supplier charges for shipping on the order's line (not the import-time quote). */
			postage: number | null;
			notes: string[];
	  }
	| {
			kind: "already_at_cj";
			paymentId: string;
			cjOrderId: string | null;
			cjStatus: string | null;
			/** "after_answer": CJ's copy is being checked after the webhook answered. */
			action: "none" | "added_to_cart" | "paid" | "after_answer";
	  }
	| { kind: "skipped"; paymentId: string; reason: SkipReason }
	| {
			kind: "hold";
			paymentId: string;
			reason: HoldReason;
			/** For the owner: what to do about it. */
			fix: string;
			detail?: string;
	  }
	| {
			kind: "retry";
			paymentId: string;
			reason:
				| "cj_throttled"
				| "cj_unavailable"
				| "whop_unavailable"
				// The webhook's answer was due before the CJ create could run.
				| "out_of_time"
				| "unexpected";
			detail: string;
			/** When the buyer paid, for the webhook's retry window. */
			paidAt: string | null;
	  };

// Whop answers a webhook-time read quickly or not at all. No SDK retries:
// a failed read answers 503 and Whop delivers the event again, which keeps
// the webhook's own wait short.
const WHOP_CALLS = { timeoutInSeconds: 4, maxRetries: 0 };
const WHOP_READ_MS = 4_000;
// A supplier call with no deadline to keep (the hub's Retry all, after-answer
// work).
const CJ_TIMEOUT_MS = 6_000;
// With a deadline (the order webhook): the supplier's create is aborted after
// this, and isn't started with less than CJ_LEAST_MS left before the
// deadline. A single CJ call took 0.1 to 3.5 seconds in the Oct 14 probe.
export const CJ_CREATE_MS = 3_000;
const CJ_LEAST_MS = 1_200;
// Kept back from every deadline for building and sending the answer.
const ANSWER_MARGIN_MS = 200;
// The webhook asks Whop to retry a transient failure for this long after the
// buyer paid; after that the order waits in Needs attention instead, so a
// long CJ outage never gets the order webhook disabled.
export const RETRY_WINDOW_MS = 40 * 60_000;

export type FulfillOptions = {
	/** Aborts every call still running. */
	signal?: AbortSignal;
	/**
	 * When the caller must have its answer, in ms since the epoch: the order
	 * webhook's reply deadline. Without one, calls get their usual time.
	 */
	deadline?: number;
	/**
	 * Runs follow-up CJ calls after the caller answers (the webhook's
	 * `waitUntil`). Without it they run before `fulfill` returns.
	 */
	later?: AfterAnswer;
};

function anySignal(signals: (AbortSignal | undefined)[]): AbortSignal | undefined {
	const live = signals.filter((signal): signal is AbortSignal => Boolean(signal));
	if (live.length <= 1) return live[0];
	return typeof AbortSignal.any === "function" ? AbortSignal.any(live) : live[0];
}

// A Whop read's options under the caller's deadline: short enough to leave
// the CJ create its least time. Null when there's no time for the read.
function whopReadOptions(
	options: FulfillOptions,
): { timeoutInSeconds: number; abortSignal?: AbortSignal } | null {
	const ms =
		options.deadline === undefined
			? WHOP_READ_MS
			: Math.min(
					WHOP_READ_MS,
					options.deadline - Date.now() - CJ_LEAST_MS - ANSWER_MARGIN_MS,
				);
	if (ms < 250) return null;
	// The SDK's own timeout, and an abort that holds whatever the SDK does.
	const abortSignal = anySignal([options.signal, AbortSignal.timeout(ms)]);
	return { timeoutInSeconds: ms / 1000, ...(abortSignal ? { abortSignal } : {}) };
}

function outOfTime(paymentId: string, paidAt: string | null): FulfillResult {
	return {
		kind: "retry",
		paymentId,
		reason: "out_of_time",
		detail: `The webhook's answer was due before ${activeSupplier().name} could be asked.`,
		paidAt,
	};
}

const PAYMENT_ID = /^pay_[A-Za-z0-9]{1,64}$/;

const REFUNDED = new Set(["refunded", "auto_refunded", "canceled"]);
const IN_REVIEW = /^(dispute|resolution|open_dispute|open_resolution|partially_refunded)/;

type Held = Extract<FulfillResult, { kind: "hold" }>;

function hold(paymentId: string, reason: HoldReason, detail?: string): Held {
	return {
		kind: "hold",
		paymentId,
		reason,
		fix: HOLD_FIX[reason],
		...(detail ? { detail } : {}),
	};
}

function whopStatus(failure: unknown): number | null {
	return failure instanceof WhopError && typeof failure.statusCode === "number"
		? failure.statusCode
		: null;
}

function whopFailure(
	paymentId: string,
	failure: unknown,
	paidAt: string | null,
): FulfillResult {
	const status = whopStatus(failure);
	if (status === 404) return { kind: "skipped", paymentId, reason: "not_found" };
	if (status === 401 || status === 403) {
		return hold(paymentId, "whop_key", `Whop answered ${status}.`);
	}
	if (
		failure instanceof WhopTimeoutError ||
		status === null ||
		status === 429 ||
		status >= 500
	) {
		return {
			kind: "retry",
			paymentId,
			reason: "whop_unavailable",
			detail: failure instanceof Error ? failure.message : String(failure),
			paidAt,
		};
	}
	return hold(
		paymentId,
		"whop_rejected",
		failure instanceof Error ? failure.message : String(failure),
	);
}

/** A supplier call's failure as the order's outcome: try again later, or hold. */
function supplierFailure(
	supplier: Supplier,
	paymentId: string,
	failure: unknown,
	paidAt: string | null,
): FulfillResult {
	const read = supplier.failure(failure);
	const detail = read.detail;
	switch (read.kind) {
		case "throttled":
			return { kind: "retry", paymentId, reason: "cj_throttled", detail, paidAt };
		case "unavailable":
			return { kind: "retry", paymentId, reason: "cj_unavailable", detail, paidAt };
		case "auth":
			return hold(paymentId, "cj_auth", detail);
		case "balance":
			return hold(paymentId, "cj_balance", detail);
		case "product_unavailable":
			return hold(paymentId, "cj_product_unavailable", detail);
		case "out_of_stock":
			return hold(paymentId, "cj_out_of_stock", detail);
		case "shipping_line":
			return hold(paymentId, "cj_shipping_line", detail);
		case "quota":
			return hold(paymentId, "cj_quota", detail);
		default:
			return hold(paymentId, "cj_rejected", detail);
	}
}

/**
 * Whether the order webhook should answer 503 so Whop delivers it again:
 * only for a transient failure, and only within RETRY_WINDOW_MS of the
 * payment (from the result, else `fallbackPaidAt` from the event). Every
 * other outcome gets a 200, including a transient one past the window or
 * one whose payment time can't be read, so a 503 never repeats for good.
 */
export function askWhopToRetry(
	result: FulfillResult,
	fallbackPaidAt: string | null = null,
	now = Date.now(),
): boolean {
	if (result.kind !== "retry") return false;
	const paidAt = Date.parse(result.paidAt ?? fallbackPaidAt ?? "");
	return Number.isFinite(paidAt) && now - paidAt < RETRY_WINDOW_MS;
}

export type Line = { id: string | null; planId: string | null; quantity: number };

// Only the payment's own line items: a payment without them doesn't say how
// many were bought, so it waits in Needs attention rather than ship a guess.
export function linesOf(payment: Whop.Payment): Line[] {
	return payment.line_items.map((item) => ({
		id: item.id,
		planId: item.plan_id,
		quantity: item.quantity,
	}));
}

/**
 * What the import quoted for the order's shipping: each line's quote (the
 * mapping's `ship`, for one of its option) times its quantity. An add-on's
 * quote is what it adds to a hero order. Null when a line isn't mapped.
 */
export function orderEstimate(lines: Line[], mappings: Map<string, SupplierMapping>): number | null {
	let total = 0;
	for (const line of lines) {
		const mapping = line.planId ? mappings.get(line.planId) : undefined;
		if (!mapping) return null;
		total += mapping.ship * line.quantity;
	}
	return Math.round(total * 100) / 100;
}

/**
 * The order's one line, the shipping the import quoted for it, and what a
 * line's postage is weighed against (`postageBudget`).
 */
export type Route = { line: string; estimate: number | null; guard: MoneyGuard };

/**
 * What the buyer paid for the order, USD: the payment's total less any tax
 * in it, before Whop's fees. Null when Whop didn't say, or not in USD.
 */
export function paidFor(payment: Pick<Whop.Payment, "total" | "tax_amount">): number | null {
	const total = payment.total;
	if (!total || total.currency.toLowerCase() !== "usd") return null;
	const amount = Number(total.amount);
	if (!Number.isFinite(amount)) return null;
	const tax = payment.tax_amount && payment.tax_amount.currency.toLowerCase() === "usd" ? Number(payment.tax_amount.amount) : 0;
	return Math.round((amount - (Number.isFinite(tax) ? tax : 0)) * 100) / 100;
}

/** The supplier's product cost for the order by its mappings (each item's cost times units times quantity). Null when a line isn't mapped. */
export function orderCost(lines: Line[], mappings: Map<string, SupplierMapping>): number | null {
	let total = 0;
	for (const line of lines) {
		const mapping = line.planId ? mappings.get(line.planId) : undefined;
		if (!mapping) return null;
		total += mapping.cost * mapping.units * line.quantity;
	}
	return Math.round(total * 100) / 100;
}

/** The order's route, from its payment and its lines' mappings: null when its first line isn't mapped. */
export function routeOf(
	payment: Pick<Whop.Payment, "total" | "tax_amount">,
	lines: Line[],
	mappings: Map<string, SupplierMapping>,
): Route | null {
	const first = lines[0]?.planId ? mappings.get(lines[0].planId) : undefined;
	if (!first) return null;
	const estimate = orderEstimate(lines, mappings);
	return {
		line: first.line,
		estimate,
		guard: {
			paid: paidFor(payment),
			cost: orderCost(lines, mappings),
			otherwise: estimate === null ? null : Math.round((estimate + POSTAGE_BUFFER) * 100) / 100,
		},
	};
}

type Mapped =
	| { ok: true; mappings: Map<string, SupplierMapping> }
	| { ok: false; result: FulfillResult };

// Every line's variant mapping, read from Whop. One unreadable or unmapped
// variant holds the whole order: an order never ships in part.
async function mapLines(
	payment: Whop.Payment,
	lines: Line[],
	accountId: string,
	options: FulfillOptions,
): Promise<Mapped> {
	const planIds = [...new Set(lines.map((line) => line.planId))];
	if (planIds.some((planId) => !planId)) {
		return {
			ok: false,
			result: hold(payment.id, "unmapped_line", "An item's variant was deleted."),
		};
	}
	const read = whopReadOptions(options);
	if (!read) return { ok: false, result: outOfTime(payment.id, payment.paid_at) };
	const reads = await Promise.allSettled(
		(planIds as string[]).map((id) =>
			whopClient(WHOP_CALLS).variants.retrieve({ id }, read),
		),
	);
	const mappings = new Map<string, SupplierMapping>();
	for (const [index, read] of reads.entries()) {
		const planId = planIds[index] as string;
		if (read.status === "rejected") {
			const result = whopFailure(payment.id, read.reason, payment.paid_at);
			return {
				ok: false,
				result:
					result.kind === "skipped"
						? hold(payment.id, "unmapped_line", `Variant ${planId} no longer exists.`)
						: result,
			};
		}
		const mapping = variantMapping(payment.id, planId, read.value, accountId);
		if (!mapping.ok) return mapping;
		mappings.set(planId, mapping.mapping);
	}
	return { ok: true, mappings };
}

/**
 * One variant's supplier mapping, for a line of `paymentId`: the variant
 * must be this store's, on sale in the store (visible), and carry a mapping
 * for the store's supplier in its private notes. Shared by fulfill and the
 * hub's Needs attention, which reads the variants in one listing.
 */
export function variantMapping(
	paymentId: string,
	planId: string,
	variant: {
		account?: { id?: string | null } | null;
		internal_notes?: string | null;
		visibility?: string | null;
	},
	accountId: string,
): { ok: true; mapping: SupplierMapping } | { ok: false; result: FulfillResult } {
	if (variant.account?.id && variant.account.id !== accountId) {
		return {
			ok: false,
			result: hold(paymentId, "unmapped_line", `Variant ${planId} isn't this store's.`),
		};
	}
	// A hidden option (an import still in progress, one the owner turned
	// off) or an archived one is never sold by the store's own checkout, so
	// an order for it is the owner's call, never sent on its own.
	if (variant.visibility && variant.visibility !== "visible") {
		return {
			ok: false,
			result: hold(paymentId, "not_for_sale", `Variant ${planId} is ${variant.visibility}.`),
		};
	}
	const mapping = readMapping(variant.internal_notes);
	if (!mapping.ok) {
		return {
			ok: false,
			result: hold(
				paymentId,
				"unmapped_line",
				`Variant ${planId}: ${mapping.problem}${mapping.detail ? ` (${mapping.detail})` : ""}.`,
			),
		};
	}
	return { ok: true, mapping: mapping.mapping };
}

type Built = { ok: true; input: OrderBody } | { ok: false; result: FulfillResult };

/**
 * The supplier's order for a paid payment whose lines are all mapped, or why
 * it can't be one (address, country, phone, warehouse, quantity). The store
 * checks the address is there and its country one the store ships to; the
 * supplier's `buildOrder` does the rest. No calls: the hub's Needs attention
 * runs it on listed payments to sort held orders out.
 */
export function buildOrder(
	payment: Whop.Payment,
	lines: Line[],
	mappings: Map<string, SupplierMapping>,
	mode: OrderMode,
	// The buyer's phone in E.164, from the store's checkout (store-order.ts).
	phone: string,
	supplier: Supplier = activeSupplier(),
): Built {
	const fail = (reason: HoldReason, detail?: string): Built => ({
		ok: false,
		result: hold(payment.id, reason, detail),
	});
	const address = payment.shipping_address;
	const country = (address?.country ?? "").trim().toUpperCase();
	if (!address || !country) return fail("address_incomplete");
	if (!shipsTo(country, shipCountries())) {
		return fail("country_not_served", `Ships to ${country}.`);
	}
	const built = supplier.buildOrder({
		// The supplier's order number is the payment id: what stops a second
		// order for the same payment.
		orderNumber: payment.id,
		country,
		address,
		phone,
		mode,
		lines: lines.map((line, index) => ({
			lineId: line.id ?? `${payment.id}-${index + 1}`,
			quantity: line.quantity,
			mapping: mappings.get(line.planId as string) as SupplierMapping,
		})),
	});
	return built.ok ? { ok: true, input: built.body } : fail(built.reason, built.detail);
}

/** The order at the supplier, as the routing needs it: its id, the line it's on (null: none), and the supplier's product cost when it said. */
export type AtSupplier = { orderId: string; line: string | null; productCost: number | null };

/**
 * The routing's outcome: the order's hold when it can't ship from stock at
 * a profit (or a retry when the supplier didn't answer the check), and its
 * line's postage when the supplier gave it.
 */
export type Routed = { held: FulfillResult | null; postage: number | null };

function lineText(line: { line: string; postage: number | null }): string {
	return line.postage === null ? line.line : `${line.line} (${usd(line.postage)})`;
}

/**
 * Routes an order the supplier holds unpaid and out of its cart to a
 * warehouse that has its stock (the supplier's `checkOrder`): `held` is
 * null to go on (its line ships it, it moved to one that does, or the
 * supplier answered without saying), else the order's hold. `move`: false
 * only for the hub's Needs attention, which reads and never moves; there a
 * check that fails is no hold. When routing for the cart, a check the
 * supplier doesn't answer keeps the order out of the cart (CJ moves an
 * order's line only before it): a retry, or a hold for a refusal, and
 * Retry routes it.
 */
export async function routeOrder(
	supplier: Supplier,
	session: SupplierSession,
	paymentId: string,
	order: AtSupplier,
	route: Route,
	move = true,
	paidAt: string | null = null,
): Promise<Routed> {
	if (!session.checkOrder) return { held: null, postage: null };
	const budget = postageBudget(route.guard, order.productCost);
	const name = supplier.name;
	const kept = `Kept out of ${name}'s cart, not paid.`;
	let check: OrderCheck;
	try {
		check = await session.checkOrder(order.orderId, { line: order.line, budget, move });
	} catch (failure) {
		console.error(
			`[dropship] ${paymentId}: couldn't ask ${name} which line ships order ${order.orderId} from stock${move ? "; kept out of the cart" : ""}. ${supplier.failure(failure).detail}`,
		);
		if (!move) return { held: null, postage: null };
		const result = supplierFailure(supplier, paymentId, failure, paidAt);
		const why = `${name} didn't say which shipping line ships order ${order.orderId} from stock. ${kept} Retry routes it.`;
		if (result.kind === "retry") return { held: { ...result, detail: `${why} ${result.detail}` }, postage: null };
		if (result.kind === "hold") return { held: { ...result, detail: `${why}${result.detail ? ` ${result.detail}` : ""}` }, postage: null };
		return { held: result, postage: null };
	}
	switch (check.kind) {
		case "ok":
			return { held: null, postage: check.postage };
		case "unknown":
			return { held: null, postage: null };
		case "switched":
			console.log(
				`[dropship] ${paymentId}: ${name} order ${order.orderId} moved from ${check.from ?? "no line"} to ${lineText(check)}, which ships it from stock${check.confirmed ? "" : " (not read back)"}.`,
			);
			return { held: null, postage: check.postage };
		case "over_budget":
			return {
				held: hold(
					paymentId,
					"cj_postage_over",
					`${name} ships order ${order.orderId} from stock only by ${check.stocked.map(lineText).join(", ")}: more than the ${usd(check.budget)} this order brings in after ${name}'s product cost. ${kept}`,
				),
				postage: null,
			};
		case "no_stock": {
			const on = check.line ? ` on ${check.line}` : "";
			const other = check.other;
			const detail = !other
				? `${name} has no stock for order ${order.orderId} on any of its shipping lines. ${kept}`
				: check.note
					? `${name} has no stock for order ${order.orderId}${on}, and the store couldn't move it to ${other.line}, which ships it from stock${other.postage !== null ? ` for ${usd(other.postage)}` : ""} (${check.note}). ${kept} Retry tries again.`
					: `${name} has no stock for order ${order.orderId}${on}. Retry moves it to ${other.line}, which ships it from stock${other.postage !== null ? ` for ${usd(other.postage)}` : ""}. ${kept}`;
			return { held: hold(paymentId, "cj_out_of_stock", detail), postage: null };
		}
	}
}

/**
 * The order's postage, logged against the import's estimate: the routed
 * line's postage when the supplier gave it, else the create's. MyCJ's
 * confirmation can still ask more. The hub's Orders tab shows the
 * supplier's figure on each visit.
 */
function notePostage(
	supplier: Supplier,
	paymentId: string,
	orderId: string,
	route: Route,
	postage: number | null,
): void {
	if (postage === null) return;
	const over = route.estimate !== null && postage - route.estimate > POSTAGE_OVER_ESTIMATE;
	const line = `[dropship] ${paymentId}: ${supplier.name} order ${orderId} postage ${usd(postage)}${route.estimate !== null ? `, estimate ${usd(route.estimate)}` : ""}.`;
	if (over) console.error(`${line} Shipping came in higher than estimated.`);
	else console.log(line);
}

/**
 * Auto-pay, for an order in the supplier's cart: submits it for payment,
 * then pays it from the wallet. One the supplier refuses at the submit is
 * deleted there (CJ allows it while the order is still in the cart) and
 * held as "Cancelled at CJ", never paid: the store won't send a second
 * order with the same number, so the owner refunds or places it by hand.
 * If the delete fails, it's held with the refusal, still in the cart.
 * Null once paid.
 */
async function payNow(
	supplier: Supplier,
	session: SupplierSession,
	paymentId: string,
	paidAt: string | null,
	orderId: string,
): Promise<FulfillResult | null> {
	if (!session.submitOrder || !session.payOrder) {
		return hold(paymentId, "cj_rejected", `${supplier.name} can't be paid from its wallet by the store; pay order ${orderId} in ${supplier.dashboard}.`);
	}
	let submitted: Submitted;
	try {
		submitted = await session.submitOrder(orderId);
	} catch (failure) {
		return supplierFailure(supplier, paymentId, failure, paidAt);
	}
	if (submitted.refused.length > 0) {
		let deleted = false;
		try {
			await session.cancelOrder(orderId);
			deleted = true;
		} catch (failure) {
			console.error(
				`[dropship] ${paymentId}: ${supplier.name} order ${orderId} not deleted after the refusal: ${supplier.failure(failure).detail}`,
			);
		}
		const reasons = submitted.refused.join("; ");
		const refused = `${supplier.name} refused order ${orderId} for payment: ${reasons}.`;
		if (deleted) return hold(paymentId, "cancelled_at_cj", `${refused} The store deleted it at ${supplier.name} and didn't pay it.`);
		return hold(
			paymentId,
			/inventory|stock/i.test(reasons) ? "cj_out_of_stock" : "cj_rejected",
			`${refused} It's still in ${supplier.name}'s cart, not paid.`,
		);
	}
	try {
		await session.payOrder(orderId, submitted.payment);
	} catch (failure) {
		return supplierFailure(supplier, paymentId, failure, paidAt);
	}
	return null;
}

type SentOn = { held: FulfillResult | null; cart: "added" | "paid" | "missed" | "none"; postage: number | null };

/**
 * Everything after the create, for an order the supplier holds unpaid and
 * out of its cart (CJ: CREATED): the routing, the cart, then (Auto-pay)
 * the submit and the payment. A supplier with no cart step stops at the
 * routing.
 */
async function sendOn(
	supplier: Supplier,
	session: SupplierSession,
	payment: Pick<Whop.Payment, "id" | "paid_at">,
	order: AtSupplier,
	route: Route,
	mode: OrderMode,
	created: number | null = null,
): Promise<SentOn> {
	const routed = await routeOrder(supplier, session, payment.id, order, route, true, payment.paid_at);
	if (routed.held) return { held: routed.held, cart: "none", postage: null };
	const postage = routed.postage ?? created;
	notePostage(supplier, payment.id, order.orderId, route, postage);
	if (!session.addToCart) return { held: null, cart: "none", postage };
	let added = false;
	try {
		const answer = await session.addToCart([order.orderId]);
		if (answer.held.length > 0) {
			console.error(
				`[dropship] ${payment.id}: ${supplier.name} held order ${order.orderId} back from the cart; check it in ${supplier.dashboard}.`,
			);
		}
		added = answer.added.includes(order.orderId);
	} catch (failure) {
		// The order exists either way. One that missed the cart shows in
		// MyCJ under Imported, and the hub adds it again.
		console.error(
			`[dropship] ${payment.id}: ${supplier.name} order ${order.orderId} not added to ${supplier.name}'s cart yet: ${supplier.failure(failure).detail}`,
		);
	}
	if (!added) return { held: null, cart: "missed", postage };
	if (mode === "unpaid") return { held: null, cart: "added", postage };
	const held = await payNow(supplier, session, payment.id, payment.paid_at, order.orderId);
	return held ? { held, cart: "added", postage } : { held: null, cart: "paid", postage };
}

// The supplier already has an order with this payment's number: a retried
// webhook, a create whose answer was lost, or a Retry. Finish what the
// first try left undone: an order still out of the cart is routed and put
// in the cart (and, Auto-pay, paid); Auto-pay also pays one in the cart or
// submitted. An order already in the cart is never routed again.
async function finishExisting(
	supplier: Supplier,
	session: SupplierSession,
	payment: Whop.Payment,
	mode: OrderMode,
	route: Route,
): Promise<FulfillResult> {
	let order: SupplierOrder | null;
	try {
		order = await session.readOrder(payment.id);
	} catch (failure) {
		return supplierFailure(supplier, payment.id, failure, payment.paid_at);
	}
	if (!order) {
		return hold(payment.id, "cj_rejected", `${supplier.name} says the order exists but can't find it.`);
	}
	const { orderId, status } = order;
	const done = (action: "none" | "added_to_cart" | "paid"): FulfillResult => ({
		kind: "already_at_cj",
		paymentId: payment.id,
		cjOrderId: orderId,
		cjStatus: status,
		action,
	});
	if (!orderId || !status || !UNPAID_STAGES.has(order.stage)) return done("none");
	if (order.stage === "new") {
		const sent = await sendOn(supplier, session, payment, { orderId, line: order.line, productCost: order.productCost }, route, mode, order.postage);
		if (sent.held) return sent.held;
		return done(sent.cart === "paid" ? "paid" : sent.cart === "added" ? "added_to_cart" : "none");
	}
	if (mode === "unpaid") return done("none");
	if (order.stage === "in_cart") {
		const held = await payNow(supplier, session, payment.id, payment.paid_at, orderId);
		return held ?? done("paid");
	}
	// Submitted earlier and still unpaid. UNTESTED: paying by the order's
	// own id.
	if (!session.payOrder) return done("none");
	try {
		await session.payOrder(orderId, null);
	} catch (failure) {
		return supplierFailure(supplier, payment.id, failure, payment.paid_at);
	}
	return done("paid");
}

// After-answer work's own log line: the webhook's line is already written.
function logLater(supplier: Supplier, result: FulfillResult) {
	if (result.kind === "already_at_cj") {
		console.log(
			`[dropship] ${result.paymentId} already at ${supplier.name} (${result.cjStatus ?? "unknown"}); ${result.action}.`,
		);
	} else if (result.kind === "hold" || result.kind === "retry") {
		console.error(
			`[dropship] ${result.paymentId} at ${supplier.name}, but not finished: ${result.kind === "hold" ? `${result.fix}${result.detail ? ` (${result.detail})` : ""}` : result.detail}`,
		);
	}
}

export type GateResult =
	| { kind: "ok"; lines: Line[]; phone: string }
	| Extract<FulfillResult, { kind: "skipped" | "hold" }>;

/**
 * The checks on a payment already read from Whop, before any other call:
 * this store's, paid and succeeded, paid since `orderSenderSince`, no
 * shipment yet, made through the store's own checkout (its marker signed
 * for this payment's quote), with items. Shared by fulfill and the hub's
 * Needs attention, which runs it on listed payments.
 */
export async function paymentGate(
	payment: Whop.Payment,
	accountId: string,
): Promise<GateResult> {
	const paymentId = payment.id;
	if (payment.account_id && payment.account_id !== accountId) {
		return { kind: "skipped", paymentId, reason: "other_store" };
	}
	if (payment.status !== "paid") {
		return { kind: "skipped", paymentId, reason: "not_paid" };
	}
	if (REFUNDED.has(payment.substatus)) {
		return { kind: "skipped", paymentId, reason: "refunded" };
	}
	// The other sender's: never sent by the store, whatever else it is.
	if (paidBeforeSwitch(payment)) return hold(paymentId, "before_switch");
	if (IN_REVIEW.test(payment.substatus)) {
		return hold(paymentId, "payment_in_review", payment.substatus);
	}
	if (payment.substatus !== "succeeded") {
		return { kind: "skipped", paymentId, reason: "not_paid" };
	}
	if (payment.shipment_id) {
		return { kind: "skipped", paymentId, reason: "already_shipped" };
	}

	// Only an order the store's own checkout took: its signed marker and the
	// buyer's phone ride on the payment's metadata (store-order.ts), and the
	// marker must be the one the store signed for this payment's own quote
	// and phone (store-mark.server.ts).
	const origin = readStoreOrder(
		payment.metadata,
		payment.shipping_address?.country?.trim().toUpperCase(),
	);
	if (!origin.marked) {
		return hold(
			paymentId,
			"outside_store",
			`The payment has no ${origin.missing.map((part) => (part === "marker" ? "store marker" : "delivery phone")).join(" and no ")} from the store's checkout.`,
		);
	}
	if (!(await storeMarkerSigned(origin, payment.quote_id))) {
		return hold(
			paymentId,
			"outside_store",
			"The payment's store marker wasn't signed by this store's checkout for this order.",
		);
	}

	const lines = linesOf(payment);
	if (lines.length === 0) {
		return hold(paymentId, "unmapped_line", "The payment lists no items.");
	}
	return { kind: "ok", lines, phone: origin.phone };
}

export type Prepared =
	| {
			ok: true;
			payment: Whop.Payment;
			/** The supplier's own order body (CJ: createOrderV2's). */
			input: OrderBody;
			mode: OrderMode;
			/** Its line and the import's shipping estimate, for the checks after the create. */
			route: Route;
	  }
	| { ok: false; result: FulfillResult };

/**
 * Everything fulfill does before calling the supplier: re-reads the payment
 * from Whop, runs `paymentGate`, reads each line's variant mapping, checks
 * the supplier is connected and builds its order. Also used by the hub's
 * "Send waiting orders", which makes the CJ calls from the owner's browser
 * instead.
 */
export async function prepareCjOrder(
	paymentId: string,
	options: FulfillOptions = {},
): Promise<Prepared> {
	const fail = (result: FulfillResult): Prepared => ({ ok: false, result });
	if (!PAYMENT_ID.test(paymentId)) {
		return fail({ kind: "skipped", paymentId, reason: "not_found" });
	}
	const accountId = storefrontAccountId();
	const read = whopReadOptions(options);
	if (!read) return fail(outOfTime(paymentId, null));
	let payment: Whop.Payment;
	try {
		payment = await whopClient(WHOP_CALLS).payments.retrieve({ id: paymentId }, read);
	} catch (failure) {
		return fail(whopFailure(paymentId, failure, null));
	}
	const gate = await paymentGate(payment, accountId);
	if (gate.kind !== "ok") return fail(gate);
	const { lines } = gate;
	const mapped = await mapLines(payment, lines, accountId, options);
	if (!mapped.ok) return fail(mapped.result);

	const supplier = activeSupplier();
	const connection = supplier.connection();
	if (connection.state === "missing") return fail(hold(paymentId, "cj_not_connected"));
	if (connection.state === "expired") {
		return fail(hold(paymentId, "cj_token_expired", `Expired ${connection.expiresAt}.`));
	}
	const mode = orderMode();
	const built = buildOrder(payment, lines, mapped.mappings, mode, gate.phone, supplier);
	if (!built.ok) return fail(built.result);
	const route = routeOf(payment, lines, mapped.mappings) as Route;
	return { ok: true, payment, input: built.input, mode, route };
}

/**
 * Sends a paid payment to the supplier, once. Re-reads the payment from
 * Whop, never trusting the webhook body, and acts only on this store's paid,
 * succeeded payments with no shipment yet, made through the store's own
 * checkout.
 */
export async function fulfill(
	paymentId: string,
	options: FulfillOptions = {},
): Promise<FulfillResult> {
	const prepared = await prepareCjOrder(paymentId, options);
	if (!prepared.ok) return prepared.result;
	const { payment, mode, input, route } = prepared;
	const supplier = activeSupplier();

	// The create's time: all of it without a deadline, else up to
	// CJ_CREATE_MS and never past the deadline. Its signal covers the wait
	// for its turn (CJ's 1-per-second spacing) as well as the call.
	const createMs =
		options.deadline === undefined
			? CJ_TIMEOUT_MS
			: Math.min(CJ_CREATE_MS, options.deadline - Date.now() - ANSWER_MARGIN_MS);
	if (createMs < CJ_LEAST_MS) return outOfTime(paymentId, payment.paid_at);
	const session = supplier.session({
		timeoutMs: createMs,
		signal: anySignal([options.signal, AbortSignal.timeout(createMs)]),
	});
	// Follow-up calls get their usual time: after the answer when the caller
	// passed `later`, else before `fulfill` returns.
	const followUp = supplier.session({
		timeoutMs: CJ_TIMEOUT_MS,
		signal: options.later ? undefined : options.signal,
	});
	// prepareCjOrder found it connected a moment ago.
	if (!session || !followUp) return hold(paymentId, "cj_not_connected");
	let created: CreatedOrder;
	try {
		created = await session.createOrder(input);
	} catch (failure) {
		if (supplier.failure(failure).duplicate) {
			if (!options.later) return finishExisting(supplier, followUp, payment, mode, route);
			options.later(`Checking ${paymentId}'s order at ${supplier.name}`, async () => {
				logLater(supplier, await finishExisting(supplier, followUp, payment, mode, route));
			});
			return {
				kind: "already_at_cj",
				paymentId,
				cjOrderId: null,
				cjStatus: null,
				action: "after_answer",
			};
		}
		return supplierFailure(supplier, paymentId, failure, payment.paid_at);
	}

	const notes = created.flags.map((reason) => `${supplier.name} flagged: ${reason}`);
	const order: AtSupplier = { orderId: created.orderId, line: created.line, productCost: created.productCost };
	// The routing, the cart and (Auto-pay) the payment: after the answer
	// when the caller passed `later`, else before `fulfill` returns.
	if (options.later) {
		options.later(`Routing ${paymentId}'s ${supplier.name} order`, async () => {
			const done = await sendOn(supplier, followUp, payment, order, route, mode, created.postage);
			if (done.held) logLater(supplier, done.held);
			else if (done.cart === "added") {
				console.log(`[dropship] ${paymentId}: ${supplier.name} order ${created.orderId} is in ${supplier.name}'s cart.`);
			} else if (done.cart === "paid") {
				console.log(`[dropship] ${paymentId}: ${supplier.name} order ${created.orderId} paid from the ${supplier.name} wallet.`);
			}
		});
		return { kind: "sent", paymentId, cjOrderId: created.orderId, mode, cart: "after_answer", postage: created.postage, notes };
	}
	const done = await sendOn(supplier, followUp, payment, order, route, mode, created.postage);
	if (done.held) return done.held;
	return { kind: "sent", paymentId, cjOrderId: created.orderId, mode, cart: done.cart, postage: done.postage, notes };
}

/** A refund the order webhook was told about (refund.created or refund.updated). */
export type RefundSeen = {
	/** The refund's own status: pending, requires_action, succeeded, failed or canceled. */
	status: string | null;
	/** How much it refunds, in the payment's settlement currency. */
	amount: number | null;
};

export type CancelResult =
	| { kind: "deleted"; cjOrderId: string }
	| { kind: "already_gone"; cjStatus: string }
	| { kind: "not_at_cj" }
	| { kind: "too_late"; cjStatus: string | null }
	/**
	 * The CJ order was left as it is. `partial`: the refunds so far cover only
	 * part of the order (the buyer may still get it; the hub lists it for the
	 * owner). Otherwise Whop doesn't show the refund yet: ask again.
	 */
	| { kind: "not_refunded"; partial: boolean }
	/** Paid before `orderSenderSince`: the other sender's, left alone. */
	| { kind: "before_switch" }
	/** `transient`: Whop or CJ didn't answer in time, or throttled; try again. */
	| { kind: "failed"; detail: string; transient: boolean };

export type CancelOptions = Pick<FulfillOptions, "deadline" | "signal"> & {
	/** The refund event that asked (the order webhook). */
	refund?: RefundSeen;
	/** The hub's own full refund of this payment just went through. */
	fullRefundMade?: boolean;
	/**
	 * The owner chose "Delete at CJ" in the hub for this payment: any refund
	 * on it, a partial one included, is enough.
	 */
	ownerChose?: boolean;
};

function cents(value: string | number | null | undefined): number | null {
	const number = Number(value);
	return value !== null && value !== undefined && value !== "" && Number.isFinite(number)
		? Math.round(number * 100)
		: null;
}

/**
 * How much of a payment its refunds cover: all of it, part of it, or none
 * that Whop shows yet. Full: Whop says refunded, or the refunded amount
 * reaches the total, or the refund event at hand (pending or succeeded)
 * covers the whole total by itself. Partial refunds are never added
 * together with a pending one: the payment's own refunded amount shows the
 * sum once the last one settles, and refund.updated asks again then.
 */
export function refundCoverage(
	payment: Pick<Whop.Payment, "substatus" | "total" | "refunded_amount">,
	refund?: RefundSeen,
): "full" | "partial" | "none" {
	if (payment.substatus === "refunded" || payment.substatus === "auto_refunded") {
		return "full";
	}
	const total = cents(payment.total?.amount);
	const refunded = cents(payment.refunded_amount?.amount) ?? 0;
	if (total !== null && total > 0 && refunded >= total) return "full";
	const seen =
		refund && (refund.status === "pending" || refund.status === "succeeded")
			? cents(refund.amount)
			: null;
	if (seen !== null && total !== null && total > 0 && seen >= total) return "full";
	if (refunded > 0 || payment.substatus === "partially_refunded" || (seen ?? 0) > 0) {
		return "partial";
	}
	return "none";
}

/**
 * After a full refund on Whop, deletes the payment's supplier order while it
 * is still unpaid (stage new or in_cart: CJ's CREATED or IN_CART, the only
 * states CJ deletes), so the owner can't pay for it in the next MyCJ batch.
 * An order the supplier already submitted (CJ's UNPAID) or paid can only be
 * cancelled on the supplier's site (`too_late`). A partial refund leaves the
 * order alone unless the owner chose to delete it, and a payment paid before
 * `orderSenderSince` is always left alone (`before_switch`). With a
 * `deadline` (the order webhook), every call is cut short to keep it.
 * UNTESTED: deleteOrder was run by hand, not through this function.
 */
export async function cancelAtCj(
	paymentId: string,
	options: CancelOptions = {},
): Promise<CancelResult> {
	if (!PAYMENT_ID.test(paymentId)) return { kind: "not_at_cj" };
	const read = whopReadOptions(options);
	if (!read) return { kind: "failed", detail: "Out of time.", transient: true };
	try {
		const payment = await whopClient(WHOP_CALLS).payments.retrieve({ id: paymentId }, read);
		if (payment.account_id && payment.account_id !== storefrontAccountId()) {
			return { kind: "not_at_cj" };
		}
		if (paidBeforeSwitch(payment)) return { kind: "before_switch" };
		const coverage = options.fullRefundMade ? "full" : refundCoverage(payment, options.refund);
		if (coverage === "none") return { kind: "not_refunded", partial: false };
		if (coverage === "partial" && !options.ownerChose) {
			return { kind: "not_refunded", partial: true };
		}
	} catch (failure) {
		const result = whopFailure(paymentId, failure, null);
		if (result.kind === "skipped") return { kind: "not_at_cj" };
		return {
			kind: "failed",
			detail: failure instanceof Error ? failure.message : String(failure),
			transient: result.kind === "retry",
		};
	}
	const supplier = activeSupplier();
	const notConnected: CancelResult = {
		kind: "failed",
		detail: `${supplier.name} isn't connected.`,
		transient: false,
	};
	if (supplier.connection().state !== "connected") return notConnected;
	const callMs =
		options.deadline === undefined
			? null
			: options.deadline - Date.now() - ANSWER_MARGIN_MS;
	if (callMs !== null && callMs < CJ_LEAST_MS) {
		return { kind: "failed", detail: "Out of time.", transient: true };
	}
	const session = supplier.session({
		timeoutMs: callMs === null ? CJ_TIMEOUT_MS : Math.min(CJ_CREATE_MS, callMs),
		signal: anySignal([
			options.signal,
			callMs === null ? undefined : AbortSignal.timeout(callMs),
		]),
	});
	if (!session) return notConnected;
	try {
		const order = await session.readOrder(paymentId);
		if (!order) return { kind: "not_at_cj" };
		if (order.stage === "cancelled") {
			return { kind: "already_gone", cjStatus: order.status ?? "" };
		}
		if (!order.orderId || (order.stage !== "new" && order.stage !== "in_cart")) {
			return { kind: "too_late", cjStatus: order.status };
		}
		await session.cancelOrder(order.orderId);
		return { kind: "deleted", cjOrderId: order.orderId };
	} catch (failure) {
		const read = supplier.failure(failure);
		return { kind: "failed", detail: read.detail, transient: read.transient };
	}
}
