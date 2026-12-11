// The store's private settings, read from its app secrets. Like
// src/whop.server.ts, only ever reached from inside a server handler.
//
// Secrets the store reads (names only; values never belong in this folder):
// - WHOP_ACCOUNT_ID, APP_ID, BUILD_ID, WHOP_API_ORIGIN: set by Whop hosting.
//   Hosting never gives the store a Whop key: Whop's proxy attaches the
//   app's key to the store's server calls to Whop's API (`whopAuthMode`).
//   Only `whop apps dev` sets WHOP_API_KEY (a token minted from the CLI
//   login), with WHOP_APP_ID and WHOP_ACCOUNT_ID.
// - STORE_SIGNING_KEY: the store's own signing key, made by the store
//   itself (server-key.server.ts). Never set by hand.
// - WHOP_WEBHOOK_SECRET: the order webhook's signing secret, set by Deploy,
//   or by Connect CJ when it had to make the webhook itself (then with
//   WHOP_WEBHOOK_ID, the webhook's id). order-webhook.server.ts.
// - The supplier's own connection: suppliers/<id>/connection.server.ts
//   (CJ: CJ_ACCESS_TOKEN, CJ_TOKEN_EXPIRES_AT, CJ_OPEN_ID, CJ_WEBHOOK_URL,
//   and CJ_API_KEY only in passing).
// - STORE_CONFIG_JSON: the hub's settings form, for example
//   {"payMode":"pay_in_cj"}.
//
// Which supplier ships the store's orders, and who sends them there, are
// not secrets: `supplier` and `orderSender` in src/custom/store.config.ts
// (suppliers/index.server.ts, order-sender.ts).

/**
 * How the store's own sender (`orderSender: "store"`, order-sender.ts)
 * hands orders to the supplier. Whop Fulfillment ignores it: it always
 * sends orders unpaid.
 * pay_in_cj (default): orders are created unpaid at the supplier (CJ adds
 * them to its cart); the owner pays the batch on the supplier's site (MyCJ)
 * by card or PayPal.
 * auto_pay: the supplier pays each order from the owner's funded wallet
 * there as it's created.
 */
export type PayMode = "pay_in_cj" | "auto_pay";

export type DropshipSettings = {
	payMode: PayMode;
};

const DEFAULTS: DropshipSettings = { payMode: "pay_in_cj" };

function env(name: string): string | null {
	const value = process.env[name]?.trim();
	return value ? value : null;
}

let settingsKept: { raw: string | null; settings: DropshipSettings } | null =
	null;

/** STORE_CONFIG_JSON's settings, each falling back to its default. */
export function dropshipSettings(): DropshipSettings {
	const raw = env("STORE_CONFIG_JSON");
	if (settingsKept && settingsKept.raw === raw) return settingsKept.settings;
	let settings = DEFAULTS;
	if (raw) {
		try {
			const parsed: unknown = JSON.parse(raw);
			const payMode =
				typeof parsed === "object" &&
				parsed !== null &&
				"payMode" in parsed &&
				(parsed.payMode === "auto_pay" || parsed.payMode === "pay_in_cj")
					? parsed.payMode
					: DEFAULTS.payMode;
			settings = { payMode };
		} catch {
			console.error(
				"[dropship] STORE_CONFIG_JSON isn't valid JSON; using the default settings.",
			);
		}
	}
	settingsKept = { raw, settings };
	return settings;
}

/**
 * How the supplier gets each order: "unpaid" (pay_in_cj, the owner pays it
 * on the supplier's site) or "paid" (auto_pay, from the owner's wallet there).
 */
export function orderMode(): "unpaid" | "paid" {
	return dropshipSettings().payMode === "auto_pay" ? "paid" : "unpaid";
}

/** True when the order webhook can be verified. */
export function hasWhopWebhookSecret(): boolean {
	return env("WHOP_WEBHOOK_SECRET") !== null;
}

/**
 * How the store's server calls Whop as itself:
 * - "key": WHOP_API_KEY is set (`whop apps dev`, and the headless importer
 *   under it), and every call sends it.
 * - "injected": on Whop hosting (BUILD_ID or APP_ID, and WHOP_ACCOUNT_ID, set, no
 *   WHOP_API_KEY). Whop's proxy attaches the app's key to the store's
 *   server calls to Whop's API; the key never reaches this code.
 * Null anywhere else: the store can't call Whop as itself.
 */
export type WhopAuthMode = "key" | "injected";

export function whopAuthMode(): WhopAuthMode | null {
	if (env("WHOP_API_KEY") !== null) return "key";
	// Hosting sets both BUILD_ID and APP_ID (the kit's order.server.ts reads
	// the pair); `whop apps dev` sets neither, so either one is enough.
	const hosted = env("BUILD_ID") !== null || env("APP_ID") !== null;
	if (hosted && env("WHOP_ACCOUNT_ID") !== null) return "injected";
	return null;
}

/** The store's own app id: APP_ID on Whop hosting, WHOP_APP_ID under `whop apps dev`. */
export function storeAppId(): string | null {
	return env("APP_ID") ?? env("WHOP_APP_ID");
}

/**
 * True when the store can call Whop as itself (either mode above) and knows
 * its account. /api/setup-status answers it as `storeKey`.
 */
export function hasStoreKey(): boolean {
	const account =
		env("WHOP_ACCOUNT_ID") ?? env("WHOP_COMPANY_ID") ?? env("COMPANY_ID");
	return whopAuthMode() !== null && account !== null;
}
