import { storeAppId, whopAuthMode } from "./config.server";
import { WhopRestError, whopRest } from "./whop-rest.server";

// Signatures only this store's server can make: HMAC-SHA256 keyed from the
// store's signing key and a fixed label per use, so each use gets its own
// key and none is ever stored or leaves the server.
//
// Used for:
// - the owner's session cookie (admin/oauth.server.ts),
// - the store's marker on every charge (store-mark.server.ts),
// - the importer's sealed CJ facts (import/seal.server.ts).
//
// The signing key (`signingBase`):
// - STORE_SIGNING_KEY, an app secret: 32 random bytes the store makes
//   itself (store-app.server.ts `ensureSigningKey`) the first time a page
//   or the checkout needs one (selling.server.ts), or at the owner's first
//   Sign in with Whop or Connect CJ, or `bun run import`'s Connect CJ.
//   Never set by hand.
// - Else, only under `whop apps dev` (WHOP_API_KEY set), that token, so a
//   local run signs as it always did. Whop hosting never gives the store a
//   Whop key (config.server.ts `whopAuthMode`). `whop apps dev` passes the
//   app's secrets in, so once the app has STORE_SIGNING_KEY a local run
//   signs with it, like the live store: a local test charge's marker
//   verifies on the live store.
// - Else, on Whop hosting, STORE_SIGNING_KEY read from the store's own app
//   record and kept per isolate: a secret just saved takes about a second
//   to reach the store's environment, up to a minute at other locations.
//   A signature checked while this isolate remembers none reads the record
//   again first, so a key just made on another isolate is found.
// With none, the store signs nothing: checkout refuses payments, the home
// page is a preview whose Buy now takes no orders (selling.server.ts) and
// nobody can sign in.
// Webhooks only read it; the selling gate, the owner's sign-in and Connect
// make it when it's missing.
//
// A new STORE_SIGNING_KEY loses every signature made with the old one: the
// owner signs in again, and the importer's open preview is read again.
// Orders already marked are checked against the key that marked them, so
// one charged before the change but not yet sent waits in Needs attention
// as "Ordered outside the store".

const SIGNING_ENV = "STORE_SIGNING_KEY";
/** A signing key the store made: 32 random bytes, base64url (43 characters). */
const SIGNING_KEY_SHAPE = /^[A-Za-z0-9_-]{43}$/;
// The app record's signing key as this isolate last read it, or adopted it
// just after making it. One found is kept 10 minutes; none (or no answer)
// 10 seconds, so a page view doesn't ask Whop each time. Checking a
// signature reads a remembered none again once it's a second old (so a
// stream of made-up cookies asks Whop at most once a second).
const FOUND_KEPT_MS = 10 * 60_000;
const NONE_KEPT_MS = 10_000;
const NONE_RECHECK_MS = 1_000;
let stored: { value: string | null; at: number; until: number } | null = null;

const derived = new Map<string, { from: string; key: CryptoKey }>();

function signingKeyOf(value: unknown): string | null {
	if (typeof value !== "string") return null;
	const text = value.trim();
	return SIGNING_KEY_SHAPE.test(text) ? text : null;
}

/** STORE_SIGNING_KEY is in this process's environment. */
export function signingKeyInEnvironment(): boolean {
	return signingKeyOf(process.env[SIGNING_ENV]) !== null;
}

export type StoredSigningKey =
	| { state: "found"; value: string }
	| { state: "none" }
	| { state: "hidden" }
	| { state: "unread" };

/**
 * STORE_SIGNING_KEY as the store's own app record holds it right now:
 * "none" when the record's secrets have none, "hidden" when Whop answered
 * without the secrets (a key that may not read them), "unread" when Whop
 * didn't answer. Every other secret in the record is dropped at once, and
 * nothing here logs a value.
 */
