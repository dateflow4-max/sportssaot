import { WhopError } from "@whop/sdk";
import { whopClient } from "../whop.server";
import { hasClientSecret, oauthClientId } from "./admin/oauth.server";
import { whopAuthMode } from "./config.server";
import {
	adoptSigningKey,
	hasSigningKey,
	newSigningKey,
	readStoredSigningKey,
	signingKeyInEnvironment,
} from "./server-key.server";

// The store's own Whop app: where it is served, and its secrets.
//
// - `storeAddresses` reads the app once in a while and keeps only its host
//   names and its name. Whop's app object also carries the app's secrets
//   and keys: they are dropped at once, never kept, logged or returned.
// - `saveSecrets` is the same call Whop's Secrets screen makes (PATCH
//   /apps/{id} {secrets}): Whop merges what's sent, a null deletes one, and
//   the store's other secrets stay. A saved secret reaches the store's server
//   about a second later (other edge locations within about a minute). Its
//   answer (the whole app, secrets included) is thrown away unread.
//
// - `ensureSigningKey` makes the store's signing key (STORE_SIGNING_KEY,
//   server-key.server.ts) when it has none, and saves it with
//   `saveSecrets`. `ensureLiveSigningKey` does the same for the live store
//   from the owner's terminal.
// - `readSignInSettings` and `ensureSignInSettings`: the app's Sign in with
//   Whop settings (a public client, the store's callback address among its
//   redirect URIs), checked when the owner starts signing in and set from
//   the owner's terminal.
//
// They run on the store's own key and are reached only from owner-gated hub
// actions and the owner's sign-in, except `storeAddresses`, which
// /api/setup-status also uses to tell this store's order webhook from
// another's (it answers yes or no only). The owner's terminal (`bun run
// import`, which connects CJ after an import) runs them too, under `whop
// apps dev` with the owner's own Whop login.

const READS = { timeoutInSeconds: 4, maxRetries: 1 };
const WRITES = { timeoutInSeconds: 10, maxRetries: 1 };
const KEPT_MS = 5 * 60_000;

export type StoreAddresses = {
	/** Every host name Whop serves the store at (lowercase). */
	hosts: string[];
	/** The store's `https://<route>.whop.site` origin, when Whop reports one. */
	siteOrigin: string | null;
	/**
	 * The app's name. Whop's hosting shows it in the live store's browser
	 * tab, whatever the page's own title (seen Oct 19): `bun run status`
	 * says so when it isn't the store's name.
	 */
	appName?: string | null;
};

let kept: { until: number; addresses: StoreAddresses } | null = null;

function hostOf(value: string | null | undefined): string | null {
	if (!value) return null;
	try {
		return new URL(value.includes("://") ? value : `https://${value}`).host.toLowerCase();
	} catch {
		return null;
	}
}

/**
 * The app's own addresses, read once in a while (a failed read isn't kept).
 * On a failure, Whop's status (null: no answer); null with no app id.
 * `reads`: the time the read may take (the selling gate's is shorter).
 */
async function appAddresses(reads: { timeoutInSeconds: number; maxRetries: number } = READS): Promise<
	{ addresses: StoreAddresses } | { failed: number | null } | null
> {
	const now = Date.now();
	if (kept && kept.until > now) return { addresses: kept.addresses };
	const appId = oauthClientId();
	if (!appId) return null;
	try {
		const app = await whopClient(reads).apps.retrieve({ id: appId });
		const hosts = new Set<string>();
		let siteOrigin: string | null = null;
		for (const domain of app.domains ?? []) {
			const host = hostOf(domain.domain);
			if (!host || domain.status === "releasing") continue;
			hosts.add(host);
			if (!siteOrigin && domain.status === "ready" && host.endsWith(".whop.site")) {
				siteOrigin = `https://${host}`;
			}
		}
		for (const legacy of [app.hosted_url, app.base_url]) {
			const host = hostOf(legacy);
			if (host) hosts.add(host);
		}
		const appName = typeof app.name === "string" && app.name.trim() ? app.name.trim() : null;
		const addresses = { hosts: [...hosts], siteOrigin, appName };
		kept = { until: now + KEPT_MS, addresses };
		return { addresses };
	} catch (failure) {
		const status = failure instanceof WhopError ? (failure.statusCode ?? null) : null;
		console.error(`[dropship] Couldn't read the store's app (${status ?? "no answer"}).`);
		return { failed: status };
	}
}

