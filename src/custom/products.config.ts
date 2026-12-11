// Optional: words for products the CJ add-on's importer adds from a CJ link
// (AGENTS.md, "Connect a supplier"). The storefront never reads this file;
// every product's words, photos and prices come from Whop.
//
// This file is public: it ships in the site's source archive. Never put
// costs, keys or anyone's personal details in it.

export type DefaultProduct = {
	/** A short name for this block, used in logs and the importer's summary. */
	key: string;
	/** The CJ product page. */
	cjLink: string;
	/** The CJ option the store sells, in packs of 1, 2 and 3. */
	vid: string;
	/** The last day (YYYY-MM-DD, US Eastern) it is the default. null: no end. */
	until: string | null;
	/**
	 * CJ lists it from a partner supplier, not CJ's own warehouse. The
	 * importer asks before using a partner's product as the hero; true here
	 * is that answer, given once, for this product only. Set it true only
	 * when the store's owner has accepted it; otherwise the owner answers at
	 * import (`bun run import -- --partner-ok`, or the tick on /admin/import).
	 */
	partnerSupplier: boolean;
	/**
	 * What the owner must know before selling it (safety rules, labels,
	 * certificates), shown with the importer's warnings. null: nothing.
	 */
	caution: string | null;
	/** The title in Whop, the checkout and receipts. No brand words. */
	name: string;
	headline: string;
	/** Names the bundle rows: "1 calendar", "2 calendars". */
	unit: { one: string; many: string };
	/** Three or four short facts, shown under the title. */
	highlights: string[];
	/**
	 * CJ's own photos, in the order that tells the story: the product in
	 * use (or alone), what's in the package, its size or how it works, the
	 * result. The demo shows these, and the importer copies these, in this
	 * order, to the product in Whop.
	 */
	images: string[];
	/**
	 * The buyer's questions about the product itself: its size, how it works
	 * (or lights up, or is powered), and what's in the package. They show
	 * first, before the store's own questions (store.config.ts `faq`).
	 */
	faq: { question: string; answer: string }[];
	/**
	 * When it arrives. On this product's page it replaces `{delivery}` in the
	 * store's questions. Keep it in line with the CJ line it ships on.
	 */
	delivery: string;
	/**
	 * An order-by line added to the announcement bar through its date (US
	 * Eastern), then dropped. null: none.
	 */
	orderBy: { date: string; text: string } | null;
	/**
	 * The mid-page "see it in use" block. `video`: an mp4 address (CJ's
	 * product video, or your own), played muted on a loop. `image` shows
	 * when there's no video.
	 */
	media: { video: string; image: string; title: string; text: string };
	/**
	 * USD prices of 1, 2 and 3 packs: what the importer sets in Whop (it
	 * refuses a price under CJ's landed cost), and the demo's sample prices.
	 * No compare-at price: this product has no real former price.
	 */
	prices: [number, number, number];
	/**
	 * A small extra that ships in the same parcel (same CJ warehouse and
	 * line, same kind of stock), shown inside the picked bundle. null: none.
	 */
	addOn: {
		cjLink: string;
		vid: string;
		name: string;
		/** The add-on's text in Whop: only what CJ's listing states. */
		description: string;
		/** The demo's photo of it. */
		image: string;
		price: number;
	} | null;
};

/**
 * Words for products added from a CJ link with the CJ add-on's importer
 * (`bun run import`, AGENTS.md "Connect a supplier"). Empty: the importer
 * drafts a block from CJ's listing for each product it adds. The storefront
 * itself never reads this file: product words come from Whop.
 */
export const DEFAULT_PRODUCTS: readonly DefaultProduct[] = [];
