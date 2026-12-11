import { SHOP } from "../custom/shop.config";
import { supportEmail } from "../custom/store";
import { STORE_CONFIG } from "../custom/store.config";
import { loadCatalog } from "../shop/catalog.server";
import { storefrontAccountId, whopClient } from "../whop.server";
import { dropshipSettings, hasStoreKey, hasWhopWebhookSecret } from "./config.server";
import { storeSendsOrders } from "./order-sender";
import { orderWebhookHealth } from "./order-webhook.server";
import { productOnSale } from "./selling.server";
import { hasSigningKey } from "./server-key.server";
import { publicOrigin, storeAddresses } from "./store-app.server";
import { cjWebhookState } from "./suppliers/cj/connect.server";
import { cjConnection, cjKeySecret, cjOpenId } from "./suppliers/cj/connection.server";
import { firstOrders } from "./whop-fulfillment.server";

// /api/setup-status: how far setup has got, as yes/no values only. It is
// public (an agent on the owner's computer reads it with curl), so it never
// returns an id, a name, an amount, a date or a reason, and it only reads.
// The cj* answers are CJ's own setup (Connect CJ, CJ's pushes): a store on
// another supplier answers them from that supplier's setup (SUPPLIERS.md).
// Whop Fulfillment's own setup (installed, mapped, paused) can't be read
// from here: `storeSendsOrders` says which sender the store uses, and
// `firstOrderPaid` and `firstOrderTracked` how far the current hero's first
// order got (with the store's own sender, an add-on order counts too).

export type SetupStatus = {
	/**
	 * The store can call Whop as itself and knows its account: on Whop
	 * hosting, Whop's proxy attaches the store's key to its calls (the store
	 * never holds it); under `whop apps dev`, the CLI's token.
	 */
	storeKey: boolean;
	/**
	 * The store has its signing key (STORE_SIGNING_KEY), which its checkout
	 * signs every order's marker with. Made at the owner's first Sign in with
	 * Whop or Connect CJ, or by `bun run import`'s Connect CJ. False: checkout
	 * refuses payments and the home page is a preview that takes no orders.
	 */
	signingKey: boolean;
	/** The order webhook's secret is set, so paid orders can be verified. */
	orderWebhookSecret: boolean;
	/**
	 * Whop's order webhook for this store is on, pinned to the store's API
	 * version, sends paid orders and refunds, and its secret is set. False
	 * also when Whop couldn't be asked just now. With the store's own sender
	 * the store doesn't sell without it (the selling gate keeps its last
	 * good answer through a failed check).
	 */
	orderWebhook: boolean;
	/** A CJ token is saved and hasn't expired. */
	cjConnected: boolean;
	/** The CJ token has more than 30 days left. */
	cjTokenFresh: boolean;
	/**
	 * A CJ_API_KEY secret is waiting to be connected: the owner opens
	 * /admin/connect and it finishes on its own.
	 */
	cjKeyWaiting: boolean;
	/** CJ's webhook pushes can be verified (the account's openId is saved). */
	cjWebhooksVerifiable: boolean;
	/**
	 * Connect CJ told CJ to send this store's address every topic its order
	 * sender needs: stock (with Whop Fulfillment), or tracking and stock
	 * (the store's own sender).
	 */
	cjWebhooksRegistered: boolean;
	/** The catalog could be read just now; the two below mean nothing if not. */
	catalogRead: boolean;
	/** A visible product is labeled hero. */
	heroProduct: boolean;
	/**
	 * Every visible hero variant ships automatically: CJ-mapped, real stock.
	 * With cjConnected, signingKey and (with the store's own sender)
	 * orderWebhook, the home page shows the product and the checkout takes
	 * orders; until then the home page is a preview of today's default
	 * product that takes no orders.
	 */
	heroShipsAutomatically: boolean;
	/**
	 * Refund, privacy, terms and shipping policies are all published in the
	 * business's Whop settings. False also when Whop couldn't be asked.
	 */
	policiesPublished: boolean;
	/**
	 * Auto-pay mode (from STORE_CONFIG_JSON); false is Pay in CJ. Always
	 * false with Whop Fulfillment, which never pays CJ.
	 */
	autoPay: boolean;
	/**
	 * The store's own code sends paid orders to CJ (`orderSender: "store"`,
	 * the blueprint's setting). False: Whop Fulfillment sends them.
	 */
	storeSendsOrders: boolean;
	/**
	 * The current hero product (the visible one labeled hero) has a paid
	 * order: with Whop Fulfillment, what makes it show up there for mapping.
	 * With the store's own sender, an order of its add-on counts too. A sale
	 * of another or an earlier product doesn't count. False also when Whop
	 * couldn't be asked.
	 */
	firstOrderPaid: boolean;
	/**
	 * One of those paid orders has its tracking on Whop. False also when
	 * Whop couldn't be asked.
	 */
	firstOrderTracked: boolean;
	/**
	 * Everything above that a real order needs and the store can check is
	 * true. With Whop Fulfillment, its own setup (installed, CJ picked, packs
	 * mapped) isn't read, and the order webhook isn't needed.
	 */
	readyForOrders: boolean;
	// shop: the clothing store's own answers.
	/** At least one product with a price is visible in the store. */
	productsForSale: boolean;
	/** Products that came with the blueprint (`starter` metadata) are still in the store. A hint, never a gate. */
	starterProductsLeft: boolean;
	/** shop.config.ts says its reviews, claims and social links are the owner's own (`ownWords`). */
	ownWords: boolean;
	/** A real support email is set in store.config.ts. */
	supportEmail: boolean;
	/**
	 * The promo code the email signup hands out exists on the business and is
	 * active. Whop's copy doesn't copy promo codes, so a copy makes its own.
	 * False also when Whop couldn't be asked.
	 */
	promoCodes: boolean;
};

