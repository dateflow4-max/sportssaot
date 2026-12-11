import { API_VERSION_DATE } from "../api-version";
import { whopAuthMode } from "./config.server";

// Plain REST calls to Whop's API, for the few calls the SDK can't make: a
// variant's `allow_multiple_quantity`, which Whop accepts on raw REST (on
// one_time variants only) but documents nowhere and never returns on reads;
// and the store's own app record, read for its signing key from code that
// can't load the SDK client (server-key.server.ts).
//
// Rules it keeps:
// - Every call sends Api-Version-Date: API_VERSION_DATE, the same pin as the
//   SDK client (src/whop.server.ts). The store's own key has no API version
//   of its own, so a call without the header would get whatever Whop's
//   default is that day.
// - It runs on the store's own key (config.server.ts `whopAuthMode`). On
//   Whop hosting the store never holds that key: Whop's proxy attaches it,
//   so a call from here sends no Authorization header, and never
//   `x-whop-inject-key: none` (that would send it with no key at all).
//   Under `whop apps dev` it sends WHOP_API_KEY.
// - That key can charge payments, create shipments and delete products. So
//   this is not a proxy: it takes only the calls in ALLOWED. Variant writes
//   go through variants.server.ts only (the importer behind /api/admin, and
//   CJ's verified stock pushes); the app record is only read, by
//   server-key.server.ts, which keeps one secret from it and drops the rest.
// - Nothing here logs a key, a header or a request body.

type Method = "GET" | "POST" | "PATCH";

const ALLOWED: readonly { path: RegExp; methods: readonly Method[] }[] = [
	{ path: /^\/variants$/, methods: ["GET", "POST", "PATCH"] },
	{ path: /^\/variants\/plan_[A-Za-z0-9]{1,64}$/, methods: ["GET", "POST", "PATCH"] },
	{ path: /^\/apps\/app_[A-Za-z0-9]{1,64}$/, methods: ["GET"] },
];

const DEFAULT_TIMEOUT_MS = 10_000;

/** Whop's answer to a call that didn't succeed, or no answer. */
export class WhopRestError extends Error {
	readonly status: number | null;
	readonly type: string | null;

	constructor(details: { status: number | null; type?: string | null; message: string }) {
		super(details.message);
		this.name = "WhopRestError";
		this.status = details.status;
		this.type = details.type ?? null;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function whopRest(
	method: Method,
	path: string,
	options: {
		body?: Record<string, unknown>;
		idempotencyKey?: string;
		timeoutMs?: number;
		signal?: AbortSignal;
	} = {},
): Promise<Record<string, unknown>> {
	if (!ALLOWED.some((allowed) => allowed.path.test(path) && allowed.methods.includes(method))) {
		throw new RangeError("whopRest takes only the store's variant calls and its own app read.");
	}
	const mode = whopAuthMode();
	if (!mode) {
		throw new WhopRestError({
			status: null,
			message: "The store runs neither on Whop hosting nor under whop apps dev, so it can't call Whop.",
		});
	}
	const origin = process.env.WHOP_API_ORIGIN ?? "https://api.whop.com";
	const headers: Record<string, string> = {
		"Api-Version-Date": API_VERSION_DATE,
		Accept: "application/json",
	};
	// On Whop hosting the proxy attaches the store's key: none is sent here.
	if (mode === "key") headers.Authorization = `Bearer ${process.env.WHOP_API_KEY?.trim()}`;
	if (options.body !== undefined) headers["Content-Type"] = "application/json";
	if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
	const timeout = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
	const signal =
		options.signal && typeof AbortSignal.any === "function"
			? AbortSignal.any([options.signal, timeout])
			: timeout;
	let response: Response;
	let raw: string;
	try {
		response = await fetch(`${origin}/api/v1${path}`, {
			method,
			headers,
			body: options.body === undefined ? undefined : JSON.stringify(options.body),
			signal,
			cache: "no-store",
		});
		raw = await response.text();
	} catch {
		throw new WhopRestError({ status: null, message: "Whop didn't answer in time." });
	}
	let parsed: unknown = null;
	try {
		parsed = raw ? JSON.parse(raw) : null;
	} catch {
		parsed = null;
	}
	if (!response.ok) {
		const error = isRecord(parsed) && isRecord(parsed.error) ? parsed.error : {};
		throw new WhopRestError({
			status: response.status,
			type: typeof error.type === "string" ? error.type : null,
			message: (typeof error.message === "string" && error.message
				? error.message
				: `HTTP ${response.status}`
			).slice(0, 300),
		});
	}
	if (!isRecord(parsed)) {
		throw new WhopRestError({ status: response.status, message: "Whop's answer wasn't JSON." });
	}
	return parsed;
}
