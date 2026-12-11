import { WhopError } from "@whop/sdk";
import { storefrontAccountId, whopClient } from "../../whop.server";
import { json, notFound } from "../http";
import { hasSigningKey } from "../server-key.server";
import {
	clearCookieHeader,
	COOKIE,
	readSession,
	refreshGrant,
	SESSION_MAX_MS,
	type SessionTokens,
	sessionCookie,
	userInfo,
} from "./oauth.server";

// The owner gate for /admin and /api/admin/*.
//
// On EVERY request:
// 1. The session cookie (set by Sign in with Whop, sign-in.server.ts) is
//    read, and only one this store signed counts (oauth.server.ts): a cookie
//    built by hand around any other Whop token is nobody. A sign-in older
//    than 7 days is over, and a token within 5 minutes of expiring is
//    refreshed first (the rotated token goes back in the cookie, signed).
// 2. The token is checked with Whop (/oauth/userinfo), never only decoded:
//    a revoked or expired token is signed out, and so is one that now
//    answers for another user than the one who signed in.
// 3. The user must own the store's account: `owner.id` on the account, or
//    a joined team member with the role `owner`. Admin alone isn't enough,
//    since it covers every team role.
// Anyone else gets a 404 from /api/admin (`ownerOnly`), the same answer as
// a route that doesn't exist; /admin shows a signed-out visitor the sign-in
// card and a signed-in non-owner only the not-owner card
// (admin.functions.ts), nothing of the store. POSTs must also come from
// the store's own pages (Origin) and carry JSON. Origin is only a browser's
// word (a server can send any), so it guards against other
// sites' pages, never against a stolen session: the signed cookie does that.
//
// The owner check runs on the store's own key, which can do far more than
// read (charge payments, delete products), so nothing here passes a request
// through to Whop: the gate asks two fixed questions about one user id.

export type AdminSession =
	| { state: "signed_out" }
	| { state: "not_owner" }
	/** Whop couldn't be asked. Not a sign-out: the page says try again. */
	| { state: "unavailable" }
	| { state: "owner"; userId: string; name: string | null };

export type GateAnswer = {
	session: AdminSession;
	/** Set-Cookie values the response must carry (a rotated or cleared session). */
	cookies: string[];
};

const REFRESH_MARGIN_MS = 5 * 60_000;
const OWNER_READS = { timeoutInSeconds: 4, maxRetries: 1 };
// Page loads may reuse an ownership answer this long; writes always ask again.
const OWNER_KEPT_MS = 30_000;

type Kept = { owner: boolean; until: number };
const ownerKept = new Map<string, Kept>();
let accountOwnerKept: { account: string; userId: string | null; until: number } | null =
	null;

function status(failure: unknown): number | null {
	return failure instanceof WhopError ? (failure.statusCode ?? null) : null;
}

/**
 * Whether `userId` owns the store's account: its owner, or a joined team
 * member with the role `owner`. Null when Whop couldn't be asked.
 */
export async function isStoreOwner(
	userId: string,
	options: { fresh?: boolean } = {},
): Promise<boolean | null> {
	const now = Date.now();
	if (!options.fresh) {
		const kept = ownerKept.get(userId);
		if (kept && kept.until > now) return kept.owner;
	}
	let accountId: string;
	try {
		accountId = storefrontAccountId();
	} catch {
		return null;
	}
	const client = whopClient(OWNER_READS);
	let accountOwner: string | null;
	if (
		!options.fresh &&
		accountOwnerKept?.account === accountId &&
		accountOwnerKept.until > now
	) {
		accountOwner = accountOwnerKept.userId;
	} else {
		try {
			const account = await client.accounts.retrieve({ id: accountId });
			accountOwner = account.owner?.id ?? null;
			accountOwnerKept = { account: accountId, userId: accountOwner, until: now + OWNER_KEPT_MS };
		} catch (failure) {
			console.error(
				`[dropship] The owner check couldn't read the store's account (${status(failure) ?? "no answer"}).`,
			);
			return null;
		}
	}
	let owner = accountOwner === userId;
	if (!owner) {
		try {
			const team = await client.teamMembers.list({
				account_id: accountId,
				user_id: userId,
				role: "owner",
				status: "joined",
				first: 10,
			});
			// A pending invite never counts: joined, this user, the owner role.
			owner = team.data.some(
				(member) =>
					member.status === "joined" &&
					member.role === "owner" &&
					member.user?.id === userId,
			);
		} catch (failure) {
			const code = status(failure);
			if (code === 401 || code === 403) {
				// The store's key can't list its team: only the account's own
				// owner gets in.
				console.error(
					`[dropship] The owner check couldn't list the team (${code}); only the account owner can open the hub.`,
				);
				owner = false;
			} else {
				console.error(
					`[dropship] The owner check couldn't list the team (${code ?? "no answer"}).`,
				);
				return null;
			}
		}
	}
	if (ownerKept.size > 200) ownerKept.clear();
	ownerKept.set(userId, { owner, until: now + OWNER_KEPT_MS });
	return owner;
}

