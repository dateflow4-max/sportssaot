// A small client for CJ Dropshipping's API v2 (developers.cjdropshipping.com).
// It runs in the store's server code and in the owner's browser (CJ allows
// cross-origin calls), so it imports nothing server-only. The store reaches
// CJ through the Supplier interface (supplier.server.ts, ../supplier.ts);
// the CJ-only tools (Connect CJ, Send waiting orders, the wallet, search and
// sourcing) call this client directly.
//
// Rules it keeps:
// - Every call is spaced at least 1.1 seconds after the previous one from the
//   same page or isolate. CJ allows 1 call per second per account.
// - Requests carry only the headers built here. Incoming request headers are
//   never forwarded: CJ reads client-IP headers.
// - Nothing here logs. Errors carry CJ's code and message, never the key, the
//   token or a request header.
//
// Verified live Oct 14, 2026 (from a whop.site server): getAccessToken,
// getBalance, product/query, freightCalculate, createOrderV2 with payType 3,
// addCart, getOrderDetail and deleteOrder. Read by hand Oct 17:
// product/stock/queryByVid. Run against CJ sandbox orders Oct 17 (a probe
// script, not this client): getOrderLogisticsInfo, updateLogistics,
// addCartConfirm, saveGenerateParentOrder, payBalanceV2 and
// freightCalculateTip. Everything else is written from CJ's docs and marked
// UNTESTED where it is used.

export const CJ_BASE_URL = "https://developers.cjdropshipping.com/api2.0/v1";

// CJ allows 1 call per second per account. A little over, so two isolates'
// clocks drifting apart don't trip it.
export const CJ_SPACING_MS = 1_100;

// A single CJ call took 0.1 to 3.5 seconds in the Oct 14 probe.
const DEFAULT_TIMEOUT_MS = 8_000;

// CJ's own codes that mean the key or token is no longer good: invalid or
// missing token, wrong key, unknown account, unauthorized store.
const AUTH_CODES = new Set([
	1600001, 1600002, 1600003, 1600004, 1600005, 1600006, 1600008, 1600030,
	1601000,
]);
// "System busy" and "Read timed out": try again later.
const UNAVAILABLE_CODES = new Set([1600000, 1600301]);
// "Too much request" and "Quota has been used up".
const THROTTLE_CODES = new Set([1600200, 1600201]);
const THROTTLE_TEXT = /one ip limit|qps limit/i;

// CJ's "not found" for an order id it doesn't know.
export const CJ_ORDER_NOT_FOUND = 1603100;
// getOrderDetail's documented "order not found" uses CJ's general parameter
// code, so it counts only with not-found words in the message.
const CJ_PARAM_ERROR = 1600300;
const NOT_FOUND_TEXT = /not\s*(be\s*)?found|not\s*exist|no\s*such/i;

function orderNotFound(failure: unknown): boolean {
	return (
		failure instanceof CjError &&
		(failure.code === CJ_ORDER_NOT_FOUND ||
			(failure.code === CJ_PARAM_ERROR && NOT_FOUND_TEXT.test(failure.message)))
	);
}
// createOrderV2 for an orderNumber CJ already has.
export const CJ_DUPLICATE_ORDER = 1603003;

/** Any answer from CJ other than success, or no answer at all. */
export class CjError extends Error {
	readonly code: number | null;
	readonly status: number | null;
	readonly endpoint: string;
	readonly requestId: string | null;

	constructor(details: {
		endpoint: string;
		message: string;
		code?: number | null;
		status?: number | null;
		requestId?: string | null;
	}) {
		super(details.message);
		this.name = "CjError";
		this.endpoint = details.endpoint;
		this.code = details.code ?? null;
		this.status = details.status ?? null;
		this.requestId = details.requestId ?? null;
	}
}

/** HTTP 429, code 1600200 or 1600201, or CJ's per-IP or QPS text. Try later. */
export class CjThrottleError extends CjError {
	constructor(details: ConstructorParameters<typeof CjError>[0]) {
		super(details);
		this.name = "CjThrottleError";
	}
}

/** The token or key is no longer good. The owner reconnects CJ in /admin. */
export class CjAuthError extends CjError {
	constructor(details: ConstructorParameters<typeof CjError>[0]) {
		super(details);
		this.name = "CjAuthError";
	}
}

/** No answer: a network failure, a timeout, a 5xx or "system busy". */
export class CjUnavailableError extends CjError {
	constructor(details: ConstructorParameters<typeof CjError>[0]) {
		super(details);
		this.name = "CjUnavailableError";
	}
}

/** Worth trying again later: throttled or no answer. */
export function cjTransient(failure: unknown): boolean {
	return (
		failure instanceof CjThrottleError || failure instanceof CjUnavailableError
	);
}

/** One line for a log: endpoint, code and message, never a key or token. */
export function describeCjError(failure: unknown): string {
	if (failure instanceof CjError) {
		const code = failure.code ?? failure.status ?? "no answer";
		return `CJ ${failure.endpoint} (${code}): ${failure.message}`;
	}
	return failure instanceof Error ? failure.message : String(failure);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
	if (typeof value === "string") return value;
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	return null;
}

function amount(value: unknown): number | null {
	const number = typeof value === "string" ? Number(value) : value;
	return typeof number === "number" && Number.isFinite(number) ? number : null;
}

// --- Spacing ---------------------------------------------------------------

// The earliest moment the next call may start. Only this number is shared
// between requests, never a promise: on Workers a request can't wait on a
// timer or a fetch another request started (workerd cancels it, or refuses
// "I/O on behalf of a different request"), so each call reserves its own
// start time and waits on its own timer.
let nextStart = 0;

// A call that would wait longer than this for its turn is refused at once,
// as CJ's own throttle answer would be, instead of piling up behind others.
export const CJ_MOST_WAIT_MS = 5_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(signal.reason);
			return;
		}
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", stop);
			resolve();
		}, ms);
		const stop = () => {
			clearTimeout(timer);
			reject(signal?.reason);
		};
		signal?.addEventListener("abort", stop, { once: true });
	});
}

/**
 * Runs `call` at least CJ_SPACING_MS after the previous spaced call's start,
 * in the order asked. Each call reserves its start time up front and waits
 * on its own timer, so nothing is awaited across requests. A call whose turn
 * is more than CJ_MOST_WAIT_MS away is refused with a CjThrottleError
 * without waiting, and an abort while waiting rejects without calling (its
 * reserved turn is left unused). Spacing holds within one browser page or
 * one server isolate; CJ's own throttle answer covers the rest.
 */
export async function spaced<T>(
	call: () => Promise<T>,
	signal?: AbortSignal,
	endpoint = "spacing",
): Promise<T> {
	if (signal?.aborted) throw signal.reason;
	const now = Date.now();
	const start = Math.max(now, nextStart);
	if (start - now > CJ_MOST_WAIT_MS) {
		throw new CjThrottleError({
			endpoint,
			message: "Too many CJ calls are waiting; try again shortly.",
		});
	}
	nextStart = start + CJ_SPACING_MS;
	if (start > now) await sleep(start - now, signal);
	if (signal?.aborted) throw signal.reason;
	return call();
}

// --- Transport -------------------------------------------------------------

