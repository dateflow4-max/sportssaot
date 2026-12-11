import type { HoldReason } from "../holds";
import type { OrderSender, PackLine } from "../order-sender";
import type { MoneyGuard } from "../suppliers/supplier";

// What the owner hub's tabs and their server routes agree on: the shapes of
// Needs attention, the Setup checklist and the hub's fixed codes and text.
// Imported by both sides, so it imports nothing that touches a server.
//
// The answers carry ids, dates, amounts and the buyer's name and city (the
// owner's own orders, behind the owner gate), plus fixed codes. A `detail`
// line can carry CJ's or Whop's own short message for a refused order, cut
// to DETAIL_LIMIT characters; it never holds a key or a token.

export const DETAIL_LIMIT = 240;

/** Where and how the owner pays a CJ order (seen live Oct 17: Awaiting Payment once submitted). */
export const PAY_IN_MYCJ =
	"In MyCJ: Orders > Store Orders > Orders Picking, tick the order, Submit, then pay it by card or PayPal.";

/** The same, for an order Whop Fulfillment sent: where it lands in MyCJ isn't confirmed. */
export const PAY_IN_MYCJ_WHOP_FULFILLMENT = `${PAY_IN_MYCJ} If it isn't there, look under Imported.`;

// --- Needs attention ---------------------------------------------------------

/**
 * Where a paid order with no Whop shipment stands:
 * - not_at_cj: the store's own order, nothing at CJ yet.
 * - unpaid_at_cj: at CJ, waiting for the owner to pay it (Pay in CJ), or for
 *   the CJ wallet (Auto-pay).
 * - paid_no_tracking: paid at CJ, not shipped yet.
 * - tracking_not_on_whop: CJ has a tracking number the store hasn't posted.
 * - outside_store: paid outside the store's own checkout, never sent on its
 *   own (store-order.ts).
 * - held: something the owner must fix first (`reason`).
 * - unchecked: CJ couldn't be asked just now; "Send waiting orders" asks it
 *   from the owner's browser.
 * - refunded_unpaid_at_cj: refunded on Whop (in full or in part), while CJ
 *   still holds its order unpaid: paying the next MyCJ batch would pay for
 *   it. "Delete at CJ" deletes it while CJ allows (CREATED, IN_CART).
 * - no_tracking: with Whop Fulfillment sending the orders: paid on Whop with
 *   no shipment yet. The store doesn't ask CJ about it.
 * - before_switch: in either mode, paid before `orderSenderSince`
 *   (order-sender.ts), so the other sender's: not shipped, or refunded while
 *   CJ still holds its order unpaid. Looked up at CJ by order number, read
 *   only; the store never sends, deletes or adds tracking for it.
 */
export type AttentionGroup =
	| "before_switch"
	| "refunded_unpaid_at_cj"
	| "no_tracking"
	| "not_at_cj"
	| "unpaid_at_cj"
	| "paid_no_tracking"
	| "tracking_not_on_whop"
	| "outside_store"
	| "held"
	| "unchecked";

export const GROUP_ORDER: AttentionGroup[] = [
	"before_switch",
	"refunded_unpaid_at_cj",
	"tracking_not_on_whop",
	"not_at_cj",
	"unchecked",
	"unpaid_at_cj",
	"held",
	"outside_store",
	"paid_no_tracking",
	"no_tracking",
];

export const GROUP_TITLE: Record<AttentionGroup, string> = {
	before_switch: "Paid before the switch",
	refunded_unpaid_at_cj: "Refunded, still unpaid at CJ",
	not_at_cj: "Not at CJ yet",
	unpaid_at_cj: "Unpaid at CJ",
	paid_no_tracking: "Paid at CJ, no tracking yet",
	tracking_not_on_whop: "Tracking at CJ, not on Whop",
	outside_store: "Ordered outside the store",
	held: "Held: fix first",
	unchecked: "Not checked with CJ",
	no_tracking: "Paid, no tracking yet",
};

