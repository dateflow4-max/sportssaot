import type { WhopClient } from "@whop/sdk";
import { readMapping } from "../dropship/suppliers/mapping";
// dropship: the product shows as for sale only once it ships automatically.
import { readyToSell } from "../dropship/selling.server";
import {
	isApiMoney,
	MAX_LINE_QUANTITY,
	planLinePrices,
	unitsForSale,
} from "../lib/checkout/order";
import { logFailure } from "../lib/checkout/order.handlers";
import { isRecord } from "../lib/checkout/shared";
import {
	loadProductView,
	missing,
	pageRead,
	storefrontAccountId,
} from "../whop.server";
import type {
	AddOnOffer,
	HeroOffer,
	HomeData,
	PlanExtras,
	PolicyPage,
	PolicySlug,
	PublishedPolicy,
	ReviewSummary,
	ShownReview,
} from "./home/types";
import { configuredPids, productByKey, todayText } from "./products";
import { STORE_CONFIG } from "./store.config";

// The home page's and the policy pages' reads of the store's own Whop
// account. Like whop.server.ts, only ever reached from inside a
// createServerFn handler, never from a route's module scope.

type Product = Awaited<ReturnType<WhopClient["products"]["retrieve"]>>;
type Listed = Awaited<
	ReturnType<WhopClient["products"]["list"]>
>["data"][number];
type Account = Awaited<ReturnType<WhopClient["accounts"]["retrieve"]>>;

const VISIBLE = "visible";
// Far more than a one-product store has under one label.
const LISTED = 10;
// Which products are the hero and the add-on is kept a minute, so a page
// view costs no catalog listing. Finding none is kept only briefly, so a
// store whose product was just created shows it within seconds.
const FOUND_KEPT_MS = 60_000;
const NOTHING_KEPT_MS = 10_000;

type Found = {
	account: string;
	heroId: string | null;
	addOnId: string | null;
	until: number;
};

// Only finished answers are kept across requests, as in whop.server.ts.
let found: Found | null = null;

// Whop matches labels lowercased.
function listVisible(accountId: string, label: string) {
	return pageRead((client, options) =>
		client.products.list(
			{
				account_id: accountId,
				visibilities: [VISIBLE],
				first: LISTED,
				labels: [label.toLowerCase()],
			},
			options,
		),
	).then((page): Listed[] => page.data);
}

function retrieveProduct(productId: string): Promise<Product | null> {
	return pageRead((client, options) =>
		client.products.retrieve({ id: productId }, options),
	).catch((failure: unknown) => {
		if (missing(failure)) return null;
		throw failure;
	});
}

async function findProducts(accountId: string): Promise<Found> {
	if (found?.account === accountId && found.until > Date.now()) return found;
	const [heroes, addOns] = await Promise.all([
		listVisible(accountId, STORE_CONFIG.heroLabel),
		listVisible(accountId, STORE_CONFIG.addOnLabel),
	]);
	// dropship: only a product labeled hero (the importer labels it), never
	// a guess from the rest of the catalog, which may not ship.
	const heroId = heroes[0]?.id ?? null;
	const addOnId = addOns.find((product) => product.id !== heroId)?.id ?? null;
	found = {
		account: accountId,
		heroId,
		addOnId,
		until: Date.now() + (heroId ? FOUND_KEPT_MS : NOTHING_KEPT_MS),
	};
	return found;
}

// A variant's compare-at price, struck through beside its price, by the
// kit's own rule for struck prices (`planLinePrices`), and only when above it.
function struckPrice(variant: Record<string, unknown>) {
	const due = variant.initial_price_due;
	if (!isApiMoney(due) || typeof variant.initial_price !== "number") {
		return null;
	}
	const number = (value: unknown) =>
		typeof value === "number" && Number.isFinite(value) ? value : null;
	const { price, originalPrice } = planLinePrices({
		dueToday: due,
		initialPrice: variant.initial_price,
		struckInitialPrice: number(variant.strike_through_initial_price),
		struckRenewalPrice: number(variant.strike_through_renewal_price),
		quantity: 1,
	});
	return originalPrice !== undefined && originalPrice > price
		? {
				units: originalPrice,
				money: {
					currency: due.currency.toLowerCase(),
					decimals: due.decimals,
					displayDecimals: due.display_decimals,
				},
			}
		: null;
}

