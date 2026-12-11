import { COUNTRIES } from "../lib/checkout/countries";
import { shipCountries } from "../lib/checkout/settings";
import { BRAND } from "../blueprint/brand";
import { STORE_CONFIG } from "./store.config";

// Browser-safe readers of the store's public settings (store.config.ts).

// The countries the checkout ships to (settings.ts), by name.
export function shipsToText(): string {
	const names = shipCountries().map(
		(code) => COUNTRIES.find((country) => country.code === code)?.name ?? code,
	);
	if (names.length <= 1) return names[0] ?? "";
	return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export const POLICY_LINKS = [
	{ label: "Shipping policy", href: "/policies/shipping-policy" },
	{ label: "Refund policy", href: "/policies/refund-policy" },
	{ label: "Privacy policy", href: "/policies/privacy-policy" },
	{ label: "Terms of service", href: "/policies/terms-of-service" },
	{ label: "Contact information", href: "/policies/contact-information" },
];

// A placeholder address is never shown to a buyer.
const PLACEHOLDER_EMAIL = /@example\.(com|org|net)$/i;

export function supportEmail(): string | null {
	const email = STORE_CONFIG.supportEmail.trim();
	return email.includes("@") && !PLACEHOLDER_EMAIL.test(email) ? email : null;
}

// What the home page's Add to cart tells a buyer while its product doesn't ship
// automatically yet (home/HeroProduct.tsx), whatever the reason: no product,
// CJ not connected or expired, no signing key, no order webhook, a variant
// without its CJ mapping. It names no owner step on purpose: why the store
// isn't ready, and what to do, are on /admin and in `bun run status`. The
// checkout's own refusal stays the plain line (`NOT_TAKING_ORDERS` in
// ../dropship/selling.server.ts), since a set-up store can briefly refuse too.
export const NOT_OPEN_YET = "We're not taking orders just yet. Please check back soon.";

export function storeName(fallback = "Store"): string {
	return STORE_CONFIG.name.trim() || fallback;
}

/**
 * A page's browser-tab title, as `head` meta: the store's name (the same
 * as the header), after the page's own name ("Contact | Daily Mist"), or
 * the name alone. With no name set in store.config.ts, the page's own name;
 * with neither, nothing, so the root's title (the business's name, read on
 * the server) stays.
 */
export function tabTitle(page?: string | null): { title: string }[] {
	const name = storeName("");
	const own = page?.trim() ?? "";
	if (!name) return own ? [{ title: own }] : [];
	return [{ title: own && own !== name ? `${own} | ${name}` : name }];
}

export function storeText(text: string): string {
	return text
		.replaceAll("{guarantee}", STORE_CONFIG.guarantee.body)
		.replaceAll("{support}", supportEmail() ?? "us")
		.replaceAll("{delivery}", STORE_CONFIG.deliveryEstimate);
}

// What the order page says happens after paying. Whop emails a receipt but
// never a shipping update, so tracking lives on the store's own /track page.
export function orderNextSteps(): string[] {
	const email = supportEmail();
	return [
		"A receipt from Whop is on its way to your inbox. It shows your order number.",
		`We pack your order and ship it to you. ${STORE_CONFIG.deliveryEstimate}`,
		"There's no shipping email. Once your order ships, its tracking number shows on Track your order, where you enter the email you paid with and your order number.",
		email
			? `Questions? Email ${email} with your order number.`
			: "Questions? Use Contact us below.",
	];
}

function xmlText(text: string): string {
	return text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

// The store's logo drawn as an image, for a header that takes an image
// (the checkout's): the mark (store.config.ts `logo`) beside the name.
export function wordmarkSrc(name: string): string {
	const shown = STORE_CONFIG.logo.lowercase ? name.toLowerCase() : name;
	const mark = STORE_CONFIG.logo.mark.trim();
	const markWidth = mark ? 40 : 0;
	const width = Math.max(140, Math.round(shown.length * 12 + 16 + markWidth));
	const drawn = mark
		? `<svg x="8" y="7" width="30" height="30" viewBox="18 19 64 64" fill="${BRAND.colors.wordmark}">${mark}</svg>`
		: "";
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="45" viewBox="0 0 ${width} 45">${drawn}<text x="${markWidth ? markWidth + 4 : width / 2}" y="50%" dominant-baseline="central" text-anchor="${markWidth ? "start" : "middle"}" font-family="Geist, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="22" font-weight="400" letter-spacing="0.5" fill="${BRAND.colors.wordmark}">${xmlText(shown)}</text></svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