export const GROUP_TEXT: Record<AttentionGroup, string> = {
	before_switch:
		"Paid before you switched who sends orders (orderSenderSince in the store's settings), so the other sender may have sent them already. The store never sends, deletes or adds tracking for these. Find each in MyCJ by hand: send it there only if CJ doesn't have it, cancel a refunded one, and add a shipped one's tracking on the Whop payment.",
	refunded_unpaid_at_cj:
		"The buyer got money back, but CJ still has the order unpaid. Don't pay these on MyCJ. Delete at CJ removes one that isn't submitted yet; one CJ shows as Awaiting Payment can only be cancelled on MyCJ. A partly refunded order may still be owed to the buyer: delete it only if it shouldn't ship.",
	not_at_cj:
		"The store's own orders that CJ doesn't have. Retry sends them; if CJ keeps refusing the store's server, use Send waiting orders.",
	unpaid_at_cj: `CJ has these orders but they aren't paid. ${PAY_IN_MYCJ} Retry adds an order that missed CJ's cart, or says why it can't (out of stock at CJ).`,
	paid_no_tracking:
		"Paid at CJ and waiting to ship. Nothing to do unless one is late; then contact CJ from the order on MyCJ.",
	tracking_not_on_whop:
		"CJ shipped these, but the tracking number didn't reach Whop. Post missing tracking adds it, so /track and disputes have it.",
	outside_store:
		"Paid through Whop's hosted checkout, a variant's purchase link or a checkout on another site, not the store's checkout. The store never sends these on its own.",
	held: "The store couldn't send these. Each says why and what to do.",
	unchecked:
		"CJ couldn't be asked about these just now. Send waiting orders checks and sends them from this browser.",
	no_tracking:
		"Paid on Whop, and Whop Fulfillment hasn't posted tracking yet. It does once CJ ships, and CJ ships only paid orders. A late one may be unmapped in Whop Fulfillment, or unpaid in MyCJ.",
};

/**
 * A "Paid before the switch" order's line, from what CJ has under its order
 * number (the payment id). We don't know what number Whop Fulfillment
 * uses, so it says only what CJ shows.
 */
export const BEFORE_SWITCH_TEXT = {
	refunded_unpaid: "CJ has an unpaid order for this refunded payment. Cancel it in MyCJ and don't pay it.",
	tracking: (number: string) => `CJ shows tracking ${number} for this order. Add it to the payment on Whop.`,
} as const;

/** One paid order with no Whop shipment. */
export type AttentionRow = {
	paymentId: string;
	/** When the buyer paid (ISO). */
	paidAt: string | null;
	/** The order's total, like "$24.99". */
	total: string | null;
	/** The delivery name and "City, ST", to recognize the order. */
	buyer: string | null;
	place: string | null;
	/** Units across the order's lines. */
	items: number;
	group: AttentionGroup;
	/** For `held` and `outside_store`: why (holds.ts has the title and fix). */
	reason: HoldReason | null;
	detail: string | null;
	/** CJ's order status and code, when CJ has the order. */
	cjStatus: string | null;
	cjOrderCode: string | null;
	/** The warehouse CJ put the order on, like "Arcadia Pod, US", when CJ says. */
	cjWarehouse: string | null;
	/** CJ's postage on the order, USD, when CJ has it. */
	postage: number | null;
	/** What the import quoted for the order's shipping (each item's quote), when known. */
	estimate: number | null;
	/** CJ's tracking number, for `tracking_not_on_whop`. */
	tracking: string | null;
	/** How much of the payment Whop has refunded: all, part, or nothing. */
	refund: "full" | "partial" | null;
	/** No tracking yet, past the store's promised ship time. */
	late: boolean;
	/** The promised ship-by date (ISO), paid date plus the store's `shipWithinDays`. */
	shipBy: string | null;
};

/** Time from payment to tracking on Whop, over recent orders that have it. */
export type TrackingSpeed = {
	/** Orders paid in the window that have tracking. */
	tracked: number;
	/** Orders paid in the window still without tracking. */
	waiting: number;
	medianHours: number | null;
	p90Hours: number | null;
};

/**
 * How far CJ could be asked about the waiting orders. whop_fulfillment: it
 * wasn't, since Whop Fulfillment sends the orders.
 */
export type CjCheck =
	| "whop_fulfillment"
	| "checked"
	| "partly"
	| "not_connected"
	| "expired"
	| "refused"
	| "unreachable"
	| "nothing_to_check";

export type AttentionReport = {
	checkedAt: string;
	/** Days back the list covers. */
	days: number;
	rows: AttentionRow[];
	speed: TrackingSpeed;
	cj: CjCheck;
	/** False when Whop's listing was cut short: older orders weren't read. */
	complete: boolean;
	/** The oldest payment read, when the listing was cut short. */
	readBackTo: string | null;
	payMode: "pay_in_cj" | "auto_pay";
	shipWithinDays: number;
	/** Who sends the orders (order-sender.ts): the page shows the sender's own actions only. */
	sender: OrderSender;
};

