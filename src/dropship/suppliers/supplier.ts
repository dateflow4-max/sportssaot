import { STORE_CONFIG } from "../../custom/store.config";
import type { HoldReason } from "../holds";
import { type SupplierMapping, sameWarehouse } from "./mapping";

// The Supplier interface: everything the store asks of the company that
// ships its orders. CJ Dropshipping implements it (cj/supplier.server.ts);
// SUPPLIERS.md at the store's root says how to add another.
//
// The store's own core stays the same whatever the supplier: the signed
// order marker (only orders the store's own checkout took are sent), the
// Whop payment id as the supplier's order number (an order is never sent
// twice), the webhook's timing, the selling gate, the owner gate, and the
// mapping in each variant's private `internal_notes` (mapping.ts). A
// supplier only says how to talk to its own API.
//
// Pure: types and small helpers, nothing server-only. The registry that
// picks the store's supplier is index.server.ts.

/** Every supplier the store can ship with. Add an id here, then its folder. */
export const SUPPLIER_IDS = ["cj"] as const;
export type SupplierId = (typeof SUPPLIER_IDS)[number];

export function isSupplierId(value: unknown): value is SupplierId {
	return typeof value === "string" && (SUPPLIER_IDS as readonly string[]).includes(value);
}

/**
 * The supplier named by `supplier` in src/custom/store.config.ts ("cj" when
 * the line is gone). A name with no supplier behind it stops here, so no
 * order ever goes to the wrong one; the build guard refuses it first.
 */
export function activeSupplierId(): SupplierId {
	const named: unknown = (STORE_CONFIG as { supplier?: unknown }).supplier;
	if (named === undefined || named === null || named === "") return "cj";
	if (!isSupplierId(named)) {
		throw new Error(`store.config.ts names the supplier "${String(named)}", which this store has no code for (SUPPLIERS.md).`);
	}
	return named;
}

/** A product named by a pasted link: the supplier's product id, or its product SKU. */
export type ProductRef = { pid: string } | { productSku: string };

/** Options for one run of calls with a session. */
export type CallOptions = {
	/** Each call's own time limit, in ms. */
	timeoutMs?: number;
	/** Stops every call still running or waiting its turn. */
	signal?: AbortSignal;
};

/** The owner's saved connection to the supplier. The token itself stays inside the supplier's own code. */
export type SupplierConnection =
	| { state: "missing" }
	| { state: "expired"; expiresAt: string }
	| { state: "connected"; expiresAt: string | null };

// --- Failures --------------------------------------------------------------

/**
 * How a failed call reads, whatever the supplier said:
 * - throttled: too many calls; try again later (transient).
 * - unavailable: no answer, a timeout or a 5xx (transient).
 * - auth: the key or token no longer works; the owner reconnects.
 * - balance: the supplier's wallet couldn't pay (paid mode).
 * - product_unavailable: the product or option is gone from the supplier.
 * - out_of_stock, shipping_line: the order was refused for that reason.
 * - quota: the supplier's daily allowance of calls is used up.
 * - webhook_off: the supplier switched its pushes off (the importer says so).
 * - rejected: any other refusal from the supplier.
 * - unknown: not the supplier's error at all (a bug, a parse failure).
 */
export type FailureKind =
	| "throttled"
	| "unavailable"
	| "auth"
	| "balance"
	| "product_unavailable"
	| "out_of_stock"
	| "shipping_line"
	| "quota"
	| "webhook_off"
	| "rejected"
	| "unknown";

export type SupplierFailure = {
	kind: FailureKind;
	/**
	 * The supplier already has an order with this order number (the payment
	 * id): `createOrder` was asked twice. The store then reads that order and
	 * finishes it, never orders again. Read apart from `kind`: CJ says so by
	 * its code alone.
	 */
	duplicate: boolean;
	/** Worth trying again later: throttled or no answer. */
	transient: boolean;
	/** A throttle that means the day's allowance is used up (the importer says "quota"). */
	allowanceUsed: boolean;
	/** The supplier's own error code, when it gave one. */
	code: number | null;
	/** The HTTP status, when there was an answer. */
	status: number | null;
	/** One line for a log. Never a key, a token or a request header. */
	detail: string;
};

// --- Products (the importer) ------------------------------------------------

/** Whose stock a listing is: the supplier's own warehouse, a partner seller's, or unknown. */
export type StockKind = "own" | "partner" | "unknown";

