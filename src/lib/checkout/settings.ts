import { fnv1a } from "./shared";

// Fill in per store. The one place for these: the checkout, product pages and
// the server all read them here.
export const CHECKOUT_SETTINGS = {
	// The supplier's US warehouse ships to US addresses only.
	shipCountries: ["US"],
	// Whop's API doesn't expose a seller's "require terms agreement" setting, so
	// it is set here. A wallet sheet has no terms box, so product pages then show
	// no wallet buttons. Kept off: the home page's one-tap Apple Pay needs it off.
	requireTermsAgreement: false,
	// Off: prices show and charge in the store's own currency (USD).
	adaptivePricing: false,
	// The supplier refuses an order without the buyer's phone, so the checkout
	// and the wallet sheet always ask for one, and the charge saves it on the
	// payment (src/custom/phone.ts says where and why).
	requirePhone: true,
};

// The shipping countries as every reader takes them, written however the
// settings spell them (`"us"`, `" CA"`).
export function shipCountries(): string[] {
	return [
		...new Set(
			CHECKOUT_SETTINGS.shipCountries.map((country) =>
				country.trim().toUpperCase(),
			),
		),
	];
}

export function shipsTo(
	country: string | undefined,
	countries: readonly string[],
): boolean {
	const code = (country ?? "").trim().toUpperCase();
	return Boolean(code) && countries.includes(code);
}

// The page sends this with each server call that reads these settings, and the
// server answers one from a page built under other settings (a redeploy since
// it loaded) with `store_updated`, never acting on settings it no longer
// has. The page and the server compile this same object, so its text, keys in
// the order written, is the same on both sides for the same settings.
const SETTINGS_FINGERPRINT = fnv1a(JSON.stringify(CHECKOUT_SETTINGS))
	.toString(16)
	.padStart(8, "0");

export function settingsFingerprint(): string {
	return SETTINGS_FINGERPRINT;
}