// Only what a buyer may see: never a variant's `internal_notes`, which hold
// the supplier mapping.
function planExtras(product: Product | null): Record<string, PlanExtras> {
	const extras: Record<string, PlanExtras> = {};
	for (const variant of product?.variants ?? []) {
		if (!isRecord(variant) || typeof variant.id !== "string") continue;
		const units = unitsForSale(variant);
		const image = variant.image;
		extras[variant.id] = {
			image:
				isRecord(image) && typeof image.url === "string" ? image.url : null,
			struck: struckPrice(variant),
			left:
				Number.isFinite(units) && units < MAX_LINE_QUANTITY ? units : null,
		};
	}
	return extras;
}

// The product page's own loader (`loadProductView`) gives the options and
// the plans as the checkout sells them. A second read of the product gives
// what that view leaves out: each variant's image, compare-at price and
// stock left. Run side by side, it adds no wait.
async function heroOffer(productId: string): Promise<HeroOffer | null> {
	const [product, read] = await Promise.all([
		loadProductView(productId),
		retrieveProduct(productId).catch((failure: unknown) => {
			logFailure("Reading the hero product's variants", failure);
			return null;
		}),
	]);
	return product ? { product, extras: planExtras(read) } : null;
}

// One variant: the product's opening one. A store without a buyable add-on
// shows no checkbox, and nothing fails over it.
async function addOnOffer(productId: string): Promise<AddOnOffer | null> {
	try {
		const product = await loadProductView(productId);
		if (!product) return null;
		const plan =
			product.plans.find((entry) => entry.id === product.defaultPlanId) ??
			product.plans[0];
		if (!plan?.available || !plan.checkout || !plan.price) return null;
		return {
			productId: product.id,
			title: product.title,
			image: product.image,
			note: product.headline?.trim() || null,
			plan,
		};
	} catch (failure) {
		logFailure("Loading the add-on product", failure);
		return null;
	}
}

// dropship: an add-on that can't ship is left off rather than failing the
// page.
async function addOnReady(accountId: string, productId: string) {
	try {
		return await readyToSell(accountId, productId);
	} catch (failure) {
		logFailure("Checking the add-on ships automatically", failure);
		return false;
	}
}

// --- What the page may say about the hero ---------------------------------

// Answers kept across requests: finished ones only, as above.
const ABOUT_KEPT_MS = 60_000;
const REVIEWS_KEPT_MS = 5 * 60_000;
const MOST_REVIEWS = 100;
const REVIEW_TEXT_LIMIT = 2_000;

let describedKept: {
	product: string;
	until: number;
	described: string | null;
} | null = null;
let reviewsKept: {
	product: string;
	until: number;
	reviews: ReviewSummary | null;
} | null = null;

/**
 * Which products.config.ts block the hero is, by key: one of its visible
 * variants' private CJ mapping names that block's CJ product and option. Only then does
 * the page show the block's facts, questions and media about it, so a store
 * that imported something else never shows another product's claims. The
 * mapping is read here, on the server; the page gets only the key. A read
 * Whop doesn't answer is none.
 */
async function heroDescribed(accountId: string, heroId: string): Promise<string | null> {
	const pids = configuredPids();
	if (pids.size === 0) return null;
	const now = Date.now();
	if (describedKept?.product === heroId && describedKept.until > now) {
		return describedKept.described;
	}
	try {
		const variants = await pageRead((client, options) =>
			client.variants.list(
				{
					account_id: accountId,
					product_ids: [heroId],
					visibilities: [VISIBLE],
					first: 100,
				},
				options,
			),
		);
		let described: string | null = null;
		for (const variant of variants.data) {
			const read = readMapping(variant.internal_notes);
			const key = read.ok ? pids.get(read.mapping.pid.toLowerCase()) : undefined;
			// The block's own option too: another option of the same CJ product
			// (a 2 set, say) would miscount the block's unit and questions.
			if (key && read.ok && read.mapping.vid === productByKey(key)?.vid) {
				described = key;
				break;
			}
		}
		describedKept = {
			product: heroId,
			until: Date.now() + ABOUT_KEPT_MS,
			described,
		};
		return described;
	} catch (failure) {
		logFailure("Checking the hero against products.config.ts", failure);
		return null;
	}
}