export type SupplierVariant = {
	/** The supplier's variant id: the item it ships. */
	vid: string;
	/**
	 * The supplier's own SKU for the item (CJ's variant SKU): what an order
	 * app such as Whop Fulfillment maps an option to. Null when it has none.
	 * Private like the mapping: never in a Whop variant's `sku`.
	 */
	sku: string | null;
	/** The option text, like "Black-XXL". */
	key: string | null;
	name: string | null;
	image: string | null;
	/** The supplier's price per item, USD. */
	price: number | null;
	/**
	 * Items in stock in the country asked for, counting only what the
	 * supplier holds itself (CJ: not its factory or "virtual" count); null
	 * when stock wasn't read.
	 */
	stock: number | null;
	/**
	 * The same stock by the supplier's warehouse in that country (CJ: its
	 * sub-warehouses), largest first. Null when stock wasn't read or the
	 * supplier didn't say where it is.
	 */
	warehouses: { id: string; stock: number }[] | null;
	/**
	 * Items the supplier lists in that country but doesn't hold itself (CJ:
	 * factory stock), left out of `stock`. Null when it didn't say.
	 */
	notHeld: number | null;
};

export type SupplierProduct = {
	pid: string;
	name: string | null;
	/** HTML or plain text, as the supplier writes it. */
	description: string | null;
	/** Every photo, the main one first, in the supplier's order. */
	images: string[];
	/** Option names one by one when the supplier lists them, and joined with "-". */
	optionNames: { list: string[]; joined: string | null };
	/** False for a product the supplier doesn't sell now. */
	onSale: boolean;
	stockKind: StockKind;
	/** The supplier's own label for the listing's kind, kept for the record. */
	productType: string | null;
	/** A partner seller's id and name; null for the supplier's own stock. */
	partnerId: string | null;
	partnerName: string | null;
	/** How many stores sell it through this supplier, when it says. */
	listedNum: number | null;
	/** warehouse: per-warehouse counts. listing: the listing's own count. Null when stock wasn't read. */
	stockSource: "warehouse" | "listing" | null;
	variants: SupplierVariant[];
};

export type LookupOptions = {
	/** Read options and stock for this country (ISO 3166-1 alpha-2). */
	country?: string;
	/** Also read each option's stock there (only for a product on sale). */
	stock?: boolean;
};

/** One of the supplier's warehouses, as it describes it. */
export type WarehouseInfo = {
	id: string;
	/** Its name, like "Cranbury Warehouse"; null when the supplier gave none. */
	name: string | null;
	/** ISO 3166-1 alpha-2, when it said. */
	country: string | null;
	/** The carriers it ships with (CJ: `logisticsBrandList`), like "USPS". Empty when it didn't say. */
	carriers: string[];
};

/** Where a quote ships from: one warehouse, and the carriers it uses when known. */
export type QuoteWarehouse = { id: string; carriers: string[] };

/** One option the supplier lists for a product, stocked anywhere or not (`listOptions`). */
export type ListedOption = {
	vid: string;
	/** The option text, like "Black-XXL". */
	key: string | null;
	name: string | null;
	/** The option's own photo, when it has one. */
	image: string | null;
};

/** One shipping method the supplier quoted. */
export type ShippingQuote = {
	/** The method's name, which the mapping keeps as `line`. */
	line: string;
	/** USD for the items quoted; null when the supplier gave none. */
	price: number | null;
	/** The supplier's delivery estimate in days, like "3-8". */
	days: string | null;
};

// --- Orders -----------------------------------------------------------------

/** unpaid: the owner pays it on the supplier's site (Pay in CJ). paid: from the owner's wallet there (Auto-pay). */
export type OrderMode = "unpaid" | "paid";

/**
 * A paid store order, checked by the store (its marker, its payment, its
 * country), for the supplier to turn into its own order.
 */
export type OrderDraft = {
	/** The Whop payment id. Always the supplier's order number: it is what stops a second order. */
	orderNumber: string;
	/** ISO 3166-1 alpha-2, upper case, one the store ships to. */
	country: string;
	/** The buyer's address as Whop has it. */
	address: {
		name?: string | null;
		line1?: string | null;
		line2?: string | null;
		city?: string | null;
		state?: string | null;
		postal_code?: string | null;
	};
	/** The buyer's phone in E.164, from the store's own checkout. */
	phone: string;
	mode: OrderMode;
	/** One per payment line item, in the payment's order. */
	lines: { lineId: string; quantity: number; mapping: SupplierMapping }[];
};

/** The supplier's own order body, as its API takes it. Built once, sent as is (server or owner's browser). */
export type OrderBody = Record<string, unknown>;

