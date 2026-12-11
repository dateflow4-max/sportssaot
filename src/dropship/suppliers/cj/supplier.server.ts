import { cjPhone, cjPhoneOk } from "../../../custom/phone";
import type { HoldReason } from "../../holds";
import { shipsFromOf } from "../../import/plan";
import { warehouseKey } from "../mapping";
import {
	type BuiltOrder,
	type OrderBody,
	type OrderDraft,
	type OrderStage,
	orderItems,
	type StockKind,
	type Supplier,
	type SupplierFailure,
	type SupplierOrder,
	type SupplierProduct,
	type SupplierSession,
} from "../supplier";
import { cjCountryName, cjProvince } from "./address";
import {
	CJ_DUPLICATE_ORDER,
	CjAuthError,
	type CjClient,
	CjError,
	type CjInventory,
	type CjOrderDetail,
	type CjOrderInput,
	type CjProduct,
	cjProductFromLink,
	CjThrottleError,
	type CjTipItem,
	CjUnavailableError,
	describeCjError,
} from "./client";
import { cjClient, cjConnection } from "./connection.server";
import { cjImageUrl } from "./images";
import { payCjOrder, routeCjOrder, submitCjOrder } from "./order-route";
import { cjWebhook } from "./push.server";

// CJ Dropshipping behind the store's Supplier interface (../supplier.ts):
// the order body CJ's createOrderV2 takes, CJ's order states, CJ's error
// codes, its product reads with US stock, freight quotes and its pushes.
// Every CJ call goes through client.ts, so CJ's 1-per-second spacing holds
// for all of them.
//
// Verified live Oct 14 to 16, 2026: product/query, getInventoryByPid,
// freightCalculate, createOrderV2 (payType 3), addCart, getOrderDetail and
// deleteOrder. On CJ sandbox orders Oct 17: getOrderLogisticsInfo,
// updateLogistics, addCartConfirm, saveGenerateParentOrder, payBalanceV2,
// warehouse/detail and freightCalculateTip. payBalance, getOrderDetailBatch,
// the product subscription and addToMyProduct are written from CJ's docs
// (UNTESTED, see client.ts).
//
// Warehouses (Oct 17, after the first real order: CJ put a lone add-on on a
// warehouse without its stock, and MyCJ refused the payment): the store
// counts only stock CJ holds itself, by sub-warehouse; the importer keeps
// the warehouse that holds it in the mapping (`wh`) and prices its lines
// from it (freightCalculateTip); the order goes as merchant logistics
// (shopLogisticsType 2), where the line picks the warehouse; and after a
// create the store routes the order to a line whose warehouse has the stock
// (order-route.ts) before CJ's cart, and in Auto-pay only pays once CJ
// accepts the order for payment.

// Far beyond any real order; more is a mistake worth a look.
const MAX_CJ_QUANTITY = 999;
// CJ's field limits for createOrderV2.
const LIMITS = { name: 50, city: 50, province: 50, zip: 20, address: 200, lineItemId: 125 };

// CJ's order statuses the store acts on; any other is "other".
const STAGES = new Map<string, OrderStage>([
	["CREATED", "new"],
	["IN_CART", "in_cart"],
	["UNPAID", "awaiting_payment"],
	["TRASH", "cancelled"],
	["CANCELLED", "cancelled"],
	["CANCELED", "cancelled"],
]);

/** CJ's order as the store reads every supplier's. */
export function cjOrder(detail: CjOrderDetail): SupplierOrder {
	const status = detail.orderStatus?.toUpperCase() ?? null;
	return {
		// CJ's order code ("SD..."), the id addCart, payBalance and deleteOrder take.
		orderId: detail.cjOrderCode ?? detail.orderId,
		orderNumber: detail.orderNumber,
		status,
		stage: (status && STAGES.get(status)) || "other",
		trackingNumber: detail.trackNumber,
		trackingUrl: detail.trackingUrl,
		carrier: detail.trackingProvider,
		postage: detail.postageAmount,
		warehouse: detail.storageName,
		warehouseId: detail.storageId,
		line: detail.logisticName,
		productCost: detail.productAmount,
	};
}