export const CJ_CHECK_TEXT: Record<CjCheck, string> = {
	whop_fulfillment:
		"Whop Fulfillment sends your orders to CJ. Open it from your business's Whop dashboard (not the business's sidebar, which opens an empty member page) to map products and see what's waiting, and pay CJ in MyCJ.",
	checked: "Checked with CJ just now.",
	partly: "CJ answered for some orders only. Send waiting orders checks the rest from this browser.",
	not_connected: "CJ isn't connected, so nothing was checked with CJ. Connect CJ first.",
	expired: "The CJ connection expired. Reconnect CJ, then come back.",
	refused:
		"CJ refused the saved connection. Reconnect CJ (CJ revokes access after 30 idle days).",
	unreachable:
		"CJ didn't answer the store's server. Send waiting orders checks and sends them from this browser.",
	nothing_to_check: "Nothing waiting.",
};

/** The goal for the median time from payment to tracking, in hours. */
export const SPEED_GOAL_HOURS = 19;

/** CJ's postage more than this over the import's estimate is flagged, here and in fulfill.ts's log line. */
export const POSTAGE_OVER_ESTIMATE = 2;

function dollars(value: number): string {
	return `$${value.toFixed(2)}`;
}

/**
 * CJ's postage on the order, as the row shows it. It's the figure CJ keeps
 * on the order, which MyCJ's confirmation can raise (Oct 17: $1.42 on the
 * order, $7.54 at confirmation), so a missing flag doesn't mean the charge
 * matches.
 */
export function postageLine(postage: number): string {
	return `CJ's postage on the order: ${dollars(postage)} (MyCJ's confirmation can be higher).`;
}

/** "Shipping came in higher than estimated: $7.54 (estimated $3.72).", or null. */
export function postageNote(row: Pick<AttentionRow, "postage" | "estimate">): string | null {
	if (row.postage === null || row.estimate === null) return null;
	if (row.postage - row.estimate <= POSTAGE_OVER_ESTIMATE) return null;
	return `Shipping came in higher than estimated: ${dollars(row.postage)} (estimated ${dollars(row.estimate)}).`;
}

/** Groups whose orders Retry can move forward. */
export function retryable(row: AttentionRow): boolean {
	switch (row.group) {
		case "not_at_cj":
		case "unchecked":
			return true;
		case "unpaid_at_cj":
			// CREATED missed CJ's cart (Pay in CJ) or the wallet (Auto-pay);
			// anything later is paid on MyCJ.
			return row.cjStatus === "CREATED";
		case "held":
			// Reasons the owner can fix in place (link the item, fix the
			// address on the payment, settle the case), then retry.
			return (
				row.reason === "unmapped_line" ||
				row.reason === "not_for_sale" ||
				row.reason === "address_incomplete" ||
				row.reason === "payment_in_review"
			);
		default:
			return false;
	}
}

/** A refunded order whose CJ copy CJ still lets the store delete. */
export function deletableAtCj(row: AttentionRow): boolean {
	return (
		row.group === "refunded_unpaid_at_cj" &&
		(row.cjStatus === "CREATED" || row.cjStatus === "IN_CART")
	);
}

/** What "Delete at CJ" or a refund did to the CJ order (fulfill.ts CancelResult kinds). */
export type CjCancelCode =
	| "deleted"
	| "already_gone"
	| "not_at_cj"
	| "too_late"
	| "not_refunded"
	| "before_switch"
	| "failed";

export function cjCancelText(code: CjCancelCode | null): { tone: "good" | "bad" | "neutral"; text: string } {
	switch (code) {
		case "deleted":
			return { tone: "good", text: "Deleted at CJ. It won't be in your next MyCJ batch." };
		case "already_gone":
			return { tone: "good", text: "CJ already has it as deleted or cancelled." };
		case "not_at_cj":
			return { tone: "neutral", text: "CJ doesn't have this order." };
		case "too_late":
			return {
				tone: "bad",
				text: "CJ won't delete it any more. Cancel it on MyCJ, and don't pay for it.",
			};
		case "not_refunded":
			return { tone: "bad", text: "Whop doesn't show a refund on this payment yet." };
		case "before_switch":
			return {
				tone: "bad",
				text: "Paid before the switch, so the store left CJ alone. If MyCJ has its order, cancel it there and don't pay it.",
			};
		default:
			return { tone: "bad", text: "CJ couldn't be asked just now. Try again in a minute." };
	}
}