/**
 * Where Whop serves the store, plus the host this request reached it at.
 * When the app can't be read, the request's own host only.
 */
export async function storeAddresses(request: Request): Promise<StoreAddresses> {
	const requestHost = new URL(request.url).host.toLowerCase();
	const read = await appAddresses();
	const addresses = read && "addresses" in read ? read.addresses : null;
	const hosts = new Set(addresses?.hosts ?? []);
	hosts.add(requestHost);
	return { hosts: [...hosts], siteOrigin: addresses?.siteOrigin ?? null };
}

/**
 * Where Whop serves the store, from its app record alone (for checks with
 * no request, like the selling gate's, which passes its own shorter
 * `reads`). Null when the app couldn't be read.
 */
export async function storeAppAddresses(
	reads?: { timeoutInSeconds: number; maxRetries: number },
): Promise<StoreAddresses | null> {
	const read = await appAddresses(reads);
	return read && "addresses" in read ? read.addresses : null;
}

/**
 * The store's live `https://<route>.whop.site` address from its app record,
 * for the owner's terminal, which has no request of its own. `origin` is
 * null when Whop names none (not deployed yet, or its address isn't ready)
 * or the app couldn't be read; `read` says which: "ok" (read, maybe with no
 * address), "refused" (Whop said no to this login) or "failed" (no answer).
 */
export async function storeSiteOrigin(): Promise<{
	origin: string | null;
	read: "ok" | "refused" | "failed";
	/** The app's name, when it was read (`StoreAddresses.appName`). */
	appName: string | null;
}> {
	const read = await appAddresses();
	if (read && "addresses" in read) {
		return { origin: read.addresses.siteOrigin, read: "ok", appName: read.addresses.appName ?? null };
	}
	const status = read?.failed ?? null;
	const refused = status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429;
	return { origin: null, read: refused ? "refused" : "failed", appName: null };
}

/**
 * The https origin Whop and CJ should call the store at: its whop.site
 * address, else the address this request came in on. Null when the request
 * itself isn't on a live https address (localhost, `whop apps dev`): a local
 * server never points CJ or Whop at the live store.
 */
export function publicOrigin(request: Request, addresses: StoreAddresses): string | null {
	const url = new URL(request.url);
	const host = url.hostname.toLowerCase();
	if (
		url.protocol !== "https:" ||
		host === "localhost" ||
		host.endsWith(".localhost") ||
		/^[\d.]+$/.test(host) ||
		host.startsWith("[")
	) {
		return null;
	}
	return addresses.siteOrigin ?? url.origin;
}

export type SaveResult = "saved" | "no_app_id" | "save_refused" | "save_unreachable";

/**
 * Saves (or, with null, deletes) the store's own app secrets. Never logs a
 * name's value; the answer from Whop is not read.
 */
export async function saveSecrets(values: Record<string, string | null>): Promise<SaveResult> {
	const appId = oauthClientId();
	if (!appId) return "no_app_id";
	try {
		await whopClient(WRITES).apps.update({ id: appId, secrets: values });
		return "saved";
	} catch (failure) {
		const code = failure instanceof WhopError ? (failure.statusCode ?? null) : null;
		console.error(
			`[dropship] Saving the store's secrets (${Object.keys(values).join(", ")}) failed (${code ?? "no answer"}).`,
		);
		return code === 401 || code === 403 || code === 404 ? "save_refused" : "save_unreachable";
	}
}