// "Ada Lovelace" becomes "Ada L.": a display name, never a username.
function shortName(name: string | null | undefined): string | null {
	const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
	const first = parts[0];
	if (!first) return null;
	const last = parts.length > 1 ? parts[parts.length - 1]?.[0] : undefined;
	return (last ? `${first} ${last.toUpperCase()}.` : first).slice(0, 40);
}

function cut(text: string | null | undefined): string | null {
	const trimmed = text?.trim();
	if (!trimmed) return null;
	return trimmed.length > REVIEW_TEXT_LIMIT
		? `${trimmed.slice(0, REVIEW_TEXT_LIMIT).trimEnd()}...`
		: trimmed;
}

/**
 * The hero's real reviews: Whop's own published reviews of the product,
 * newest first, at most MOST_REVIEWS. Null when it has none, or when Whop
 * didn't answer (UNTESTED live: whether the store's key may list reviews).
 * The page then shows no stars and no reviews block.
 */
async function heroReviews(productId: string): Promise<ReviewSummary | null> {
	const now = Date.now();
	if (reviewsKept?.product === productId && reviewsKept.until > now) {
		return reviewsKept.reviews;
	}
	let summary: ReviewSummary | null = null;
	try {
		const page = await pageRead((client, options) =>
			client.reviews.list(
				{ product_id: productId, first: MOST_REVIEWS },
				options,
			),
		);
		const reviews: ShownReview[] = page.data
			.filter(
				(review) =>
					review.status === "published" &&
					Number.isInteger(review.stars) &&
					review.stars >= 1 &&
					review.stars <= 5,
			)
			.map((review) => ({
				id: review.id,
				stars: review.stars,
				title: cut(review.title),
				body: cut(review.description),
				date: review.published_at ?? review.created_at,
				author: shortName(review.user?.name),
				paid: review.paid_for_product === true,
			}))
			.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
		if (reviews.length > 0) {
			const total = reviews.reduce((sum, review) => sum + review.stars, 0);
			summary = {
				average: Math.round((total / reviews.length) * 10) / 10,
				reviews,
				more: page.response.page_info.has_next_page === true,
			};
		}
	} catch (failure) {
		logFailure("Reading the hero's reviews", failure);
	}
	reviewsKept = {
		product: productId,
		until: Date.now() + REVIEWS_KEPT_MS,
		reviews: summary,
	};
	return summary;
}

function noHero(): HomeData {
	return { hero: null, addOn: null, reviews: null, described: null, today: todayText() };
}

/**
 * The home page's products: the one labeled hero and the one labeled
 * add-on, each only once it ships automatically (CJ connected, the store's
 * signing key there, every visible variant CJ-mapped with real stock:
 * src/dropship/selling.server.ts).
 * No such hero is a store not set up yet, and the page shows its demo
 * (with the owner's sign-in button only when there's no visible hero). A hero gone since it was found (hidden, archived, deleted) is
 * looked for again, once. With the hero come its real reviews, and which
 * products.config.ts block (if any) describes it.
 */
export async function loadHome(): Promise<HomeData> {
	const accountId = storefrontAccountId();
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const { heroId, addOnId } = await findProducts(accountId);
		if (!heroId) return noHero();
		// dropship: nothing is for sale until it ships automatically.
		if (!(await readyToSell(accountId, heroId))) return noHero();
		const [hero, addOn, reviews, described] = await Promise.all([
			heroOffer(heroId),
			addOnId
				? addOnReady(accountId, addOnId).then((ready) =>
						ready ? addOnOffer(addOnId) : null,
					)
				: null,
			heroReviews(heroId),
			heroDescribed(accountId, heroId),
		]);
		if (hero) return { hero, addOn, reviews, described, today: todayText() };
		found = null;
	}
	return noHero();
}

/**
 * The only products the store shows anywhere: the hero and the add-on, by
 * the home page's rule (labeled, and each only once it ships
 * automatically). The Shop page lists nothing else, and any other
 * product's page is not found: the $0 product Whop gives every website
 * app (named after the app), an old import, a test. Built from the home
 * page's kept reads, so a page view adds no Whop call beyond them. A read
 * Whop doesn't answer is thrown.
 */
