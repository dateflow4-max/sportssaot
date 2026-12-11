import { allowQuantities } from "../../shop/quantities.server";
import { storefrontAccountId } from "../../whop.server";
import { afterAnswerRunner } from "../after-answer.server";
import { dropshipSettings } from "../config.server";
import { bodyText, isRecord, json } from "../http";
import { importStep } from "../import/steps.server";
import { storeSendsOrders } from "../order-sender";
import {
	connectFromSecret,
	connectStatus,
	connectWithKey,
	connectWithToken,
	recheck,
} from "../suppliers/cj/connect.server";
import { cjWallet } from "../suppliers/cj/wallet.server";
import { buildAttention } from "./attention.server";
import { ownerOnly } from "./gate.server";
import { elementToken, isTokenPurpose, setupReport } from "./hub.server";
import {
	beforeSwitchAmong,
	deleteAtCj,
	isPaymentId,
	paymentIds,
	postMissingTracking,
	postTrackingFromBrowser,
	prepareBrowserBatch,
	refundOrder,
	retryOrder,
} from "./orders.server";

// The hub's actions: /api/admin/*. Owner only (gate.server.ts): a POST must
// come from the store's own page with a JSON body, and anyone who isn't the
// owner gets a 404.

const BODY_LIMIT = 16_000;
// An import step carries the preview's sealed CJ facts back.
const IMPORT_BODY_LIMIT = 96_000;