export async function readStoredSigningKey(): Promise<StoredSigningKey> {
	const appId = storeAppId();
	if (!appId || !whopAuthMode()) return { state: "unread" };
	try {
		const app = await whopRest("GET", `/apps/${appId}`, { timeoutMs: 4_000 });
		const secrets = app.secrets;
		if (typeof secrets !== "object" || secrets === null || Array.isArray(secrets)) {
			return { state: "hidden" };
		}
		const value = signingKeyOf((secrets as Record<string, unknown>)[SIGNING_ENV]);
		return value ? { state: "found", value } : { state: "none" };
	} catch (failure) {
		console.error(
			`[dropship] Couldn't read the store's signing key from its app (${failure instanceof WhopRestError ? (failure.status ?? "no answer") : "no answer"}).`,
		);
		return { state: "unread" };
	}
}

/** A new signing key: 32 random bytes, base64url. Never logged or printed. */
export function newSigningKey(): string {
	return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * This isolate signs with `value` from now on, until the environment has a
 * STORE_SIGNING_KEY of its own. For store-app.server.ts `ensureSigningKey`
 * only, with the value it just saved and read back.
 */
export function adoptSigningKey(value: string): void {
	const key = signingKeyOf(value);
	if (key) stored = { value: key, at: Date.now(), until: Date.now() + FOUND_KEPT_MS };
}

/**
 * The text every signing key is derived from, or null when the store has
 * none. Reads only. `verifying`: a signature is being checked, so a none
 * this isolate remembers is read again once it's a second old. Another
 * isolate may have made the key since, and turning its signature down
 * would sign the owner out right after their first sign-in.
 */
async function signingBase(verifying = false): Promise<string | null> {
	const set = signingKeyOf(process.env[SIGNING_ENV]);
	if (set) return set;
	const mode = whopAuthMode();
	if (mode === "key") return process.env.WHOP_API_KEY?.trim() || null;
	if (mode !== "injected") return null;
	const now = Date.now();
	const recheck = verifying && stored?.value === null && now - stored.at >= NONE_RECHECK_MS;
	if (stored && stored.until > now && !recheck) return stored.value;
	const read = await readStoredSigningKey();
	// No answer keeps what this isolate had, briefly.
	const value = read.state === "found" ? read.value : read.state === "unread" ? (stored?.value ?? null) : null;
	const at = Date.now();
	stored = { value, at, until: at + (read.state === "found" ? FOUND_KEPT_MS : NONE_KEPT_MS) };
	return value;
}

/** True when the store has a signing key. Reads only, so any route may ask. */
export async function hasSigningKey(): Promise<boolean> {
	return (await signingBase()) !== null;
}

/** The HMAC key for `label`, or null when the store has no signing key. */
async function keyFor(label: string, verifying = false): Promise<CryptoKey | null> {
	const base = await signingBase(verifying);
	if (!base) return null;
	const kept = derived.get(label);
	if (kept?.from === base) return kept.key;
	const material = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(`${label}\n${base}`),
	);
	const key = await crypto.subtle.importKey(
		"raw",
		material,
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	);
	derived.set(label, { from: base, key });
	return key;
}

export function base64Url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A SHA-256 signature is 32 bytes: 43 base64url characters. */
export const SIGNATURE = /^[A-Za-z0-9_-]{43}$/;

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
	if (!SIGNATURE.test(text)) return null;
	try {
		const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
		return Uint8Array.from(binary, (char) => char.charCodeAt(0));
	} catch {
		return null;
	}
}

/** `text` signed under `label`, as base64url. Null when the store has no signing key. */
export async function signText(label: string, text: string): Promise<string | null> {
	const key = await keyFor(label);
	if (!key) return null;
	const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
	return base64Url(new Uint8Array(signature));
}

/**
 * True only when `signature` is this store's signature of `text` under
 * `label`. The comparison takes the same time wherever the two differ.
 */
export async function signedText(
	label: string,
	text: string,
	signature: unknown,
): Promise<boolean> {
	if (typeof signature !== "string") return false;
	const bytes = fromBase64Url(signature);
	if (!bytes) return false;
	const key = await keyFor(label, true);
	if (!key) return false;
	return crypto.subtle.verify("HMAC", key, bytes, new TextEncoder().encode(text));
}
