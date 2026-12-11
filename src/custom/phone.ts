// The buyer's phone, which the supplier needs for every order: CJ's
// createOrderV2 refuses an order without one ("Phone: Must be a 6-32 digit
// number"), whatever its docs say.
//
// Whop keeps no phone this checkout can read back:
// - Whop's address element (@whop/elements 1.9.0, AddressElement) has no
//   phone field of its own. Its `customFields` option can draw an extra
//   field of type "phone", but that value only comes back to the page in
//   the element's `custom` map: Whop saves it nowhere, and the element takes
//   no seed for it, so a checkout that remounts would ask again.
// - A payment made through the payments API leaves `customer_phone` empty,
//   and a confirmation token's billing phone goes on a billing address the
//   API never returns.
//
// So, with CHECKOUT_SETTINGS.requirePhone on (always, for this store):
//
// 1. The checkout page asks for it in the store's own required field, under
//    the delivery address (checkout/DeliveryAddress.tsx), and an Apple Pay or
//    Google Pay sheet asks for it too (`requestPayerPhone`).
// 2. The page sends it with the charge (`ChargeInputs.phone`), and the
//    store's own server writes it on the payment's metadata under
//    PHONE_METADATA_KEY, with the store's signed marker (order.handlers.ts
//    `chargeFor`, ../dropship/store-order.ts). A charge without a phone the
//    supplier can use is refused before it reaches Whop.
// 3. The order webhook reads both back from the payment, checks the
//    marker's signature, and sends `cjPhone()` of the phone to CJ as
//    `shippingPhone`. A paid order without them, or with a marker the store
//    didn't sign for it, was made outside the store, and is never sent on
//    its own.
//
// Every edit this made to the storefront kit's own files carries a comment
// starting "dropship:", so a storefront upgrade can carry them over.

export const PHONE_METADATA_KEY = "shipping_phone";

export const PHONE_LABEL = "Phone";

export const PHONE_NEEDED = "Enter your phone number.";

export const PHONE_INVALID = "Enter a valid phone number.";

// North American Numbering Plan countries: a number written without a
// country code is read as one of theirs only when the address is in one.
const NANP = new Set(["US", "CA", "PR", "GU", "VI", "AS", "MP"]);

// Far longer than any phone number, however it's written.
export const PHONE_RAW_LIMIT = 40;

// What CJ takes in `shippingPhone`.
const CJ_DIGITS = /^\d{6,32}$/;

/**
 * The phone as CJ takes it (no `+`): a North American number as its
 * 10-digit national number, any other with its country code.
 */
export function cjPhone(e164: string): string {
	const digits = e164.replace(/\D/g, "");
	return digits.length === 11 && digits.startsWith("1")
		? digits.slice(1)
		: digits;
}

/** True when `digits` is a phone CJ accepts: 6 to 32 digits. */
export function cjPhoneOk(digits: string): boolean {
	return CJ_DIGITS.test(digits);
}

/**
 * The buyer's phone in E.164 (`+14155552671`), or null. A number with a
 * leading `+` is taken as written. One without a country code is read as a
 * North American number when `country` (the delivery address's) is in the
 * plan, and must then be a real one: a 3-digit area code and exchange that
 * don't start with 0 or 1. Either way, it must be a phone CJ accepts
 * (`cjPhone` of it is 6 to 32 digits).
 */
export function shippingPhone(
	raw: unknown,
	country: string | undefined = "US",
): string | null {
	if (typeof raw !== "string" || raw.length > PHONE_RAW_LIMIT) return null;
	const compact = raw.trim().replace(/[\s().\-‐-―]/g, "");
	let e164: string | null = null;
	if (compact.startsWith("+")) {
		e164 = /^\+[1-9]\d{6,14}$/.test(compact) ? compact : null;
	} else if (/^\d+$/.test(compact) && NANP.has((country ?? "US").trim().toUpperCase())) {
		const national =
			compact.length === 11 && compact.startsWith("1")
				? compact.slice(1)
				: compact;
		e164 = /^[2-9]\d{2}[2-9]\d{6}$/.test(national) ? `+1${national}` : null;
	}
	return e164 && cjPhoneOk(cjPhone(e164)) ? e164 : null;
}
