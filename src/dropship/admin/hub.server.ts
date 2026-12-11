import { WhopError } from "@whop/sdk";
import { supportEmail } from "../../custom/store";
import { STORE_CONFIG } from "../../custom/store.config";
import { storefrontAccountId, whopClient } from "../../whop.server";
import { dropshipSettings } from "../config.server";
import { orderSender, storeSendsOrders } from "../order-sender";
import { orderWebhookHealth } from "../order-webhook.server";
import { publicOrigin, storeAddresses } from "../store-app.server";
import { cjWebhookState } from "../suppliers/cj/connect.server";
import { cjConnection, cjKeySecret, cjOpenId } from "../suppliers/cj/connection.server";
import { readMapping } from "../suppliers/mapping";
import { firstOrders, packLines } from "../whop-fulfillment.server";
import type { ElementToken, SetupItem, SetupReport, TokenPurpose } from "./hub-shared";

// The hub's Setup tab and the tokens its Whop elements read with
// (/api/admin/hub). Owner only: every function here runs behind
// gate.server.ts `ownerOnly`.
//
// The tab turns the checklist into the first-run guide (hub-shared.ts
// `setupGuide`): Connect CJ, add the product, publish the policies, the
// test order (a paid order for the current hero, in either mode) and its
// tracking on Whop (the order went all the way through).
//
// With Whop Fulfillment sending the orders (order-sender.ts), the checklist
// adds its steps after the CJ and product lines: install it (the owner's
// step, never shown done), the test order (a paid order for the current
// hero), the lines to confirm in its Map products
// (whop-fulfillment.server.ts, which never holds the page up on CJ),
// paying CJ in MyCJ (the owner's step) and the first tracking on Whop.
//
// Element tokens: the store's own key can charge, refund and delete, so the
// elements never get it. Each tab gets a short-lived token from
// POST /access_tokens, minted on that key for the store's account with only
// the scopes its elements read with, and an expiry an hour out. The scope
// list is never empty: an empty one would inherit everything the key holds.
//
// UNTESTED against a live store: the access token mint, the payment method
// domain read, and the elements reading with these scopes.

const READS = { timeoutInSeconds: 5, maxRetries: 1 };
const WRITES = { timeoutInSeconds: 8, maxRetries: 1 };
const DAY_MS = 24 * 60 * 60_000;
const FRESH_DAYS = 30;
export const TOKEN_MS = 60 * 60_000;

/**
 * Each tab's scopes. Orders: Whop's payments table and payment detail, with
 * the tracking column, product and variant names and the buyer's email
 * (`member:email:read`, for support). Money: the balance and its
 * breakdown. Setup: Whop's required-actions banners, which can start the
 * owner's own identity verification (`identity:write`).
 */
export const TOKEN_SCOPES: Record<TokenPurpose, readonly string[]> = {
	orders: [
		"payment:basic:read",
		"shipment:basic:read",
		"access_pass:basic:read",
		"plan:basic:read",
		"member:email:read",
	],
	money: ["company:balance:read"],
	setup: ["payout:account:read", "identity:write"],
};

export function isTokenPurpose(value: unknown): value is TokenPurpose {
	return value === "orders" || value === "money" || value === "setup";
}

/** A short-lived element token for one tab, or null when Whop refused. */
export async function elementToken(
	purpose: TokenPurpose,
	now = Date.now(),
): Promise<ElementToken | null> {
	const scopes = [...TOKEN_SCOPES[purpose]];
	if (scopes.length === 0) return null;
	const accountId = storefrontAccountId();
	try {
		const minted = await whopClient(WRITES).accessTokens.create({
			account_id: accountId,
			scoped_actions: scopes,
			expires_at: new Date(now + TOKEN_MS).toISOString(),
		});
		return { token: minted.token, expiresAt: minted.expires_at, accountId };
	} catch (failure) {
		console.error(
			`[dropship] Minting the ${purpose} element token failed (${failure instanceof WhopError ? (failure.statusCode ?? "no answer") : "no answer"}).`,
		);
		return null;
	}
}

function item(
	id: SetupItem["id"],
	state: SetupItem["state"],
	code: string,
	counts?: SetupItem["counts"],
): SetupItem {
	return { id, state, code, ...(counts ? { counts } : {}) };
}

function cjItem(now: number): SetupItem {
	const connection = cjConnection(now);
	if (connection.state === "missing") {
		return cjKeySecret() !== null
			? item("cj_connected", "todo", "key_waiting")
			: item("cj_connected", "todo", "missing");
	}
	if (connection.state === "expired") return item("cj_connected", "todo", "expired");
	const ends = Date.parse(connection.expiresAt ?? "");
	if (!Number.isFinite(ends)) return item("cj_connected", "ok", "connected_undated");
	const days = Math.max(0, Math.floor((ends - now) / DAY_MS));
	return days > FRESH_DAYS
		? item("cj_connected", "ok", "connected", { days })
		: item("cj_connected", "todo", "expiring", { days });
}

