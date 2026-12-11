import type { Amount } from "../../lib/checkout/order";
import type { PlanChoice } from "../../lib/storefront-account";
import type { ProductView } from "../../lib/variant-selection";

// Browser-safe: the home page's components import these. Reading them
// happens in store.server.ts.

// What a variant adds to the kit's PlanChoice on the home page. `struck` is
// its compare-at price (`strike_through_initial_price`) when above its
// price. `left` is how many one order can still buy (the kit's
// `unitsForSale`), or null when its stock isn't limited or isn't known.
export type PlanExtras = {
	image: string | null;
	struck: Amount | null;
	left: number | null;
};

export type HeroOffer = {
	product: ProductView;
	extras: Record<string, PlanExtras>;
};

// The optional second cart line, from the product labeled `add-on`: a
// product with its photo, or a service line (no photo) whose one-line
// `note` says what it is. `note` is the product's headline in Whop.
export type AddOnOffer = {
	productId: string;
	title: string;
	image: string | null;
	note: string | null;
	plan: PlanChoice;
};

// One published review from Whop's own reviews of the hero product, with
// only what the page shows: never the reviewer's username or id.
export type ShownReview = {
	id: string;
	stars: number;
	title: string | null;
	body: string | null;
	// ISO date it was published (or written, when Whop has no publish date).
	date: string;
	// "Ada B.", from the reviewer's display name, or null.
	author: string | null;
	// Whop says the reviewer paid for the product.
	paid: boolean;
};

// The hero's real reviews. Null (and no reviews block, no stars) while it
// has none, or Whop didn't answer. `more`: Whop has more than were read,
// and `average` covers only `reviews`.
export type ReviewSummary = {
	average: number;
	reviews: ShownReview[];
	more: boolean;
};

// No hero: the store isn't set up, and the page shows its demo (the
// default product on `today`).
// `described`: the key of the products.config.ts block the hero is (its
// private CJ mapping names that block's CJ product), so the page may use
// that block's facts, questions and photos about it. Null: none is.
// `today`: the server's date (YYYY-MM-DD, US Eastern), so the page and its
// hydration pick the same default product and order-by line.
export type HomeData = {
	hero: HeroOffer | null;
	addOn: AddOnOffer | null;
	reviews: ReviewSummary | null;
	described: string | null;
	today: string;
};

export const POLICY_SLUGS = [
	"refund-policy",
	"privacy-policy",
	"terms-of-service",
	"shipping-policy",
	"contact-information",
] as const;

export type PolicySlug = (typeof POLICY_SLUGS)[number];

export function isPolicySlug(slug: string): slug is PolicySlug {
	return (POLICY_SLUGS as readonly string[]).includes(slug);
}

// A policy the business published in Whop: the document's link, and its
// text when it is a text file small enough to show on the page.
export type PublishedPolicy = {
	url: string;
	filename: string | null;
	text: string | null;
};

export type PolicyPage = {
	slug: PolicySlug;
	businessName: string | null;
	published: PublishedPolicy | null;
	// The account couldn't be read: the page says so rather than claim
	// nothing is published.
	unread?: true;
};