export async function shownProductIds(): Promise<ReadonlySet<string>> {
	const accountId = storefrontAccountId();
	const { heroId, addOnId } = await findProducts(accountId);
	// dropship: nothing is shown before it ships automatically.
	if (!heroId || !(await readyToSell(accountId, heroId))) return new Set();
	const addOn = addOnId ? await addOnReady(accountId, addOnId) : false;
	return new Set(addOn && addOnId ? [heroId, addOnId] : [heroId]);
}

// Each policy page and the Whop account document it shows.
const POLICY_DOCUMENTS = {
	"refund-policy": "return_policy",
	"privacy-policy": "privacy_policy",
	"terms-of-service": "terms_of_service",
	"shipping-policy": "shipping_policy",
} as const satisfies Partial<Record<PolicySlug, keyof Account>>;

const ACCOUNT_KEPT_MS = 60_000;
const POLICY_TEXT_LIMIT = 64_000;
const POLICY_TEXT_MS = 3_000;
const TEXT_TYPES = /^text\/(plain|markdown)\b/i;

type KeptAccount = {
	account: string;
	until: number;
	title: string | null;
	policies: Partial<Record<PolicySlug, PublishedPolicy>>;
};

let accountKept: KeptAccount | null = null;

// A text document is shown on the page; any other (a PDF) is linked.
async function policyText(file: {
	url: string;
	content_type: string | null;
	size: number | null;
}): Promise<string | null> {
	if (!file.content_type || !TEXT_TYPES.test(file.content_type)) return null;
	if (file.size !== null && file.size > POLICY_TEXT_LIMIT) return null;
	try {
		const response = await fetch(file.url, {
			signal: AbortSignal.timeout(POLICY_TEXT_MS),
		});
		if (!response.ok) return null;
		const text = await response.text();
		return text.length <= POLICY_TEXT_LIMIT ? text : null;
	} catch (failure) {
		logFailure("Reading a published policy's text", failure);
		return null;
	}
}

async function readAccount(accountId: string): Promise<KeptAccount> {
	if (accountKept?.account === accountId && accountKept.until > Date.now()) {
		return accountKept;
	}
	const account = await pageRead((client, options) =>
		client.accounts.retrieve({ id: accountId }, options),
	);
	const policies: KeptAccount["policies"] = {};
	await Promise.all(
		Object.entries(POLICY_DOCUMENTS).map(async ([slug, field]) => {
			const file = account[field];
			const url = file?.url;
			if (!file || !url || !url.startsWith("https://")) return;
			policies[slug as PolicySlug] = {
				url,
				filename: file.filename,
				text: await policyText({ ...file, url }),
			};
		}),
	);
	accountKept = {
		account: accountId,
		until: Date.now() + ACCOUNT_KEPT_MS,
		title: account.title || null,
		policies,
	};
	return accountKept;
}

/**
 * A policy page: the document the business published in Whop for it, if
 * any. The page falls back to the store's own settings (store.config.ts)
 * only when there is none. An account that can't be read is said so, never
 * shown as having published nothing.
 */
export async function loadPolicy(slug: PolicySlug): Promise<PolicyPage> {
	try {
		const account = await readAccount(storefrontAccountId());
		return {
			slug,
			businessName: account.title,
			published: account.policies[slug] ?? null,
		};
	} catch (failure) {
		logFailure("Reading the store's policies", failure);
		return { slug, businessName: null, published: null, unread: true };
	}
}

// The business's name for the header and footer, kept a few minutes: every
// page's first render asks for it. A name set in store.config.ts wins.
const NAME_KEPT_MS = 5 * 60_000;
let nameKept: { account: string; until: number; name: string | null } | null = null;

/**
 * The name the store shows: STORE_CONFIG.name, else the Whop business's own
 * name (GET /accounts/{id}), else null when neither is there or Whop didn't
 * answer.
 */
export async function shownStoreName(): Promise<string | null> {
	const configured = STORE_CONFIG.name.trim();
	if (configured) return configured;
	const accountId = storefrontAccountId();
	const now = Date.now();
	if (nameKept?.account === accountId && nameKept.until > now) return nameKept.name;
	try {
		const account = await pageRead((client, options) =>
			client.accounts.retrieve({ id: accountId }, options),
		);
		const name = account.title?.trim() || null;
		nameKept = { account: accountId, until: now + NAME_KEPT_MS, name };
		return name;
	} catch (failure) {
		logFailure("Reading the store's name", failure);
		return null;
	}
}