export type BuiltOrder =
	| { ok: true; body: OrderBody }
	| { ok: false; reason: HoldReason; detail?: string };

export type CreatedOrder = {
	/** The supplier's id for follow-up calls (cart, pay, cancel). */
	orderId: string;
	status: string | null;
	/** What the supplier will charge for shipping (it can differ from an import-time quote). */
	postage: number | null;
	/** Reasons the supplier flagged the order for a look, as it wrote them. */
	flags: string[];
	/** The shipping line it took the order on; null when it couldn't use the one asked for (CJ: `logisticsMiss`). */
	line: string | null;
	/** The supplier's own price for the order's items, USD, when it said. */
	productCost: number | null;
};

/**
 * Where an order stands at the supplier:
 * - new: created unpaid, not yet where the owner pays (CJ: CREATED);
 * - in_cart: waiting for the owner to pay (CJ: IN_CART);
 * - awaiting_payment: submitted and still unpaid (CJ: UNPAID);
 * - cancelled: deleted or cancelled there;
 * - other: paid, in progress, shipped, or a status the store doesn't know.
 * Only new and in_cart can be cancelled by the store.
 */
export type OrderStage = "new" | "in_cart" | "awaiting_payment" | "cancelled" | "other";

export const UNPAID_STAGES: ReadonlySet<OrderStage> = new Set(["new", "in_cart", "awaiting_payment"]);

export type SupplierOrder = {
	/** The supplier's id for follow-up calls. */
	orderId: string | null;
	/** The store's order number: the Whop payment id. */
	orderNumber: string | null;
	/** The supplier's own status text, upper case, for the hub. */
	status: string | null;
	stage: OrderStage;
	trackingNumber: string | null;
	trackingUrl: string | null;
	carrier: string | null;
	/** The postage the supplier shows on the order (it can still change when the owner pays). */
	postage: number | null;
	/** The warehouse the supplier put the order on: its name and id, when it says. */
	warehouse: string | null;
	warehouseId: string | null;
	/** The shipping line the order is on now, when it says. */
	line: string | null;
	/** The supplier's own price for the order's items, USD, when it says. */
	productCost: number | null;
};

/** A shipping line and its postage for the order, USD, as the supplier gave it. */
export type LinePrice = { line: string; postage: number | null };

/**
 * After a create, before the cart: the supplier's routing of the order to a
 * warehouse that has the stock (CJ: getOrderLogisticsInfo's `hasStock` per
 * line, then updateLogistics). The owner never picks a warehouse.
 * - ok: the order's own line ships it from stock; `postage` is its freight.
 * - switched: its line was short (or missing), so the order was moved to
 *   `line`, the cheapest line that has the stock and fits the budget.
 *   `confirmed`: the supplier showed the order on it after the move.
 * - no_stock: no line ships it from stock; or (`other`) one would, but the
 *   order wasn't moved: `move` was false, or the move failed (`note`).
 * - over_budget: only lines whose postage is over the budget have the stock.
 * - unknown: the supplier didn't say (no lines, or no stock check).
 */
export type OrderCheck =
	| { kind: "ok"; line: string; postage: number | null }
	| { kind: "switched"; from: string | null; line: string; postage: number | null; confirmed: boolean }
	| { kind: "no_stock"; line: string | null; other: LinePrice | null; note?: string }
	| { kind: "over_budget"; line: string | null; stocked: LinePrice[]; budget: number }
	| { kind: "unknown" };

/** What the store weighs a line's postage against (fulfill.ts `postageBudget`). */
export type MoneyGuard = {
	/** What the buyer paid for the order, USD, tax aside and before Whop's fees; null when not read. */
	paid: number | null;
	/** The supplier's product cost for the order from the mapping, USD, for when the supplier doesn't say its own. */
	cost: number | null;
	/** The budget when `paid` isn't known: the import's postage estimate plus its buffer. */
	otherwise: number | null;
};

/**
 * The most postage an order can carry without losing money on the
 * supplier's costs: what the buyer paid less the supplier's product cost
 * (its own figure for the order when it gave one, else the mapping's).
 * Whop's fees aren't counted. Without the payment's amount, the import's
 * estimate plus its buffer.
 */
export function postageBudget(guard: MoneyGuard, productCost: number | null = null): number | null {
	const cost = productCost ?? guard.cost;
	if (guard.paid !== null && cost !== null) return Math.round((guard.paid - cost) * 100) / 100;
	return guard.otherwise;
}