type Envelope = {
	code: number | null;
	ok: boolean;
	message: string;
	data: unknown;
	requestId: string | null;
	raw: string;
};

// CJ writes some ids (orders, lines, a partner's stock) as bare integers past
// 2^53, which JSON.parse rounds. Read with those quoted first, digit for
// digit; text that doesn't parse that way is read as it is.
const LONG_INTEGER = /([:[,]\s*)(-?\d{16,})(?=\s*[,}\]])/g;

function parseJson(raw: string): unknown {
	try {
		return JSON.parse(raw.replace(LONG_INTEGER, '$1"$2"'));
	} catch {
		return JSON.parse(raw);
	}
}

function envelopeOf(status: number, raw: string): Envelope | null {
	let body: unknown;
	try {
		body = parseJson(raw);
	} catch {
		return null;
	}
	if (!isRecord(body)) return null;
	const code = typeof body.code === "number" ? body.code : null;
	// Most endpoints answer `result: true`, addCart answers `success: true`;
	// either says false on failure.
	const ok =
		status >= 200 &&
		status < 300 &&
		(code === 200 || code === 0) &&
		body.result !== false &&
		body.success !== false;
	return {
		code,
		ok,
		message: typeof body.message === "string" ? body.message : "",
		data: body.data,
		requestId: typeof body.requestId === "string" ? body.requestId : null,
		raw,
	};
}

function failureFor(
	endpoint: string,
	status: number,
	envelope: Envelope | null,
): CjError {
	const details = {
		endpoint,
		status,
		code: envelope?.code ?? null,
		requestId: envelope?.requestId ?? null,
		message: (envelope?.message || `HTTP ${status}`).slice(0, 300),
	};
	if (
		status === 429 ||
		(details.code !== null && THROTTLE_CODES.has(details.code)) ||
		THROTTLE_TEXT.test(details.message)
	) {
		return new CjThrottleError(details);
	}
	if (status === 401 || (details.code !== null && AUTH_CODES.has(details.code))) {
		return new CjAuthError(details);
	}
	if (
		status >= 500 ||
		!envelope ||
		(details.code !== null && UNAVAILABLE_CODES.has(details.code))
	) {
		return new CjUnavailableError(details);
	}
	return new CjError(details);
}

export type CjClientOptions = {
	/** The access token from getAccessToken. Never logged. */
	token: string;
	timeoutMs?: number;
	/** Rejects calls not yet answered, and calls still waiting their turn. */
	signal?: AbortSignal;
	baseUrl?: string;
	fetch?: typeof fetch;
};

type CjRequest = {
	method: "GET" | "POST" | "DELETE";
	path: string;
	query?: Record<string, string>;
	body?: unknown;
	/** A body already written as JSON, sent as is (for Long ids JSON.stringify would round). */
	rawBody?: string;
	token?: string;
};

type Transport = {
	timeoutMs?: number;
	signal?: AbortSignal;
	baseUrl?: string;
	fetch?: typeof fetch;
};

function withTimeout(ms: number, signal?: AbortSignal): AbortSignal {
	const timeout = AbortSignal.timeout(ms);
	if (!signal) return timeout;
	return typeof AbortSignal.any === "function"
		? AbortSignal.any([signal, timeout])
		: signal;
}

async function send(
	transport: Transport,
	request: CjRequest,
): Promise<Envelope> {
	const endpoint = request.path;
	const url = new URL(`${transport.baseUrl ?? CJ_BASE_URL}${request.path}`);
	for (const [key, value] of Object.entries(request.query ?? {})) {
		url.searchParams.set(key, value);
	}
	const headers: Record<string, string> = {};
	if (request.token) headers["CJ-Access-Token"] = request.token;
	const payload =
		request.rawBody ?? (request.body === undefined ? undefined : JSON.stringify(request.body));
	if (payload !== undefined) headers["Content-Type"] = "application/json";
	const doFetch = transport.fetch ?? globalThis.fetch;
	const call = async () => {
		let response: Response;
		let raw: string;
		try {
			response = await doFetch(url.toString(), {
				method: request.method,
				headers,
				body: payload,
				signal: withTimeout(
					transport.timeoutMs ?? DEFAULT_TIMEOUT_MS,
					transport.signal,
				),
				cache: "no-store",
			});
			raw = await response.text();
		} catch (failure) {
			const timedOut =
				failure instanceof Error &&
				(failure.name === "TimeoutError" || failure.name === "AbortError");
			throw new CjUnavailableError({
				endpoint,
				message: timedOut ? "CJ didn't answer in time." : "CJ couldn't be reached.",
			});
		}
		const envelope = envelopeOf(response.status, raw);
		if (!envelope?.ok) throw failureFor(endpoint, response.status, envelope);
		return envelope;
	};
	try {
		return await spaced(call, transport.signal, endpoint);
	} catch (failure) {
		if (failure instanceof CjError) throw failure;
		// Aborted while waiting its turn: nothing was sent.
		throw new CjUnavailableError({
			endpoint,
			message: "CJ didn't answer in time.",
		});
	}
}

// --- Authentication --------------------------------------------------------

export type CjToken = {
	accessToken: string;
	/** ISO date the token stops working (180 days for current keys). */
	expiresAt: string | null;
	/**
	 * The account's openId, as decimal text. CJ signs its webhook pushes with
	 * it (cjSignature), so keep it as secret as the token.
	 */
	openId: string | null;
};

/**
 * Trades the owner's CJ API key for an access token. Called by the store's
 * server at /admin/connect (connect.server.ts), and from the owner's
 * browser there when CJ doesn't answer the server. The store keeps only the
 * token, never the key. CJ throttles token requests per key, so don't loop
 * it.
 */
export async function getAccessToken(
	apiKey: string,
	transport: Transport = {},
): Promise<CjToken> {
	const envelope = await send(transport, {
		method: "POST",
		path: "/authentication/getAccessToken",
		body: { apiKey: apiKey.trim() },
	});
	const data = isRecord(envelope.data) ? envelope.data : {};
	const accessToken = text(data.accessToken);
	if (!accessToken) {
		throw new CjError({
			endpoint: "/authentication/getAccessToken",
			message: "CJ answered without a token.",
		});
	}
	// openId is a Long: read its digits from the raw text, since JSON.parse
	// rounds integers past 2^53 and the signature needs every digit.
	const openId =
		/"openId"\s*:\s*"?(\d+)"?/.exec(envelope.raw)?.[1] ?? text(data.openId);
	return {
		accessToken,
		expiresAt: text(data.accessTokenExpiryDate),
		openId,
	};
}

/**
 * CJ's webhook signature: Base64(HMAC-SHA256(key = openId text, message =
 * the raw request body)). Compare it with the `sign` header using
 * `sameSignature`.
 */
export async function cjSignature(
	openId: string,
	rawBody: string,
): Promise<string> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(openId),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody)),
	);
	let binary = "";
	for (const byte of mac) binary += String.fromCharCode(byte);
	return btoa(binary);
}

/** Constant-time comparison of two signatures. */
export function sameSignature(expected: string, received: string): boolean {
	if (expected.length !== received.length) return false;
	let difference = 0;
	for (let index = 0; index < expected.length; index += 1) {
		difference |= expected.charCodeAt(index) ^ received.charCodeAt(index);
	}
	return difference === 0;
}