/** Orders "Send waiting orders" takes to CJ from the owner's browser. */
export function waitingForBrowser(row: AttentionRow): boolean {
	return (
		row.group === "not_at_cj" ||
		row.group === "unchecked" ||
		row.group === "tracking_not_on_whop" ||
		(row.group === "unpaid_at_cj" && row.cjStatus === "CREATED")
	);
}

// MyCJ's pages. Imported → Orders is in CJ's API guide; the order list page
// (orderType=6) is the one CJ's docs name for searching orders. UNVERIFIED:
// which list tab opens on Orders Picking and Awaiting Payment; the owner
// picks the tab there.
export const MYCJ = {
	imported: "https://www.cjdropshipping.com/mine/dropshipping/orderList?orderType=3&childType=1",
	orders: "https://www.cjdropshipping.com/mine/dropshipping/orderList?orderType=6",
} as const;

/** Where to pay an unpaid CJ order, and what to click there. */
export function payOnCj(status: string | null): { href: string; text: string } {
	if (status === "CREATED") {
		return {
			href: MYCJ.imported,
			text: "In MyCJ under Imported, not in CJ's cart yet. Retry routes it to a line that has the stock and adds it to the cart, or says why it can't.",
		};
	}
	if (status === "UNPAID") {
		return { href: MYCJ.orders, text: "Submitted: in MyCJ under Awaiting Payment, pay it by card or PayPal." };
	}
	return { href: MYCJ.orders, text: PAY_IN_MYCJ };
}

// --- Order actions -----------------------------------------------------------

/** What one Retry did, as the page shows it. */
export type RetryAnswer =
	| { kind: "sent"; cart: "added" | "paid" | "missed" | "none" }
	| { kind: "already_at_cj"; action: "none" | "added_to_cart" | "paid" | "after_answer"; cjStatus: string | null }
	| { kind: "skipped"; reason: "not_found" | "other_store" | "not_paid" | "refunded" | "already_shipped" }
	| { kind: "hold"; reason: HoldReason; detail: string | null }
	| {
			kind: "retry";
			reason: "cj_throttled" | "cj_unavailable" | "whop_unavailable" | "out_of_time" | "unexpected";
	  };

export function retryText(answer: RetryAnswer): { tone: "good" | "bad" | "neutral"; text: string } {
	switch (answer.kind) {
		case "sent":
			return {
				tone: "good",
				text:
					answer.cart === "added"
						? "Sent to CJ and added to CJ's cart. Pay it on MyCJ."
						: answer.cart === "paid"
							? "Sent to CJ and paid from the CJ wallet."
							: answer.cart === "missed"
							? "Sent to CJ, but not added to CJ's cart yet. It's in MyCJ under Imported."
							: "Sent to CJ.",
			};
		case "already_at_cj":
			return {
				tone: "good",
				text:
					answer.action === "added_to_cart"
						? "CJ already had it; added to CJ's cart. Pay it on MyCJ."
						: answer.action === "paid"
							? "CJ already had it; paid from the CJ wallet."
							: "CJ already has this order.",
			};
		case "skipped":
			return {
				tone: "neutral",
				text:
					answer.reason === "already_shipped"
						? "It has tracking on Whop now."
						: answer.reason === "refunded"
							? "It was refunded."
							: "Nothing to send for this payment.",
			};
		case "hold":
			return { tone: "bad", text: "Held. See the reason on the order." };
		case "retry":
			return {
				tone: "bad",
				text:
					answer.reason === "cj_throttled"
						? "CJ is busy or refused the store's server. Wait a minute, or use Send waiting orders."
						: answer.reason === "cj_unavailable"
							? "CJ didn't answer. Try again, or use Send waiting orders."
							: answer.reason === "whop_unavailable"
								? "Whop didn't answer. Try again in a minute."
								: "That didn't finish. Try again.",
			};
	}
}

/** One order the owner's browser sends to CJ ("Send waiting orders"). */
export type BrowserOrder = {
	paymentId: string;
	/** createOrderV2's body, built by the store's server (fulfill.ts `buildOrder`). */
	input: Record<string, unknown>;
	/** What a line's postage is weighed against (fulfill.ts `routeOf`), so no line loses money. */
	guard: MoneyGuard;
};

