import { afterAnswerRunner } from "../dropship/after-answer.server";
import { readyToSell } from "../dropship/selling.server";
import { logFailure } from "../lib/checkout/order.handlers";
import type { ProductView } from "../lib/variant-selection";
import {
	type CollectionItem,
	loadCollectionStretch,
	loadProductView,
	pageRead,
	storefrontAccountId,
} from "../whop.server";
import { devCatalogItems, devProductMeta, devProductView } from "./dev-catalog";
import type { ShopMeta } from "./meta";
import { shopMeta } from "./meta";

// `bun run dev` with no Whop login (no WHOP_ACCOUNT_ID): the pages show the
// catalog the blueprint ships with (dev-catalog.ts). Never on the live store.
function offline(): boolean {
	return import.meta.env.DEV && !process.env.WHOP_ACCOUNT_ID;
}

// The store's catalog: every visible product of the business that costs
// something, in the order its `sort` metadata gives (src/shop/meta.ts).
// The $0 product Whop gives every website app is left out, and so is any
// other free product. Hidden and archived products never show.
//
// Read from the store's own Whop account at runtime and kept 30 seconds per
// isolate, so a page view costs no catalog listing and a product just
// added on whop.com shows within a minute. After that, a catalog that loaded
// is still served at once, up to 10 minutes after it was read, while one
// fresh read runs after the answer: a page never waits on Whop just because
// the last visit was a while ago. A piece sold in those minutes can show
// for sale for one more page view; checkout reads its stock itself and
// refuses it. Like whop.server.ts, only reached from inside a
// createServerFn handler.

export type CatalogItem = Omit<CollectionItem, "free">;

export type Catalog = {
	items: CatalogItem[];
	/** The catalog didn't load: pages offer to try again. */
	unread?: true;
};

const KEPT_MS = 30_000;
const STALE_MS = 10 * 60_000;
const UNREAD_KEPT_MS = 5_000;
// A fresh read that hasn't answered in this long no longer holds back the next.
const READ_GIVES_WAY_MS = 30_000;

let kept: { account: string; at: number; until: number; catalog: Catalog } | null = null;
let readingSince = 0;

function ordered(items: readonly CollectionItem[]): CatalogItem[] {
	return items
		.filter((item) => !item.free)
		.map(({ free: _free, ...item }) => item)
		.sort(
			(a, b) =>
				a.meta.sort - b.meta.sort || a.title.localeCompare(b.title),
		);
}

async function readCatalog(): Promise<Catalog> {
	try {
		const stretch = await loadCollectionStretch("all", null);
		return stretch.unread
			? { items: [], unread: true }
			: { items: ordered(stretch.items) };
	} catch (failure) {
		logFailure("Reading the store's catalog", failure);
		return { items: [], unread: true };
	}
}

function keep(account: string, catalog: Catalog): void {
	const now = Date.now();
	kept = {
		account,
		at: now,
		until: now + (catalog.unread ? UNREAD_KEPT_MS : KEPT_MS),
		catalog,
	};
}

export async function loadCatalog(): Promise<Catalog> {
	if (offline()) return { items: devCatalogItems() };
	const accountId = storefrontAccountId();
	const now = Date.now();
	if (kept?.account === accountId && kept.until > now) return kept.catalog;
	if (kept?.account === accountId && !kept.catalog.unread && now - kept.at < STALE_MS) {
		const served = kept;
		if (now - readingSince > READ_GIVES_WAY_MS) {
			const started = now;
			readingSince = started;
			const after = await afterAnswerRunner();
			after("Reading the store's catalog again", async () => {
				try {
					const catalog = await readCatalog();
					if (!catalog.unread) keep(accountId, catalog);
					// Whop didn't answer: the catalog served now stays a few
					// seconds more before the next try.
					else if (kept === served) kept.until = Date.now() + UNREAD_KEPT_MS;
				} finally {
					if (readingSince === started) readingSince = 0;
				}
			});
		}
		return served.catalog;
	}
	const catalog = await readCatalog();
	keep(accountId, catalog);
	return catalog;
}

/** The ids of every product the store shows. A catalog that didn't load is thrown. */
export async function shownProductIds(): Promise<ReadonlySet<string>> {
	const catalog = await loadCatalog();
	if (catalog.unread) throw new Error("The store's catalog didn't load.");
	return new Set(catalog.items.map((item) => item.id));
}

export type ProductDetail = {
	view: ProductView;
	meta: ShopMeta;
	/** The store takes real orders for it now (open, and on sale). */
	selling: boolean;
};

async function productMeta(productId: string): Promise<ShopMeta> {
	try {
		const product = await pageRead((client, options) =>
			client.products.retrieve({ id: productId }, options),
		);
		return shopMeta(product.metadata);
	} catch (failure) {
		logFailure("Reading a product's metadata", failure);
		return shopMeta(null);
	}
}

/** A product the store shows, by slug or id, with its hints; null when it isn't one. */
export async function loadProductDetail(slug: string): Promise<ProductDetail | null> {
	if (offline()) {
		const view = devProductView(slug);
		return view ? { view, meta: devProductMeta(slug), selling: false } : null;
	}
	const shown = await shownProductIds();
	if (shown.size === 0) return null;
	const view = await loadProductView(slug);
	if (!view || !shown.has(view.id)) return null;
	const [meta, selling] = await Promise.all([
		productMeta(view.id),
		readyToSell(storefrontAccountId(), view.id).catch((failure: unknown) => {
			logFailure("Checking the store takes orders", failure);
			return false;
		}),
	]);
	return { view, meta, selling };
}