async function jsonBody(
	request: Request,
	limit = BODY_LIMIT,
): Promise<Record<string, unknown> | null> {
	const raw = await bodyText(request, limit);
	if (raw === null) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		return isRecord(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

/**
 * POST /api/admin/connect: Connect CJ (suppliers/cj/connect.server.ts). The body names
 * one action:
 * - {action: "status"}: every step as it stands.
 * - {action: "connect", apiKey}: the owner's pasted CJ API key.
 * - {action: "connect_token", accessToken, expiresAt, openId}: the token the
 *   owner's browser got from CJ, when the server couldn't reach CJ.
 * - {action: "from_secret"}: a key saved as the CJ_API_KEY secret.
 * - {action: "recheck"}: CJ's pushes and Whop's order webhook again.
 * Answers are step states and codes only, never a key or token.
 */
export function handleConnect(request: Request): Promise<Response> {
	return ownerOnly(request, async () => {
		const body = await jsonBody(request);
		if (!body || typeof body.action !== "string") return json({ error: "invalid" }, 400);
		switch (body.action) {
			case "status":
				return json(await connectStatus(request));
			case "connect":
				if (typeof body.apiKey !== "string" || body.apiKey.length > 300) {
					return json({ error: "invalid" }, 400);
				}
				return json(await connectWithKey(request, body.apiKey, "pasted"));
			case "connect_token":
				if (
					typeof body.accessToken !== "string" ||
					body.accessToken.length > 512 ||
					(body.expiresAt !== null && typeof body.expiresAt !== "string") ||
					(body.openId !== null && typeof body.openId !== "string")
				) {
					return json({ error: "invalid" }, 400);
				}
				return json(
					await connectWithToken(request, {
						accessToken: body.accessToken,
						expiresAt: body.expiresAt,
						openId: body.openId,
					}),
				);
			case "from_secret":
				return json(await connectFromSecret(request));
			case "recheck":
				return json(await recheck(request));
			default:
				return json({ error: "invalid" }, 400);
		}
	});
}

/**
 * POST /api/admin/import {step, ...}: the paste-a-link importer, one short
 * step per call (import/steps.server.ts). The page drives the steps in
 * turn: read CJ, quote shipping, then copy photos, create the product and
 * its options, publish, subscribe to CJ's stock pushes and read it all back.
 * Also Link to CJ for options that already exist, CJ keyword search and a
 * CJ sourcing request. Answers carry fixed codes, never a key or token.
 */
export function handleImport(request: Request): Promise<Response> {
	return ownerOnly(request, async () => {
		const body = await jsonBody(request, IMPORT_BODY_LIMIT);
		if (!body) return json({ ok: false, code: "invalid" }, 400);
		const answer = await importStep(body);
		return json(answer.body, answer.status);
	});
}

/**
 * POST /api/admin/orders {action, ...}: the Orders tab (orders.server.ts,
 * attention.server.ts).
 * - {action: "attention"}: Needs attention, rebuilt now, with the time
 *   from payment to tracking.
 * - {action: "retry", paymentId}: one payment through fulfill.
 * - {action: "post_tracking", paymentIds}: CJ's tracking added on Whop.
 * - {action: "browser_batch", paymentIds}: the CJ orders, and the saved CJ
 *   token, for "Send waiting orders" from the owner's browser.
 * - {action: "browser_tracking", items: [{paymentId, trackingNumber}]}:
 *   tracking the owner's browser read from CJ.
 * - {action: "delete_at_cj", paymentId, confirm: true}: a refunded
 *   payment's unpaid CJ order deleted.
 * Every action but "attention" is the store's own sender's: while Whop
 * Fulfillment sends the orders (order-sender.ts), they answer 409
 * `whop_fulfillment` and touch nothing at CJ. One that names a payment paid
 * before `orderSenderSince` (the other sender's) answers 409
 * `before_switch` with those ids, before anything is sent or written; 503
 * when Whop can't be read to tell.
 */
export function handleOrders(request: Request): Promise<Response> {
	return ownerOnly(request, async () => {
		const body = await jsonBody(request);
		if (!body || typeof body.action !== "string") return json({ error: "invalid" }, 400);
		if (body.action !== "attention" && !storeSendsOrders()) {
			return json({ error: "whop_fulfillment" }, 409);
		}
		const named = namedPayments(body);
		if (named) {
			const before = await beforeSwitchAmong(named);
			if (before === null) return json({ error: "whop_unreachable" }, 503);
			if (before.length > 0) return json({ error: "before_switch", paymentIds: before }, 409);
		}
		switch (body.action) {
			case "attention":
				try {
					return json(await buildAttention());
				} catch (failure) {
					console.error(
						"[dropship] Needs attention couldn't be built.",
						failure instanceof Error ? failure.message : String(failure),
					);
					return json({ error: "whop_unreachable" }, 503);
				}
			case "retry":
				if (!isPaymentId(body.paymentId)) return json({ error: "invalid" }, 400);
				return json(await retryOrder(body.paymentId));
			case "post_tracking": {
				const ids = paymentIds(body.paymentIds);
				if (!ids) return json({ error: "invalid" }, 400);
				return json(await postMissingTracking(ids));
			}
			case "browser_batch": {
				const ids = paymentIds(body.paymentIds);
				if (!ids) return json({ error: "invalid" }, 400);
				return json(await prepareBrowserBatch(ids));
			}
			case "browser_tracking": {
				const answer = await postTrackingFromBrowser(body.items);
				return answer ? json(answer) : json({ error: "invalid" }, 400);
			}
			case "delete_at_cj":
				if (!isPaymentId(body.paymentId) || body.confirm !== true) {
					return json({ error: "invalid" }, 400);
				}
				return json(await deleteAtCj(body.paymentId));
			default:
				return json({ error: "invalid" }, 400);
		}
	});
}

/**
 * The payments an order action names, once its body is valid: null for
 * "attention" or a body the action itself refuses as invalid.
 */
function namedPayments(body: Record<string, unknown>): string[] | null {
	switch (body.action) {
		case "retry":
		case "delete_at_cj":
			return isPaymentId(body.paymentId) ? [body.paymentId] : null;
		case "post_tracking":
		case "browser_batch":
			return paymentIds(body.paymentIds);
		case "browser_tracking": {
			if (!Array.isArray(body.items)) return null;
			const ids = body.items.map((entry) =>
				typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>).paymentId : null,
			);
			return paymentIds(ids);
		}
		default:
			return null;
	}
}

/**
 * POST /api/admin/refund {paymentId}: a full refund of one of the store's
 * payments, then its unpaid CJ order deleted (the Whop refund only, while
 * Whop Fulfillment sends the orders). Asked for by the Orders tab's payment
 * elements, which never refund on their own.
 */
export function handleRefund(request: Request): Promise<Response> {
	return ownerOnly(request, async () => {
		const body = await jsonBody(request);
		if (!body || !isPaymentId(body.paymentId) || body.confirm !== true) {
			return json({ error: "invalid" }, 400);
		}
		return json(await refundOrder(body.paymentId));
	});
}

/**
 * POST /api/admin/hub {action, ...}: the Setup and Money tabs
 * (hub.server.ts).
 * - {action: "setup"}: the live checklist.
 * - {action: "token", purpose: "orders" | "money" | "setup"}: a short-lived
 *   token for that tab's Whop elements, read scopes only (plus starting the
 *   owner's own identity check on Setup).
 * - {action: "money"}: CJ's wallet.
 */
export function handleHub(request: Request): Promise<Response> {
	return ownerOnly(request, async () => {
		const body = await jsonBody(request);
		if (!body || typeof body.action !== "string") return json({ error: "invalid" }, 400);
		switch (body.action) {
			case "setup": {
				// shop: the owner looking in lets buyers order more than one of
				// every option (src/shop/quantities.server.ts), after the answer.
				const after = await afterAnswerRunner();
				after("Allowing more than one of each option", async () => {
					await allowQuantities(storefrontAccountId());
				});
				return json(await setupReport(request));
			}
			case "token": {
				if (!isTokenPurpose(body.purpose)) return json({ error: "invalid" }, 400);
				const token = await elementToken(body.purpose);
				return token ? json(token) : json({ error: "whop_refused" }, 502);
			}
			case "money":
				return json({ cj: await cjWallet(), payMode: dropshipSettings().payMode });
			default:
				return json({ error: "invalid" }, 400);
		}
	});
}