/** CJ's failure, read: its error classes first, then its codes. */
export function cjFailure(failure: unknown): SupplierFailure {
	const base = {
		detail: describeCjError(failure),
		code: failure instanceof CjError ? failure.code : null,
		status: failure instanceof CjError ? failure.status : null,
		// createOrderV2 for an order number CJ already has, whatever else
		// the answer says.
		duplicate: failure instanceof CjError && failure.code === CJ_DUPLICATE_ORDER,
		allowanceUsed: false,
	};
	if (failure instanceof CjThrottleError) {
		// CJ's daily API points ("points") are spent, not just a busy second.
		return { ...base, kind: "throttled", transient: true, allowanceUsed: /points/i.test(failure.message) };
	}
	if (failure instanceof CjUnavailableError) return { ...base, kind: "unavailable", transient: true };
	if (failure instanceof CjAuthError) return { ...base, kind: "auth", transient: false };
	if (!(failure instanceof CjError)) return { ...base, kind: "unknown", transient: false };
	const kind: SupplierFailure["kind"] = (() => {
		switch (failure.code) {
			case 1604000:
			case 1604001:
				return "balance";
			case 1602000:
			case 1602001:
			case 1602002:
			case 1602003:
				return "product_unavailable";
			case 1603102:
				return "out_of_stock";
			case 1605000:
			case 1605001:
			case 1605002:
				return "shipping_line";
			case 16900500:
				return "quota";
			case 1606010:
				return "webhook_off";
			default:
				return "rejected";
		}
	})();
	return { ...base, kind, transient: false };
}

const STOCK_KIND: Record<ReturnType<typeof shipsFromOf>, StockKind> = {
	cj_warehouse: "own",
	partner: "partner",
	unknown: "unknown",
};

type VariantStock = {
	stock: number;
	warehouses: { id: string; stock: number }[] | null;
	notHeld: number | null;
};

/**
 * Units CJ holds itself in one country entry: its own count when it gives
 * one, else the sub-warehouses' sum, else everything it lists (a read with
 * no breakdown, as product/query's).
 */
function held(entry: CjInventory): number {
	if (entry.cj !== null) return entry.cj;
	if (entry.stock.some((place) => place.inventory !== null)) {
		return entry.stock.reduce((sum, place) => sum + (place.inventory ?? 0), 0);
	}
	return entry.total;
}

/**
 * One variant's stock in `country`. CJ's own stock (`own`): only what CJ
 * holds, by sub-warehouse, largest first. A partner's listing: its feed
 * count, with no warehouses (the partner ships it).
 */
function countsIn(entries: CjInventory[], country: string, own: boolean): VariantStock {
	const here = entries.filter((entry) => entry.countryCode.toUpperCase() === country);
	const whole = (value: number) => Math.max(0, Math.floor(value));
	if (!own) {
		return { stock: whole(here.reduce((sum, entry) => sum + entry.total, 0)), warehouses: null, notHeld: null };
	}
	const byId = new Map<string, number>();
	for (const entry of here) {
		for (const place of entry.stock) {
			// A sub-warehouse with no count of its own, alone in its country:
			// it holds the country's count.
			const count = place.inventory ?? (entry.stock.length === 1 ? held(entry) : 0);
			byId.set(place.id, (byId.get(place.id) ?? 0) + whole(count));
		}
	}
	const told = here.some((entry) => entry.cj !== null || entry.factory !== null);
	return {
		stock: whole(here.reduce((sum, entry) => sum + held(entry), 0)),
		warehouses:
			byId.size > 0
				? [...byId].map(([id, stock]) => ({ id, stock })).sort((a, b) => b.stock - a.stock)
				: null,
		notHeld: told
			? whole(here.reduce((sum, entry) => sum + (entry.factory ?? Math.max(0, entry.total - held(entry))), 0))
			: null,
	};
}

/**
 * Each option's stock in `country`: CJ's per-warehouse read, else its
 * listing's count.
 */
async function stockIn(
	client: CjClient,
	product: CjProduct,
	country: string,
	own: boolean,
): Promise<{ byVid: Map<string, VariantStock>; source: "warehouse" | "listing" }> {
	let warehouse: Map<string, CjInventory[]> | null = null;
	try {
		warehouse = await client.inventoryByPid(product.pid);
	} catch (failure) {
		// The listing counts below stand in; a refused token fails the
		// next call anyway.
		if (failure instanceof CjAuthError) throw failure;
		warehouse = null;
	}
	const byVid = new Map<string, VariantStock>();
	let listing = warehouse === null;
	for (const variant of product.variants) {
		const counts = warehouse?.get(variant.vid);
		if (counts) {
			byVid.set(variant.vid, countsIn(counts, country, own));
			continue;
		}
		listing = true;
		byVid.set(
			variant.vid,
			variant.inventories.length
				? countsIn(variant.inventories, country, own)
				: { stock: Math.max(0, Math.floor(variant.inventoryNum ?? 0)), warehouses: null, notHeld: null },
		);
	}
	return { byVid, source: listing ? "listing" : "warehouse" };
}