export type BrowserBatch = {
	/** The saved CJ token, for this browser's own CJ calls. Held in memory only. */
	token: string;
	/** Auto-pay: each order is paid from the CJ wallet once CJ accepts it; else it waits in CJ's cart. */
	autoPay: boolean;
	orders: BrowserOrder[];
	/** Payments the server wouldn't send, and why (codes). */
	notSent: { paymentId: string; answer: RetryAnswer }[];
};

// --- Setup -------------------------------------------------------------------

/**
 * The Setup checklist's lines. The wf_* lines, cj_paid and first_tracking
 * are Whop Fulfillment's (order-sender.ts): shown only while it sends the
 * orders. test_order shows in both modes (its codes differ).
 */
export type SetupId =
	| "cj_connected"
	| "order_webhook"
	| "cj_webhooks"
	| "hero_ready"
	| "wf_install"
	| "test_order"
	| "wf_mapping"
	| "cj_paid"
	| "first_tracking"
	| "policies"
	| "apple_pay"
	| "support_email";

/** manual: a step the owner does elsewhere, which the store can't check. */
export type SetupState = "ok" | "todo" | "unknown" | "manual";

export type SetupItem = {
	id: SetupId;
	state: SetupState;
	/** A fixed code that picks the line's text (SETUP_TEXT). */
	code: string;
	/** Numbers for the text: options linked, days left. */
	counts?: { done?: number; total?: number; days?: number };
	/** wf_mapping: the lines to confirm in Whop Fulfillment. */
	lines?: PackLine[];
};

export type SetupReport = {
	items: SetupItem[];
	/** The store's https origin, for the agent prompt. Null on localhost. */
	origin: string | null;
	/** For Whop dashboard links. The owner's own account. */
	accountId: string | null;
	businessName: string | null;
	/** Who sends the orders (order-sender.ts). */
	sender: OrderSender;
	/** Auto-pay (the store's own sender only): CJ pays each order from its wallet. */
	autoPay?: boolean;
};

export const SETUP_TITLE: Record<SetupId, string> = {
	cj_connected: "CJ connected",
	order_webhook: "Whop sends paid orders here",
	cj_webhooks: "CJ sends tracking and stock here",
	hero_ready: "Hero product ships automatically",
	wf_install: "Install Whop Fulfillment",
	test_order: "Place your test order",
	wf_mapping: "Map your packs in Whop Fulfillment",
	cj_paid: "Pay the order in MyCJ",
	first_tracking: "Tracking reached Whop",
	policies: "Policies published",
	apple_pay: "Apple Pay live",
	support_email: "Support email set",
};

// The lines whose title differs while Whop Fulfillment sends the orders. The
// hero line claims only what the store checks: shipping also needs Whop
// Fulfillment installed and mapped, which it can't see.
const SETUP_TITLE_WHOP_FULFILLMENT: Partial<Record<SetupId, string>> = {
	order_webhook: "Whop's order webhook",
	cj_webhooks: "CJ sends stock changes here",
	hero_ready: "Hero product ready to sell",
};

/** A line's title, for the store's order sender. */
export function setupTitle(id: SetupId, sender: OrderSender): string {
	return (sender === "whop-fulfillment" ? SETUP_TITLE_WHOP_FULFILLMENT[id] : undefined) ?? SETUP_TITLE[id];
}