// --- Links -----------------------------------------------------------------

export type CjProductRef = { pid: string } | { productSku: string };

const RAW_PID =
	/^([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}|\d{15,22})$/i;
const LINK_PID = /^[A-Za-z0-9-]{6,64}$/;
const CJ_SKU = /^CJ[A-Z0-9]{6,30}$/i;

/**
 * The product a pasted CJ link names: the pid after the last `-p-` of a
 * cjdropshipping.com link's `...-p-<pid>.html`, a raw pid, or a CJ product
 * SKU. Null for anything else, links to other sites included. A pid is hex
 * or digits, so it never holds `-p-` itself.
 */
export function cjProductFromLink(input: string): CjProductRef | null {
	const value = input.trim();
	if (!value || value.length > 2_000) return null;
	if (RAW_PID.test(value)) return { pid: value };
	if (CJ_SKU.test(value)) return { productSku: value.toUpperCase() };
	let path: string;
	try {
		const url = new URL(value);
		if (!/(^|\.)cjdropshipping\.com$/i.test(url.hostname)) return null;
		path = decodeURIComponent(url.pathname);
	} catch {
		return null;
	}
	const end = path.toLowerCase().lastIndexOf(".html");
	if (end < 0) return null;
	const page = path.slice(0, end);
	const at = page.lastIndexOf("-p-");
	if (at < 0) return null;
	const pid = page.slice(at + 3);
	return LINK_PID.test(pid) ? { pid } : null;
}

// --- Data shapes -----------------------------------------------------------

/** One sub-warehouse's count for a variant (`stock[]` in CJ's stock reads). */
export type CjStock = {
	/** The sub-warehouse id (`stockId`, braces stripped). Likely the `storageId` orders and freight quotes take: unproven. */
	id: string;
	/** Units CJ holds there itself (`inventory`); null when CJ didn't say. */
	inventory: number | null;
	/** The factory's ("virtual") count there, which CJ doesn't hold. */
	factory: number | null;
};

export type CjInventory = {
	countryCode: string;
	/** Everything CJ lists there, its own stock and the factory's. */
	total: number;
	/** What CJ holds itself (`cjInventory`, `cjInventoryNum`); null when CJ didn't say. */
	cj: number | null;
	/** The factory's count (`factoryInventory`, `factoryInventoryNum`); null when CJ didn't say. */
	factory: number | null;
	/** By sub-warehouse; empty when CJ didn't break it down. */
	stock: CjStock[];
};

const STOCK_ID = /^[A-Za-z0-9-]{1,64}$/;

/**
 * A CJ sub-warehouse id as the store keeps it: CJ writes some as
 * "{6709CCD7-...}" and others as 32 hex digits. Null for anything else.
 */
export function cjWarehouseId(value: unknown): string | null {
	const found = text(value)?.trim().replace(/^\{|\}$/g, "");
	return found && STOCK_ID.test(found) ? found : null;
}

function stockOf(value: unknown): CjStock[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((entry): CjStock[] => {
		if (!isRecord(entry)) return [];
		const id = cjWarehouseId(entry.stockId);
		return id ? [{ id, inventory: amount(entry.inventory), factory: amount(entry.factoryInventory) }] : [];
	});
}

/** One country's counts, from any of CJ's stock reads (their field names differ). */
function inventoryOf(value: unknown): CjInventory | null {
	if (!isRecord(value)) return null;
	const countryCode = text(value.countryCode)?.toUpperCase();
	const total =
		amount(value.totalInventory) ?? amount(value.totalInventoryNum) ?? amount(value.storageNum);
	if (!countryCode || total === null) return null;
	return {
		countryCode,
		total,
		cj: amount(value.cjInventory) ?? amount(value.cjInventoryNum),
		factory: amount(value.factoryInventory) ?? amount(value.factoryInventoryNum),
		stock: stockOf(value.stock),
	};
}

export type CjVariant = {
	vid: string;
	pid: string | null;
	sku: string | null;
	name: string | null;
	key: string | null;
	image: string | null;
	sellPrice: number | null;
	weightGrams: number | null;
	/** CJ's `variantVolume`, in mm³. */
	volumeMm3: number | null;
	inventories: CjInventory[];
	/**
	 * CJ's count on a product/query read. With `countryCode` it held that
	 * country's count in the Oct 15 reads, where `inventories` came back
	 * null; prefer getInventoryByPid's per-country numbers.
	 */
	inventoryNum: number | null;
};

export type CjProduct = {
	pid: string;
	sku: string | null;
	nameEn: string | null;
	description: string | null;
	images: string[];
	/** productKeyEn: option names joined by "-", like "Color-Size". */
	optionNames: string | null;
	/** productKeyEnSet when CJ sends it: the option names one by one. */
	optionNameList: string[];
	sellPrice: number | null;
	/** "3" is on sale. */
	status: string | null;
	/**
	 * ORDINARY_PRODUCT is stock CJ holds in its own warehouses;
	 * SUPPLIER_SHIPPED_PRODUCT is a partner supplier's listing that the
	 * supplier ships (shipping built into the price, stock a feed value).
	 */
	productType: string | null;
	supplierId: string | null;
	supplierName: string | null;
	/** How many stores list it on CJ. */
	listedNum: number | null;
	/** CJ's logistics attributes (`productProEnSet`), like ["COMMON"]: what freightCalculateTip's `productProp` takes. */
	logisticsProps: string[];
	variants: CjVariant[];
};

/** One product from a CJ keyword search (product/listV2). */
export type CjSearchHit = {
	pid: string;
	nameEn: string | null;
	image: string | null;
	/** CJ's price text, a number or a range like "0.23-3.09". */
	sellPrice: string | null;
	productType: string | null;
	/** CJ's stock count for the search's country filter. */
	inventory: number | null;
	listedNum: number | null;
	/** Days, like "3-5". */
	deliveryCycle: string | null;
};

function stringList(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.flatMap((entry) => (typeof entry === "string" ? [entry] : []));
	}
	if (typeof value === "string" && value.startsWith("[")) {
		try {
			return stringList(JSON.parse(value));
		} catch {
			return [];
		}
	}
	return [];
}

function variantOf(value: unknown): CjVariant | null {
	if (!isRecord(value)) return null;
	const vid = text(value.vid);
	if (!vid) return null;
	const inventories = Array.isArray(value.inventories)
		? value.inventories.flatMap((entry): CjInventory[] => {
				const found = inventoryOf(entry);
				return found ? [found] : [];
			})
		: [];
	return {
		vid,
		pid: text(value.pid),
		sku: text(value.variantSku),
		name: text(value.variantNameEn),
		key: text(value.variantKey),
		image: text(value.variantImage),
		sellPrice: amount(value.variantSellPrice),
		weightGrams: amount(value.variantWeight),
		volumeMm3: amount(value.variantVolume),
		inventories,
		inventoryNum: amount(value.inventoryNum),
	};
}

// CJ writes "{}" or "" for no supplier on its own stock.
function supplierText(value: unknown): string | null {
	const found = text(value)?.trim();
	return found && found !== "{}" ? found : null;
}