const CARRIER_KEY = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A CJ line ("USPS+", "UniUni+") run by one of these carriers ("USPS", "UniUni"). */
function byCarrier(line: string, carriers: string[]): boolean {
	const key = CARRIER_KEY(line);
	return carriers.some((carrier) => {
		const name = CARRIER_KEY(carrier);
		return name.length > 0 && key.startsWith(name);
	});
}

// Each product's freight facts (its options' SKU, weight and volume, CJ's
// logistics attributes), kept a while in this isolate: freightCalculateTip
// needs them for every quote, and an import quotes each option and pack.
// Plain data only, never a promise.
const FREIGHT_FACTS_MS = 30 * 60_000;
const FREIGHT_FACTS_MOST = 40;
const freightFacts = new Map<string, { at: number; product: CjProduct }>();

function keepFreightFacts(product: CjProduct): void {
	freightFacts.delete(product.pid);
	freightFacts.set(product.pid, { at: Date.now(), product });
	for (const pid of freightFacts.keys()) {
		if (freightFacts.size <= FREIGHT_FACTS_MOST) break;
		freightFacts.delete(pid);
	}
}

/**
 * The items as freightCalculateTip takes them, or null when one can't be
 * described (no product id, no SKU, weight or volume from CJ): the quote
 * then falls back to freightCalculate.
 */
async function tipItems(
	client: CjClient,
	items: { vid: string; quantity: number; pid?: string }[],
): Promise<CjTipItem[] | null> {
	const described: CjTipItem[] = [];
	for (const item of items) {
		if (!item.pid) return null;
		const kept = freightFacts.get(item.pid);
		let product = kept && Date.now() - kept.at < FREIGHT_FACTS_MS ? kept.product : null;
		if (!product?.variants.some((variant) => variant.vid === item.vid)) {
			product = await client.productQuery({ pid: item.pid });
			if (product) keepFreightFacts(product);
		}
		const variant = product?.variants.find((entry) => entry.vid === item.vid);
		const sku = variant?.sku?.trim();
		const weight = variant?.weightGrams ?? 0;
		const volume = (variant?.volumeMm3 ?? 0) / 1000;
		if (!product || !sku || !(weight > 0) || !(volume > 0)) return null;
		described.push({
			vid: item.vid,
			sku,
			quantity: item.quantity,
			weightGrams: weight,
			volumeCm3: Math.max(1, Math.round(volume)),
			props: product.logisticsProps,
		});
	}
	return described;
}

