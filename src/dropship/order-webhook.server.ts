import { WhopError } from "@whop/sdk";
import { API_VERSION_DATE } from "../api-version";
import { storefrontAccountId, whopClient } from "../whop.server";
import { saveSecrets, type StoreAddresses, storeAppAddresses } from "./store-app.server";

// The order webhook: Whop's deliveries of paid orders and refunds to
// /api/webhooks/whop (whop-webhook.server.ts).
//
// Deploy mirrors the blueprint's webhook into every copy, pinned to the same
// API version, and saves its secret as WHOP_WEBHOOK_SECRET. A copy made any
// other way has none, and a webhook Whop switched off after days of failures
// stays off. So Connect CJ checks it (`ensureOrderWebhook`) and
// /api/setup-status reports it (`orderWebhookHealth`).
//
// Which webhook is the store's: one on the store's account whose URL is
// /api/webhooks/whop on one of the store's own hosts. When the store made it
// itself, its id is saved as WHOP_WEBHOOK_ID; a Deploy-made one is the only
// such webhook. Whop shows a webhook's secret only when it's created, so a
// webhook whose secret the store doesn't hold is replaced, never guessed at.
//
// With the store's own sender, this webhook is the only way a paid order
// reaches the store, so the selling gate (selling.server.ts) asks
// `orderWebhookReady` too: the store doesn't sell without it.

export const ORDER_WEBHOOK_PATH = "/api/webhooks/whop";

const ORDER_EVENTS = [
	"payment.succeeded",
	"refund.created",
	"refund.updated",
	"dispute.created",
	"dispute.updated",
	"dispute_alert.created",
	"resolution_center_case.created",
	"shipment.created",
	"shipment.updated",
] as const;
type OrderEvent = (typeof ORDER_EVENTS)[number];
// refund.updated: a refund created pending, or one of several partial
// refunds, reaches the full amount only on a later update.
const NEEDED_EVENTS: readonly OrderEvent[] = [
	"payment.succeeded",
	"refund.created",
	"refund.updated",
];

const READS = { timeoutInSeconds: 4, maxRetries: 1 };
const WRITES = { timeoutInSeconds: 10, maxRetries: 0 };

type Hook = {
	id: string;
	enabled: boolean;
	events: string[];
	pinned: string | null;
};

function env(name: string): string | null {
	const value = process.env[name]?.trim();
	return value ? value : null;
}

function isOrderHook(url: string, hosts: ReadonlySet<string>): boolean {
	try {
		const parsed = new URL(url);
		return (
			parsed.protocol === "https:" &&
			parsed.pathname.replace(/\/+$/, "") === ORDER_WEBHOOK_PATH &&
			hosts.has(parsed.host.toLowerCase())
		);
	} catch {
		return false;
	}
}

/** The account's webhooks that deliver to this store's order route. */
async function orderHooks(addresses: StoreAddresses, reads = READS): Promise<Hook[]> {
	const hosts = new Set(addresses.hosts);
	// An account has a handful of webhooks; the first 100 hold them all.
	const page = await whopClient(reads).webhooks.list({
		account_id: storefrontAccountId(),
		include_app_webhooks: true,
		first: 100,
	});
	return page.data
		.filter((hook) => isOrderHook(hook.url, hosts))
		.map((hook) => ({
			id: hook.id,
			enabled: hook.enabled,
			events: hook.events,
			pinned: hook.api_version_date,
		}));
}

// The webhook this isolate just made and saved the secret of. A saved secret
// takes up to a minute to reach every isolate, so until then this one knows
// better than its environment.
let madeHere: { id: string; at: number } | null = null;
const MADE_MEMORY_MS = 2 * 60_000;

function recentlyMade(): string | null {
	return madeHere && Date.now() - madeHere.at < MADE_MEMORY_MS ? madeHere.id : null;
}

function secretHeld(): boolean {
	return recentlyMade() !== null || env("WHOP_WEBHOOK_SECRET") !== null;
}

function ours(hooks: Hook[]): Hook | null | "several" {
	const savedId = recentlyMade() ?? env("WHOP_WEBHOOK_ID");
	if (savedId) return hooks.find((hook) => hook.id === savedId) ?? null;
	if (hooks.length > 1) return "several";
	return hooks[0] ?? null;
}

function missingEvents(hook: Hook): OrderEvent[] {
	return NEEDED_EVENTS.filter((event) => !hook.events.includes(event));
}

export type OrderWebhookCode =
	| "ok"
	| "missing"
	| "disabled"
	| "no_secret"
	| "not_pinned"
	| "missing_events"
	| "several"
	| "whop_refused"
	| "whop_unreachable";