const FRESH_MS = 30 * 24 * 60 * 60_000;
const KEPT_MS = 30_000;
// `?fresh=1` skips the kept answer, but never asks Whop more than once in
// this long per host: a fresh answer this new is given again.
const FRESH_FLOOR_MS = 3_000;
const READS = { timeoutInSeconds: 3, maxRetries: 0 };

// One answer per host the status was asked at, kept briefly, with when it
// was made.
const kept = new Map<string, { at: number; until: number; status: SetupStatus }>();
// An answer being made per host, so asks at the same moment share it.
const making = new Map<string, Promise<SetupStatus>>();

/** The request asks for a fresh answer: `?fresh=1` (or `true`, `yes`). */
export function wantsFresh(request: Request): boolean {
	return /^(1|true|yes)$/i.test(new URL(request.url).searchParams.get("fresh") ?? "");
}

async function catalog(): Promise<{
	read: boolean;
	hero: boolean;
	mapped: boolean;
}> {
	try {
		const accountId = storefrontAccountId();
		const client = whopClient(READS);
		const heroes = await client.products.list({
			account_id: accountId,
			visibilities: ["visible"],
			labels: [STORE_CONFIG.heroLabel.toLowerCase()],
			first: 1,
		});
		const hero = heroes.data[0];
		if (!hero) return { read: true, hero: false, mapped: false };
		// The same rule the home page and checkout sell by.
		const mapped = await productOnSale(accountId, hero.id);
		return { read: true, hero: true, mapped };
	} catch (failure) {
		console.error(
			"[dropship] Reading the catalog for setup status failed.",
			failure instanceof Error ? failure.message : String(failure),
		);
		return { read: false, hero: false, mapped: false };
	}
}

// shop: the store's own catalog (every visible product with a price).
async function shopCatalog(): Promise<{ read: boolean; forSale: boolean; starters: boolean }> {
	const listed = await loadCatalog();
	return {
		read: !listed.unread,
		forSale: listed.items.length > 0,
		starters: listed.items.some((item) => item.meta.starter),
	};
}

// shop: the signup's welcome code (src/custom/shop.config.ts).
async function promoCodesReady(): Promise<boolean> {
	const wanted = [SHOP.signup.code].filter(Boolean).map((code) => code.toUpperCase());
	if (wanted.length === 0) return true;
	try {
		const page = await whopClient(READS).promoCodes.list({ account_id: storefrontAccountId(), status: "active", first: 100 });
		const live = new Set(page.data.map((entry) => entry.code?.toUpperCase()).filter(Boolean));
		return wanted.every((code) => live.has(code));
	} catch (failure) {
		console.error(
			"[dropship] Reading the promo codes for setup status failed.",
			failure instanceof Error ? failure.message : String(failure),
		);
		return false;
	}
}

