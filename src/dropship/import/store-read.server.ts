import { WhopError } from "@whop/sdk";
import { STORE_CONFIG } from "../../custom/store.config";
import { storefrontAccountId, whopClient } from "../../whop.server";
import { readMapping, type SupplierMapping } from "../suppliers/mapping";
import type { ImportCode } from "./codes";
import type { StoreProductSummary, StoreSummary } from "./plan";

// What the importer needs to know about the store as it stands: its hero
// and add-on products, the CJ shipping line their options already use, the
// tax category to share, and the business's name. Read fresh on each step,
// on the store's own key, behind the owner gate only.

const READS = { timeoutInSeconds: 6, maxRetries: 1 };
const VISIBLE = "visible";

export type StoreProduct = StoreProductSummary & {
	taxCodeId: string | null;
	taxName: string | null;
	taxPhysical: boolean;
	/** Visible variants' ids and their CJ mappings, when they have one. */
	variantMappings: { id: string; mapping: SupplierMapping | null }[];
};

export type StoreRead = {
	accountId: string;
	hero: StoreProduct | null;
	addOn: StoreProduct | null;
	summary: StoreSummary;
	/** The account's default tax category, when it is set. */
	accountTax: { id: string; name: string; physical: boolean } | null;
};

/** Whop's answer as one of the importer's codes. */
export function whopFailure(failure: unknown): ImportCode {
	if (failure instanceof WhopError) {
		const status = failure.statusCode ?? null;
		if (status === 401 || status === 403) return "whop_refused";
		if (status !== null && status >= 400 && status < 500) return "whop_refused";
	}
	return "whop_unreachable";
}

function taxOf(value: unknown): { id: string; name: string; physical: boolean } | null {
	if (typeof value !== "object" || value === null) return null;
	const record = value as Record<string, unknown>;
	return typeof record.id === "string" && record.id
		? {
				id: record.id,
				name: typeof record.name === "string" ? record.name : "",
				physical: record.product_type === "physical",
			}
		: null;
}

async function labeled(accountId: string, label: string) {
	const page = await whopClient(READS).products.list({
		account_id: accountId,
		visibilities: [VISIBLE],
		labels: [label.toLowerCase()],
		first: 10,
	});
	return page.data;
}

/** One product's visible variants with their CJ mappings. */
export async function productVariants(
	accountId: string,
	productId: string,
): Promise<{ id: string; mapping: SupplierMapping | null; raw: Record<string, unknown> }[]> {
	const page = await whopClient(READS).variants.list({
		account_id: accountId,
		product_ids: [productId],
		visibilities: [VISIBLE],
		first: 100,
	});
	return page.data.map((variant) => {
		const read = readMapping(variant.internal_notes);
		return {
			id: variant.id,
			mapping: read.ok ? read.mapping : null,
			raw: variant as unknown as Record<string, unknown>,
		};
	});
}

async function summarize(accountId: string, productId: string, title: string): Promise<StoreProduct> {
	const [product, variants] = await Promise.all([
		whopClient(READS).products.retrieve({ id: productId }),
		productVariants(accountId, productId),
	]);
	const mappings = variants.flatMap((variant) => (variant.mapping ? [variant.mapping] : []));
	const lines = [...new Set(mappings.map((mapping) => `${mapping.from}\u0000${mapping.line}`))];
	const [from, line] = lines.length === 1 ? (lines[0] as string).split("\u0000") : [null, null];
	// The warehouse its options name (one store, one warehouse); null when
	// none names one, or they disagree.
	const warehouses = [...new Set(mappings.flatMap((mapping) => (mapping.wh ? [mapping.wh] : [])))];
	const tax = taxOf(product.product_tax_code);
	return {
		id: productId,
		title,
		variants: variants.length,
		mapped: mappings.length,
		ready: variants.filter((variant) => variant.mapping !== null && !variant.raw.unlimited_stock).length,
		line: line ?? null,
		from: from ?? null,
		wh: warehouses.length === 1 ? (warehouses[0] as string) : null,
		pids: [...new Set(mappings.map((mapping) => mapping.pid))],
		taxCodeId: tax?.id ?? null,
		taxName: tax?.name ?? null,
		taxPhysical: tax?.physical ?? false,
		variantMappings: variants.map(({ id, mapping }) => ({ id, mapping })),
	};
}

