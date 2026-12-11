import { signedText, signText } from "../server-key.server";
import type { Sealed } from "./plan";

// Seals the CJ facts a preview read (costs, stock, ids, shipping quotes), so
// the importer's create steps use exactly what the server read from CJ and
// never a number the page sent. The page holds the sealed copy between steps
// (the store keeps no state of its own) and sends it back; anything changed
// fails the check.
//
// The key is derived from the store's signing key with a fixed label
// (server-key.server.ts), so it is never stored and never leaves the server.
// Nothing sealed is secret: the owner's page shows all of it.

const LABEL = "dropship importer facts v1";

/** `value` as JSON with its signature. Null when the store has no signing key. */
export async function seal(value: unknown): Promise<Sealed | null> {
	const body = JSON.stringify(value);
	const sig = await signText(LABEL, body);
	return sig ? { body, sig } : null;
}

/**
 * The value a sealed copy holds, or null when it isn't one this store
 * signed (changed, made up, or from another store).
 */
export async function unseal(sealed: unknown): Promise<unknown> {
	if (
		typeof sealed !== "object" ||
		sealed === null ||
		typeof (sealed as Sealed).body !== "string" ||
		typeof (sealed as Sealed).sig !== "string"
	) {
		return null;
	}
	const { body, sig } = sealed as Sealed;
	if (!(await signedText(LABEL, body, sig))) return null;
	try {
		return JSON.parse(body) as unknown;
	} catch {
		return null;
	}
}
