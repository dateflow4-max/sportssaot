import { CjClient, type CjClientOptions } from "./client";

// The store's CJ connection, read from its app secrets. Like
// src/whop.server.ts, only ever reached from inside a server handler.
//
// Secrets (names only; values never belong in this folder):
// - CJ_ACCESS_TOKEN, CJ_TOKEN_EXPIRES_AT, CJ_OPEN_ID: saved by /admin/connect.
//   The open id signs CJ's webhook pushes, so it is as secret as the token.
//   The CJ API key itself is never kept (connect.server.ts says why).
// - CJ_WEBHOOK_URL, CJ_WEBHOOK_TOPICS: where Connect last told CJ to send
//   its pushes, and which topics it turned on there (comma separated). Not
//   secret; kept with the others so the hub can tell they're registered. A
//   URL with no topics saved is unknown: run the checks again.
// - CJ_API_KEY: only in passing. Set through Whop AI's secret card or the
//   owner's one-time command, it is traded for a token the next time the
//   owner opens /admin/connect, then deleted.

function env(name: string): string | null {
	const value = process.env[name]?.trim();
	return value ? value : null;
}

export type CjConnection =
	| { state: "missing" }
	| { state: "expired"; expiresAt: string }
	| {
			state: "connected";
			token: string;
			expiresAt: string | null;
			openId: string | null;
	  };

/** The CJ token saved at /admin/connect, and whether it still works. */
export function cjConnection(now = Date.now()): CjConnection {
	const token = env("CJ_ACCESS_TOKEN");
	if (!token) return { state: "missing" };
	const expiresAt = env("CJ_TOKEN_EXPIRES_AT");
	const ends = expiresAt ? Date.parse(expiresAt) : Number.NaN;
	if (expiresAt && Number.isFinite(ends) && ends <= now) {
		return { state: "expired", expiresAt };
	}
	return { state: "connected", token, expiresAt, openId: env("CJ_OPEN_ID") };
}

/** The account's openId, for checking CJ's webhook signatures. */
export function cjOpenId(): string | null {
	const openId = env("CJ_OPEN_ID");
	return openId && /^\d{1,30}$/.test(openId) ? openId : null;
}

/** A CJ client on the saved token, or null when CJ isn't connected. */
export function cjClient(
	options: Omit<CjClientOptions, "token"> = {},
): CjClient | null {
	const connection = cjConnection();
	return connection.state === "connected"
		? new CjClient({ ...options, token: connection.token })
		: null;
}

/** A CJ API key set as the CJ_API_KEY secret, waiting to be connected. */
export function cjKeySecret(): string | null {
	return env("CJ_API_KEY");
}

/** Where Connect CJ last told CJ to send its pushes, if anywhere. */
export function cjWebhookUrl(): string | null {
	return env("CJ_WEBHOOK_URL");
}

/**
 * The topics Connect CJ last turned on (CJ_WEBHOOK_TOPICS), or null when
 * none are saved: unknown (a store connected before they were kept, or a
 * save that failed), never read as all four.
 */
export function cjWebhookTopics(): string[] | null {
	const named = env("CJ_WEBHOOK_TOPICS");
	const topics = named ? named.split(",").map((topic) => topic.trim()).filter(Boolean) : [];
	return topics.length > 0 ? topics : null;
}
