import { signedText, signText } from "./server-key.server";
import { type StoreOrderRead, storeMarkerOk } from "./store-order";

// The store's marker on its own charges, signed (store-order.ts explains
// why). The signature covers the marker's version, the quote the payment
// charges and the phone exactly as the metadata holds it, under a key
// derived from the store's signing key (server-key.server.ts). So:
//
// - a page that sets metadata itself (Whop's checkout element, a purchase
//   link) can't write a marker that checks out: it has no key;
// - a marker copied from one of the store's real orders doesn't fit any
//   other payment: Whop charges a quote once, and the check reads the
//   payment's own `quote_id`;
// - the phone can't be swapped after the fact.

const LABEL = "dropship store order v1";

function markerText(version: string, quoteId: string, phone: string): string {
	return `${version}\n${quoteId}\n${phone}`;
}

/**
 * The marker a charge of `quoteId` carries: `<version>.<signature>`. Null
 * when the version isn't one, or the store has no signing key.
 */
export async function signStoreMarker(
	version: string,
	quoteId: string,
	phone: string | null,
): Promise<string | null> {
	if (!storeMarkerOk(version)) return null;
	const signature = await signText(LABEL, markerText(version, quoteId, phone ?? ""));
	return signature ? `${version}.${signature}` : null;
}

/**
 * True only when a payment's marker is the one this store signed for the
 * quote the payment charged and the phone it carries.
 */
export async function storeMarkerSigned(
	read: Extract<StoreOrderRead, { marked: true }>,
	quoteId: string | null | undefined,
): Promise<boolean> {
	if (!quoteId) return false;
	return signedText(LABEL, markerText(read.version, quoteId, read.phoneText), read.signature);
}
