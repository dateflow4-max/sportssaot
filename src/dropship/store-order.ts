import { PHONE_METADATA_KEY, shippingPhone } from "../custom/phone";
import { CORE_VERSION } from "./version";

// How the store tells its own orders from every other paid order.
//
// Whop's hosted checkout can buy any of the store's variants, hidden or not,
// through the variant's public purchase link, and Whop's checkout element
// can too, from any page, with metadata the page chooses (the element's
// `metadata` option needs no key, and Whop copies it onto the payment). Such
// an order may be at another price and was never checked by the store's
// selling gate. So:
//
// - every charge the store makes (POST /payments, order.handlers.ts
//   `chargeFor`) writes `storeOrderMetadata`: the buyer's phone and the
//   store's marker, `<version>.<signature>`. The signature covers the
//   version, the payment's quote and the phone, under a key derived from
//   the store's signing key, which never leaves its server
//   (store-mark.server.ts `signStoreMarker`);
// - fulfillment (fulfill.ts `paymentGate`) sends a paid order to CJ only
//   when `readStoreOrder` finds both and the signature checks out against
//   the payment's own quote. Any other paid order, a copied or made-up
//   marker included, waits in Needs attention as "ordered outside the
//   store" and is never sent on its own.
//
// Pure: the checkout page imports it too, for the version it sends. The
// signing and the check live only on the server.

export const STORE_MARKER_KEY = "dropship_store";

/** This build's version for the marker: the core version (core.json), like "0.1.0". */
export const STORE_MARKER = CORE_VERSION;

// Any version counts: an order an older build took is still the store's own.
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
// What the server writes: the version, a dot, the signature (43 characters).
const SIGNED_MARKER = /^(\d{1,4}\.\d{1,4}\.\d{1,6})\.([A-Za-z0-9_-]{43})$/;

/** True for a marker version like "0.1.0" (what the page sends). */
export function storeMarkerOk(value: unknown): value is string {
	return typeof value === "string" && VERSION.test(value);
}

/**
 * The metadata every charge the store makes carries: the buyer's phone for
 * the supplier (E.164, from `shippingPhone`) and the store's signed marker
 * (store-mark.server.ts `signStoreMarker`).
 */
export function storeOrderMetadata(
	phone: string | null,
	marker: string,
): Record<string, string> {
	return {
		...(phone ? { [PHONE_METADATA_KEY]: phone } : {}),
		[STORE_MARKER_KEY]: marker,
	};
}

export type StoreOrderRead =
	| {
			marked: true;
			version: string;
			signature: string;
			/** The phone in E.164, for the supplier. */
			phone: string;
			/** The phone exactly as the metadata holds it: what was signed. */
			phoneText: string;
	  }
	| { marked: false; missing: ("marker" | "phone")[] };

/**
 * A paid payment's metadata, read: a marker shaped like the store's and a
 * phone the supplier can use for an address in `country`. Only the shape:
 * whether the store signed it is checked on the server
 * (store-mark.server.ts `storeMarkerSigned`), never here.
 */
export function readStoreOrder(
	metadata: unknown,
	country: string | undefined,
): StoreOrderRead {
	const values =
		typeof metadata === "object" && metadata !== null && !Array.isArray(metadata)
			? (metadata as Record<string, unknown>)
			: {};
	const marker = values[STORE_MARKER_KEY];
	const parts = typeof marker === "string" ? SIGNED_MARKER.exec(marker) : null;
	const phoneText = values[PHONE_METADATA_KEY];
	const phone = shippingPhone(phoneText, country);
	if (parts && phone && typeof phoneText === "string") {
		return {
			marked: true,
			version: parts[1] as string,
			signature: parts[2] as string,
			phone,
			phoneText,
		};
	}
	return {
		marked: false,
		missing: [
			...(parts ? [] : (["marker"] as const)),
			...(phone ? [] : (["phone"] as const)),
		],
	};
}