async function policiesPublished(): Promise<boolean> {
	try {
		const account = await whopClient(READS).accounts.retrieve({
			id: storefrontAccountId(),
		});
		return [
			account.return_policy,
			account.privacy_policy,
			account.terms_of_service,
			account.shipping_policy,
		].every((file) => Boolean(file?.url));
	} catch {
		console.error("[dropship] Reading the store's policies for setup status failed.");
		return false;
	}
}

/**
 * The store's setup status. A plain ask gets the answer kept for this host
 * (up to KEPT_MS old); `?fresh=1` (what `bun run status` and the terminal's
 * Connect CJ ask) gets one made now, or one at most FRESH_FLOOR_MS old, so
 * a burst of fresh asks still reads Whop once every few seconds at most.
 */
export async function setupStatus(
	request: Request,
	now = Date.now(),
): Promise<SetupStatus> {
	const host = new URL(request.url).host.toLowerCase();
	const known = kept.get(host);
	const fresh = wantsFresh(request);
	if (known && (fresh ? now - known.at < FRESH_FLOOR_MS : known.until > now)) return known.status;
	const pending = making.get(host);
	if (pending) return pending;
	const made = readStatus(request, now).finally(() => making.delete(host));
	making.set(host, made);
	return made;
}

async function readStatus(request: Request, now: number): Promise<SetupStatus> {
	const host = new URL(request.url).host.toLowerCase();
	const connection = cjConnection(now);
	const expires =
		connection.state === "connected" && connection.expiresAt
			? Date.parse(connection.expiresAt)
			: Number.NaN;
	const storeKey = hasStoreKey();
	const storeSends = storeSendsOrders();
	const [shop, products, policies, webhook, orders, signingKey, codes] = storeKey
		? await Promise.all([
				shopCatalog(),
				catalog(),
				policiesPublished(),
				storeAddresses(request).then(async (addresses) => ({
					health: await orderWebhookHealth(addresses),
					origin: publicOrigin(request, addresses),
				})),
				firstOrders({ withAddOn: storeSends }),
				hasSigningKey(),
				promoCodesReady(),
			])
		: [{ read: false, forSale: false, starters: false }, { read: false, hero: false, mapped: false }, false, null, { paid: null, tracked: null }, false, false];
	const cjConnected = connection.state === "connected";
	const origin = webhook?.origin ?? null;
	const status: SetupStatus = {
		storeKey,
		signingKey,
		orderWebhookSecret: hasWhopWebhookSecret(),
		orderWebhook: webhook?.health === "ok",
		cjConnected,
		cjTokenFresh: cjConnected && Number.isFinite(expires) && expires - now > FRESH_MS,
		cjKeyWaiting: cjKeySecret() !== null,
		cjWebhooksVerifiable: cjOpenId() !== null,
		cjWebhooksRegistered: origin !== null && cjWebhookState(origin) === "registered",
		catalogRead: shop.read,
		heroProduct: shop.forSale || products.hero,
		heroShipsAutomatically: shop.forSale || products.mapped,
		policiesPublished: policies,
		autoPay: storeSends && dropshipSettings().payMode === "auto_pay",
		storeSendsOrders: storeSends,
		firstOrderPaid: orders.paid === true,
		firstOrderTracked: orders.tracked === true,
		readyForOrders: false,
		productsForSale: shop.forSale,
		starterProductsLeft: shop.starters,
		ownWords: SHOP.ownWords === true,
		supportEmail: supportEmail() !== null,
		promoCodes: codes,
	};
	// shop: signed and something for sale; with the CJ add-on on, Whop's
	// order webhook too (paid orders must reach the store to go to CJ).
	status.readyForOrders =
		status.storeKey &&
		status.signingKey &&
		status.productsForSale &&
		(!cjConnected || status.orderWebhook || !storeSends);
	if (kept.size > 20) kept.clear();
	kept.set(host, { at: now, until: now + KEPT_MS, status });
	return status;
}