/**
 * The store's hero and add-on (visible products with those labels, as the
 * home page finds them), their CJ line, and the business's name and tax
 * category. Throws when Whop doesn't answer.
 */
export async function readStore(): Promise<StoreRead> {
	const accountId = storefrontAccountId();
	const [heroes, addOns, account] = await Promise.all([
		labeled(accountId, STORE_CONFIG.heroLabel),
		labeled(accountId, STORE_CONFIG.addOnLabel),
		whopClient(READS).accounts.retrieve({ id: accountId }),
	]);
	const heroListed = heroes[0] ?? null;
	const addOnListed = addOns.find((product) => product.id !== heroListed?.id) ?? null;
	const [hero, addOn] = await Promise.all([
		heroListed ? summarize(accountId, heroListed.id, heroListed.title) : null,
		addOnListed ? summarize(accountId, addOnListed.id, addOnListed.title) : null,
	]);
	const accountTax = taxOf(account.product_tax_code);
	const lineFrom = (product: StoreProduct | null) =>
		product?.line && product.from ? { line: product.line, from: product.from, wh: product.wh ?? null } : null;
	// The hero sets the line; an add-on alone (its hero archived) keeps its own.
	const line = lineFrom(hero) ?? lineFrom(addOn);
	const taxCode = hero?.taxCodeId
		? { name: hero.taxName ?? "", physical: hero.taxPhysical, source: "hero" as const }
		: accountTax
			? { name: accountTax.name, physical: accountTax.physical, source: "account" as const }
			: null;
	const strip = (product: StoreProduct | null): StoreProductSummary | null =>
		product
			? {
					id: product.id,
					title: product.title,
					variants: product.variants,
					mapped: product.mapped,
					ready: product.ready,
					line: product.line,
					from: product.from,
					wh: product.wh ?? null,
					pids: product.pids,
				}
			: null;
	return {
		accountId,
		hero,
		addOn,
		accountTax,
		summary: {
			hero: strip(hero),
			addOn: strip(addOn),
			line,
			storeName: (STORE_CONFIG.name || account.title || "").trim(),
			taxCode,
		},
	};
}

/**
 * Every CJ line, warehouse country and warehouse the store's other mapped
 * options use: the hero's and the add-on's visible options, plus
 * `productId`'s (any visibility of product, visible options), leaving out
 * `exceptVariantId`.
 */
export async function linesInUse(
	store: StoreRead,
	productId: string | null,
	exceptVariantId?: string,
): Promise<{ line: string; from: string; wh: string | null }[]> {
	const mappings: SupplierMapping[] = [];
	const seen = new Set<string>();
	for (const product of [store.hero, store.addOn]) {
		for (const variant of product?.variantMappings ?? []) {
			seen.add(variant.id);
			if (variant.mapping && variant.id !== exceptVariantId) mappings.push(variant.mapping);
		}
	}
	if (productId && productId !== store.hero?.id && productId !== store.addOn?.id) {
		for (const variant of await productVariants(store.accountId, productId)) {
			if (seen.has(variant.id) || variant.id === exceptVariantId) continue;
			if (variant.mapping) mappings.push(variant.mapping);
		}
	}
	const unique = new Map(
		mappings.map((mapping) => [`${mapping.from}\u0000${mapping.line}\u0000${mapping.wh ?? ""}`, mapping]),
	);
	return [...unique.values()].map((mapping) => ({ line: mapping.line, from: mapping.from, wh: mapping.wh ?? null }));
}
