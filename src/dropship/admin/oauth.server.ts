import { storeAppId } from "../config.server";
import { isRecord } from "../http";
import { SIGNATURE, signedText, signText } from "../server-key.server";

// Sign in with Whop for the owner hub: OAuth 2.1 authorization code with
// PKCE (S256) and an OpenID nonce, on Whop's endpoints
// (docs.whop.com/developer/guides/oauth): /oauth/authorize, /oauth/token,
// /oauth/userinfo and /oauth/revoke.
//
// Rules it keeps:
// - The scopes are `openid profile` only. The owner's token can say who they
//   are and nothing else; everything the hub does runs on the store's own
//   key, behind the owner check in gate.server.ts.
// - Every call here sends `x-whop-inject-key: none`. Whop hosting puts the
//   store's own key on every server request to Whop's API unless told not
//   to, and that would replace the owner's token (or turn an OAuth call into
//   one made with the store's key).
// - The tokens live in one HttpOnly, Secure, SameSite=Lax cookie with the
//   `__Host-` prefix, so no script can read it and no sibling
//   `*.whop.site` site can set or shadow it. The browser never sees a token.
// - The cookie is the store's own session, signed with a key derived from
//   the store's signing key (server-key.server.ts). Only the callback signs
//   one, after Whop's answer passed the PKCE, state, nonce and audience
//   checks, so a token Whop issued to any other app (which Whop's userinfo
//   would still answer for) can never be made into a session. The
//   signature also covers the sign-in time and the user, so neither can be
//   edited.
// - Nothing here logs a token, a code or a verifier.
//
// The callback is `<origin>/api/auth/callback`. Deploy registers each copy's
// callbacks with Whop; an address Whop doesn't have on the app's list (a
// renamed site, a custom domain, localhost) is refused by Whop's own page.
// An app made with the CLI or the dashboard is a confidential client with
// no redirect URIs (seen live Oct 16): Whop refuses its sign-in until it's
// public and lists the callback. sign-in.server.ts checks the app's
// settings before sending the owner to Whop, and `bun run import --
// --connect-only` fixes them (store-app.server.ts `ensureSignInSettings`).

export const SCOPES = "openid profile";
export const CALLBACK_PATH = "/api/auth/callback";

export const NO_INJECT = { "x-whop-inject-key": "none" } as const;

export const COOKIE = {
	pkce: "__Host-ds_pkce",
	session: "__Host-ds_admin",
} as const;

/** A sign-in lasts this long at most, however often its token is refreshed. */
export const SESSION_MAX_MS = 7 * 24 * 60 * 60_000;
/** Whop's authorization code expires after 10 minutes. */
export const PKCE_MAX_AGE_S = 600;

const CALL_MS = 8_000;

function env(name: string): string | null {
	const value = process.env[name]?.trim();
	return value ? value : null;
}

/** The app's id, which is its OAuth client id. Whop hosting sets APP_ID. */
export function oauthClientId(): string | null {
	return storeAppId();
}

function oauthOrigin(): string {
	return (
		env("WHOP_OAUTH_ORIGIN") ?? env("WHOP_API_ORIGIN") ?? "https://api.whop.com"
	).replace(/\/+$/, "");
}

// Only when the app is a confidential OAuth client; Deploy's apps are public
// clients, which PKCE alone authenticates.
function clientSecret(): string | null {
	return env("WHOP_CLIENT_SECRET");
}

/** A client secret is set (a confidential app), so the token call sends it. */
export function hasClientSecret(): boolean {
	return clientSecret() !== null;
}

export function authorizeUrl(params: URLSearchParams): string {
	return `${oauthOrigin()}/oauth/authorize?${params}`;
}

export function callbackUrl(request: Request): string {
	return new URL(CALLBACK_PATH, new URL(request.url).origin).toString();
}

// --- PKCE ------------------------------------------------------------------