function searchHitOf(value: unknown): CjSearchHit | null {
	if (!isRecord(value)) return null;
	const pid = text(value.id) ?? text(value.pid);
	if (!pid) return null;
	return {
		pid,
		nameEn: text(value.nameEn) ?? text(value.productNameEn),
		image: text(value.bigImage),
		sellPrice: text(value.sellPrice),
		productType: text(value.productType),
		inventory: amount(value.warehouseInventoryNum),
		listedNum: amount(value.listedNum),
		deliveryCycle: text(value.deliveryCycle),
	};
}

export type CjFreightOption = {
	logisticName: string;
	price: number | null;
	/** CJ's delivery estimate in days, like "3-8". */
	aging: string | null;
};

/** One line from freightCalculateTip, with what it costs from each warehouse CJ priced it at. */
export type CjFreightTip = {
	logisticName: string;
	/** CJ's delivery estimate in days, like "3-7". */
	aging: string | null;
	/**
	 * By warehouse (`zonePrice[]`): the postage from that warehouse, CJ's
	 * `discountFee` (else `wrapPostage`). Seen Oct 17: the entry for the
	 * warehouse asked for is what the order is charged (lint roller 6.62).
	 */
	byWarehouse: { storageId: string; price: number | null }[];
};

/** One item for freightCalculateTip: CJ's SKU, its weight in grams and volume in cm³. */
export type CjTipItem = {
	vid: string;
	sku: string;
	quantity: number;
	weightGrams: number;
	volumeCm3: number;
	props: string[];
};

export type CjOrderProduct = {
	vid: string;
	quantity: number;
	storeLineItemId?: string;
};

/**
 * 3 creates the order unpaid: the store's only kind. (2 would pay from the
 * CJ wallet at once, before the store could check the order's line has the
 * stock; Auto-pay pays after that check instead, `payBalanceV2`.)
 */
export type CjPayType = 3;

/**
 * createOrderV2's shipping mode. Only 2, merchant (seller) logistics: CJ
 * ships from the warehouse `logisticName` and `fromCountryCode` pick, and
 * ignores `storageId`. 1 and 3 are platform logistics (TikTok, Temu, Shein):
 * the warehouse waits for an uploaded waybill. Never those.
 */
export type CjShopLogisticsType = 2;

export type CjOrderInput = {
	orderNumber: string;
	shippingCountryCode: string;
	/** The English country name, like "United States" (cjCountryName). */
	shippingCountry: string;
	shippingProvince: string;
	shippingCity: string;
	shippingZip?: string;
	shippingCustomerName: string;
	shippingAddress: string;
	shippingAddress2?: string;
	/** 6 to 32 digits. Required in practice, whatever the docs say. */
	shippingPhone: string;
	logisticName: string;
	fromCountryCode: string;
	shopLogisticsType?: CjShopLogisticsType;
	payType: CjPayType;
	remark?: string;
	products: CjOrderProduct[];
};

/**
 * For the live sandbox script only, never the store: makes a CJ sandbox
 * order (`isSandbox: 1`, no real charge or parcel). Its order number must
 * start with "sbx-", which a Whop payment id never does. No store path
 * passes it, and an order body can't ask for it: createOrderV2 drops any
 * `isSandbox` in the body.
 */
export type CjCreateOptions = { sandbox?: boolean };

const SANDBOX_ORDER = /^sbx-[A-Za-z0-9-]{1,60}$/;

export type CjCreatedOrder = {
	/** CJ's order id ("SD..."), the one addCart and deleteOrder take. */
	orderId: string;
	orderNumber: string | null;
	orderStatus: string | null;
	/** What CJ will actually charge for shipping. It can differ from a freightCalculate quote. */
	postageAmount: number | null;
	productAmount: number | null;
	orderAmount: number | null;
	intercepts: string[];
	/**
	 * CJ took the order but not its line (`logisticsMiss`; seen Oct 17 for a
	 * line CJ no longer offers for that item and address): it has no line
	 * until one is set, and its postage reads 0.
	 */
	logisticsMiss: boolean;
};

export type CjOrderDetail = {
	/** CJ's internal id. */
	orderId: string | null;
	/** The store's order number: the Whop payment id. */
	orderNumber: string | null;
	/** CJ's order code ("SD..."), the one addCart and payBalance take. */
	cjOrderCode: string | null;
	orderStatus: string | null;
	subStatus: string | null;
	logisticName: string | null;
	trackNumber: string | null;
	trackingUrl: string | null;
	trackingProvider: string | null;
	/**
	 * CJ's postage on the order. CJ says it doesn't reprice: MyCJ's
	 * confirmation can still charge more (Oct 17: $1.42 here, $7.54 to pay).
	 */
	postageAmount: number | null;
	productAmount: number | null;
	orderAmount: number | null;
	paymentDate: string | null;
	createDate: string | null;
	/** The warehouse CJ put the order on, like "Arcadia Pod, US"; null when CJ didn't say. */
	storageId: string | null;
	storageName: string | null;
};

function orderDetailOf(value: unknown): CjOrderDetail | null {
	if (!isRecord(value)) return null;
	return {
		orderId: text(value.orderId),
		orderNumber: text(value.orderNumber) ?? text(value.orderNum),
		cjOrderCode: text(value.cjOrderCode) ?? text(value.cjOrderId),
		orderStatus: text(value.orderStatus),
		subStatus: text(value.subStatus),
		logisticName: text(value.logisticName),
		trackNumber: text(value.trackNumber),
		trackingUrl: text(value.trackingUrl),
		trackingProvider: text(value.trackingProvider),
		postageAmount: amount(value.postageAmount),
		productAmount: amount(value.productAmount),
		orderAmount: amount(value.orderAmount),
		paymentDate: text(value.paymentDate),
		createDate: text(value.createDate),
		storageId: cjWarehouseId(value.storageId),
		storageName: text(value.storageName)?.trim() || null,
	};
}

/** One shipping line CJ offers for an existing order (getOrderLogisticsInfo). */
export type CjOrderLine = {
	/** The id updateLogistics takes, digit for digit; null when it couldn't be read whole. */
	id: string | null;
	name: string;
	/** CJ's "final freight" for the order on this line, USD. */
	postage: number | null;
	/** The order's line now; null when CJ didn't say (orders not complete). */
	checked: boolean | null;
	/** Its warehouse has the stock: true, false, or null (not checked). */
	hasStock: boolean | null;
};

function flag(value: unknown): boolean | null {
	if (typeof value === "boolean") return value;
	if (value === "true") return true;
	if (value === "false") return false;
	return null;
}

const LINE_NAME = (name: string) => name.trim().toLowerCase();

/** Two of CJ's line names for the same line (case and outer spaces aside). */
export function sameLine(a: string | null | undefined, b: string | null | undefined): boolean {
	return Boolean(a && b && LINE_NAME(a) === LINE_NAME(b));
}

/**
 * The order's own line among CJ's options (the one CJ marks checked, else
 * the one named `line`; none when `line` is null), and the other lines
 * whose warehouse has the stock, cheapest first. Pure: the store's server
 * and the owner's browser both use it.
 */