/** Each line's text by its code. {days}, {done} and {total} are filled in. */
export const SETUP_TEXT: Record<SetupId, Record<string, string>> = {
	cj_connected: {
		connected: "Connected for {days} more days.",
		connected_undated: "Connected.",
		expiring:
			"Your CJ connection ends in {days} days. Paste your CJ key again on Connect CJ, or save it again and let your agent run bun run import -- --connect-only.",
		missing: "Not connected. Paste your CJ key on Connect CJ, or let your agent connect it (bun run import).",
		expired:
			"Your CJ connection ran out. Paste your CJ key again on Connect CJ, or save it again and let your agent run bun run import -- --connect-only.",
		key_waiting:
			"Your CJ key is saved. Open Connect CJ to finish, or let your agent run bun run import -- --connect-only.",
	},
	order_webhook: {
		ok: "On.",
		ok_listening: "On. Whop Fulfillment sends the orders; this stays ready in case you switch.",
		missing: "Whop's order notifications aren't set up, so the store can't sell. Run the checks on Connect CJ.",
		several: "Whop sends orders here more than once. Run the checks on Connect CJ.",
		disabled: "Whop's order notifications are off, so the store can't sell. Run the checks on Connect CJ.",
		no_secret: "The store can't check Whop's order notifications. Run the checks on Connect CJ.",
		not_pinned: "Whop's order notifications need an update. Run the checks on Connect CJ.",
		missing_events: "Whop doesn't send paid orders or refunds here. Run the checks on Connect CJ.",
		whop_refused: "Whop refused the store. Check the app's permissions on whop.com.",
		whop_unreachable: "Whop didn't answer. Reload in a minute.",
	},
	cj_webhooks: {
		registered: "On for this address.",
		registered_stock: "On for this address. Whop Fulfillment posts tracking itself.",
		not_registered: "Not set up. Run the checks on Connect CJ.",
		orders_off: "CJ sends stock changes here, but not tracking. Run the checks on Connect CJ.",
		unknown: "The store doesn't know what CJ sends here. Run the checks on Connect CJ.",
		no_open_id: "CJ's messages can't be checked. Connect CJ again.",
		local: "Only on the live store.",
		missing: "Connect CJ first.",
	},
	hero_ready: {
		ready: "Every option ({total}) is linked to CJ.",
		no_hero: "No product labeled hero yet. Add one from a CJ link.",
		partly: "{done} of {total} options are linked to CJ with real stock. Link the rest on Add a product.",
		no_options: "Your product has no options on sale. Show one in Whop, or replace it on Add a product.",
		unread: "Whop didn't answer. Reload in a minute.",
	},
	wf_install: {
		install:
			"Whop Fulfillment sends this store's paid orders to CJ. Install it on your business, pick CJ Dropshipping under \"Who fulfills your orders?\" and paste your CJ API key in its own box. Open it later from your business's Whop dashboard: its entry in the business's sidebar opens an empty member page. The store can't see this step, so it never shows as done.",
	},
	test_order: {
		placed: "Your current product has a paid order, so it shows up in Whop Fulfillment for mapping.",
		none: "Buy one item of your current product, $10 to $50, on your own card, through this store. Its first sale is what makes it show up in Whop Fulfillment for mapping.",
		paid_store: `Your store has a paid order. Check Orders: once it's at CJ, pay it, unless Auto-pay is on. ${PAY_IN_MYCJ}`,
		none_store: `Buy one item, $10 to $50, on your own card, through your store. Then pay it, unless Auto-pay is on. ${PAY_IN_MYCJ}`,
		unread: "Whop didn't answer. Reload in a minute.",
	},
	wf_mapping: {
		map: "In Whop Fulfillment, open Map products and confirm each option below, one at a time: pick the CJ item (or enter its SKU by hand) and set ships per order. Orders it can't map wait there as Needs mapping. A pack that hasn't sold yet shows up in Whop Fulfillment after its first order, so check its Needs mapping list daily, or enter the CJ SKU by hand.",
		no_product: "Add your product first. Then this lists what to confirm for each option.",
		unread: "Whop didn't answer. Reload in a minute.",
	},
	cj_paid: {
		pay: `Whop Fulfillment sends each order to CJ unpaid, and CJ ships only paid orders. ${PAY_IN_MYCJ_WHOP_FULFILLMENT}`,
	},
	first_tracking: {
		tracked: "An order for your current product has tracking on Whop: orders go all the way through.",
		tracked_store: "An order from your store has tracking on Whop: orders go all the way through.",
		none: "No order for your current product has tracking on Whop yet. Whop Fulfillment posts it once CJ ships a paid order.",
		none_store:
			"No tracking on Whop yet. Check Orders: if your test order is under Needs attention, it didn't reach CJ, so fix it there. Once CJ ships it, this is done.",
		unread: "Whop didn't answer. Reload in a minute.",
	},
	policies: {
		published: "Refund, privacy, terms and shipping policies are published.",
		not_published: "In your Whop dashboard, open Settings, then Legal, and publish all four.",
		unread: "Whop didn't answer. Reload in a minute.",
	},
	apple_pay: {
		verified: "Apple Pay shows at checkout.",
		pending: "Apple is still checking this address. If it's still pending in a day, ask Whop support.",
		not_registered: "Not set up for this address yet. It sets itself up; if not within an hour, ask Whop support.",
		local: "Only on the live store.",
		unread: "Whop didn't answer. Reload in a minute.",
	},
	support_email: {
		set: "Buyers can reach you.",
		unset: "Set supportEmail in src/custom/store.config.ts (ask your agent), then publish.",
	},
};

