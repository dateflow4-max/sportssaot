import {
	CjAuthError,
	CjClient,
	CjError,
	CjThrottleError,
	type CjToken,
	cjTransient,
	type CjWebhookTopic,
	getAccessToken,
} from "./client";
import {
	cjConnection,
	cjKeySecret,
	cjOpenId,
	cjWebhookTopics,
	cjWebhookUrl,
} from "./connection.server";
import { CJ_WEBHOOK_PATH } from "./push.server";
import { hasWhopWebhookSecret } from "../../config.server";
import { readStore } from "../../import/store-read.server";
import { storeSendsOrders } from "../../order-sender";
import { hasSigningKey } from "../../server-key.server";
import {
	ensureOrderWebhook,
	ensureSucceeded,
	orderWebhookHealth,
} from "../../order-webhook.server";
import {
	ensureLiveSigningKey,
	ensureSignInSettings,
	ensureSigningKey,
	publicOrigin,
	type SaveResult,
	type SignInSettingsResult,
	type SigningKeyResult,
	type StoreAddresses,
	saveSecrets,
	storeAddresses,
} from "../../store-app.server";
import { CALLBACK_PATH } from "../../admin/oauth.server";
import { storefrontAccountId } from "../../../whop.server";
import type {
	ConnectReport,
	ConnectStep,
	ConnectStepId,
	ConnectStepState,
} from "../../admin/shared";

// Connect CJ (/admin/connect, through /api/admin/connect). Owner only: every
// function here runs behind gate.server.ts `ownerOnly`.
//
// 1. CJ accepts the key: the store's server trades the owner's CJ API key
//    for an access token (getAccessToken). If CJ doesn't answer the server
//    (busy, or refusing whop.site's shared addresses), the page may trade the
//    key in the owner's own browser instead (CJ allows calls from browsers)
//    and send only the token, which the server checks with getBalance.
// 2. Saved: CJ_ACCESS_TOKEN, CJ_TOKEN_EXPIRES_AT and CJ_OPEN_ID become app
//    secrets (store-app.server.ts `saveSecrets`). A CJ_API_KEY secret, if
//    any, is deleted in the same call.
// 3. CJ's pushes: webhook/set points the topics the store uses at
//    /api/webhooks/cj (`cjTopicsWanted`: stock and product with Whop
//    Fulfillment sending the orders, plus order and logistics with the
//    store's own sender). CJ probes the URL and needs a 200 within 3
//    seconds, which that route always answers. CJ keeps one URL per topic
//    per CJ account, so one CJ account serves one store. CJ also switches a
//    topic off by itself after two hours below 80% success; "Run the checks
//    again" re-registers it. Then the store's mapped CJ products are
//    subscribed to CJ's stock and product messages (an import that ran
//    before Connect, like `bun run import`, couldn't subscribe them yet).
// 4. Whop's order webhook: checked, and repaired or created
//    (order-webhook.server.ts `ensureOrderWebhook`). With Whop Fulfillment
//    sending the orders the store only answers it, but it's kept working, so
//    a switch to the store's own sender works at once.
// 5. The store's signing key (server-key.server.ts): made and saved as the
//    STORE_SIGNING_KEY secret when the store has none
//    (store-app.server.ts `ensureSigningKey`). Not a CJ step: checkout signs
//    the store's marker on every charge with it, and refuses payments
//    without it. A key CJ accepted, "Run the checks again" and the
//    terminal make it if needed; the status read only says whether it's
//    there.
// 6. The owner's terminal only: Sign in with Whop's settings on the store's
//    app (store-app.server.ts `ensureSignInSettings`): a public client, and
//    the store's callback address among its redirect URIs. An app made with
//    the CLI or the dashboard has neither, and Whop then refuses the
//    owner's sign-in. The page needs no such step: the owner signed in.
//
// The CJ API key is never kept. CJ's access token lasts 180 days; so does
// its refresh token, from the same moment, so keeping the refresh token
// wouldn't outlive the access token, and keeping the key (which never
// expires and opens the whole CJ account) would be a far bigger thing to
// lose than one more paste every six months. The hub and /api/setup-status
// warn when fewer than 30 days are left (`cjTokenFresh`), and the owner
// pastes the key again.
//
// Whop AI's secret card: the owner can save the key as a CJ_API_KEY app
// secret instead of pasting it here. /admin/connect sees it waiting
// (`keyWaiting`) and finishes on its own when the owner opens it: the key is
// traded, the token saved and the CJ_API_KEY secret deleted.
//
// The owner's terminal: `bun run import` runs the same steps after an
// import (`connectFromTerminal`), with the token that run holds in memory,
// so a coding agent sets the store up with one command. This page stays the
// path for Whop AI, and the fallback.
//
// Answers carry step states and fixed codes only (shared.ts), never a key,
// a token, an id or a message from CJ or Whop.

