// Small response helpers for the store's own API routes. Nothing here is
// cached: every answer is about this moment's state.

const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200): Response {
	return Response.json(body, { status, headers: NO_STORE });
}

/** The same answer for every request the caller may not make or know about. */
export function notFound(): Response {
	return json({ error: "not_found" }, 404);
}

/**
 * The request's body as text, or null when it is larger than `limit` bytes.
 * Webhook signatures cover these exact bytes, so callers verify this text,
 * never a re-serialized object.
 */
export async function bodyText(
	request: Request,
	limit: number,
): Promise<string | null> {
	const declared = Number(request.headers.get("content-length") ?? "0");
	if (Number.isFinite(declared) && declared > limit) return null;
	const text = await request.text();
	return new TextEncoder().encode(text).length > limit ? null : text;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Resolves to `fallback` once `ms` pass, if `work` hasn't settled by then. */
export function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<T>((resolve) => {
		timer = setTimeout(() => resolve(fallback), ms);
	});
	return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
