import { json } from "../http";
import { ensureSigningKey, readSignInSettings, signInProblem, storeAppAddresses } from "../store-app.server";
import { isStoreOwner, sameOrigin, sendsJson } from "./gate.server";
import {
	adminReturnPath,
	authorizeUrl,
	callbackUrl,
	challengeOf,
	clearCookieHeader,
	COOKIE,
	cookieHeader,
	exchangeCode,
	hasClientSecret,
	idTokenClaims,
	oauthClientId,
	PKCE_MAX_AGE_S,
	randomString,
	readCookie,
	readSession,
	revoke,
	SCOPES,
	sameText,
	sessionCookie,
	userInfo,
} from "./oauth.server";
import type { SignInError } from "./shared";

// Sign in with Whop's three routes: /api/auth/login, /api/auth/callback and
// /api/auth/logout. Only the store's owner ends up with a session cookie: a
// signed-in Whop user who doesn't own the store is sent back to the sign-in
// card with "not_owner", and their refresh token is revoked.
//
// Whop refuses the sign-in of an app whose settings don't allow it (a
// confidential client, or the callback missing from its redirect URIs), on
// its own page the owner can't come back from. So the login route reads the
// app's settings first, and sends the owner back to the sign-in card with
// "sign_in_settings" and the fix instead; `?check=skip` goes on to Whop
// anyway (the card's "Try anyway"). An invalid_client at the token call
// comes back the same way.

type Pkce = { verifier: string; state: string; nonce: string; returnTo: string };

function readPkce(request: Request): Pkce | null {
	const raw = readCookie(request, COOKIE.pkce);
	if (!raw) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (
			typeof parsed === "object" &&
			parsed !== null &&
			"verifier" in parsed &&
			"state" in parsed &&
			"nonce" in parsed &&
			typeof parsed.verifier === "string" &&
			typeof parsed.state === "string" &&
			typeof parsed.nonce === "string"
		) {
			const returnTo =
				"returnTo" in parsed && typeof parsed.returnTo === "string"
					? (adminReturnPath(parsed.returnTo) ?? "/admin")
					: "/admin";
			return {
				verifier: parsed.verifier,
				state: parsed.state,
				nonce: parsed.nonce,
				returnTo,
			};
		}
	} catch {
		// Unreadable: treated as missing.
	}
	return null;
}

function redirect(location: string, cookies: string[]): Response {
	const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
	for (const cookie of cookies) headers.append("Set-Cookie", cookie);
	return new Response(null, { status: 302, headers });
}

/** Back to the hub's sign-in card, with a fixed code saying why. */
function back(code: SignInError, page: string): Response {
	const url = new URL(page, "https://return.invalid");
	url.searchParams.set("signin", code);
	return redirect(`${url.pathname}${url.search}`, [clearCookieHeader(COOKIE.pkce)]);
}

/** GET /api/auth/login?return_to=/admin/...: off to Whop to sign in. */
export async function startSignIn(request: Request): Promise<Response> {
	const url = new URL(request.url);
	const returnTo = adminReturnPath(url.searchParams.get("return_to")) ?? "/admin";
	const clientId = oauthClientId();
	if (!clientId) {
		console.error(
			"[dropship] Sign in with Whop needs the app's id (APP_ID), which Whop hosting sets.",
		);
		return back("setup", returnTo);
	}
	const callback = callbackUrl(request);
	if (url.searchParams.get("check") !== "skip") {
		// A failed read goes on to Whop: only a setting Whop showed stops it.
		const read = await readSignInSettings();
		const problem = read && "settings" in read ? signInProblem(read.settings, callback, hasClientSecret()) : null;
		if (problem) {
			// The terminal's fix adds only the store's whop.site callback: on any
			// other address (a custom domain, localhost) the owner opens the
			// whop.site address or adds this one on whop.com instead.
			const site = problem === "no_callback" ? ((await storeAppAddresses())?.siteOrigin ?? null) : null;
			const elsewhere = site !== null && site !== url.origin;
			console.error(
				`[dropship] Sign in with Whop: the app's settings would refuse it (${problem === "confidential" ? "a confidential client" : "this callback isn't among its redirect URIs"}). ${elsewhere ? `Open the store at ${site}, or add ${callback} to the app's redirect URIs on whop.com.` : "Run bun run import -- --connect-only."}`,
			);
			return back(elsewhere ? "setup" : "sign_in_settings", returnTo);
		}
	}
	const verifier = randomString(32);
	const state = randomString(16);
	// Required with `openid`: it ties the ID token Whop returns to this request.
	const nonce = randomString(16);
	const params = new URLSearchParams({
		response_type: "code",
		client_id: clientId,
		redirect_uri: callback,
		scope: SCOPES,
		state,
		nonce,
		code_challenge: await challengeOf(verifier),
		code_challenge_method: "S256",
	});
	// The verifier stays in an HttpOnly cookie on this site, so a code caught
	// on the way back can't be redeemed anywhere else.
	return redirect(authorizeUrl(params), [
		cookieHeader(
			COOKIE.pkce,
			JSON.stringify({ verifier, state, nonce, returnTo } satisfies Pkce),
			PKCE_MAX_AGE_S,
		),
	]);
}