async function heroItem(accountId: string): Promise<SetupItem> {
	try {
		const client = whopClient(READS);
		const heroes = await client.products.list({
			account_id: accountId,
			visibilities: ["visible"],
			labels: [STORE_CONFIG.heroLabel.toLowerCase()],
			first: 1,
		});
		const hero = heroes.data[0];
		if (!hero) return item("hero_ready", "todo", "no_hero");
		// The selling gate's rule (selling.server.ts): every visible option
		// CJ-mapped, with real stock.
		const variants = await client.variants.list({
			account_id: accountId,
			product_ids: [hero.id],
			visibilities: ["visible"],
			first: 100,
		});
		const total = variants.data.length;
		if (total === 0) return item("hero_ready", "todo", "no_options");
		const done = variants.data.filter(
			(variant) => !variant.unlimited_stock && readMapping(variant.internal_notes).ok,
		).length;
		return done === total && !variants.response.page_info.has_next_page
			? item("hero_ready", "ok", "ready", { total })
			: item("hero_ready", "todo", "partly", { done, total });
	} catch {
		console.error("[dropship] Setup: reading the hero product failed.");
		return item("hero_ready", "unknown", "unread");
	}
}

async function applePayItem(accountId: string, origin: string | null): Promise<SetupItem> {
	if (!origin) return item("apple_pay", "unknown", "local");
	const hostname = new URL(origin).hostname;
	try {
		const domains = await whopClient(READS).paymentMethodDomains.list({
			account_id: accountId,
			hostname,
			provider: "apple",
			first: 10,
		});
		const mine = domains.data.filter((domain) => domain.hostname.toLowerCase() === hostname);
		if (mine.some((domain) => domain.status === "verified")) return item("apple_pay", "ok", "verified");
		return mine.length > 0
			? item("apple_pay", "todo", "pending")
			: item("apple_pay", "todo", "not_registered");
	} catch {
		console.error("[dropship] Setup: reading the Apple Pay domain failed.");
		return item("apple_pay", "unknown", "unread");
	}
}

/**
 * Whop Fulfillment's lines, after the CJ and product lines: what the owner
 * does there, and what the store can see of it.
 */
async function whopFulfillmentItems(now: number): Promise<SetupItem[]> {
	const [orders, packs] = await Promise.all([firstOrders(), packLines(now)]);
	const known = (id: SetupItem["id"], value: boolean | null, done: string, not: string) =>
		value === null ? item(id, "unknown", "unread") : value ? item(id, "ok", done) : item(id, "todo", not);
	return [
		item("wf_install", "manual", "install"),
		known("test_order", orders.paid, "placed", "none"),
		packs.state === "ok"
			? { ...item("wf_mapping", "manual", "map"), lines: packs.lines }
			: item("wf_mapping", packs.state === "unread" ? "unknown" : "todo", packs.state),
		item("cj_paid", "manual", "pay"),
		known("first_tracking", orders.tracked, "tracked", "none"),
	];
}

/** The Setup tab's checklist, live. Reads only. */
export async function setupReport(request: Request, now = Date.now()): Promise<SetupReport> {
	const accountId = storefrontAccountId();
	const addresses = await storeAddresses(request);
	const origin = publicOrigin(request, addresses);
	const storeSends = storeSendsOrders();
	const [webhook, hero, applePay, account, whopFulfillment, testOrder] = await Promise.all([
		orderWebhookHealth(addresses),
		heroItem(accountId),
		applePayItem(accountId, origin),
		whopClient(READS)
			.accounts.retrieve({ id: accountId })
			.catch(() => {
				console.error("[dropship] Setup: reading the store's account failed.");
				return null;
			}),
		storeSends ? Promise.resolve([]) : whopFulfillmentItems(now),
		// With the store's own sender: a paid store order (of the hero or its
		// add-on), and its tracking on Whop (it went all the way through CJ).
		// A paid order alone may still be held under Needs attention.
		storeSends
			? firstOrders({ withAddOn: true }).then(({ paid, tracked }) => [
					paid === null
						? item("test_order", "unknown", "unread")
						: paid
							? item("test_order", "ok", "paid_store")
							: item("test_order", "todo", "none_store"),
					tracked === null
						? item("first_tracking", "unknown", "unread")
						: tracked
							? item("first_tracking", "ok", "tracked_store")
							: item("first_tracking", "todo", "none_store"),
				])
			: Promise.resolve([]),
	]);
	const cj = cjItem(now);
	const pushes = origin ? cjWebhookState(origin) : null;
	const cjWebhooks: SetupItem =
		cj.code === "missing" || cj.code === "key_waiting" || cj.code === "expired"
			? item("cj_webhooks", "todo", "missing")
			: !origin
				? item("cj_webhooks", "unknown", "local")
				: !cjOpenId()
					? item("cj_webhooks", "todo", "no_open_id")
					: pushes === "registered"
						? item("cj_webhooks", "ok", storeSends ? "registered" : "registered_stock")
						: item(
								"cj_webhooks",
								"todo",
								pushes === "orders_off" || pushes === "unknown" ? pushes : "not_registered",
							);
	const policies: SetupItem = !account
		? item("policies", "unknown", "unread")
		: [account.return_policy, account.privacy_policy, account.terms_of_service, account.shipping_policy].every(
					(file) => Boolean(file?.url),
				)
			? item("policies", "ok", "published")
			: item("policies", "todo", "not_published");
	return {
		items: [
			cj,
			webhook === "ok"
				? item("order_webhook", "ok", storeSends ? "ok" : "ok_listening")
				: item(
						"order_webhook",
						webhook === "whop_unreachable" ? "unknown" : "todo",
						webhook,
					),
			cjWebhooks,
			hero,
			...testOrder,
			...whopFulfillment,
			policies,
			applePay,
			supportEmail()
				? item("support_email", "ok", "set")
				: item("support_email", "todo", "unset"),
		],
		origin,
		accountId,
		businessName: (STORE_CONFIG.name || account?.title || "").trim() || null,
		sender: orderSender(),
		autoPay: storeSends && dropshipSettings().payMode === "auto_pay",
	};
}
