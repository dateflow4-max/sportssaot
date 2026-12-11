import { mappingNotes, type SupplierMapping } from "./suppliers/mapping";
import { activeSupplierId } from "./suppliers/supplier";
import { whopRest, WhopRestError } from "./whop-rest.server";

// How the store writes its own variants: the importer's create and every
// later edit (compare-at price, stock, a re-link to CJ), and the stock a
// supplier pushes. Only owner-gated server code and the signed supplier
// webhook call these.
//
// The rules:
// - A store variant is plan_type one_time, release_method buy_now,
//   visibility visible, unlimited_stock false with a real stock count.
//   Whop's default is a renewal plan, which the checkout can't sell.
// - allow_multiple_quantity: true on every write, through raw REST
//   (whop-rest.server.ts). The SDK and the CLI can't set it, Whop accepts it
//   on one_time variants only, and never returns it on reads, so it can't
//   be read back to check. Without it, any quantity above 1 is refused.
// - The store never sets custom_fields. A PATCH that leaves custom_fields out
//   wipes the variant's existing ones, so every PATCH first reads the variant
//   and sends its custom_fields back as they are; a variant whose custom
//   fields can't be read isn't patched.
// - internal_notes holds the private supplier mapping under the store's
//   supplier id (suppliers/mapping.ts `mappingNotes`), built without null
//   values: Whop refuses any value containing "null".
// - No supplier ids in sku or metadata, which anyone can read. Payment method
//   configuration, 3D Secure and tax overrides stay unset, so the hero and
//   its add-on can share a cart.
//
// Deploys copy prices, type, stock, allow_multiple_quantity, visibility,
// internal_notes and metadata into a copy, but not attributes, sku, images
// or custom_fields. The blueprint's source business has no products, so
// every store's variants are made by its own importer.
//
// UNTESTED: not yet run against a store. Test on a scratch business first.

export type StoreVariantInput = {
	productId: string;
	/** What makes this variant one of its product's, like { pack: "2 pack" }. */
	attributes: Record<string, string>;
	/** Shown on the product page; Whop allows 30 characters. */
	title?: string;
	/** In USD; at least 1.00. */
	price: number;
	/** Units for sale: the supplier's US stock divided by the variant's units. */
	stock: number;
	/** A neutral sku: never a CJ id. */
	sku?: string;
	/** A file id from POST /files. */
	imageId?: string;
	mapping: SupplierMapping;
};

export type StoreVariantChanges = {
	price?: number;
	/** The compare-at price; null removes it. */
	compareAt?: number | null;
	stock?: number;
	title?: string;
	mapping?: SupplierMapping;
};

const TITLE_LIMIT = 30;
const SKU_LIMIT = 100;
const PLAN_ID = /^plan_[A-Za-z0-9]{1,64}$/;
const PRODUCT_ID = /^prod_[A-Za-z0-9]{1,64}$/;
// What a sku may look like, so no CJ id ends up in it: CJ's own skus start
// with "CJ", and its ids are long digit or hex strings.
const NEUTRAL_SKU = /^(?!CJ)[A-Za-z0-9][A-Za-z0-9 _-]*$/i;
const CJ_ID_LIKE = /\d{12,}|[0-9a-f]{8}-[0-9a-f]{4}-/i;

function price(value: number): number {
	if (!Number.isFinite(value) || value < 1 || value > 100_000) {
		throw new RangeError("A store variant's price is 1.00 to 100,000.00.");
	}
	return Math.round(value * 100) / 100;
}

function stock(value: number): number {
	if (!Number.isInteger(value) || value < 0 || value > 1_000_000) {
		throw new RangeError("A store variant's stock is a whole number, 0 or more.");
	}
	return value;
}

function title(value: string): string {
	const trimmed = value.trim();
	if (!trimmed || trimmed.length > TITLE_LIMIT) {
		throw new RangeError(`A variant title is 1 to ${TITLE_LIMIT} characters.`);
	}
	return trimmed;
}

function sku(value: string): string {
	const trimmed = value.trim();
	if (
		trimmed.length > SKU_LIMIT ||
		!NEUTRAL_SKU.test(trimmed) ||
		CJ_ID_LIKE.test(trimmed)
	) {
		throw new RangeError("A variant's sku is public: keep CJ ids out of it.");
	}
	return trimmed;
}

/** The fields every write sets, so a store variant stays sellable. */
const SELLABLE = {
	plan_type: "one_time",
	release_method: "buy_now",
	visibility: "visible",
	unlimited_stock: false,
	// Raw REST only, undocumented, one_time only, never returned on reads.
	allow_multiple_quantity: true,
} as const;

/** The body of POST /variants for one store variant. No custom_fields. */
export function variantCreateBody(
	input: StoreVariantInput,
	accountId: string,
): Record<string, unknown> {
	if (!PRODUCT_ID.test(input.productId)) {
		throw new RangeError("Not a product id.");
	}
	const attributes = Object.fromEntries(
		Object.entries(input.attributes).map(([name, value]) => [
			name.trim(),
			value.trim(),
		]),
	);
	if (Object.entries(attributes).some(([name, value]) => !name || !value)) {
		throw new RangeError("Every attribute needs a name and a value.");
	}
	return {
		account_id: accountId,
		product_id: input.productId,
		...SELLABLE,
		currency: "usd",
		initial_price: price(input.price),
		stock: stock(input.stock),
		...(Object.keys(attributes).length > 0 ? { attributes } : {}),
		...(input.title ? { title: title(input.title) } : {}),
		...(input.sku ? { sku: sku(input.sku) } : {}),
		...(input.imageId ? { image: { id: input.imageId } } : {}),
		internal_notes: mappingNotes(input.mapping),
	};
}

