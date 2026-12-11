import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { logFailure } from "../lib/checkout/order.handlers";
import {
	type Catalog,
	type CatalogItem,
	loadCatalog,
	loadProductDetail,
	type ProductDetail,
} from "./catalog.server";
import { afterAnswerRunner } from "../dropship/after-answer.server";
import { storeTakesOrders } from "../dropship/selling.server";
import { ensurePromoCodes } from "./codes.server";

// The storefront's server functions: the home page (the store's product),
// the Shop page and a product page. Each reads the store's own Whop catalog
// (catalog.server.ts).

// A store's own promo codes are made, if missing, after the answer
// (codes.server.ts).
async function codesAfterAnswer(): Promise<void> {
	const after = await afterAnswerRunner();
	after("Making the store's promo codes", ensurePromoCodes);
}

export const loadShop = createServerFn({ method: "GET" }).handler(
	async (): Promise<Catalog & { open: boolean }> => {
		await codesAfterAnswer();
		const [catalog, open] = await Promise.all([
			loadCatalog(),
			storeTakesOrders().catch(() => false),
		]);
		return { ...catalog, open };
	},
);

export type ProductPageData = {
	detail: ProductDetail;
	/** The product's slug: its photos, kind and fit notes in catalog.config.ts. */
	slug: string;
	/** The store's other products, when it has any. */
	more: CatalogItem[];
};

const MORE = 4;

export type HomeData = {
	/** The first product in the catalog's order, in full; null when there is none. */
	product: ProductPageData | null;
	/** The catalog didn't load: the page offers to try again. */
	unread?: true;
};

export const loadHome = createServerFn({ method: "GET" }).handler(
	async (): Promise<HomeData> => {
		await codesAfterAnswer();
		try {
			const catalog = await loadCatalog();
			if (catalog.unread) return { product: null, unread: true };
			const first = catalog.items[0];
			if (!first) return { product: null };
			const detail = await loadProductDetail(first.slug);
			if (!detail) return { product: null };
			return { product: { detail, slug: first.slug, more: catalog.items.slice(1, 1 + MORE) } };
		} catch (failure) {
			logFailure("Loading the home page", failure);
			throw failure;
		}
	},
);

export const loadProduct = createServerFn({ method: "GET" })
	.validator((slug: string): unknown => slug)
	.handler(async ({ data }): Promise<ProductPageData> => {
		let detail: ProductDetail | null = null;
		try {
			detail = typeof data === "string" ? await loadProductDetail(data) : null;
		} catch (failure) {
			logFailure("Loading a product", failure);
			throw failure;
		}
		if (!detail) throw notFound();
		const catalog = await loadCatalog();
		const own = catalog.items.find((item) => item.id === detail.view.id);
		const slug = own?.slug ?? (typeof data === "string" ? data : "");
		const more = catalog.items.filter((item) => item.id !== detail.view.id).slice(0, MORE);
		return { detail, slug, more };
	});
