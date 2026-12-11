// What the hub's pages and its server agree on: fixed codes only, so no
// free text from Whop or CJ ever reaches a page, and no secret ever does.
// Imported by both sides, so it imports nothing.

/** Why a sign-in came back to the hub without signing in. */
export const SIGN_IN_ERRORS = [
	"expired",
	"state",
	"denied",
	"failed",
	"not_owner",
	"unavailable",
	"setup",
	"no_signing_key",
	"signing_hidden",
	"sign_in_settings",
] as const;
export type SignInError = (typeof SIGN_IN_ERRORS)[number];

export function signInError(value: unknown): SignInError | null {
	return typeof value === "string" &&
		(SIGN_IN_ERRORS as readonly string[]).includes(value)
		? (value as SignInError)
		: null;
}

export const SIGN_IN_TEXT: Record<SignInError, string> = {
	expired: "That sign-in took too long or was opened in another browser. Try again.",
	state: "That sign-in couldn't be verified. Try again.",
	denied: "Sign-in was cancelled.",
	failed: "Whop didn't complete the sign-in. Try again in a minute.",
	not_owner: "This Whop account doesn't own this store. Sign in with the account that owns it.",
	unavailable: "Whop couldn't be reached to check your sign-in. Try again in a minute.",
	setup:
		"Sign-in isn't set up for this address. Open the store at its whop.site address, or add this address's callback in the app's OAuth settings on whop.com.",
	no_signing_key:
		"The store couldn't save its signing key with Whop just now, so it can't sign you in. Try again in a minute.",
	signing_hidden:
		"Whop didn't show the store its own secrets, so it can't tell whether it already has a signing key and made none. Run bun run import -- --connect-only in the store's folder: it makes the key with your own Whop login. Then sign in again.",
	sign_in_settings:
		"Sign in with Whop isn't set up for this store yet. Run bun run import -- --connect-only on your computer, then sign in again.",
};

/** The callback address Sign in with Whop comes back to on `origin`. */
export function signInCallback(origin: string): string {
	return `${origin.replace(/\/+$/, "")}/api/auth/callback`;
}

/** The fix in Whop's own settings, for an owner without a terminal (Whop AI). */
export function signInSettingsFix(callback: string): string {
	return `Using Whop AI? In your app's settings on Whop, set sign-in to Public and add ${callback}.`;
}

/**
 * The path that starts Sign in with Whop and comes back to `returnTo`.
 * `skipCheck`: straight to Whop, past the store's check of the app's
 * sign-in settings.
 */
export function signInHref(returnTo: string, skipCheck = false): string {
	return `/api/auth/login?${new URLSearchParams({ return_to: returnTo, ...(skipCheck ? { check: "skip" } : {}) })}`;
}

// --- Connect CJ ------------------------------------------------------------

/**
 * The steps, in order. `sign_in` (the app's Sign in with Whop settings) is
 * the owner's terminal's only: on the page the owner has signed in already.
 */
export type ConnectStepId = "key" | "save" | "cj_webhooks" | "order_webhook" | "signing_key" | "sign_in";
export type ConnectStepState = "ok" | "failed" | "waiting" | "skipped";
export type ConnectStep = { id: ConnectStepId; state: ConnectStepState; code: string };

/** What /api/admin/connect answers: states and codes only, never a value. */
export type ConnectReport = {
	steps: ConnectStep[];
	/** Whole days the saved CJ token has left, when one is saved. */
	daysLeft: number | null;
	/** A CJ_API_KEY secret is waiting for the hub to connect it. */
	keyWaiting: boolean;
	/**
	 * The store's server couldn't get an answer from CJ for the key: the page
	 * may trade the key for a token in this browser and send the token.
	 */
	tryBrowser?: true;
};

/**
 * Where the owner gets their CJ key: CJ's API page (signed in to CJ), then
 * API at the top right, then Add API (type API Key) if there's none yet,
 * then copy it. The path the owner used live, Oct 16.
 */
export const CJ_KEY_PAGE = "https://www.cjdropshipping.com/my.html#/authorize/APIStores";

export const CONNECT_STEP_TITLES: Record<ConnectStepId, string> = {
	key: "CJ accepts the key",
	save: "Saved as private app secrets",
	cj_webhooks: "CJ sends tracking and stock to this store",
	order_webhook: "Whop sends paid orders to this store",
	signing_key: "The store's signing key (checkout and sign-in)",
	sign_in: "Owner sign-in works",
};