function whopFailure(failure: unknown, create = false): "whop_refused" | "whop_unreachable" {
	const code = failure instanceof WhopError ? (failure.statusCode ?? null) : null;
	console.error(`[dropship] The order webhook check failed (${code ?? "no answer"}).`);
	if (code === 401 || code === 403) return "whop_refused";
	// A create Whop said no to (400, 404, 422) fails the same way every try.
	return create && code !== null && code >= 400 && code < 500 && code !== 408 && code !== 429
		? "whop_refused"
		: "whop_unreachable";
}

/** Read only: is the store's order webhook on, pinned, complete and verifiable? */
export async function orderWebhookHealth(
	addresses: StoreAddresses,
	reads = READS,
	now = Date.now(),
): Promise<OrderWebhookCode> {
	return (await readHealth(addresses, reads, now)).code;
}

/** The health code, and the selling gate's answer from the same list. */
async function readHealth(
	addresses: StoreAddresses,
	reads: typeof READS,
	now: number,
): Promise<{ code: OrderWebhookCode; delivers: boolean }> {
	let hooks: Hook[];
	try {
		hooks = await orderHooks(addresses, reads);
	} catch (failure) {
		return { code: whopFailure(failure), delivers: false };
	}
	const delivers = deliversPaidOrders(hooks);
	// Every answer Whop gave counts for the selling gate too.
	remember(delivers, now);
	return { code: healthOf(hooks), delivers };
}

/**
 * The selling gate's rule: a paid order reaches the store and verifies. One
 * webhook of the store's, its secret held, on, with payment.succeeded. Not
 * pinned to the store's API version, or missing a refund event, it still
 * delivers paid orders (the handler reads only the payment's id, then the
 * payment itself): health reports those for "Run the checks", but they
 * don't close the store.
 */
function deliversPaidOrders(hooks: Hook[]): boolean {
	const hook = ours(hooks);
	return hook !== null && hook !== "several" && secretHeld() && hook.enabled && hook.events.includes("payment.succeeded");
}

function healthOf(hooks: Hook[]): OrderWebhookCode {
	const hook = ours(hooks);
	if (hook === "several") return "several";
	if (!hook) return "missing";
	if (!secretHeld()) return "no_secret";
	if (!hook.enabled) return "disabled";
	if (missingEvents(hook).length > 0) return "missing_events";
	if (hook.pinned !== API_VERSION_DATE) return "not_pinned";
	return "ok";
}

// --- The selling gate's answer ---------------------------------------------------
//
// Asked on the home page and every checkout quote, so it isn't one Whop
// call per view: each isolate keeps its answer.
// - No secret saved: no delivery could be verified. Closed, Whop not asked.
// - Whop's answer (`deliversPaidOrders`): a good one is kept GATE_OK_MS, a
//   bad one (missing, off, no payment.succeeded, several) GATE_NOT_OK_MS, so
//   a fix on /admin/connect opens the store within seconds. Not pinned, or
//   missing a refund event, stays open: paid orders still arrive. Connect's
//   own fix, and every other check of the webhook (setup-status, the hub),
//   update it.
// - The app's addresses and the webhook list are read with GATE_READS, so
//   the checkout's sale check isn't held up by Whop's slower reads.
// - No answer (Whop down or refusing the read, or the app's addresses
//   unread): the last answer stands for GATE_GRACE_MS, so one failed check
//   never closes a working store. With none that recent, a store holding the
//   webhook's secret (it was set up once) stays open. Asked again after
//   GATE_RETRY_MS.

const GATE_READS = { timeoutInSeconds: 3, maxRetries: 0 };
const GATE_OK_MS = 5 * 60_000;
const GATE_NOT_OK_MS = 30_000;
const GATE_RETRY_MS = 60_000;
const GATE_GRACE_MS = 30 * 60_000;

let gateKept: { ok: boolean; until: number } | null = null;
let gateLast: { ok: boolean; at: number } | null = null;

function remember(ok: boolean, now: number): void {
	gateLast = { ok, at: now };
	gateKept = { ok, until: now + (ok ? GATE_OK_MS : GATE_NOT_OK_MS) };
}

/**
 * The selling gate (selling.server.ts): Whop's order webhook is set up, so
 * a paid order reaches the store. Read only, and asked of Whop at most every
 * few minutes per isolate (above).
 */
export async function orderWebhookReady(now = Date.now()): Promise<boolean> {
	if (!secretHeld()) return false;
	if (gateKept && gateKept.until > now) return gateKept.ok;
	const addresses = await storeAppAddresses(GATE_READS);
	const read = addresses
		? await readHealth(addresses, GATE_READS, now)
		: { code: "whop_unreachable" as const, delivers: false };
	if (read.code !== "whop_unreachable" && read.code !== "whop_refused") return read.delivers;
	const ok = gateLast && now - gateLast.at <= GATE_GRACE_MS ? gateLast.ok : true;
	gateKept = { ok, until: now + GATE_RETRY_MS };
	return ok;
}