export type SigningKeyResult =
	| "ready"
	| "made"
	| "no_store_key"
	/** Whop answered without the app's secrets: a key may exist, so none was made. */
	| "signing_hidden"
	| Exclude<SaveResult, "saved">;

/**
 * Saves a new STORE_SIGNING_KEY, then reads the app record back and takes
 * the value stored there, so two makers racing end on the last one saved.
 * When the read-back shows no secrets, the value just made. Called only
 * after a read that showed the secrets with no key. The value goes to the
 * caller only, never to a log.
 */
async function saveNewSigningKey(): Promise<{ saved: SaveResult; value: string }> {
	const made = newSigningKey();
	const saved = await saveSecrets({ STORE_SIGNING_KEY: made });
	if (saved !== "saved") return { saved, value: made };
	const read = await readStoredSigningKey();
	return { saved, value: read.state === "found" ? read.value : made };
}

/**
 * Makes sure the store has its signing key, making STORE_SIGNING_KEY when it
 * has none: "ready" (it had one) or "made" (saved, and this isolate signs
 * with it at once), else why not. Called by the Sign in with Whop callback
 * (once it has checked the user owns the store, before it signs the
 * session), /admin/connect, and the selling gate the first time a page or
 * the checkout finds no key (selling.server.ts `signingReady`), so a fresh
 * copy takes payments with no owner step. Webhooks only read the key.
 *
 * The app record is read once more first, past this isolate's short "none"
 * memory, so a key another isolate just made is used, never replaced. A key
 * is made only when that read shows the app's secrets with none in them.
 * When Whop doesn't answer, or answers without the secrets, nothing is
 * made: a key may well exist. (Under Whop's rules a key that can't read the
 * secrets can't save them either; the owner's terminal makes it then.)
 */
export async function ensureSigningKey(): Promise<SigningKeyResult> {
	if (await hasSigningKey()) return "ready";
	if (whopAuthMode() !== "injected") return "no_store_key";
	const current = await readStoredSigningKey();
	if (current.state === "found") {
		adoptSigningKey(current.value);
		return "ready";
	}
	if (current.state === "unread") return "save_unreachable";
	if (current.state !== "none") return "signing_hidden";
	const made = await saveNewSigningKey();
	if (made.saved !== "saved") return made.saved;
	adoptSigningKey(made.value);
	return "made";
}

/**
 * The owner's terminal (`connectFromTerminal`, under `whop apps dev`): makes
 * sure the LIVE store has STORE_SIGNING_KEY, saved with the owner's own
 * token like the other secrets. This process never signs with it: the value
 * isn't adopted here. `live`: the live store's own /api/setup-status says
 * it has one.
 */
export async function ensureLiveSigningKey(live: boolean): Promise<SigningKeyResult> {
	if (live || signingKeyInEnvironment()) return "ready";
	const current = await readStoredSigningKey();
	if (current.state === "found") return "ready";
	// Whop didn't answer, or answered without the secrets: a key may well
	// exist, so none is made over it.
	if (current.state === "unread") return "save_unreachable";
	if (current.state !== "none") return "signing_hidden";
	const made = await saveNewSigningKey();
	return made.saved === "saved" ? "made" : made.saved;
}

// --- Sign in with Whop's settings on the app ----------------------------------
//
// Whop refuses Sign in with Whop for an app whose OAuth client type is
// "confidential" (the token call answers invalid_client: the store sends no
// client secret) or whose redirect URIs lack the store's
// `<origin>/api/auth/callback` ("redirect_uri is invalid"). An app made with
// the CLI or the dashboard starts that way (seen live Oct 16).
// `readSignInSettings` reads both fresh (the owner's sign-in and the
// terminal ask rarely); `ensureSignInSettings` sets them from the owner's
// terminal, merging the address into the list, never dropping one.

export type SignInSettings = {
	/** "public" or "confidential"; null when Whop didn't say. */
	clientType: string | null;
	/** The app's redirect URIs; null when Whop didn't say. */
	redirectUris: string[] | null;
};