/** What each step's code means for the owner. Unknown codes fall back by state. */
export const CONNECT_CODE_TEXT: Record<string, string> = {
	// key
	connected: "Connected.",
	accepted: "CJ accepted the key.",
	accepted_in_browser: "CJ accepted the key (checked from this browser).",
	accepted_unchecked:
		"CJ accepted the key in this browser. The store couldn't double-check it just now, but it's saved.",
	not_connected: "Not connected yet. Paste your CJ key below.",
	expired: "Your CJ connection ran out. Paste your CJ key again.",
	bad_shape: "That doesn't look like a CJ key. It starts with CJ and has @api@ in it.",
	refused: "CJ refused this key. Copy it again from CJ, or make a new one.",
	busy: "CJ is busy. Wait a minute, then try again.",
	unreachable: "CJ didn't answer. Try again in a minute.",
	too_many: "Too many tries in a row. Wait a few minutes, then try again.",
	// save
	saved: "Saved privately. The key itself is never kept.",
	not_saved: "Nothing saved yet.",
	no_app_id:
		"The store couldn't tell which app it is, so nothing was saved. This only happens outside Whop hosting.",
	save_refused:
		"Whop refused to save the store's settings. On whop.com, check the app still has its website permissions.",
	save_unreachable: "Whop didn't answer while saving. Try again.",
	// cj_webhooks
	registered: "CJ will send tracking and stock changes here.",
	not_registered: "Not set up yet. It happens when you connect.",
	elsewhere: "CJ is sending to another address. Run the checks to point it here.",
	orders_off: "CJ sends only stock changes here, and the store needs tracking too. Run the checks.",
	unknown: "The store doesn't know what CJ sends here. Run the checks.",
	no_open_id: "CJ didn't give the store your account id, so its messages can't be checked. Connect again.",
	local: "Only on the live store.",
	url_refused: "CJ couldn't reach this store. Try again in a minute.",
	no_token: "Connect CJ first.",
	token_refused: "CJ refused the saved connection. Paste your CJ key again.",
	// order_webhook
	ok: "Paid orders reach this store.",
	updated: "Fixed Whop's order notifications.",
	created: "Set up Whop's order notifications.",
	replaced: "Set up new order notifications and turned the old ones off.",
	missing: "Whop's order notifications aren't set up. Run the checks.",
	disabled: "Whop's order notifications are off. Run the checks.",
	no_secret: "The store can't check Whop's order notifications yet. Run the checks.",
	not_pinned: "Whop's order notifications need an update. Run the checks.",
	missing_events: "Whop doesn't send paid orders or refunds here. Run the checks.",
	several: "Whop sends orders here more than once. Run the checks to keep one.",
	whop_refused: "Whop refused the store. On whop.com, check the app's website permissions.",
	whop_unreachable: "Whop didn't answer. Try again in a minute.",
	no_secret_returned: "Whop didn't finish setting it up. Run the checks again.",
	live_only: "The live store checks this itself: open Connect CJ there and run the checks.",
	// signing_key
	signing_ready: "Ready: checkout can take payments and you can sign in.",
	signing_made: "Made and saved. Checkout takes payments within about a minute.",
	signing_missing: "Not made yet. Run the checks to make it.",
	signing_unavailable: "The store can't make it here. This only happens outside Whop hosting.",
	signing_hidden:
		"Whop didn't show the store its own settings, so it made no key (a second one would sign you out and hold orders). Run bun run import -- --connect-only on your computer: it makes the key with your own Whop login.",
	// sign_in (the owner's terminal)
	sign_in_ready: "Sign-in is set up for this address.",
	sign_in_fixed: "Set sign-in to Public and added this store's sign-in address.",
	sign_in_unread: "Whop didn't show the app's sign-in settings, so nothing was changed.",
	sign_in_refused: "Whop refused to change the app's sign-in settings.",
	sign_in_unreachable: "Whop didn't answer. Try again in a minute.",
	skipped: "Skipped until the step above works.",
};

// While Whop Fulfillment sends the orders (order-sender.ts): the titles and
// codes that read differently. The store then asks CJ for stock changes
// only, and keeps Whop's order webhook working without acting on it.
const CONNECT_STEP_TITLES_WHOP_FULFILLMENT: Partial<Record<ConnectStepId, string>> = {
	cj_webhooks: "CJ sends stock changes to this store",
	order_webhook: "Whop's order notifications",
};

const CONNECT_CODE_TEXT_WHOP_FULFILLMENT: Record<string, string> = {
	registered: "CJ will send stock changes here. Whop Fulfillment posts tracking itself.",
	ok: "On. Whop Fulfillment sends your orders; this stays ready in case you switch.",
};

/** A Connect step's title, for who sends the orders. */
export function connectStepTitle(id: ConnectStepId, storeSends: boolean): string {
	return (storeSends ? undefined : CONNECT_STEP_TITLES_WHOP_FULFILLMENT[id]) ?? CONNECT_STEP_TITLES[id];
}

/** A Connect code's text, for who sends the orders; undefined for an unknown code. */
export function connectCodeText(code: string, storeSends: boolean): string | undefined {
	return (storeSends ? undefined : CONNECT_CODE_TEXT_WHOP_FULFILLMENT[code]) ?? CONNECT_CODE_TEXT[code];
}