const KEY_SHAPE = /^CJ\d*@api@[A-Za-z0-9]{8,200}$/;

/** A value shaped like a CJ API key ("CJ1234567@api@..."); says nothing about whether CJ takes it. */
export function looksLikeCjKey(value: string): boolean {
	return KEY_SHAPE.test(value.trim());
}
// CJ's access tokens carry "@" and ":" (an "API@CJ…@CJ:" prefix before a
// JWT), so the shape allows them; seen live Oct 16, 2026.
const TOKEN_SHAPE = /^[A-Za-z0-9@:._+/=-]{16,1024}$/;
const OPEN_ID = /^\d{1,30}$/;
const CJ_CALL_MS = 10_000;
const DAY_MS = 24 * 60 * 60_000;

// A few key checks at a time, so a stuck page can't keep asking CJ (which
// throttles token requests per key).
const ATTEMPT_WINDOW_MS = 10 * 60_000;
const ATTEMPTS_PER_WINDOW = 10;
let attempts: number[] = [];

function allowAttempt(now = Date.now()): boolean {
	attempts = attempts.filter((at) => now - at < ATTEMPT_WINDOW_MS);
	if (attempts.length >= ATTEMPTS_PER_WINDOW) return false;
	attempts.push(now);
	return true;
}

// Secrets just saved take about a second (up to a minute elsewhere) to reach
// the store's environment, so this isolate remembers what it saved: never
// the values, only that they were saved and where CJ was pointed.
let savedHere: { at: number; expiresAt: string | null; openId: boolean } | null = null;
let cjWebhookHere: { url: string; topics: CjWebhookTopic[] } | null = null;
const SAVED_MEMORY_MS = 2 * 60_000;
// CJ_API_KEY secrets this isolate already tried (their SHA-256), so a
// deleted secret still in the environment isn't traded again and again.
const triedKeys = new Set<string>();