/** Paid mode, after the cart: the supplier's answer to submitting the order for payment. */
export type Submitted = {
	/** The supplier's reasons for refusing it (CJ: addCartConfirm's interceptOrders); empty when it took it. */
	refused: string[];
	/** What `payOrder` takes to pay it (CJ: the shipment id); null when the supplier gave none. */
	payment: string | null;
};

// --- Webhooks -----------------------------------------------------------------

/** One push from the supplier, read. The store applies it (supplier-webhook.server.ts). */
export type SupplierEvent =
	/** A parcel's tracking number for these store order numbers (payment ids). */
	| { kind: "tracking"; topic: string; trackingNumber: string; orderNumbers: string[] }
	| { kind: "no_tracking"; topic: string }
	/** Stock by supplier variant id, then by warehouse country. */
	| { kind: "stock"; topic: string; counts: Map<string, Map<string, number>> }
	| { kind: "ignored"; topic: string };

export type SupplierWebhook = {
	/** The store's route for the pushes, like "/api/webhooks/cj" (src/routes). */
	path: string;
	/** The body every push is answered with, with a 200, signed or not. */
	answer: unknown;
	/** The most bytes read from a push. */
	bodyLimit: number;
	/** How long the store's work on one push may take before it answers anyway. */
	deadlineMs: number;
	/** True only for a push the supplier really signed (over these exact bytes). */
	verify(request: Request, rawBody: string): Promise<boolean>;
	/** A verified push, read. Never throws for a shape it doesn't know: "ignored". */
	parse(message: Record<string, unknown>): SupplierEvent;
};

// --- The interface ------------------------------------------------------------------

/** Calls made with the owner's saved connection. */
export interface SupplierSession {
	/** Lookup: a product with its options (and stock, when asked). Null when the supplier has no such product. */
	lookupProduct(ref: ProductRef, options?: LookupOptions): Promise<SupplierProduct | null>;
	/**
	 * Quote: shipping methods and prices for these items, from one country
	 * to another, from `warehouse` when given (only lines it ships with), to
	 * `zip` when given.
	 */
	quoteShipping(input: {
		from: string;
		to: string;
		/** `pid`: the item's product, when known (CJ prices one warehouse only with it). */
		items: { vid: string; quantity: number; pid?: string }[];
		warehouse?: QuoteWarehouse | null;
		zip?: string;
	}): Promise<ShippingQuote[]>;
	/** One warehouse's name and carriers, or null when the supplier has no such warehouse. Leave it out when it can't say. */
	warehouse?(id: string): Promise<WarehouseInfo | null>;
	/**
	 * Every option the supplier lists for the product, in its order, stocked
	 * anywhere or not, each with its own photo: the importer tells an
	 * option's photo from the product's own, and never imports a photo of an
	 * option the store doesn't sell. Null when there's no such product.
	 * Leave it out when `lookupProduct` with a country already lists every
	 * option.
	 */
	listOptions?(ref: ProductRef): Promise<ListedOption[] | null>;
	/**
	 * One item's stock in `country`, by warehouse id, counting only what the
	 * supplier holds itself. Null when it doesn't say by warehouse. For stock
	 * pushes that don't name the warehouse (CJ's).
	 */
	warehouseStock?(vid: string, country: string): Promise<Map<string, number> | null>;
	/**
	 * After a create, before the cart: whether the order's line (`line`, the
	 * one it's on now; null when it has none) ships it from stock, and, when
	 * it doesn't, the cheapest line that does with its postage at most
	 * `budget`. With `move`, the order is moved to that line. Leave it out
	 * when the supplier can't say.
	 */
	checkOrder?(
		orderId: string,
		input: { line: string | null; budget: number | null; move: boolean },
	): Promise<OrderCheck>;
	/** Creates the order built by `Supplier.buildOrder`. A repeated order number fails as `duplicate`. */
	createOrder(body: OrderBody): Promise<CreatedOrder>;
	/** Unpaid mode: puts orders where the owner pays them. Leave it out when the supplier has no such step. */
	addToCart?(orderIds: string[]): Promise<{ added: string[]; held: string[] }>;
	/**
	 * Paid mode, for an order in the cart: submits it for payment (CJ:
	 * addCartConfirm). A refusal leaves it unpaid and still in the cart.
	 * Leave it out when the supplier has no such step.
	 */
	submitOrder?(orderId: string): Promise<Submitted>;
	/**
	 * Paid mode: pays an order from the owner's wallet, by what `submitOrder`
	 * gave (`payment`), or, for one submitted earlier, by its own id. Leave
	 * it out when the supplier can't.
	 */
	payOrder?(orderId: string, payment: string | null): Promise<void>;
	/** The order the supplier holds under the store's order number (the payment id), or null. */
	readOrder(orderNumber: string): Promise<SupplierOrder | null>;
	/** Up to 50 at once by order number; orders it doesn't have are left out. */
	readOrders(orderNumbers: string[]): Promise<SupplierOrder[]>;
	/** Cancels (deletes) an order in stage new or in_cart. */
	cancelOrder(orderId: string): Promise<void>;
	/** Asks for stock pushes for these products. Returns the ids it refused. Leave it out when pushes need no subscription. */
	subscribeStock?(pids: string[]): Promise<string[]>;
	/**
	 * Adds a product to the owner's own product list at the supplier (CJ: My
	 * Products), where an order app such as Whop Fulfillment picks items
	 * from. True once added; false when the supplier didn't add it (already
	 * there, say). Leave it out when the supplier has no such list.
	 */
	addToCatalog?(pid: string): Promise<boolean>;
}