function cjSession(client: CjClient): SupplierSession {
	return {
		async lookupProduct(ref, options = {}) {
			const product = await client.productQuery(ref, options.country);
			if (!product) return null;
			keepFreightFacts(product);
			// "3" is on sale; a product CJ didn't label is taken as on sale.
			const onSale = product.status === null || product.status === "3";
			const stockKind = STOCK_KIND[shipsFromOf(product.productType)];
			const stock =
				options.stock && options.country && onSale
					? await stockIn(client, product, options.country.toUpperCase(), stockKind !== "partner")
					: null;
			const found: SupplierProduct = {
				pid: product.pid,
				name: product.nameEn,
				description: product.description,
				images: product.images,
				optionNames: { list: product.optionNameList, joined: product.optionNames },
				onSale,
				stockKind,
				productType: product.productType,
				partnerId: product.supplierId,
				partnerName: product.supplierName,
				listedNum: product.listedNum,
				stockSource: stock?.source ?? null,
				variants: product.variants.map((variant) => ({
					vid: variant.vid,
					sku: variant.sku,
					key: variant.key,
					name: variant.name,
					image: variant.image,
					price: variant.sellPrice,
					stock: stock ? (stock.byVid.get(variant.vid)?.stock ?? 0) : null,
					warehouses: stock?.byVid.get(variant.vid)?.warehouses ?? null,
					notHeld: stock?.byVid.get(variant.vid)?.notHeld ?? null,
				})),
			};
			return found;
		},
		async quoteShipping(input) {
			// From the warehouse that holds the stock: freightCalculateTip
			// prices each line there (zonePrice), as CJ then charges it
			// (Oct 17: the lint roller's USPS+ $6.62, the oil mister's
			// $8.57). Lines with no price there don't ship from it.
			const wh = input.warehouse;
			if (wh) {
				try {
					const items = await tipItems(client, input.items);
					if (items) {
						const key = warehouseKey(wh.id);
						const lines = await client.freightCalculateTip({
							from: input.from,
							to: input.to,
							...(input.zip ? { zip: input.zip } : {}),
							storageIdList: [wh.id],
							items,
						});
						const there = lines.flatMap((line) => {
							const price = line.byWarehouse.find((entry) => warehouseKey(entry.storageId) === key)?.price ?? null;
							return price === null ? [] : [{ line: line.logisticName, price, days: line.aging }];
						});
						if (there.length > 0) return there;
					}
				} catch (failure) {
					// A refused token fails the next call anyway; anything else
					// falls back to CJ's plain quote below.
					if (failure instanceof CjAuthError) throw failure;
				}
			}
			// CJ's plain quote (freightCalculate). No storageIdList: with
			// one, CJ prices another warehouse (Oct 17: $1.41 against $6.62).
			const options = await client.freightCalculate({
				startCountryCode: input.from,
				endCountryCode: input.to,
				...(input.zip ? { zip: input.zip } : {}),
				products: input.items.map((item) => ({ vid: item.vid, quantity: item.quantity })),
			});
			// Only lines the warehouse's own carriers run: another line may
			// ship from a warehouse without the stock (Oct 17). When none
			// matches by name, every line stays (the routing after the
			// create is the backstop).
			const carriers = wh?.carriers ?? [];
			const theirs = carriers.length > 0 ? options.filter((option) => byCarrier(option.logisticName, carriers)) : [];
			return (theirs.length > 0 ? theirs : options).map((option) => ({
				line: option.logisticName,
				price: option.price,
				days: option.aging,
			}));
		},
		// UNTESTED: warehouse/detail, from CJ's docs.
		async warehouse(id) {
			const found = await client.warehouseDetail(id);
			return found ? { id: found.id, name: found.name, country: found.countryCode, carriers: found.carriers } : null;
		},
		// product/query with no country: with one, CJ leaves out the options
		// it has no stock of there (and so their photos' owners).
		async listOptions(ref) {
			const product = await client.productQuery(ref);
			if (!product) return null;
			return product.variants.map((variant) => ({
				vid: variant.vid,
				key: variant.key,
				name: variant.name,
				image: variant.image,
			}));
		},
		async warehouseStock(vid, country) {
			const entries = await client.variantStock(vid);
			const counts = countsIn(entries, country.toUpperCase(), true);
			if (counts.warehouses) return new Map(counts.warehouses.map((place) => [place.id, place.stock]));
			// No breakdown, but CJ holds none there at all: every warehouse is empty.
			const listed = entries.some((entry) => entry.countryCode === country.toUpperCase());
			return listed && counts.stock === 0 ? new Map() : null;
		},
		// The routing (order-route.ts): getOrderLogisticsInfo, then
		// updateLogistics and getOrderDetail when the order moves.
		checkOrder: (orderId, input) => routeCjOrder(client, orderId, input),
		async createOrder(body) {
			const sent = body as CjOrderInput;
			const created = await client.createOrderV2(sent);
			return {
				orderId: created.orderId,
				status: created.orderStatus,
				postage: created.postageAmount,
				flags: created.intercepts,
				line: created.logisticsMiss ? null : sent.logisticName,
				productCost: created.productAmount,
			};
		},
		async addToCart(orderIds) {
			const answer = await client.addCart(orderIds);
			return { added: answer.added, held: answer.intercepted };
		},
		// Auto-pay: addCartConfirm, then saveGenerateParentOrder and
		// payBalanceV2 (order-route.ts).
		submitOrder: (orderId) => submitCjOrder(client, orderId),
		payOrder: (orderId, payment) => payCjOrder(client, orderId, payment),
		async readOrder(orderNumber) {
			const detail = await client.getOrderDetail(orderNumber);
			return detail ? cjOrder(detail) : null;
		},
		async readOrders(orderNumbers) {
			return (await client.getOrderDetailBatch(orderNumbers)).map(cjOrder);
		},
		cancelOrder: (orderId) => client.deleteOrder(orderId),
		// CJ's docs say only the products named are subscribed, which may
		// replace the earlier list: callers pass every mapped pid at once.
		subscribeStock: (pids) => client.subscribeProducts(pids),
		// UNTESTED: CJ's My Products, from CJ's docs.
		addToCatalog: (pid) => client.addToMyProduct(pid),
	};
}