// The lines that read differently while Whop Fulfillment sends the orders:
// the store sells without its own order notifications then.
const SETUP_TEXT_WHOP_FULFILLMENT: Partial<Record<SetupId, Record<string, string>>> = {
	order_webhook: {
		missing:
			"Whop's order notifications aren't set up. Whop Fulfillment sends your orders, so the store still sells. Run the checks on Connect CJ to keep it ready.",
		disabled:
			"Whop's order notifications are off. Whop Fulfillment sends your orders, so the store still sells. Run the checks on Connect CJ.",
	},
};

/** A line's text, for the store's order sender, with its numbers filled in. */
export function setupText(item: SetupItem, sender: OrderSender = "store"): string {
	const text =
		(sender === "whop-fulfillment" ? SETUP_TEXT_WHOP_FULFILLMENT[item.id]?.[item.code] : undefined) ??
		SETUP_TEXT[item.id][item.code] ??
		(item.state === "ok" ? "Done." : "Not done yet.");
	return text
		.replaceAll("{days}", String(item.counts?.days ?? ""))
		.replaceAll("{done}", String(item.counts?.done ?? ""))
		.replaceAll("{total}", String(item.counts?.total ?? ""));
}

// --- The first-run guide ---------------------------------------------------------

/**
 * The guide's steps, in order. With the store's own sender: Connect CJ, add
 * the product, publish the policies, the test order, its tracking on Whop
 * (the order went all the way through). With Whop Fulfillment, its own
 * steps come in between (install, map, pay).
 */
export type GuideId =
	| "connect"
	| "product"
	| "policies"
	| "wf_install"
	| "test_order"
	| "wf_mapping"
	| "cj_paid"
	| "first_tracking";

/** done; todo; unknown (Whop didn't answer); manual (the owner's, never checked). */
export type GuideState = "done" | "todo" | "unknown" | "manual";

export type GuideStep = {
	id: GuideId;
	state: GuideState;
	/** The line that says what's off, or the step's own line. */
	item: SetupItem | null;
};

export type SetupGuide = {
	steps: GuideStep[];
	/** The one step to do now: the first that isn't done (manual ones aside). */
	next: GuideId | null;
	/** Every step the store can check is done. */
	ready: boolean;
	/** Checklist lines outside the guide that need a look (Apple Pay, the support email...). */
	others: SetupItem[];
};

export const GUIDE_TITLE: Record<GuideId, string> = {
	connect: "Connect CJ",
	product: "Add your product",
	policies: "Publish your policies in Whop",
	wf_install: "Install Whop Fulfillment",
	test_order: "Place your test order",
	wf_mapping: "Map your packs in Whop Fulfillment",
	cj_paid: "Pay the order in MyCJ",
	first_tracking: "Tracking reaches Whop",
};

/** Connected, even with the connection ending soon (the daily list says so). */
function connectedEnough(item: SetupItem): boolean {
	return item.state === "ok" || (item.id === "cj_connected" && item.code === "expiring");
}

function stateOf(items: SetupItem[], ok: (item: SetupItem) => boolean = (item) => item.state === "ok"): GuideState {
	if (items.length === 0) return "todo";
	if (items.every(ok)) return "done";
	return items.some((item) => !ok(item) && item.state === "todo") ? "todo" : "unknown";
}