async function freshTokens(
	tokens: SessionTokens,
	now: number,
): Promise<{ tokens: SessionTokens; rotated: boolean } | "signed_out" | "unavailable"> {
	if (tokens.expiresAt - now >= REFRESH_MARGIN_MS) return { tokens, rotated: false };
	if (!tokens.refresh) return tokens.expiresAt > now ? { tokens, rotated: false } : "signed_out";
	const answer = await refreshGrant(tokens.refresh);
	if (answer.kind === "ok") {
		return {
			tokens: {
				access: answer.value.accessToken,
				refresh: answer.value.refreshToken,
				expiresAt: answer.value.expiresAt,
				since: tokens.since,
				userId: tokens.userId,
			},
			rotated: true,
		};
	}
	// Another tab may have rotated this refresh token first, or Whop is
	// briefly away: the access token still works until it actually expires.
	if (tokens.expiresAt > now) return { tokens, rotated: false };
	return answer.kind === "unavailable" ? "unavailable" : "signed_out";
}

/** Who is asking, checked with Whop on this request. */
export async function adminSession(
	request: Request,
	options: { fresh?: boolean } = {},
): Promise<GateAnswer> {
	const now = Date.now();
	const stored = await readSession(request);
	const signedOut = (clear: boolean): GateAnswer => ({
		session: { state: "signed_out" },
		cookies: clear ? [clearCookieHeader(COOKIE.session)] : [],
	});
	if (!stored) {
		// A cookie that's there but unreadable is cleared, unless the store
		// has no signing key to read it with: then it can't be judged (one
		// signed a moment ago on another server may become readable within a
		// minute), so it's kept and the sign-in card shows.
		const present = request.headers.get("cookie")?.includes(`${COOKIE.session}=`) ?? false;
		return signedOut(present && (await hasSigningKey()));
	}
	if (now - stored.since > SESSION_MAX_MS || stored.since > now + 60_000) {
		return signedOut(true);
	}
	const fresh = await freshTokens(stored, now);
	if (fresh === "signed_out") return signedOut(true);
	if (fresh === "unavailable") return { session: { state: "unavailable" }, cookies: [] };
	const rotated = fresh.rotated ? await sessionCookie(fresh.tokens, now) : null;
	const cookies = rotated ? [rotated] : [];
	const who = await userInfo(fresh.tokens.access);
	if (who.kind === "rejected") return signedOut(true);
	if (who.kind === "unavailable") return { session: { state: "unavailable" }, cookies };
	// The token must still be the signed-in user's.
	if (who.value.userId !== fresh.tokens.userId) return signedOut(true);
	const owner = await isStoreOwner(who.value.userId, options);
	if (owner === null) return { session: { state: "unavailable" }, cookies };
	if (!owner) return { session: { state: "not_owner" }, cookies };
	return {
		session: { state: "owner", userId: who.value.userId, name: who.value.name },
		cookies,
	};
}

/** True when the request came from one of the store's own pages. */
export function sameOrigin(request: Request): boolean {
	const own = new URL(request.url).origin;
	const origin = request.headers.get("origin");
	if (origin) return origin === own;
	// No Origin header: only a browser's own word that it's same-origin.
	return request.headers.get("sec-fetch-site") === "same-origin";
}

export function sendsJson(request: Request): boolean {
	return /^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "");
}

function withCookies(response: Response, cookies: string[]): Response {
	for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
	return response;
}

/**
 * Runs `handler` for the store's owner only. A POST from another site, or
 * one without a JSON body, is refused before anything else. Anyone who isn't
 * the owner gets a 404, the same answer as a route that doesn't exist.
 */
export async function ownerOnly(
	request: Request,
	handler: (owner: { userId: string }) => Promise<Response>,
): Promise<Response> {
	const writes = request.method !== "GET" && request.method !== "HEAD";
	if (writes) {
		if (!sameOrigin(request)) return json({ error: "cross_site" }, 403);
		if (!sendsJson(request)) return json({ error: "json_only" }, 415);
	}
	const { session, cookies } = await adminSession(request, { fresh: writes });
	if (session.state === "unavailable") {
		return withCookies(json({ error: "unavailable" }, 503), cookies);
	}
	if (session.state !== "owner") return withCookies(notFound(), cookies);
	return withCookies(await handler({ userId: session.userId }), cookies);
}