/** GET /api/auth/callback?code=&state=: Whop sends the owner back here. */
export async function finishSignIn(request: Request): Promise<Response> {
	const url = new URL(request.url);
	const pkce = readPkce(request);
	const page = pkce?.returnTo ?? "/admin";
	const error = url.searchParams.get("error");
	if (error) {
		return back(
			error === "access_denied"
				? "denied"
				: error === "invalid_client" || error === "unauthorized_client"
					? "sign_in_settings"
					: "failed",
			page,
		);
	}
	const code = url.searchParams.get("code");
	const state = url.searchParams.get("state");
	if (!code || !state || !pkce) return back("expired", page);
	// Anyone can open this route with a code from elsewhere: the state must be
	// the one this browser was given.
	if (!sameText(state, pkce.state)) return back("state", page);

	const grant = await exchangeCode(code, pkce.verifier, callbackUrl(request));
	if (grant.kind === "unavailable") return back("unavailable", page);
	if (grant.kind !== "ok") return back(grant.client ? "sign_in_settings" : "failed", page);
	const { accessToken, refreshToken, expiresAt, idToken } = grant.value;

	// The ID token came straight from Whop's token endpoint over TLS; its
	// nonce proves it answers this sign-in.
	const claims = idToken ? idTokenClaims(idToken) : null;
	const clientId = oauthClientId();
	if (
		!claims ||
		!claims.nonce ||
		!sameText(claims.nonce, pkce.nonce) ||
		(claims.aud.length > 0 && clientId !== null && !claims.aud.includes(clientId))
	) {
		await revoke(refreshToken);
		return back("state", page);
	}

	const who = await userInfo(accessToken);
	if (who.kind !== "ok") {
		await revoke(refreshToken);
		return back(who.kind === "unavailable" ? "unavailable" : "failed", page);
	}
	if (claims.sub && claims.sub !== who.value.userId) {
		await revoke(refreshToken);
		return back("state", page);
	}

	const owner = await isStoreOwner(who.value.userId, { fresh: true });
	if (owner === null) {
		await revoke(refreshToken);
		return back("unavailable", page);
	}
	if (!owner) {
		// No session for anyone but the owner.
		await revoke(refreshToken);
		return back("not_owner", page);
	}

	// The store's signing key, made at the owner's first sign-in when the
	// store has none yet (server-key.server.ts). Only here, after the owner
	// check: no public route ever makes it.
	const signing = await ensureSigningKey();
	if (signing !== "ready" && signing !== "made") {
		await revoke(refreshToken);
		console.error(`[dropship] Sign in with Whop: the store couldn't make its signing key (${signing}).`);
		return back(signing === "signing_hidden" ? "signing_hidden" : "no_signing_key", page);
	}

	// The store's own session, signed here and only here: a Whop token from
	// any other sign-in can never become one (oauth.server.ts).
	const now = Date.now();
	const session = await sessionCookie(
		{
			access: accessToken,
			refresh: refreshToken,
			expiresAt,
			since: now,
			userId: who.value.userId,
		},
		now,
	);
	if (!session) {
		await revoke(refreshToken);
		console.error("[dropship] Sign in with Whop: the store has no signing key to sign the session with.");
		return back("no_signing_key", page);
	}
	return redirect(page, [clearCookieHeader(COOKIE.pkce), session]);
}

/** POST /api/auth/logout (JSON, from the hub's own page): signs out. */
export async function signOut(request: Request): Promise<Response> {
	if (!sameOrigin(request)) return json({ error: "cross_site" }, 403);
	if (!sendsJson(request)) return json({ error: "json_only" }, 415);
	await revoke((await readSession(request))?.refresh ?? null);
	const response = json({ ok: true });
	response.headers.append("Set-Cookie", clearCookieHeader(COOKIE.session));
	response.headers.append("Set-Cookie", clearCookieHeader(COOKIE.pkce));
	return response;
}