// --- The store's product, as the admin pages say it -------------------------

/** What the importer's `store` step tells about the hero and add-on. */
type ProductCounts = {
	title: string;
	/** Options on sale, how many are linked to CJ, and how many of those use CJ's real stock. */
	variants: number;
	mapped: number;
	/** Absent: taken as `mapped`. */
	ready?: number;
	pids?: string[];
};

export type ProductStatusInput = {
	hero: ProductCounts | null;
	addOn: ProductCounts | null;
} | null;

/**
 * Where the store's product stands:
 * - none: no hero product yet.
 * - no_options: a hero with no options on sale.
 * - partly: some options aren't linked, so the store can't sell it.
 * - stock: every option linked, but some use unlimited stock, so the
 *   store can't sell it (linking again sets CJ's real stock).
 * - selling: every option linked with real stock, and the home page sells it.
 * - linked: every option linked with real stock, but the store isn't
 *   selling it (`selling` false: something in the hub's Setup is left) or
 *   that couldn't be read just now (null).
 * The add-on is named as on sale only when it's ready too; otherwise
 * `addOnWaiting` names it.
 */
export type ProductStatus =
	| { state: "none" }
	| { state: "no_options"; hero: string }
	| { state: "partly"; hero: string; linked: number; options: number }
	| { state: "stock"; hero: string; unlimited: number; options: number }
	| { state: "selling"; hero: string; options: number; addOn: string | null; addOnWaiting: string | null }
	| {
			state: "linked";
			hero: string;
			options: number;
			addOn: string | null;
			addOnWaiting: string | null;
			selling: false | null;
	  };

function readyOf(product: ProductCounts): number {
	return Math.min(product.ready ?? product.mapped, product.mapped);
}

export function productStatus(store: ProductStatusInput, selling: boolean | null): ProductStatus {
	const hero = store?.hero ?? null;
	if (!hero) return { state: "none" };
	if (hero.variants === 0) return { state: "no_options", hero: hero.title };
	if (hero.mapped < hero.variants) {
		return { state: "partly", hero: hero.title, linked: hero.mapped, options: hero.variants };
	}
	const ready = readyOf(hero);
	if (ready < hero.variants) {
		return { state: "stock", hero: hero.title, unlimited: hero.variants - ready, options: hero.variants };
	}
	const addOn = store?.addOn ?? null;
	const addOnReady = addOn !== null && addOn.variants > 0 && readyOf(addOn) === addOn.variants;
	const named = { addOn: addOnReady ? addOn.title : null, addOnWaiting: addOn && !addOnReady ? addOn.title : null };
	return selling === true
		? { state: "selling", hero: hero.title, options: hero.variants, ...named }
		: { state: "linked", hero: hero.title, options: hero.variants, ...named, selling };
}

function optionsText(count: number): string {
	return `${count} option${count === 1 ? "" : "s"}`;
}

function addOnText(status: { addOn: string | null }): string {
	return status.addOn ? ` with add-on ${status.addOn}` : "";
}

function addOnWaitingText(status: { addOnWaiting: string | null }): string {
	return status.addOnWaiting ? ` Add-on ${status.addOnWaiting} isn't linked to CJ yet, so it's left off.` : "";
}

/** The status block's line: a mark, its tone and the words. */
export function productStatusLine(status: ProductStatus): {
	mark: string;
	tone: "good" | "caution" | "bad" | null;
	text: string;
} {
	switch (status.state) {
		case "none":
			return { mark: "○", tone: null, text: "No product yet." };
		case "no_options":
			return {
				mark: "!",
				tone: "bad",
				text: `${status.hero} has no options on sale. Show one in Whop, or replace your product.`,
			};
		case "partly":
			return {
				mark: "!",
				tone: "bad",
				text: `${status.hero}: ${status.linked} of ${optionsText(status.options)} linked to CJ. It can't be sold until all are.`,
			};
		case "stock":
			return {
				mark: "!",
				tone: "bad",
				text: `${status.hero}: ${status.unlimited === 1 ? "1 option uses" : `${status.unlimited} options use`} unlimited stock, so it can't be sold. Link ${status.unlimited === 1 ? "it" : "them"} again to use CJ's real stock.`,
			};
		case "selling":
			return {
				mark: "✓",
				tone: "good",
				text: `Selling now: ${status.hero}, linked to CJ (${optionsText(status.options)})${addOnText(status)}.${addOnWaitingText(status)}`,
			};
		case "linked":
			return {
				mark: status.selling === false ? "!" : "✓",
				tone: status.selling === false ? "caution" : "good",
				text: `${status.hero}, linked to CJ (${optionsText(status.options)})${addOnText(status)}.${status.selling === false ? " The store isn't selling it yet." : ""}${addOnWaitingText(status)}`,
			};
	}
}
