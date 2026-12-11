// The importer's answers: fixed codes, so no free text from Whop or CJ
// reaches the page, and nothing secret ever does. Imported by the page and
// the server, so it imports nothing.

export const IMPORT_CODES = [
	"invalid",
	"not_connected",
	"cj_refused",
	"busy",
	"quota",
	"unreachable",
	"cj_error",
	"not_found",
	"not_on_sale",
	"no_us_stock",
	"no_shipping",
	"expired",
	"no_key",
	"whop_refused",
	"whop_unreachable",
	"hero_exists",
	"add_on_exists",
	"no_hero",
	"source_mismatch",
	"line_mismatch",
	"warehouse_mismatch",
	"factory_stock",
	"image_host",
	"image_failed",
	"not_store_product",
	"not_store_variant",
	"not_one_time",
	"earlier_import",
	"below_cost",
	"not_ready",
	"webhook_off",
] as const;

export type ImportCode = (typeof IMPORT_CODES)[number];

export function importCode(value: unknown): ImportCode | null {
	return typeof value === "string" && (IMPORT_CODES as readonly string[]).includes(value)
		? (value as ImportCode)
		: null;
}

/** Worth asking again in a moment: CJ throttled the call. */
export function retryable(code: ImportCode): boolean {
	return code === "busy" || code === "unreachable" || code === "whop_unreachable";
}

export const IMPORT_TEXT: Record<ImportCode, string> = {
	invalid: "The page sent something the store didn't expect. Reload the page and try again.",
	not_connected: "Connect CJ first, then come back to this page.",
	cj_refused: "CJ refused the store's saved connection. Paste your CJ key again on Connect CJ.",
	busy: "CJ is busy or refused this server for now. Wait a minute, then try again.",
	quota: "Your CJ account's API points for today are used up. Try again tomorrow.",
	unreachable: "CJ didn't answer. Try again in a minute.",
	cj_error: "CJ refused that request.",
	not_found: "CJ has no product with that link, id or SKU.",
	not_on_sale: "CJ doesn't list this product for sale right now.",
	no_us_stock:
		"None of this product's options are in CJ's US warehouse. This store ships US orders from US stock only, so pick one that is: search CJ below.",
	no_shipping: "CJ has no US-to-US shipping line for this option.",
	expired: "This preview is more than 2 hours old. Preview the link again.",
	no_key: "The store has no signing key yet, so this preview can't be sealed. Sign in again on the live store, then try again.",
	whop_refused:
		"Whop refused the store's request. On whop.com, check that the app still has its website permissions, then try again.",
	whop_unreachable: "Whop didn't answer. Try again in a minute.",
	hero_exists:
		"Your store already has a product. To swap it for this one, tick Replace my product. To sell this next to it, add it as the add-on.",
	add_on_exists: "This store already has an add-on. To replace it, archive it in Whop first.",
	no_hero: "Add your product first: an add-on ships in the same box.",
	source_mismatch:
		"This ships from a different place than your product, so it would arrive in its own parcel. Pick an add-on from the same place.",
	line_mismatch:
		"This can't ship on your store's CJ shipping line. Every item shares one line, so an order is one parcel.",
	warehouse_mismatch:
		"CJ keeps this in a different US warehouse than your product, so it can't ship in the same parcel. Pick an add-on CJ stocks where your product is.",
	factory_stock:
		"CJ lists US stock for this, but none of it is in CJ's own warehouse yet (CJ counts it as the factory's), and CJ can't ship an order from it. Pick another product.",
	image_host: "That photo isn't on CJ's image servers, so the store won't fetch it.",
	image_failed: "A photo couldn't be copied to Whop. Try again, or leave that photo out.",
	not_store_product: "That product isn't one of this store's hero or add-on products.",
	not_store_variant: "That option isn't one of this store's.",
	not_one_time:
		"That option isn't a one-time price, so it can't take a quantity above 1. Import the product with the importer instead.",
	earlier_import:
		"Whop answered with an option made by an earlier import of the same CJ item. Archive the earlier product in Whop, wait a day, then import again.",
	below_cost: "A price is below that option's landed cost.",
	not_ready:
		"Not every visible option of this product is linked to CJ with real stock yet, so it stays hidden. Retry the steps that failed.",
	webhook_off:
		"CJ's product messages are switched off for your CJ account. Open Connect CJ and run the checks, then try again.",
};

/** Codes for each read-back check, and what a green check means. */
export const CHECK_TEXT: Record<string, string> = {
	exists: "Created on Whop",
	one_time: "One-time price",
	buy_now: "Buy now",
	visible: "Visible",
	real_stock: "Real stock",
	stock: "Stock matches CJ's US count",
	price: "Price",
	compare_at: "Compare-at price",
	mapping: "Linked to CJ (private)",
	pack: "Pack size",
	image: "Option photo",
	shared_cart: "Can share a cart with the add-on",
	multiple_quantity: "Quantities above 1 (sent; Whop doesn't show it on reads)",
	label: "Label",
	descriptor: "Card statement name",
	headline: "Headline",
	tax_code: "Tax category shared with your product",
	gallery: "Photos",
	shipping_address: "Collects a shipping address (set at create; Whop doesn't show it on reads)",
	product_visible: "Product visible",
	extra_variants: "No other visible options",
};