async function digest(text: string): Promise<string> {
	const bytes = new Uint8Array(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
	);
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function keyWaiting(): Promise<boolean> {
	const key = cjKeySecret();
	return key !== null && !triedKeys.has(await digest(key.trim()));
}

function step(id: ConnectStepId, state: ConnectStepState, code: string): ConnectStep {
	return { id, state, code };
}

const ORDER: ConnectStepId[] = ["key", "save", "cj_webhooks", "order_webhook", "signing_key"];
// The owner's terminal adds Sign in with Whop's settings.
const TERMINAL_ORDER: ConnectStepId[] = [...ORDER, "sign_in"];

/** Step 5, from what making sure of the signing key answered. */
function signingStep(result: SigningKeyResult): ConnectStep {
	if (result === "ready") return step("signing_key", "ok", "signing_ready");
	if (result === "made") return step("signing_key", "ok", "signing_made");
	return step("signing_key", "failed", result === "no_store_key" ? "signing_unavailable" : result);
}

/** Step 6 (the terminal's), from what setting the app's sign-in answered. */
function signInStep(result: SignInSettingsResult): ConnectStep {
	if (result === "ready") return step("sign_in", "ok", "sign_in_ready");
	if (result === "fixed") return step("sign_in", "ok", "sign_in_fixed");
	if (result === "unread") return step("sign_in", "failed", "sign_in_unread");
	if (result === "refused") return step("sign_in", "failed", "sign_in_refused");
	if (result === "no_app_id") return step("sign_in", "failed", "no_app_id");
	return step("sign_in", "failed", "sign_in_unreachable");
}

function report(
	steps: Partial<Record<ConnectStepId, ConnectStep>>,
	extras: { daysLeft: number | null; keyWaiting: boolean; tryBrowser?: true },
	order: ConnectStepId[] = ORDER,
): ConnectReport {
	return {
		steps: order.map((id) => steps[id] ?? step(id, "skipped", "skipped")),
		daysLeft: extras.daysLeft,
		keyWaiting: extras.keyWaiting,
		...(extras.tryBrowser ? { tryBrowser: true as const } : {}),
	};
}

function normalizedExpiry(value: string | null): string | null {
	if (!value || value.length > 64) return null;
	const time = Date.parse(value);
	return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function daysLeft(expiresAt: string | null, now = Date.now()): number | null {
	const time = expiresAt ? Date.parse(expiresAt) : Number.NaN;
	return Number.isFinite(time) ? Math.max(0, Math.floor((time - now) / DAY_MS)) : null;
}

/** The connection as the environment (or this isolate's last save) has it. */
function currentConnection(now = Date.now()): {
	state: "connected" | "expired" | "missing";
	expiresAt: string | null;
	openId: boolean;
} {
	const connection = cjConnection(now);
	if (connection.state === "connected") {
		return { state: "connected", expiresAt: connection.expiresAt, openId: cjOpenId() !== null };
	}
	if (savedHere && now - savedHere.at < SAVED_MEMORY_MS) {
		return { state: "connected", expiresAt: savedHere.expiresAt, openId: savedHere.openId };
	}
	return connection.state === "expired"
		? { state: "expired", expiresAt: connection.expiresAt, openId: cjOpenId() !== null }
		: { state: "missing", expiresAt: null, openId: false };
}

async function orderStep(
	addresses: StoreAddresses,
	origin: string | null,
	repair: boolean,
	resourceId: string | null = null,
): Promise<ConnectStep> {
	if (repair) {
		const code = await ensureOrderWebhook(addresses, origin, resourceId);
		return step(
			"order_webhook",
			ensureSucceeded(code) ? "ok" : code === "local" ? "skipped" : "failed",
			code,
		);
	}
	const code = await orderWebhookHealth(addresses);
	return step("order_webhook", code === "ok" ? "ok" : "failed", code);
}

/**
 * Subscribes the hero's and add-on's CJ products to CJ's stock and product
 * messages, now that they have somewhere to go. Best effort: the importer
 * subscribes them too, and a failure here only delays stock updates.
 * UNTESTED live.
 */
async function subscribeStoreProducts(token: string): Promise<void> {
	try {
		const store = await readStore();
		const pids = [...new Set([...(store.hero?.pids ?? []), ...(store.addOn?.pids ?? [])])];
		if (pids.length === 0) return;
		await new CjClient({ token, timeoutMs: CJ_CALL_MS }).subscribeProducts(pids.slice(0, 100));
	} catch (failure) {
		console.error(
			`[dropship] Subscribing the store's products to CJ's stock messages failed (${failure instanceof CjError ? (failure.code ?? failure.status ?? "no answer") : "no answer"}).`,
		);
	}
}

/**
 * The CJ topics the store turns on at its own address, by who sends the
 * orders (order-sender.ts).
 *
 * - The store's own sender: order and logistics (tracking), stock and
 *   product.
 * - Whop Fulfillment: stock and product only. Product stays on because CJ's
 *   product subscription, which the stock pushes ride on, refuses while
 *   product messages are off (CJ's 1606010).
 *
 * CJ's webhook/set wants all four of order, logistics, stock and product
 * in every call, and CJ has no call that reads the current settings, so the
 * store can't leave a topic as it is: one it doesn't turn on is sent as
 * CANCEL (client.ts `webhookSet`). With Whop Fulfillment, order and
 * logistics are cancelled: Whop Fulfillment reads tracking by polling CJ
 * and posts it to Whop itself, and the store would ignore those pushes
 * anyway. The cost: if Whop Fulfillment, or any other app on the same CJ
 * account, had its own address registered for those two topics, this
 * switches it off. Turning them on here instead would take them over just
 * the same, so no choice leaves them untouched.
 */
export function cjTopicsWanted(): CjWebhookTopic[] {
	return storeSendsOrders() ? ["order", "logistics", "stock", "product"] : ["stock", "product"];
}

/**
 * Where CJ's pushes stand for this store's address: registered for every
 * topic the order sender needs, pointed elsewhere, never registered,
 * registered without the order topics the store's own sender needs (Connect
 * last ran with Whop Fulfillment sending), or unknown (no topics saved:
 * run the checks again).
 */
export function cjWebhookState(
	origin: string,
): "registered" | "elsewhere" | "not_registered" | "orders_off" | "unknown" {
	const registered = cjWebhookHere?.url ?? cjWebhookUrl();
	if (!registered) return "not_registered";
	if (registered !== `${origin}${CJ_WEBHOOK_PATH}`) return "elsewhere";
	const on = cjWebhookHere?.topics ?? cjWebhookTopics();
	if (!on) return "unknown";
	return cjTopicsWanted().every((topic) => on.includes(topic)) ? "registered" : "orders_off";
}

async function registerCjWebhooks(
	token: string,
	hasOpenId: boolean,
	origin: string | null,
): Promise<ConnectStep> {
	if (!origin) return step("cj_webhooks", "skipped", "local");
	const url = `${origin}${CJ_WEBHOOK_PATH}`;
	const topics = cjTopicsWanted();
	try {
		await new CjClient({ token, timeoutMs: CJ_CALL_MS }).webhookSet(
			url,
			Object.fromEntries(topics.map((topic) => [topic, true])),
		);
	} catch (failure) {
		console.error(
			`[dropship] Registering CJ's webhooks failed (${failure instanceof CjError ? (failure.code ?? failure.status ?? "no answer") : "no answer"}).`,
		);
		if (failure instanceof CjThrottleError) return step("cj_webhooks", "failed", "busy");
		if (cjTransient(failure)) return step("cj_webhooks", "failed", "unreachable");
		if (failure instanceof CjAuthError) return step("cj_webhooks", "failed", "token_refused");
		// CJ's probe of the URL failed, or CJ refused the URL.
		return step("cj_webhooks", "failed", "url_refused");
	}
	cjWebhookHere = { url, topics };
	// Only so the hub can tell it's registered: CJ has no call that says. A
	// save that failed leaves the saved topics stale, so the step fails and
	// the owner runs the checks again.
	const saved = await saveSecrets({ CJ_WEBHOOK_URL: url, CJ_WEBHOOK_TOPICS: topics.join(",") });
	await subscribeStoreProducts(token);
	if (saved !== "saved") return step("cj_webhooks", "failed", saved);
	if (!hasOpenId) return step("cj_webhooks", "failed", "no_open_id");
	return step("cj_webhooks", "ok", "registered");
}

/** Every step as it stands now. Reads only. */
export async function connectStatus(request: Request): Promise<ConnectReport> {
	const now = Date.now();
	const connection = currentConnection(now);
	const steps: Partial<Record<ConnectStepId, ConnectStep>> = {
		signing_key: (await hasSigningKey())
			? step("signing_key", "ok", "signing_ready")
			: step("signing_key", "waiting", "signing_missing"),
	};
	if (connection.state === "connected") {
		steps.key = step("key", "ok", "connected");
		steps.save = step("save", "ok", "saved");
	} else if (connection.state === "expired") {
		steps.key = step("key", "failed", "expired");
		steps.save = step("save", "ok", "saved");
	} else {
		steps.key = step("key", "waiting", "not_connected");
		steps.save = step("save", "waiting", "not_saved");
	}
	const addresses = await storeAddresses(request);
	const origin = publicOrigin(request, addresses);
	if (connection.state !== "connected") {
		steps.cj_webhooks = step("cj_webhooks", "waiting", "no_token");
	} else if (!connection.openId) {
		steps.cj_webhooks = step("cj_webhooks", "failed", "no_open_id");
	} else if (!origin) {
		steps.cj_webhooks = step("cj_webhooks", "skipped", "local");
	} else {
		const state = cjWebhookState(origin);
		steps.cj_webhooks =
			state === "registered"
				? step("cj_webhooks", "ok", "registered")
				: state === "not_registered"
					? step("cj_webhooks", "waiting", "not_registered")
					: step("cj_webhooks", "failed", state);
	}
	steps.order_webhook = await orderStep(addresses, origin, false);
	return report(steps, {
		daysLeft: connection.state === "missing" ? null : daysLeft(connection.expiresAt, now),
		keyWaiting: await keyWaiting(),
	});
}

/** The current status with the key step replaced: a key that didn't work. */
async function keyFailed(
	request: Request,
	code: string,
	tryBrowser = false,
): Promise<ConnectReport> {
	const current = await connectStatus(request);
	return {
		...current,
		steps: current.steps.map((entry) =>
			entry.id === "key" ? step("key", "failed", code) : entry,
		),
		...(tryBrowser ? { tryBrowser: true as const } : {}),
	};
}

/**
 * Step 2: CJ's token saved as app secrets (CJ_ACCESS_TOKEN,
 * CJ_TOKEN_EXPIRES_AT, CJ_OPEN_ID). A key waiting as a secret is used up
 * either way: the store is now connected with the key just checked. This
 * page deletes it in the same call; the terminal (`keyAfter`) in a call of
 * its own, made only once the token is saved. `keyLeft`: that delete failed.
 */
async function saveToken(
	token: CjToken,
	keyAfter: boolean,
): Promise<{ saved: SaveResult; expiresAt: string | null; openId: string | null; keyLeft: boolean }> {
	const expiresAt = normalizedExpiry(token.expiresAt);
	const openId = token.openId && OPEN_ID.test(token.openId) ? token.openId : null;
	const secrets: Record<string, string | null> = {
		CJ_ACCESS_TOKEN: token.accessToken,
		CJ_TOKEN_EXPIRES_AT: expiresAt,
		CJ_OPEN_ID: openId,
	};
	const key = cjKeySecret() !== null;
	if (key && !keyAfter) secrets.CJ_API_KEY = null;
	const saved = await saveSecrets(secrets);
	if (saved !== "saved") return { saved, expiresAt, openId, keyLeft: key };
	savedHere = { at: Date.now(), expiresAt, openId: openId !== null };
	const keyLeft = key && keyAfter && (await saveSecrets({ CJ_API_KEY: null })) !== "saved";
	return { saved, expiresAt, openId, keyLeft };
}

/** Steps 2 to 4, with a token CJ just gave for the owner's key. */
async function finish(request: Request, token: CjToken, keyCode: string): Promise<ConnectReport> {
	const steps: Partial<Record<ConnectStepId, ConnectStep>> = {
		signing_key: signingStep(await ensureSigningKey()),
		key: step("key", "ok", keyCode),
	};
	const kept = await saveToken(token, false);
	if (kept.saved !== "saved") {
		steps.save = step("save", "failed", kept.saved);
		return report(steps, { daysLeft: null, keyWaiting: await keyWaiting() });
	}
	steps.save = step("save", "ok", "saved");
	const addresses = await storeAddresses(request);
	const origin = publicOrigin(request, addresses);
	steps.cj_webhooks = await registerCjWebhooks(token.accessToken, kept.openId !== null, origin);
	steps.order_webhook = await orderStep(addresses, origin, true);
	return report(steps, { daysLeft: daysLeft(kept.expiresAt), keyWaiting: false });
}

/**
 * The owner's CJ API key, pasted at /admin/connect (`pasted`) or saved as
 * the CJ_API_KEY secret (`secret`). Never logged, never kept, never sent
 * back.
 */
export async function connectWithKey(
	request: Request,
	rawKey: string,
	source: "pasted" | "secret",
): Promise<ConnectReport> {
	const apiKey = rawKey.trim();
	if (source === "secret") triedKeys.add(await digest(apiKey));
	if (!KEY_SHAPE.test(apiKey)) return keyFailed(request, "bad_shape");
	if (!allowAttempt()) return keyFailed(request, "too_many");
	let token: CjToken;
	try {
		token = await getAccessToken(apiKey, { timeoutMs: CJ_CALL_MS });
	} catch (failure) {
		console.error(
			`[dropship] CJ didn't accept the key (${failure instanceof CjError ? (failure.code ?? failure.status ?? "no answer") : "no answer"}).`,
		);
		if (failure instanceof CjAuthError) return keyFailed(request, "refused");
		if (cjTransient(failure)) {
			// The owner's browser can ask CJ itself: only for a key pasted
			// there, which the page still has.
			return keyFailed(
				request,
				failure instanceof CjThrottleError ? "busy" : "unreachable",
				source === "pasted",
			);
		}
		return keyFailed(request, "refused");
	}
	if (!TOKEN_SHAPE.test(token.accessToken)) return keyFailed(request, "refused");
	return finish(request, token, "accepted");
}

/**
 * A token the owner's browser got from CJ for their key, when the store's
 * server couldn't. Checked with one read (getBalance) when CJ answers the
 * server; saved unchecked when it doesn't, since it came from CJ to the
 * signed-in owner.
 */
export async function connectWithToken(
	request: Request,
	token: CjToken,
): Promise<ConnectReport> {
	if (
		!TOKEN_SHAPE.test(token.accessToken) ||
		(token.openId !== null && !OPEN_ID.test(token.openId)) ||
		(token.expiresAt !== null && normalizedExpiry(token.expiresAt) === null)
	) {
		return keyFailed(request, "refused");
	}
	if (!allowAttempt()) return keyFailed(request, "too_many");
	let code = "accepted_in_browser";
	try {
		await new CjClient({ token: token.accessToken, timeoutMs: CJ_CALL_MS }).getBalance();
	} catch (failure) {
		if (failure instanceof CjAuthError) return keyFailed(request, "refused");
		if (!cjTransient(failure)) return keyFailed(request, "refused");
		code = "accepted_unchecked";
	}
	return finish(request, token, code);
}

/** Finishes Connect with a key saved as the CJ_API_KEY secret, if one waits. */
export async function connectFromSecret(request: Request): Promise<ConnectReport> {
	const key = cjKeySecret();
	if (!key || !(await keyWaiting())) return connectStatus(request);
	return connectWithKey(request, key, "secret");
}

/**
 * "Run the checks again": points CJ's pushes at this store again with the
 * saved token, for the topics the order sender needs (CJ switches a failing
 * topic off by itself), and checks, repairs or creates Whop's order webhook.
 * Needs no key.
 */
export async function recheck(request: Request): Promise<ConnectReport> {
	const current = await connectStatus(request);
	const connection = cjConnection();
	const addresses = await storeAddresses(request);
	const origin = publicOrigin(request, addresses);
	const steps = Object.fromEntries(current.steps.map((entry) => [entry.id, entry])) as Record<
		ConnectStepId,
		ConnectStep
	>;
	steps.signing_key = signingStep(await ensureSigningKey());
	if (connection.state === "connected") {
		steps.cj_webhooks = await registerCjWebhooks(
			connection.token,
			cjOpenId() !== null,
			origin,
		);
	}
	steps.order_webhook = await orderStep(addresses, origin, true);
	return report(steps, { daysLeft: current.daysLeft, keyWaiting: current.keyWaiting });
}

/**
 * Connect CJ from the owner's terminal (scripts/import.ts, after an import or
 * with --connect-only), under `whop apps dev` with the owner's own Whop
 * login, once the live store answers /api/setup-status. The same steps and
 * calls as this page, with the CJ token that run holds in memory:
 *
 * - `traded`: a token the run just got for the CJ_API_KEY secret. Saved as
 *   `finish` saves it, then the CJ_API_KEY secret is deleted in a call of
 *   its own, only once the token is saved.
 * - null: the store's saved token, as "Run the checks again" uses it.
 *
 * The live store's signing key (step 5) is made first when its
 * /api/setup-status says it has none (`live.signingKey`) and the app's
 * secrets don't hold one: saved for the live store with the owner's token,
 * never used to sign anything here. Then the app's Sign in with Whop
 * settings (step 6, this path's only): a public client, with the live
 * store's `<origin>/api/auth/callback` among its redirect URIs (merged,
 * never dropping one). Both run whatever CJ answers.
 *
 * `request` is a request to the live store's address, so CJ and Whop are
 * pointed there, never at this computer. Whop's order webhook the live
 * store already reports as set up (`live.orderWebhook`, from its fresh
 * /api/setup-status) is left alone and reported ok ("live_ok"): the owner's
 * CLI login gets 403 on webhooks, so checking it from here could only fail.
 * Otherwise it's checked and repaired here only when this process holds its
 * secret exactly when the live store does: else the two would judge the
 * webhook differently, and the live store's own answer is reported instead.
 *
 * `keepRegistered` (`--connect-only`): with no new key, CJ's messages the
 * live store already reports as registered (`live.cjWebhooksRegistered`)
 * aren't registered again (CJ probes the address each time, and a slow
 * probe fails a working setup); the store's products are still subscribed. A webhook
 * made from here names the store's business (`storefrontAccountId()`, the
 * one its webhooks are listed on): the owner's login has none of its own.
 *
 * UNTESTED live: whether the owner's CLI login may save the app's secrets
 * and edit its webhooks. A refusal reads as `save_refused` or
 * `whop_refused`, and the owner finishes on this page instead.
 */
export async function connectFromTerminal(
	request: Request,
	traded: CjToken | null,
	live: {
		orderWebhook: boolean;
		orderWebhookSecret: boolean;
		signingKey: boolean;
		cjWebhooksRegistered?: boolean;
	},
	options: { keepRegistered?: boolean } = {},
): Promise<ConnectReport> {
	const steps: Partial<Record<ConnectStepId, ConnectStep>> = {
		signing_key: signingStep(await ensureLiveSigningKey(live.signingKey)),
		sign_in: signInStep(await ensureSignInSettings(`${new URL(request.url).origin}${CALLBACK_PATH}`)),
	};
	const done = (extras: { daysLeft: number | null; keyWaiting: boolean }) =>
		report(steps, extras, TERMINAL_ORDER);
	let token: string;
	let hasOpenId: boolean;
	let expiresAt: string | null;
	let keyLeft = false;
	if (traded) {
		if (!TOKEN_SHAPE.test(traded.accessToken)) {
			steps.key = step("key", "failed", "refused");
			return done({ daysLeft: null, keyWaiting: cjKeySecret() !== null });
		}
		steps.key = step("key", "ok", "accepted");
		const kept = await saveToken(traded, true);
		if (kept.saved !== "saved") {
			steps.save = step("save", "failed", kept.saved);
			return done({ daysLeft: null, keyWaiting: kept.keyLeft });
		}
		steps.save = step("save", "ok", "saved");
		token = traded.accessToken;
		hasOpenId = kept.openId !== null;
		expiresAt = kept.expiresAt;
		keyLeft = kept.keyLeft;
	} else {
		const connection = cjConnection();
		if (connection.state !== "connected") {
			steps.key =
				connection.state === "expired"
					? step("key", "failed", "expired")
					: step("key", "waiting", "not_connected");
			return done({ daysLeft: null, keyWaiting: cjKeySecret() !== null });
		}
		steps.key = step("key", "ok", "connected");
		steps.save = step("save", "ok", "saved");
		token = connection.token;
		hasOpenId = cjOpenId() !== null;
		expiresAt = connection.expiresAt;
	}
	const addresses = await storeAddresses(request);
	const origin = publicOrigin(request, addresses);
	if (!traded && options.keepRegistered && live.cjWebhooksRegistered && hasOpenId && origin) {
		await subscribeStoreProducts(token);
		steps.cj_webhooks = step("cj_webhooks", "ok", "registered_live");
	} else {
		steps.cj_webhooks = await registerCjWebhooks(token, hasOpenId, origin);
	}
	steps.order_webhook = live.orderWebhook
		? step("order_webhook", "ok", "live_ok")
		: live.orderWebhookSecret === hasWhopWebhookSecret()
			? await orderStep(addresses, origin, true, storefrontAccountId())
			: step("order_webhook", "failed", "live_only");
	return done({ daysLeft: daysLeft(expiresAt), keyWaiting: keyLeft });
}