export function lineStock(
	options: CjOrderLine[],
	line: string | null,
): { current: CjOrderLine | null; stocked: CjOrderLine[] } {
	const current =
		options.find((option) => option.checked === true) ??
		options.find((option) => sameLine(option.name, line)) ??
		null;
	const stocked = options
		.filter((option) => option.hasStock === true && option !== current)
		.sort((a, b) => (a.postage ?? Number.POSITIVE_INFINITY) - (b.postage ?? Number.POSITIVE_INFINITY));
	return { current, stocked };
}

/**
 * What to do with an order's line, from CJ's lines for it
 * (getOrderLogisticsInfo), before the order goes to CJ's cart:
 * - keep: its own line has the stock and fits the budget;
 * - switch: its line is short, missing (CJ couldn't use the one asked for)
 *   or over the budget, and `to` is the cheapest line that has the stock and
 *   fits the budget;
 * - over_budget: lines have the stock, but each costs more than the budget;
 * - no_stock: no line has the stock;
 * - unknown: CJ listed no lines, or said nothing about their stock.
 * `budget` is the most postage the order can carry without losing money
 * (what the buyer paid less CJ's product cost), null when not known. Pure:
 * the store's server and the owner's browser both use it.
 */
export type LineChoice =
	| { kind: "keep"; line: CjOrderLine }
	| { kind: "switch"; from: CjOrderLine | null; to: CjOrderLine }
	| { kind: "over_budget"; from: CjOrderLine | null; stocked: CjOrderLine[] }
	| { kind: "no_stock"; from: CjOrderLine | null }
	| { kind: "unknown" };

const cents = (value: number) => Math.round(value * 100);

export function chooseLine(options: CjOrderLine[], line: string | null, budget: number | null): LineChoice {
	if (options.length === 0) return { kind: "unknown" };
	const { current, stocked } = lineStock(options, line);
	const fits = (option: CjOrderLine) =>
		budget === null || (option.postage !== null && cents(option.postage) <= cents(budget));
	if (current?.hasStock === true && fits(current)) return { kind: "keep", line: current };
	const to = stocked.find(fits);
	if (to) return { kind: "switch", from: current, to };
	if (current?.hasStock === true || stocked.length > 0) {
		const all = [...(current?.hasStock === true ? [current] : []), ...stocked].sort(
			(a, b) => (a.postage ?? Number.POSITIVE_INFINITY) - (b.postage ?? Number.POSITIVE_INFINITY),
		);
		return { kind: "over_budget", from: current, stocked: all };
	}
	if (current ? current.hasStock === null : options.every((option) => option.hasStock === null)) {
		return { kind: "unknown" };
	}
	return { kind: "no_stock", from: current };
}

/** A CJ warehouse (warehouse/detail). */
export type CjWarehouse = {
	id: string;
	name: string | null;
	countryCode: string | null;
	/** Its carriers (`logisticsBrandList[].name`), like "USPS", "GOFO", "UniUni". */
	carriers: string[];
};

export type CjBalance = {
	amount: number | null;
	frozen: number | null;
	bonus: number | null;
};

export type CjWebhookTopic = "product" | "stock" | "order" | "logistics" | "makeup";

// CJ requires these four in every webhook/set call, and has no call that
// reads the current settings: a topic not turned on is sent as CANCEL.
const REQUIRED_TOPICS: CjWebhookTopic[] = ["product", "stock", "order", "logistics"];

// --- The client ------------------------------------------------------------

/** CJ calls made with a saved access token. */
export class CjClient {
	readonly #token: string;
	readonly #transport: Transport;