/**
 * CJ's createOrderV2 body for a draft, or why it can't be one: CJ's country
 * and state names, its field limits, the phone as 6 to 32 digits, then the
 * store-wide rules (one line and warehouse, whole quantities, at most
 * MAX_CJ_QUANTITY of an item). Merchant logistics (shopLogisticsType 2): the
 * line, chosen at import among those that ship from the warehouse holding
 * the stock, picks the warehouse.
 */
function buildCjOrder(draft: OrderDraft): BuiltOrder {
	const fail = (reason: HoldReason, detail?: string): BuiltOrder => ({
		ok: false,
		reason,
		...(detail ? { detail } : {}),
	});
	const { address, country } = draft;
	const countryName = cjCountryName(country);
	const province = cjProvince(country, address.state);
	const city = address.city?.trim();
	const street = address.line1?.trim();
	const name = address.name?.trim();
	const zip = address.postal_code?.trim();
	if (!countryName || !province || !city || !street || !name || !zip) {
		return fail("address_incomplete");
	}
	if (
		city.length > LIMITS.city ||
		province.length > LIMITS.province ||
		zip.length > LIMITS.zip ||
		street.length > LIMITS.address ||
		(address.line2?.length ?? 0) > LIMITS.address
	) {
		return fail("address_incomplete", "A part of the address is longer than CJ accepts.");
	}

	// The store's checkout wrote the phone on the payment's metadata. Whop's
	// own `customer_phone` is never filled for these orders.
	const cjDigits = cjPhone(draft.phone);
	if (!cjPhoneOk(cjDigits)) return fail("phone_missing");

	const grouped = orderItems(draft, MAX_CJ_QUANTITY);
	if (!grouped.ok) return fail(grouped.reason, grouped.detail);

	const line2 = address.line2?.trim();
	const input: CjOrderInput = {
		// The Whop payment id: CJ refuses a second order with the same number
		// (CJ_DUPLICATE_ORDER), so a payment is never ordered twice.
		orderNumber: draft.orderNumber,
		shippingCountryCode: country,
		shippingCountry: countryName,
		shippingProvince: province,
		shippingCity: city,
		shippingZip: zip,
		shippingCustomerName: name.slice(0, LIMITS.name),
		shippingAddress: street,
		...(line2 ? { shippingAddress2: line2 } : {}),
		shippingPhone: cjDigits,
		logisticName: grouped.line,
		fromCountryCode: grouped.from,
		// Merchant logistics: the line and the country pick CJ's warehouse,
		// and CJ ignores a storageId. Never 1 or 3 (platform logistics, which
		// wait for a waybill).
		shopLogisticsType: 2,
		// Unpaid, in both modes: the store routes it to a warehouse with
		// the stock first, and Auto-pay pays only after CJ accepts it
		// (order-route.ts). CJ's payType 2 would pay before any check.
		payType: 3,
		products: grouped.items.map((item) => ({
			vid: item.vid,
			quantity: item.quantity,
			storeLineItemId: item.lineId.slice(0, LIMITS.lineItemId),
		})),
	};
	return { ok: true, body: input as OrderBody };
}

export const cjSupplier: Supplier = {
	id: "cj",
	name: "CJ",
	dashboard: "MyCJ",
	connection(now = Date.now()) {
		const connection = cjConnection(now);
		return connection.state === "connected"
			? { state: "connected", expiresAt: connection.expiresAt }
			: connection;
	},
	session(options = {}) {
		const client = cjClient({ timeoutMs: options.timeoutMs, signal: options.signal });
		return client ? cjSession(client) : null;
	},
	productFromLink: cjProductFromLink,
	isImageUrl: cjImageUrl,
	buildOrder: buildCjOrder,
	failure: cjFailure,
	webhook: cjWebhook,
};