/**
 * The same address. Whop wants `redirect_uri` to match a registered URI
 * exactly, so only what a URL parser evens out (the host's case, a default
 * port) is let go: a trailing slash or a query makes another address.
 */
function sameAddress(a: string, b: string): boolean {
	try {
		return new URL(a).href === new URL(b).href;
	} catch {
		return false;
	}
}

/**
 * What stops Sign in with Whop coming back to `callback`, or null. Only what
 * Whop's answer shows: a value it didn't give is never called a problem.
 */
export function signInProblem(
	settings: SignInSettings,
	callback: string,
	clientSecret: boolean,
): "confidential" | "no_callback" | null {
	if (settings.clientType === "confidential" && !clientSecret) return "confidential";
	if (settings.redirectUris && !settings.redirectUris.some((uri) => sameAddress(uri, callback))) {
		return "no_callback";
	}
	return null;
}

/**
 * The app's sign-in settings, read fresh. Only the client type and the
 * redirect URIs are kept: the record's secrets and keys are dropped at once.
 * On a failure, Whop's status (null: no answer); null with no app id.
 */
export async function readSignInSettings(): Promise<
	{ settings: SignInSettings } | { failed: number | null } | null
> {
	const appId = oauthClientId();
	if (!appId) return null;
	try {
		const app = await whopClient(READS).apps.retrieve({ id: appId });
		const uris: unknown = app.redirect_uris;
		return {
			settings: {
				clientType: typeof app.oauth_client_type === "string" ? app.oauth_client_type : null,
				redirectUris: Array.isArray(uris)
					? uris.filter((uri): uri is string => typeof uri === "string")
					: null,
			},
		};
	} catch (failure) {
		const status = failure instanceof WhopError ? (failure.statusCode ?? null) : null;
		console.error(`[dropship] Couldn't read the app's sign-in settings (${status ?? "no answer"}).`);
		return { failed: status };
	}
}

export type SignInSettingsResult =
	| "ready"
	| "fixed"
	| "unread"
	| "refused"
	| "unreachable"
	| "no_app_id";

/**
 * The owner's terminal (`connectFromTerminal`): makes sure the store's own
 * app lets the owner sign in at `callback`: client type "public" (unless a
 * WHOP_CLIENT_SECRET is set, which the store then sends), and `callback`
 * among its redirect URIs, added to the ones it has. One PATCH /apps/{id},
 * like `saveSecrets`, with only what changes; its answer is thrown away
 * unread. "unread": Whop didn't show the list, so nothing was changed.
 */
export async function ensureSignInSettings(callback: string): Promise<SignInSettingsResult> {
	const appId = oauthClientId();
	if (!appId) return "no_app_id";
	const read = await readSignInSettings();
	if (!read) return "no_app_id";
	if ("failed" in read) {
		const status = read.failed;
		return status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429
			? "refused"
			: "unreachable";
	}
	const { clientType, redirectUris } = read.settings;
	if (redirectUris === null) return "unread";
	const change: { oauth_client_type?: "public"; redirect_uris?: string[] } = {};
	if (clientType !== "public" && !hasClientSecret()) change.oauth_client_type = "public";
	if (!redirectUris.some((uri) => sameAddress(uri, callback))) {
		change.redirect_uris = [...redirectUris, callback];
	}
	if (Object.keys(change).length === 0) return "ready";
	try {
		await whopClient(WRITES).apps.update({ id: appId, ...change });
		return "fixed";
	} catch (failure) {
		const code = failure instanceof WhopError ? (failure.statusCode ?? null) : null;
		console.error(`[dropship] Saving the app's sign-in settings failed (${code ?? "no answer"}).`);
		// Like the read: a 4xx (a field this login may not set, a list Whop
		// won't take) fails the same way every try, so the whop.com fix is shown.
		return code !== null && code >= 400 && code < 500 && code !== 408 && code !== 429
			? "refused"
			: "unreachable";
	}
}