export type EnsureCode =
	| "ok"
	| "updated"
	| "created"
	| "replaced"
	| "local"
	| "whop_refused"
	| "whop_unreachable"
	| "no_secret_returned"
	| "no_app_id"
	| "save_refused"
	| "save_unreachable";

export function ensureSucceeded(code: EnsureCode): boolean {
	return code === "ok" || code === "updated" || code === "created" || code === "replaced";
}

async function turnOff(hooks: Hook[]): Promise<void> {
	for (const hook of hooks) {
		if (!hook.enabled) continue;
		try {
			await whopClient(WRITES).webhooks.update({ id: hook.id, enabled: false });
		} catch (failure) {
			// It fails every delivery anyway (its secret isn't the store's), and
			// Whop switches such a webhook off on its own after 3 days.
			whopFailure(failure);
		}
	}
}

/**
 * Makes sure Whop sends this store's paid orders to it, signed with a secret
 * the store holds. Owner-gated (Connect CJ). `origin` is the https address
 * a new webhook points at; null on localhost, where nothing is created.
 *
 * - The store's webhook, with its secret saved: turned back on if Whop
 *   switched it off, pinned to the store's API version, and given
 *   payment.succeeded, refund.created and refund.updated if it lacks them.
 * - None, or one whose secret the store doesn't hold: a new one is created,
 *   pinned, its secret saved (WHOP_WEBHOOK_SECRET, WHOP_WEBHOOK_ID), and every
 *   other webhook to the store's order route turned off.
 *
 * `resourceId`: the business a new webhook is made on, named in the create
 * and checked in Whop's answer; one made anywhere else is turned off at once
 * and nothing is saved (`whop_refused`). The owner's terminal names the
 * store's (connect.server.ts `connectFromTerminal`): its Whop login has no
 * business of its own, so Whop's default could be another. On the store's
 * own key the default is the store's, and nothing is named.
 *
 * UNTESTED: not yet run against a store.
 */
export async function ensureOrderWebhook(
	addresses: StoreAddresses,
	origin: string | null,
	resourceId: string | null = null,
): Promise<EnsureCode> {
	let hooks: Hook[];
	try {
		hooks = await orderHooks(addresses);
	} catch (failure) {
		return whopFailure(failure);
	}
	const hook = ours(hooks);
	if (hook && hook !== "several" && secretHeld()) {
		const missing = missingEvents(hook);
		const change: {
			enabled?: boolean;
			api_version_date?: string;
			events?: OrderEvent[];
		} = {};
		if (!hook.enabled) change.enabled = true;
		if (hook.pinned !== API_VERSION_DATE) change.api_version_date = API_VERSION_DATE;
		if (missing.length > 0) {
			change.events = [
				...new Set([
					...hook.events.filter((event): event is OrderEvent =>
						(ORDER_EVENTS as readonly string[]).includes(event),
					),
					...missing,
				]),
			];
		}
		const others = hooks.filter((other) => other.id !== hook.id);
		if (Object.keys(change).length === 0) {
			await turnOff(others);
			remember(true, Date.now());
			return "ok";
		}
		try {
			await whopClient(WRITES).webhooks.update({ id: hook.id, ...change });
		} catch (failure) {
			return whopFailure(failure);
		}
		await turnOff(others);
		remember(true, Date.now());
		return "updated";
	}

	if (!origin) return "local";
	let created: { id: string; secret: string | null; on: string | null };
	try {
		const webhook = await whopClient(WRITES).webhooks.create({
			...(resourceId ? { resource_id: resourceId } : {}),
			url: `${origin}${ORDER_WEBHOOK_PATH}`,
			events: [...ORDER_EVENTS],
			// Pinned: the store reads deliveries in this version's shape. The
			// SDK also sends it as the Api-Version-Date header.
			api_version_date: API_VERSION_DATE,
			enabled: true,
		});
		created = { id: webhook.id, secret: webhook.webhook_secret, on: webhook.resource_id ?? null };
	} catch (failure) {
		return whopFailure(failure, true);
	}
	if (resourceId && created.on !== resourceId) {
		console.error("[dropship] Whop made the order webhook on another business: turned it off.");
		await turnOff([{ id: created.id, enabled: true, events: [], pinned: null }]);
		return "whop_refused";
	}
	if (!created.secret) {
		await turnOff([{ id: created.id, enabled: true, events: [], pinned: null }]);
		return "no_secret_returned";
	}
	const saved = await saveSecrets({
		WHOP_WEBHOOK_SECRET: created.secret,
		WHOP_WEBHOOK_ID: created.id,
	});
	if (saved !== "saved") {
		// Without its secret saved, every delivery would fail: off it goes,
		// and the next check makes another.
		await turnOff([{ id: created.id, enabled: true, events: [], pinned: null }]);
		return saved;
	}
	madeHere = { id: created.id, at: Date.now() };
	remember(true, Date.now());
	await turnOff(hooks);
	return hooks.length > 0 ? "replaced" : "created";
}