	constructor(options: CjClientOptions) {
		this.#token = options.token;
		this.#transport = {
			timeoutMs: options.timeoutMs,
			signal: options.signal,
			baseUrl: options.baseUrl,
			fetch: options.fetch,
		};
	}

	#call(request: Omit<CjRequest, "token">): Promise<Envelope> {
		return send(this.#transport, { ...request, token: this.#token });
	}

	/** A product with its variants and stock. `countryCode` keeps only variants stocked there. */
	async productQuery(
		ref: CjProductRef | string,
		countryCode?: string,
	): Promise<CjProduct | null> {
		const by = typeof ref === "string" ? { pid: ref } : ref;
		const query: Record<string, string> =
			"pid" in by ? { pid: by.pid } : { productSku: by.productSku };
		if (countryCode) query.countryCode = countryCode;
		let envelope: Envelope;
		try {
			envelope = await this.#call({ method: "GET", path: "/product/query", query });
		} catch (failure) {
			// 1602000 and 1602001: no such variant or product.
			if (failure instanceof CjError && (failure.code === 1602001 || failure.code === 1602000)) {
				return null;
			}
			throw failure;
		}
		const data = envelope.data;
		if (!isRecord(data)) return null;
		const pid = text(data.pid);
		if (!pid) return null;
		const big = text(data.bigImage);
		// The main image first, then the set, each once.
		const images = [
			...new Set([
				...(big ? [big] : []),
				...stringList(data.productImageSet),
				...stringList(data.productImage),
			]),
		];
		return {
			pid,
			sku: text(data.productSku),
			nameEn: text(data.productNameEn),
			description: text(data.description),
			images,
			optionNames: text(data.productKeyEn),
			optionNameList: stringList(data.productKeyEnSet),
			sellPrice: amount(data.sellPrice),
			status: text(data.status),
			productType: text(data.productType),
			supplierId: supplierText(data.supplierId),
			supplierName: supplierText(data.supplierName),
			listedNum: amount(data.listedNum),
			logisticsProps: stringList(data.productProEnSet),
			variants: Array.isArray(data.variants)
				? data.variants.flatMap((entry) => {
						const variant = variantOf(entry);
						return variant ? [variant] : [];
					})
				: [],
		};
	}

	/**
	 * Shipping lines and quotes. The order's real postage can differ
	 * (createOrderV2's postageAmount, and MyCJ's confirmation). `zip`: US
	 * rates go by distance. Seen Oct 17: `storageIdList` doesn't narrow the
	 * lines, and the price it gives then is another warehouse's (the lint
	 * roller: $1.41, against $6.62 charged from its own), so the store sends
	 * none; freightCalculateTip prices one warehouse.
	 */
	async freightCalculate(input: {
		startCountryCode: string;
		endCountryCode: string;
		zip?: string;
		storageIdList?: string[];
		products: { vid: string; quantity: number }[];
	}): Promise<CjFreightOption[]> {
		const envelope = await this.#call({
			method: "POST",
			path: "/logistic/freightCalculate",
			body: input,
		});
		if (!Array.isArray(envelope.data)) return [];
		return envelope.data.flatMap((entry): CjFreightOption[] => {
			if (!isRecord(entry)) return [];
			const logisticName = text(entry.logisticName);
			if (!logisticName) return [];
			return [
				{
					logisticName,
					price: amount(entry.totalPostageFee) ?? amount(entry.logisticPrice),
					aging: text(entry.logisticAging),
				},
			];
		});
	}

	/**
	 * Shipping lines priced from given warehouses (freightCalculateTip), for
	 * one parcel of `items`. Each line's `byWarehouse` holds a price per
	 * warehouse CJ priced it at (`zonePrice[]`). Seen Oct 17 with
	 * `storageIdList` [the lint roller's warehouse]: USPS+ $6.62 there, the
	 * postage its sandbox order was then charged; the line's top-level
	 * price was not ($1.41).
	 */
	async freightCalculateTip(input: {
		from: string;
		to: string;
		zip?: string;
		storageIdList: string[];
		items: CjTipItem[];
	}): Promise<CjFreightTip[]> {
		const weight = Math.max(1, Math.round(input.items.reduce((sum, item) => sum + item.weightGrams * item.quantity, 0)));
		const volume = Math.max(1, Math.round(input.items.reduce((sum, item) => sum + item.volumeCm3 * item.quantity, 0)));
		const props = [...new Set(input.items.flatMap((item) => item.props))];
		const envelope = await this.#call({
			method: "POST",
			path: "/logistic/freightCalculateTip",
			body: {
				reqDTOS: [
					{
						srcAreaCode: input.from,
						destAreaCode: input.to,
						...(input.zip ? { zip: input.zip } : {}),
						weight,
						wrapWeight: weight,
						volume,
						productProp: props.length > 0 ? props : ["COMMON"],
						skuList: input.items.map((item) => item.sku),
						freightTrialSkuList: input.items.map((item) => ({
							sku: item.sku,
							vid: item.vid,
							skuQuantity: item.quantity,
							skuWeight: item.weightGrams,
							skuVolume: item.volumeCm3,
						})),
						storageIdList: input.storageIdList,
					},
				],
			},
		});
		if (!Array.isArray(envelope.data)) return [];
		return envelope.data.flatMap((entry): CjFreightTip[] => {
			if (!isRecord(entry)) return [];
			const option = isRecord(entry.option) ? entry.option : {};
			const logisticName = text(option.enName)?.trim();
			if (!logisticName) return [];
			const zones = Array.isArray(entry.zonePrice) ? entry.zonePrice : [];
			return [
				{
					logisticName,
					aging: text(entry.arrivalTime) ?? text(option.arrivalTime),
					byWarehouse: zones.flatMap((zone) => {
						if (!isRecord(zone)) return [];
						const storageId = cjWarehouseId(zone.storageId);
						return storageId ? [{ storageId, price: amount(zone.discountFee) ?? amount(zone.wrapPostage) }] : [];
					}),
				},
			];
		});
	}

	/**
	 * Each variant's stock by warehouse country (getInventoryByPid's
	 * `variantInventories`), keyed by vid, with CJ's own count apart from
	 * the factory's and the count in each sub-warehouse. CJ documents this as
	 * the per-country count; the importer prefers it to product/query's.
	 * Called live by the importer since Oct 15; the sub-warehouse fields are
	 * from CJ's docs.
	 */
	async inventoryByPid(pid: string): Promise<Map<string, CjInventory[]>> {
		const envelope = await this.#call({
			method: "GET",
			path: "/product/stock/getInventoryByPid",
			query: { pid },
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		const byVid = new Map<string, CjInventory[]>();
		const entries = Array.isArray(data.variantInventories) ? data.variantInventories : [];
		for (const entry of entries) {
			if (!isRecord(entry)) continue;
			const vid = text(entry.vid);
			if (!vid) continue;
			const counts: CjInventory[] = [];
			for (const place of Array.isArray(entry.inventory) ? entry.inventory : []) {
				const found = inventoryOf(place);
				if (found) counts.push(found);
			}
			byVid.set(vid, counts);
		}
		return byVid;
	}

	/**
	 * One variant's stock by warehouse country (product/stock/queryByVid),
	 * with the count in each sub-warehouse. Read by hand Oct 17: the lint
	 * roller's US count came back in one `stock` entry.
	 */
	async variantStock(vid: string): Promise<CjInventory[]> {
		const envelope = await this.#call({
			method: "GET",
			path: "/product/stock/queryByVid",
			query: { vid },
		});
		return Array.isArray(envelope.data)
			? envelope.data.flatMap((entry) => {
					const found = inventoryOf(entry);
					return found ? [found] : [];
				})
			: [];
	}

	/**
	 * One sub-warehouse's name, country and carriers (warehouse/detail).
	 * Null when CJ has no warehouse with this id (1608001). UNTESTED: whether
	 * a stock entry's `stockId` is a warehouse id here is the first thing the
	 * sandbox plan checks.
	 */
	async warehouseDetail(id: string): Promise<CjWarehouse | null> {
		let envelope: Envelope;
		try {
			envelope = await this.#call({ method: "GET", path: "/warehouse/detail", query: { id } });
		} catch (failure) {
			if (failure instanceof CjError && failure.code === 1608001) return null;
			throw failure;
		}
		const data = isRecord(envelope.data) ? envelope.data : null;
		if (!data) return null;
		const carriers = Array.isArray(data.logisticsBrandList)
			? data.logisticsBrandList.flatMap((entry) => {
					const name = isRecord(entry) ? (text(entry.name) ?? text(entry.id)) : null;
					return name?.trim() ? [name.trim()] : [];
				})
			: [];
		return {
			id: cjWarehouseId(data.id) ?? id,
			name: text(data.name)?.trim() || null,
			countryCode: text(data.areaCountryCode)?.toUpperCase() ?? null,
			carriers,
		};
	}

	/**
	 * CJ's keyword search (product/listV2), stock filtered to one country.
	 * Costs 50 of CJ's daily API points per call. UNTESTED: documented by CJ,
	 * not yet called from the store.
	 */
	async searchProducts(input: {
		keyword: string;
		countryCode: string;
		page?: number;
		size?: number;
	}): Promise<CjSearchHit[]> {
		const envelope = await this.#call({
			method: "GET",
			path: "/product/listV2",
			query: {
				keyWord: input.keyword.slice(0, 200),
				countryCode: input.countryCode,
				page: String(input.page ?? 1),
				size: String(input.size ?? 20),
			},
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		const content = Array.isArray(data.content) ? data.content : [];
		return content.flatMap((group) =>
			isRecord(group) && Array.isArray(group.productList)
				? group.productList.flatMap((entry) => {
						const hit = searchHitOf(entry);
						return hit ? [hit] : [];
					})
				: [],
		);
	}

	/**
	 * Asks CJ to find a product it doesn't list yet (a sourcing request). CJ
	 * answers in MyCJ, usually within a day; new accounts get a few a day.
	 * Returns CJ's sourcing id. UNTESTED: a CJ write, not yet called.
	 */
	async createSourcing(input: {
		productName: string;
		productImage: string;
		productUrl?: string;
		price?: number;
		remark?: string;
	}): Promise<string | null> {
		const envelope = await this.#call({
			method: "POST",
			path: "/product/sourcing/create",
			body: {
				productName: input.productName.slice(0, 200),
				// CJ takes at most 200 characters; callers check, since a cut
				// address is a broken one.
				productImage: input.productImage,
				...(input.productUrl ? { productUrl: input.productUrl } : {}),
				...(input.price !== undefined ? { price: input.price } : {}),
				...(input.remark ? { remark: input.remark.slice(0, 200) } : {}),
				acceptSimilar: 1,
			},
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		return text(data.cjSourcingId);
	}

	/**
	 * Creates the CJ order, unpaid (payType 3): it waits for addCart, and
	 * then the owner's payment on MyCJ or Auto-pay's (addCartConfirm,
	 * saveGenerateParentOrder, payBalanceV2). A repeated orderNumber fails
	 * with CJ_DUPLICATE_ORDER. `options.sandbox` is for the live sandbox
	 * script only (CjCreateOptions).
	 */
	async createOrderV2(input: CjOrderInput, options: CjCreateOptions = {}): Promise<CjCreatedOrder> {
		// Only `options.sandbox` makes a sandbox order: one asked for in the
		// body is dropped.
		const { isSandbox: _ignored, ...order } = input as CjOrderInput & { isSandbox?: unknown };
		if (options.sandbox === true && !SANDBOX_ORDER.test(order.orderNumber)) {
			throw new CjError({
				endpoint: "/shopping/order/createOrderV2",
				message: 'A sandbox order\'s number must start with "sbx-".',
			});
		}
		const envelope = await this.#call({
			method: "POST",
			path: "/shopping/order/createOrderV2",
			body: options.sandbox === true ? { ...order, isSandbox: 1 } : order,
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		const orderId = text(data.orderId);
		if (!orderId) {
			throw new CjError({
				endpoint: "/shopping/order/createOrderV2",
				message: "CJ created no order id.",
				requestId: envelope.requestId,
			});
		}
		const intercepts = Array.isArray(data.interceptOrderReasons)
			? data.interceptOrderReasons.flatMap((entry) =>
					isRecord(entry) && typeof entry.message === "string"
						? [entry.message]
						: [],
				)
			: [];
		return {
			orderId,
			orderNumber: text(data.orderNumber),
			orderStatus: text(data.orderStatus) || null,
			postageAmount: amount(data.postageAmount),
			productAmount: amount(data.productAmount),
			orderAmount: amount(data.orderAmount),
			intercepts,
			logisticsMiss: data.logisticsMiss === true || data.logisticsMiss === "true",
		};
	}

	/** Moves unpaid orders to MyCJ's Orders Picking, ready for the owner to pay. */
	async addCart(cjOrderIds: string[]): Promise<{
		added: string[];
		intercepted: string[];
	}> {
		const envelope = await this.#call({
			method: "POST",
			path: "/shopping/order/addCart",
			body: { cjOrderIdList: cjOrderIds },
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		return {
			added: stringList(data.addSuccessOrders),
			intercepted: Array.isArray(data.interceptOrders)
				? data.interceptOrders.flatMap((entry) => {
						const id = isRecord(entry) ? text(entry.orderId) : text(entry);
						return id ? [id] : [];
					})
				: [],
		};
	}

	/**
	 * Submits orders in the cart for payment (addCartConfirm): MyCJ's
	 * Submit. An order CJ accepts moves to UNPAID (Awaiting Payment), where
	 * it can no longer be deleted, and `shipment` is what
	 * saveGenerateParentOrder takes. One CJ refuses stays IN_CART, listed in
	 * `intercepted` with CJ's reasons. Seen Oct 17 on sandbox orders: a clean
	 * submit answered `result` 0 and `successCount` 1; a line whose warehouse
	 * is short answered `result` 2, `successCount` 0 and "(Hamilton, NJ, US)
	 * Insufficient inventory" (interceptReasonCode 2). `submitSuccess` was
	 * false both times, so it says nothing. `result` and `successCount` are
	 * null when CJ leaves them out.
	 */
	async addCartConfirm(cjOrderIds: string[]): Promise<{
		shipment: string | null;
		intercepted: { orderCode: string | null; reasons: string[] }[];
		result: number | null;
		successCount: number | null;
	}> {
		const envelope = await this.#call({
			method: "POST",
			path: "/shopping/order/addCartConfirm",
			body: { cjOrderIdList: cjOrderIds },
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		const intercepted = Array.isArray(data.interceptOrders)
			? data.interceptOrders.flatMap((entry) => {
					if (!isRecord(entry)) return [{ orderCode: text(entry), reasons: [] }];
					const reasons = Array.isArray(entry.interceptReason)
						? entry.interceptReason.flatMap((reason) => {
								if (!isRecord(reason)) return [];
								const said =
									text(reason.simpleTip)?.replace(/,?\s*hover the mouse.*$/i, "").trim() ||
									text(reason.completeTip)?.split("\n")[0]?.trim() ||
									(reason.interceptReasonCode !== undefined ? `CJ reason ${String(reason.interceptReasonCode)}` : "");
								return said ? [said.slice(0, 200)] : [];
							})
						: [];
					return [{ orderCode: text(entry.orderCode), reasons }];
				})
			: [];
		return {
			shipment: text(data.shipmentsId)?.trim() || null,
			intercepted,
			result: amount(data.result),
			successCount: amount(data.successCount),
		};
	}

	/**
	 * Makes the payment for a submitted shipment (saveGenerateParentOrder):
	 * its `payId`, the total and the freight in it, CJ's `result` (0 on every
	 * sandbox order, Oct 17; null when left out), and the orders CJ left out
	 * of it (`unMatchOrderCodes`, and `interceptOrders` by orderCode; both
	 * empty on every sandbox order). Seen Oct 17 on sandbox orders: `freight`
	 * was the line's postage from getOrderLogisticsInfo.
	 */
	async saveGenerateParentOrder(shipmentOrderId: string): Promise<{
		payId: string | null;
		amount: number | null;
		freight: number | null;
		result: number | null;
		unmatched: string[];
		intercepted: string[];
	}> {
		const envelope = await this.#call({
			method: "POST",
			path: "/shopping/order/saveGenerateParentOrder",
			body: { shipmentOrderId },
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		const payment = isRecord(data.paymentInformation) ? data.paymentInformation : {};
		return {
			payId: text(data.payId)?.trim() || null,
			amount: amount(data.orderMoney),
			freight: amount(payment.freight),
			result: amount(data.result),
			unmatched: stringList(data.unMatchOrderCodes),
			intercepted: Array.isArray(data.interceptOrders)
				? data.interceptOrders.flatMap((entry) => {
						const code = isRecord(entry) ? text(entry.orderCode) : text(entry);
						return code ? [code] : [];
					})
				: [],
		};
	}

	/**
	 * Pays a shipment from the CJ wallet (payBalanceV2). With every order in
	 * it a sandbox order, CJ simulates the payment (seen Oct 17: the wallet
	 * didn't change). UNTESTED: a real payment from a funded wallet.
	 */
	async payBalanceV2(shipmentOrderId: string, payId: string | null): Promise<void> {
		await this.#call({
			method: "POST",
			path: "/shopping/pay/payBalanceV2",
			body: { shipmentOrderId, ...(payId ? { payId } : {}) },
		});
	}

	/** One order, by CJ's id or the store's order number. Null when CJ has none. */
	async getOrderDetail(orderId: string): Promise<CjOrderDetail | null> {
		try {
			const envelope = await this.#call({
				method: "GET",
				path: "/shopping/order/getOrderDetail",
				query: { orderId },
			});
			return orderDetailOf(envelope.data);
		} catch (failure) {
			if (orderNotFound(failure)) return null;
			throw failure;
		}
	}

	/**
	 * Up to 100 orders at once, by CJ id or store order number. Ids CJ can't
	 * find are left out, so match the answers by orderNumber.
	 * UNTESTED: documented by CJ, not yet called.
	 */
	async getOrderDetailBatch(orderIds: string[]): Promise<CjOrderDetail[]> {
		if (orderIds.length === 0) return [];
		if (orderIds.length > 100) {
			throw new RangeError("getOrderDetailBatch takes at most 100 ids.");
		}
		const envelope = await this.#call({
			method: "POST",
			path: "/shopping/order/getOrderDetailBatch",
			body: { orderIds },
		});
		return Array.isArray(envelope.data)
			? envelope.data.flatMap((entry) => {
					const order = orderDetailOf(entry);
					return order ? [order] : [];
				})
			: [];
	}

	/**
	 * The shipping lines CJ offers for an order still CREATED or IN_CART
	 * (getOrderLogisticsInfo), with each one's postage and whether its
	 * warehouse has the stock. Empty when CJ lists none yet. `orderCode` is
	 * CJ's "SD..." code. Seen Oct 17 on the store's own (type 2) orders, at
	 * CREATED and IN_CART: `hasStock` matched MyCJ's Warehouse Capacity line
	 * for line, a line's `postage` is what MyCJ charges for it, and
	 * `isChecked` was null on every line (so the order's line is found by
	 * name).
	 */
	async orderLogistics(orderCode: string): Promise<CjOrderLine[]> {
		const envelope = await this.#call({
			method: "GET",
			path: "/shopping/order/getOrderLogisticsInfo",
			query: { orderCode },
		});
		if (!Array.isArray(envelope.data)) return [];
		// The ids are Longs: read their digits from the raw text, since
		// JSON.parse rounds integers past 2^53. One per line, in order.
		const ids = [...envelope.raw.matchAll(/"id"\s*:\s*"?(\d+)"?/g)].map((match) => match[1] as string);
		const whole = ids.length === envelope.data.length;
		return envelope.data.flatMap((entry, index): CjOrderLine[] => {
			if (!isRecord(entry)) return [];
			const name = text(entry.logisticsName)?.trim();
			if (!name) return [];
			return [
				{
					id: whole ? (ids[index] ?? null) : null,
					name,
					postage: amount(entry.postage),
					checked: flag(entry.isChecked),
					hasStock: flag(entry.hasStock),
				},
			];
		});
	}

	/**
	 * Moves an order to another of its lines (updateLogistics, `from` 1: a
	 * complete order). `id` is the target line's id from
	 * getOrderLogisticsInfo, sent as the bare digits CJ gave. Returns CJ's
	 * hard refusals; any means the change didn't take. Seen Oct 17 on
	 * sandbox orders: it works only while the order is CREATED (IN_CART and
	 * UNPAID answer 1002 "orderAreaId empty"), and getOrderDetail then shows
	 * the new line and its postage.
	 */
	async updateLogistics(input: { id: string; orderCode: string; logisticsName: string }): Promise<{ refused: string[] }> {
		if (!/^\d{1,25}$/.test(input.id)) {
			throw new CjError({ endpoint: "/shopping/order/updateLogistics", message: "The line's id wasn't read whole." });
		}
		// The id goes out as the digits CJ sent: a JSON number past 2^53
		// would be rounded on the way.
		const body = `{"id":${input.id},"orderCode":${JSON.stringify(input.orderCode)},"logisticsName":${JSON.stringify(input.logisticsName)},"from":1}`;
		const envelope = await this.#call({
			method: "POST",
			path: "/shopping/order/updateLogistics",
			rawBody: body,
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		const refused = Array.isArray(data.interceptAbnormalReasons)
			? data.interceptAbnormalReasons.flatMap((entry) => {
					const reason = isRecord(entry) ? (text(entry.message) ?? text(entry.reason)) : text(entry);
					return [reason ?? "refused"];
				})
			: [];
		return { refused };
	}

	/** Deletes an order still CREATED or IN_CART. Later orders can't be deleted. */
	async deleteOrder(orderId: string): Promise<void> {
		await this.#call({
			method: "DELETE",
			path: "/shopping/order/deleteOrder",
			query: { orderId },
		});
	}

	/**
	 * Pays one unpaid order from the CJ wallet, by its own id: for an order
	 * submitted earlier whose shipment id the store no longer has
	 * (getOrderDetail doesn't give it). UNTESTED: needs a funded wallet.
	 */
	async payBalance(orderId: string): Promise<void> {
		await this.#call({
			method: "POST",
			path: "/shopping/pay/payBalance",
			body: { orderId },
		});
	}

	/** The CJ wallet, in USD. */
	async getBalance(): Promise<CjBalance> {
		const envelope = await this.#call({
			method: "GET",
			path: "/shopping/pay/getBalance",
		});
		const data = isRecord(envelope.data) ? envelope.data : {};
		return {
			amount: amount(data.amount),
			frozen: amount(data.freezeAmount),
			bonus: amount(data.noWithdrawalAmount),
		};
	}

	/**
	 * Points CJ's pushes at `callbackUrl` (one URL per topic per account). CJ
	 * probes the URL while registering and needs a 200 within 3 seconds.
	 * Topics left out are cancelled. UNTESTED: not yet run against a store.
	 */
	async webhookSet(
		callbackUrl: string,
		topics: Partial<Record<CjWebhookTopic, boolean>>,
	): Promise<void> {
		const body: Record<string, { type: "ENABLE" | "CANCEL"; callbackUrls: string[] }> = {};
		const named = new Set<CjWebhookTopic>([
			...REQUIRED_TOPICS,
			...(Object.keys(topics) as CjWebhookTopic[]),
		]);
		for (const topic of named) {
			body[topic] = {
				type: topics[topic] ? "ENABLE" : "CANCEL",
				callbackUrls: [callbackUrl],
			};
		}
		await this.#call({ method: "POST", path: "/webhook/set", body });
	}

	/**
	 * Subscribes products so their STOCK and PRODUCT messages reach the
	 * webhook. Returns the ids CJ refused. UNTESTED. CJ's docs say only the
	 * products named are subscribed, which may replace the earlier list, so
	 * always pass every mapped pid (the hero's and the add-on's together).
	 */
	async subscribeProducts(productIds: string[]): Promise<string[]> {
		const envelope = await this.#call({
			method: "POST",
			path: "/webhook/product/subscribe",
			body: { productIds, subscribeAll: false },
		});
		return isRecord(envelope.data) ? stringList(envelope.data.failProductIds) : [];
	}

	/**
	 * Adds a product to the account's My Products list on CJ, where order
	 * apps (Whop Fulfillment's CJ product picker, it appears) list the
	 * owner's CJ items. Answers CJ's `data`: true once added. A product
	 * already there may answer false or an error. UNTESTED: documented by
	 * CJ, not yet called.
	 */
	async addToMyProduct(productId: string): Promise<boolean> {
		const envelope = await this.#call({
			method: "POST",
			path: "/product/addToMyProduct",
			body: { productId },
		});
		return envelope.data === true;
	}
}
