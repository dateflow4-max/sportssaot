import { useEffect, useState } from "react";
import { postAdmin } from "./AdminFrame";
import type { ElementToken, TokenPurpose } from "./hub-shared";

// The hub page's calls to its own owner-gated routes, and the short-lived
// tokens its Whop elements read with. Browser only.

export type HubAnswer<T> = { ok: true; value: T } | { ok: false; status: number };

/** POSTs to one of the hub's routes; `ok` only for a 2xx with a JSON body. */
export async function hubCall<T>(path: string, body: Record<string, unknown>): Promise<HubAnswer<T>> {
	try {
		const answer = await postAdmin(path, body);
		if (answer.status >= 200 && answer.status < 300 && answer.body !== null && typeof answer.body === "object") {
			return { ok: true, value: answer.body as T };
		}
		return { ok: false, status: answer.status };
	} catch {
		return { ok: false, status: 0 };
	}
}

// A fresh token this long before the old one ends.
const RENEW_BEFORE_MS = 5 * 60_000;
const RETRY_MS = 60_000;

function isToken(value: unknown): value is ElementToken {
	if (typeof value !== "object" || value === null) return false;
	const record = value as Record<string, unknown>;
	return (
		typeof record.token === "string" &&
		typeof record.expiresAt === "string" &&
		typeof record.accountId === "string"
	);
}

/**
 * A tab's element token, renewed before it ends. `status` is the route's
 * answer when it couldn't be had (404: not the owner; 0: no answer). Never
 * stored anywhere but this component's state.
 */
export function useElementToken(purpose: TokenPurpose): {
	token: ElementToken | null;
	status: number | null;
} {
	const [token, setToken] = useState<ElementToken | null>(null);
	const [status, setStatus] = useState<number | null>(null);
	useEffect(() => {
		let live = true;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const fetchToken = async () => {
			const answer = await hubCall<ElementToken>("/api/admin/hub", { action: "token", purpose });
			if (!live) return;
			if (answer.ok && isToken(answer.value)) {
				setToken(answer.value);
				setStatus(null);
				const ends = Date.parse(answer.value.expiresAt);
				const wait = Number.isFinite(ends) ? ends - Date.now() - RENEW_BEFORE_MS : RETRY_MS;
				timer = setTimeout(fetchToken, Math.max(RETRY_MS, wait));
			} else {
				setStatus(answer.ok ? 502 : answer.status);
				// The owner's sign-in is gone or Whop said no: don't keep asking.
				if (!answer.ok && answer.status !== 404 && answer.status !== 403) {
					timer = setTimeout(fetchToken, RETRY_MS);
				}
			}
		};
		void fetchToken();
		return () => {
			live = false;
			if (timer) clearTimeout(timer);
		};
	}, [purpose]);
	return { token, status };
}

/** "3 days ago", "5 h ago", "just now". */
export function ago(iso: string | null, now = Date.now()): string {
	const at = Date.parse(iso ?? "");
	if (!Number.isFinite(at)) return "";
	const hours = (now - at) / 3_600_000;
	if (hours < 1) return "just now";
	if (hours < 48) return `${Math.floor(hours)} h ago`;
	return `${Math.floor(hours / 24)} days ago`;
}

/** A date like "Oct 16". */
export function shortDate(iso: string | null): string {
	const at = Date.parse(iso ?? "");
	if (!Number.isFinite(at)) return "";
	return new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