function base64url(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomString(bytes = 32): string {
	return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function challengeOf(verifier: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(verifier),
	);
	return base64url(new Uint8Array(digest));
}

/** Compares two texts in time that doesn't depend on where they differ. */
export function sameText(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let difference = 0;
	for (let index = 0; index < a.length; index += 1) {
		difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
	}
	return difference === 0;
}

// --- Cookies ---------------------------------------------------------------

export function cookieHeader(name: string, value: string, maxAgeSeconds: number): string {
	return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function clearCookieHeader(name: string): string {
	return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

/** The cookie's value, or null when it is missing, unreadable, or sent twice. */
export function readCookie(request: Request, name: string): string | null {
	const header = request.headers.get("cookie");
	if (!header) return null;
	let found: string | null = null;
	for (const part of header.split(";")) {
		const separator = part.indexOf("=");
		if (separator === -1 || part.slice(0, separator).trim() !== name) continue;
		// Two cookies of one name means one was planted: trust neither.
		if (found !== null) return null;
		try {
			found = decodeURIComponent(part.slice(separator + 1).trim());
		} catch {
			return null;
		}
	}
	return found;
}

// --- The session cookie ----------------------------------------------------

export type SessionTokens = {
	/** The owner's access token (1 hour). */
	access: string;
	/** Whop's refresh token. It rotates on every use. */
	refresh: string | null;
	/** When `access` expires, in ms since the epoch. */
	expiresAt: number;
	/** When the owner signed in, in ms since the epoch. */
	since: number;
	/** The Whop user the callback signed in. Every later check must match it. */
	userId: string;
};

const TOKEN_TEXT = /^[A-Za-z0-9._~+/=-]{8,4096}$/;
const USER_ID = /^user_[A-Za-z0-9]{1,64}$/;
const SESSION_LABEL = "dropship owner session v1";
// Far beyond two tokens and their fields.
const SESSION_TEXT_LIMIT = 10_000;

/**
 * The session the cookie holds, or null when there is none, or it isn't one
 * this store signed (made by hand, edited, or another store's).
 *
 * The cookie is `<signature>.<JSON>`: the signature (43 characters, no dot)
 * of the JSON text exactly as it follows.
 */
export async function readSession(request: Request): Promise<SessionTokens | null> {
	const raw = readCookie(request, COOKIE.session);
	if (!raw || raw.length > SESSION_TEXT_LIMIT) return null;
	const dot = raw.indexOf(".");
	if (dot === -1) return null;
	const signature = raw.slice(0, dot);
	const body = raw.slice(dot + 1);
	if (!SIGNATURE.test(signature)) return null;
	if (!(await signedText(SESSION_LABEL, body, signature))) return null;
	try {
		const parsed: unknown = JSON.parse(body);
		if (
			!isRecord(parsed) ||
			typeof parsed.access !== "string" ||
			!TOKEN_TEXT.test(parsed.access) ||
			(parsed.refresh !== null &&
				(typeof parsed.refresh !== "string" || !TOKEN_TEXT.test(parsed.refresh))) ||
			typeof parsed.expiresAt !== "number" ||
			typeof parsed.since !== "number" ||
			typeof parsed.userId !== "string" ||
			!USER_ID.test(parsed.userId)
		) {
			return null;
		}
		return {
			access: parsed.access,
			refresh: parsed.refresh,
			expiresAt: parsed.expiresAt,
			since: parsed.since,
			userId: parsed.userId,
		};
	} catch {
		return null;
	}
}

/**
 * The Set-Cookie value for a session, signed by this store. Null when the
 * store has no signing key (then nobody can sign in).
 */
export async function sessionCookie(
	tokens: SessionTokens,
	now = Date.now(),
): Promise<string | null> {
	const body = JSON.stringify({
		access: tokens.access,
		refresh: tokens.refresh,
		expiresAt: tokens.expiresAt,
		since: tokens.since,
		userId: tokens.userId,
	});
	const signature = await signText(SESSION_LABEL, body);
	if (!signature) return null;
	const left = Math.max(0, Math.floor((tokens.since + SESSION_MAX_MS - now) / 1000));
	return cookieHeader(COOKIE.session, `${signature}.${body}`, left);
}

// --- Whop's OAuth endpoints ------------------------------------------------

export type Grant = {
	accessToken: string;
	refreshToken: string | null;
	expiresAt: number;
	idToken: string | null;
};

/**
 * `rejected`: Whop refused (bad code, revoked token); `client` when it
 * refused the app itself (invalid_client: a confidential app, which wants a
 * client secret the store doesn't send). `unavailable`: no answer.
 */
export type OAuthAnswer<T> =
	| { kind: "ok"; value: T }
	| { kind: "rejected"; client?: true }
	| { kind: "unavailable" };

async function tokenCall(
	body: Record<string, string>,
	previousRefresh: string | null,
): Promise<OAuthAnswer<Grant>> {
	const clientId = oauthClientId();
	if (!clientId) return { kind: "rejected" };
	const secret = clientSecret();
	let response: Response;
	try {
		response = await fetch(`${oauthOrigin()}/oauth/token`, {
			method: "POST",
			headers: {
				...NO_INJECT,
				"Content-Type": "application/json",
				Accept: "application/json",
			},
			body: JSON.stringify({
				...body,
				client_id: clientId,
				...(secret ? { client_secret: secret } : {}),
			}),
			signal: AbortSignal.timeout(CALL_MS),
			cache: "no-store",
		});
	} catch {
		return { kind: "unavailable" };
	}
	if (response.status === 429 || response.status >= 500) {
		void response.body?.cancel();
		return { kind: "unavailable" };
	}
	let parsed: unknown = null;
	try {
		parsed = await response.json();
	} catch {
		parsed = null;
	}
	if (!response.ok || !isRecord(parsed)) {
		// Whop's error code only, never its description or the request.
		const code = isRecord(parsed) && typeof parsed.error === "string" ? parsed.error : response.status;
		console.error(`[dropship] Sign in with Whop: the token call was refused (${code}).`);
		return code === "invalid_client" ? { kind: "rejected", client: true } : { kind: "rejected" };
	}
	const accessToken = parsed.access_token;
	const expiresIn = Number(parsed.expires_in);
	if (typeof accessToken !== "string" || !TOKEN_TEXT.test(accessToken)) {
		return { kind: "rejected" };
	}
	const refreshToken =
		typeof parsed.refresh_token === "string" && TOKEN_TEXT.test(parsed.refresh_token)
			? parsed.refresh_token
			: previousRefresh;
	return {
		kind: "ok",
		value: {
			accessToken,
			// Refresh tokens rotate on every use; keeping the old one would
			// strand the session.
			refreshToken,
			expiresAt:
				Date.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3_600) * 1000,
			idToken: typeof parsed.id_token === "string" ? parsed.id_token : null,
		},
	};
}

export function exchangeCode(
	code: string,
	verifier: string,
	redirectUri: string,
): Promise<OAuthAnswer<Grant>> {
	return tokenCall(
		{
			grant_type: "authorization_code",
			code,
			code_verifier: verifier,
			redirect_uri: redirectUri,
		},
		null,
	);
}

export function refreshGrant(refreshToken: string): Promise<OAuthAnswer<Grant>> {
	return tokenCall(
		{ grant_type: "refresh_token", refresh_token: refreshToken },
		refreshToken,
	);
}

export type WhopUser = { userId: string; name: string | null };


/**
 * Who the token belongs to, asked of Whop each time (never decoded from the
 * token alone). This is the check that the token is still good.
 */
export async function userInfo(accessToken: string): Promise<OAuthAnswer<WhopUser>> {
	let response: Response;
	try {
		response = await fetch(`${oauthOrigin()}/oauth/userinfo`, {
			headers: {
				...NO_INJECT,
				Authorization: `Bearer ${accessToken}`,
				Accept: "application/json",
			},
			signal: AbortSignal.timeout(CALL_MS),
			cache: "no-store",
		});
	} catch {
		return { kind: "unavailable" };
	}
	if (response.status === 401 || response.status === 403) {
		void response.body?.cancel();
		return { kind: "rejected" };
	}
	if (!response.ok) {
		void response.body?.cancel();
		return { kind: "unavailable" };
	}
	let parsed: unknown = null;
	try {
		parsed = await response.json();
	} catch {
		return { kind: "unavailable" };
	}
	if (!isRecord(parsed) || typeof parsed.sub !== "string" || !USER_ID.test(parsed.sub)) {
		return { kind: "rejected" };
	}
	const name =
		typeof parsed.preferred_username === "string" && parsed.preferred_username
			? `@${parsed.preferred_username}`
			: typeof parsed.name === "string" && parsed.name
				? parsed.name
				: null;
	return { kind: "ok", value: { userId: parsed.sub, name: name ? name.slice(0, 80) : null } };
}

/** Best effort: the refresh token stops working. Access tokens can't be revoked. */
export async function revoke(refreshToken: string | null): Promise<void> {
	const clientId = oauthClientId();
	if (!refreshToken || !clientId) return;
	const secret = clientSecret();
	try {
		const response = await fetch(`${oauthOrigin()}/oauth/revoke`, {
			method: "POST",
			headers: { ...NO_INJECT, "Content-Type": "application/json" },
			body: JSON.stringify({
				token: refreshToken,
				client_id: clientId,
				...(secret ? { client_secret: secret } : {}),
			}),
			signal: AbortSignal.timeout(4_000),
			cache: "no-store",
		});
		void response.body?.cancel();
	} catch {
		// The cookie is cleared either way.
	}
}

/**
 * The claims of an ID token that came straight from Whop's token endpoint,
 * server to server over TLS. Only the nonce, audience and subject are read.
 */
export function idTokenClaims(
	idToken: string,
): { nonce: string | null; aud: string[]; sub: string | null } | null {
	const payload = idToken.split(".")[1];
	if (!payload) return null;
	try {
		const padded = payload.replace(/-/g, "+").replace(/_/g, "/");
		const claims: unknown = JSON.parse(atob(padded));
		if (!isRecord(claims)) return null;
		const aud = Array.isArray(claims.aud)
			? claims.aud.filter((entry): entry is string => typeof entry === "string")
			: typeof claims.aud === "string"
				? [claims.aud]
				: [];
		return {
			nonce: typeof claims.nonce === "string" ? claims.nonce : null,
			aud,
			sub: typeof claims.sub === "string" ? claims.sub : null,
		};
	} catch {
		return null;
	}
}

// --- Where a sign-in returns to ---------------------------------------------

/**
 * A hub path to come back to after signing in, or null. Only `/admin` and
 * its pages: never another site, and never a buyer's page.
 */
export function adminReturnPath(path: string | null | undefined): string | null {
	if (!path || path.length > 512) return null;
	if (/[\u0000-\u001f\u007f\\]/.test(path)) return null;
	let url: URL;
	try {
		url = new URL(path, "https://return.invalid");
	} catch {
		return null;
	}
	if (url.origin !== "https://return.invalid") return null;
	if (url.pathname !== "/admin" && !url.pathname.startsWith("/admin/")) return null;
	// Only the importer's prefilled link is kept from the search.
	const link = url.searchParams.get("link");
	return link && url.pathname === "/admin/import" && link.length <= 2_000
		? `${url.pathname}?${new URLSearchParams({ link })}`
		: url.pathname;
}