type CustomField = {
	id: string;
	name: string;
	field_type: string;
	order: number;
	placeholder: string | null;
	required: boolean;
};

// The variant's custom fields as a PATCH takes them back, or null when the
// read doesn't show them (then nothing may be patched).
function customFieldsOf(variant: Record<string, unknown>): CustomField[] | null {
	const fields = variant.custom_fields;
	if (!Array.isArray(fields)) return null;
	const kept: CustomField[] = [];
	for (const field of fields) {
		if (
			typeof field !== "object" ||
			field === null ||
			typeof (field as CustomField).id !== "string" ||
			typeof (field as CustomField).name !== "string" ||
			typeof (field as CustomField).field_type !== "string" ||
			typeof (field as CustomField).order !== "number" ||
			typeof (field as CustomField).required !== "boolean"
		) {
			return null;
		}
		const { id, name, field_type, order, placeholder, required } = field as CustomField;
		kept.push({
			id,
			name,
			field_type,
			order,
			placeholder: typeof placeholder === "string" ? placeholder : null,
			required,
		});
	}
	return kept;
}

/**
 * The body of PATCH /variants/{id}: `changes`, allow_multiple_quantity again,
 * and the variant's own custom_fields from `current` (a fresh read of it), so
 * the PATCH doesn't wipe them. Throws when `current` doesn't show them.
 */
export function variantPatchBody(
	current: Record<string, unknown>,
	changes: StoreVariantChanges,
): Record<string, unknown> {
	const customFields = customFieldsOf(current);
	if (!customFields) {
		throw new Error(
			"The variant's custom fields couldn't be read, so it wasn't changed: a change without them would wipe them.",
		);
	}
	const notes =
		typeof current.internal_notes === "string" ? current.internal_notes : null;
	return {
		// plan_type isn't sent (a PATCH can't change it), nor is visibility:
		// a change of price or stock never shows a variant the owner hid.
		// UNTESTED on PATCH: sent again because no read can show it.
		allow_multiple_quantity: SELLABLE.allow_multiple_quantity,
		custom_fields: customFields,
		...(changes.price !== undefined ? { initial_price: price(changes.price) } : {}),
		...(changes.compareAt !== undefined
			? {
					strike_through_initial_price:
						changes.compareAt === null ? null : price(changes.compareAt),
				}
			: {}),
		// A real count means real stock: a Whop AI or dashboard variant on
		// unlimited stock switches to it when linked to CJ.
		...(changes.stock !== undefined
			? { stock: stock(changes.stock), unlimited_stock: SELLABLE.unlimited_stock }
			: {}),
		...(changes.title !== undefined ? { title: title(changes.title) } : {}),
		...(changes.mapping ? { internal_notes: mappingNotes(changes.mapping, notes) } : {}),
	};
}

/**
 * Creates one store variant. Retrying with the same mapping is safe: the
 * Idempotency-Key (the supplier, the product, the supplier's option and its
 * units: `cj-<product>-<pid>-<vid>-<units>` for CJ) makes Whop answer a
 * repeat with the variant it already made, and a new product (a fresh
 * import of the same item, or a replacement) gets keys of its own. Callers
 * still compare `productId` with the product they meant.
 */
export async function createStoreVariant(
	input: StoreVariantInput,
	accountId: string,
	options: { signal?: AbortSignal } = {},
): Promise<{ id: string; productId: string | null }> {
	const body = variantCreateBody(input, accountId);
	const created = await whopRest("POST", "/variants", {
		body,
		// One variant per supplier item and pack size.
		idempotencyKey: `${activeSupplierId()}-${input.productId}-${input.mapping.pid}-${input.mapping.vid}-${input.mapping.units}`,
		signal: options.signal,
	});
	if (typeof created.id !== "string" || !PLAN_ID.test(created.id)) {
		throw new WhopRestError({ status: null, message: "Whop created no variant id." });
	}
	if (created.plan_type !== "one_time") {
		throw new WhopRestError({
			status: null,
			message: "Whop didn't make the variant one_time, so it can't take a quantity above 1.",
		});
	}
	const product = created.product;
	const productId =
		typeof product === "object" && product !== null && typeof (product as { id?: unknown }).id === "string"
			? (product as { id: string }).id
			: null;
	return { id: created.id, productId };
}

/**
 * Changes one store variant: reads it first and sends its custom_fields back
 * with the change (variantPatchBody).
 */
export async function updateStoreVariant(
	variantId: string,
	changes: StoreVariantChanges,
	options: {
		signal?: AbortSignal;
		/** Refuse unless the variant belongs to this product. */
		productId?: string;
		/** Refuse unless the variant belongs to this account. */
		accountId?: string;
	} = {},
): Promise<void> {
	if (!PLAN_ID.test(variantId)) throw new RangeError("Not a variant id.");
	const path = `/variants/${variantId}`;
	const current = await whopRest("GET", path, { signal: options.signal });
	const owner = (value: unknown) =>
		typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string"
			? (value as { id: string }).id
			: null;
	if (options.productId && owner(current.product) !== options.productId) {
		throw new RangeError("That variant isn't one of this product's.");
	}
	if (options.accountId && owner(current.account) !== options.accountId) {
		throw new RangeError("That variant isn't one of this store's.");
	}
	if (current.plan_type !== "one_time") {
		throw new Error("Only one_time variants are the store's to change.");
	}
	await whopRest("PATCH", path, {
		body: variantPatchBody(current, changes),
		signal: options.signal,
	});
}