export interface Supplier {
	readonly id: SupplierId;
	/** How logs and messages name it: "CJ". */
	readonly name: string;
	/** The supplier's own site where the owner pays and manages orders: "MyCJ". */
	readonly dashboard: string;
	/** The owner's saved connection, and whether it still works. */
	connection(now?: number): SupplierConnection;
	/** Calls on the saved connection, or null when it isn't connected. */
	session(options?: CallOptions): SupplierSession | null;
	/** Lookup, step one: the product a pasted link (or id) names, or null for anything else. */
	productFromLink(input: string): ProductRef | null;
	/** True for an https photo address on the supplier's own hosts: the only photos the store copies. */
	isImageUrl(value: string | null | undefined): value is string;
	/**
	 * The supplier's order for a draft, or the hold reason it can't be one
	 * (address, phone, quantity, mixed lines). No calls: the hub runs it on
	 * listed payments too.
	 */
	buildOrder(draft: OrderDraft): BuiltOrder;
	/** Any failure from a session call, read. */
	failure(failure: unknown): SupplierFailure;
	readonly webhook: SupplierWebhook;
}

// --- Shared helpers ---------------------------------------------------------------

export type OrderItems =
	| {
			ok: true;
			/** The one shipping line and warehouse country every item shares. */
			line: string;
			from: string;
			/** The one warehouse every item that names one shares; null when none names one. */
			wh: string | null;
			/** Lines for the same supplier variant added together, in order. */
			items: { vid: string; quantity: number; lineId: string }[];
	  }
	| { ok: false; reason: HoldReason; detail?: string };

/**
 * The store-wide order rules a supplier's `buildOrder` runs after its own
 * address and phone checks: one shipping line and one warehouse per order
 * (the same country, and the same `wh` wherever two lines name one), every
 * line a whole quantity, lines of the same supplier variant (a 1-pack and a
 * 2-pack of one color) added into one, and never more than `most` of one
 * item.
 */
export function orderItems(draft: OrderDraft, most: number): OrderItems {
	const first = draft.lines[0]?.mapping;
	if (!first) return { ok: false, reason: "unmapped_line", detail: "The payment lists no items." };
	if (draft.lines.some(({ mapping }) => mapping.from !== first.from || mapping.line !== first.line)) {
		return { ok: false, reason: "mixed_shipping" };
	}
	const wh = draft.lines.find(({ mapping }) => mapping.wh)?.mapping.wh ?? null;
	if (draft.lines.some(({ mapping }) => !sameWarehouse(mapping.wh, wh))) {
		return { ok: false, reason: "mixed_shipping" };
	}
	const items = new Map<string, { vid: string; quantity: number; lineId: string }>();
	for (const line of draft.lines) {
		if (!Number.isInteger(line.quantity) || line.quantity < 1) {
			return { ok: false, reason: "unmapped_line", detail: "An item has no quantity." };
		}
		const quantity = line.mapping.units * line.quantity;
		const known = items.get(line.mapping.vid);
		const total = (known?.quantity ?? 0) + quantity;
		if (total > most) return { ok: false, reason: "quantity_too_large", detail: `${total} items.` };
		items.set(line.mapping.vid, {
			vid: line.mapping.vid,
			quantity: total,
			lineId: known?.lineId ?? line.lineId,
		});
	}
	return { ok: true, line: first.line, from: first.from, wh, items: [...items.values()] };
}