/** The Setup checklist as the first-run guide. */
export function setupGuide(report: SetupReport): SetupGuide {
	const byId = new Map(report.items.map((item) => [item.id, item]));
	const pick = (...ids: SetupId[]) => ids.flatMap((id) => (byId.has(id) ? [byId.get(id) as SetupItem] : []));
	const step = (id: GuideId, items: SetupItem[], ok?: (item: SetupItem) => boolean): GuideStep => {
		const state = stateOf(items, ok);
		return { id, state, item: items.find((item) => !(ok ?? ((entry) => entry.state === "ok"))(item)) ?? items[0] ?? null };
	};
	const manual = (id: GuideId, setupId: SetupId): GuideStep[] =>
		byId.has(setupId) ? [{ id, state: "manual", item: byId.get(setupId) ?? null }] : [];
	const wf = report.sender === "whop-fulfillment";
	// Connect CJ: the connection, CJ's messages and, with the store's own
	// sender, Whop's order notifications (the store doesn't sell without them).
	const connectItems = pick("cj_connected", "cj_webhooks", ...(wf ? [] : (["order_webhook"] as SetupId[])));
	const steps: GuideStep[] = [
		step("connect", connectItems, connectedEnough),
		step("product", pick("hero_ready")),
		step("policies", pick("policies")),
		...(wf ? manual("wf_install", "wf_install") : []),
		step("test_order", pick("test_order")),
		...(wf ? manual("wf_mapping", "wf_mapping") : []),
		...(wf ? manual("cj_paid", "cj_paid") : []),
		step("first_tracking", pick("first_tracking")),
	];
	const next = steps.find((entry) => entry.state === "todo" || entry.state === "unknown")?.id ?? null;
	const inGuide = new Set<SetupId>([
		"cj_connected",
		"cj_webhooks",
		"order_webhook",
		"hero_ready",
		"policies",
		"test_order",
		"wf_install",
		"wf_mapping",
		"cj_paid",
		"first_tracking",
	]);
	const others = report.items.filter(
		(item) =>
			(!inGuide.has(item.id) && item.state !== "ok" && item.state !== "manual") ||
			(item.id === "cj_connected" && item.code === "expiring") ||
			(wf && item.id === "order_webhook" && item.state === "todo"),
	);
	return { steps, next, ready: next === null, others };
}

/** The prompt the owner copies into Whop AI or any coding agent. */
export function agentPrompt(origin: string | null, sender: OrderSender = "store"): string {
	const site = origin ?? "https://<your store>.whop.site";
	return [
		"Read AGENTS.md in this store's code first and follow it; it wins over anything else.",
		"Restyle only files in src/custom (the default products are in src/custom/products.config.ts).",
		"Never run `whop apps secrets list`, `whop apps secrets set`, `whop apps get`, `whop apps update` or `whop apps permissions`, and never ask me for a key in chat.",
		`Check setup with \`bun run status\` in this folder (run \`bun install\` once first): it reads the live store's own status. Without a terminal: ${site}/api/setup-status. A local \`whop apps dev\` server's status isn't the live store's.`,
		`If CJ isn't connected, have me save my CJ API key myself (the command in AGENTS.md under "Your CJ key", or the secret card as CJ_API_KEY).`,
		"To import the default product, or a CJ link I give you, show me `bun run import -- --dry-run` (with the link, and --replace to swap the current product; for a link, write its products.config.ts block from the draft it prints and dry run again first), then run it without --dry-run when I say. It imports, then connects CJ on the live store; `bun run import -- --connect-only` connects only.",
		`If you can't run \`whop apps dev\` as me, send me to ${site}/admin/connect once (it connects CJ with my saved key), then give me ${site}/admin/import?link=<the CJ product link>, and I'll review it and tap Create.`,
		...(sender === "whop-fulfillment"
			? [
					"Whop Fulfillment sends my paid orders to CJ. After my test order, tell me the exact lines to confirm in its Map products (the importer prints them). Never set orderSender to \"store\" while Whop Fulfillment is installed.",
				]
			: []),
		"Never create products or variants with the CLI's product commands. Publish only when I say.",
	].join("\n");
}

/** The median and 90th percentile of `values`, or nulls when empty. */
export function spread(values: number[]): { median: number | null; p90: number | null } {
	if (values.length === 0) return { median: null, p90: null };
	const sorted = [...values].sort((a, b) => a - b);
	const at = (q: number) => {
		const position = (sorted.length - 1) * q;
		const low = Math.floor(position);
		const high = Math.ceil(position);
		const lowValue = sorted[low] as number;
		const highValue = sorted[high] as number;
		return lowValue + (highValue - lowValue) * (position - low);
	};
	return { median: at(0.5), p90: at(0.9) };
}

/** Hours as the page shows them: "19 h", or "3.2 days" past two days. */
export function hoursText(hours: number | null): string {
	if (hours === null) return "-";
	if (hours < 48) return `${Math.max(0, Math.round(hours))} h`;
	return `${(hours / 24).toFixed(1)} days`;
}

// --- Element tokens ----------------------------------------------------------

/** What a hub tab mints a Whop element token for. */
export type TokenPurpose = "orders" | "money" | "setup";

export type ElementToken = {
	token: string;
	expiresAt: string;
	accountId: string;
};
