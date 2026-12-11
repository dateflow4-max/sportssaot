import { activeSupplierId, type SupplierId } from "./supplier";

// How a Whop variant maps to the supplier item that ships it.
//
// The mapping lives in the variant's `internal_notes`, as JSON, under the
// supplier's id (supplier.ts `SupplierId`). For CJ:
//   {"cj":{"pid":"...","vid":"...","units":2,"cost":4.1,"ship":6.44,"from":"US","line":"GOFO+","wh":"..."}}
// `internal_notes` is private: public reads return null, and the store's own
// key reads and writes it. Never put supplier ids in a variant's `sku` or
// `metadata`, which anyone can read. Whop refuses any internal_notes value
// containing "null" anywhere, so null values are left out and a note that
// would still hold the word is never written (`mappingNotes`).
//
// Every supplier writes the same fields; only the key differs. A variant
// mapped for another supplier reads as unmapped ("no_<id>"), so the store
// never sends an item to a supplier that doesn't carry it.
//
// This file is pure: the Whop reads and writes that use it are in
// fulfill.ts, the selling gate and the importer.

export type SupplierMapping = {
	/** The supplier's product id. */
	pid: string;
	/** The supplier's variant id: the item it ships. */
	vid: string;
	/** Supplier items in one of this variant: 2 for a 2-pack. */
	units: number;
	/** The supplier's product cost per item, in USD, when imported. */
	cost: number;
	/** The supplier's shipping quote for one of this variant, in USD, when imported. */
	ship: number;
	/** The supplier warehouse's country (CJ: createOrderV2 `fromCountryCode`). */
	from: string;
	/** The supplier's shipping line (CJ: createOrderV2 `logisticName`). */
	line: string;
	/**
	 * The supplier's warehouse that holds the item's stock (CJ: the
	 * sub-warehouse id its stock reads give, `stock[].stockId`, braces
	 * stripped). Optional: a mapping written before Oct 17, 2026 has none,
	 * and then ships from wherever the supplier picks in `from`.
	 */
	wh?: string;
};

export const MAX_UNITS = 100;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const COUNTRY = /^[A-Z]{2}$/;
const LINE_LIMIT = 50;
const MONEY_LIMIT = 100_000;

export type MappingRead =
	| { ok: true; mapping: SupplierMapping }
	| {
			ok: false;
			/** `no_<id>`: the notes hold no mapping for this supplier. */
			problem: "missing" | "not_json" | `no_${SupplierId}` | "invalid";
			detail?: string;
	  };

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function money(value: unknown): number | null {
	return typeof value === "number" &&
		Number.isFinite(value) &&
		value >= 0 &&
		value < MONEY_LIMIT
		? Math.round(value * 100) / 100
		: null;
}

/** Every reason `value` isn't a usable mapping; empty when it is one. */
export function mappingProblems(value: unknown): string[] {
	if (!isRecord(value)) return ["not an object"];
	const problems: string[] = [];
	if (typeof value.pid !== "string" || !ID.test(value.pid)) {
		problems.push("pid");
	}
	if (typeof value.vid !== "string" || !ID.test(value.vid)) {
		problems.push("vid");
	}
	if (
		typeof value.units !== "number" ||
		!Number.isInteger(value.units) ||
		value.units < 1 ||
		value.units > MAX_UNITS
	) {
		problems.push("units");
	}
	if (money(value.cost) === null) problems.push("cost");
	if (money(value.ship) === null) problems.push("ship");
	if (typeof value.from !== "string" || !COUNTRY.test(value.from)) {
		problems.push("from");
	}
	if (
		typeof value.line !== "string" ||
		!value.line.trim() ||
		value.line.length > LINE_LIMIT
	) {
		problems.push("line");
	}
	if (value.wh !== undefined && (typeof value.wh !== "string" || !ID.test(value.wh))) {
		problems.push("wh");
	}
	return problems;
}

/**
 * A warehouse id as compared: no braces or dashes, lower case. CJ's docs
 * write a sub-warehouse id as "{6709CCD7-0DC7-...}" and its stock reads gave
 * 32 lower-case hex digits live (Oct 17), so the two forms of one id match.
 * The id is still sent to the supplier as it gave it.
 */
export function warehouseKey(id: string): string {
	return id.replace(/[{}-]/g, "").toLowerCase();
}

/**
 * Whether two mappings can ship in one order from the same warehouse: the
 * same `wh`, or one of them names none (a mapping from before `wh`).
 */
export function sameWarehouse(a: string | null | undefined, b: string | null | undefined): boolean {
	return !a || !b || warehouseKey(a) === warehouseKey(b);
}

/** A checked copy holding only the mapping's own fields. */
export function cleanMapping(value: SupplierMapping): SupplierMapping {
	return {
		pid: value.pid,
		vid: value.vid,
		units: value.units,
		cost: money(value.cost) ?? 0,
		ship: money(value.ship) ?? 0,
		from: value.from,
		line: value.line.trim(),
		...(value.wh ? { wh: value.wh } : {}),
	};
}

/**
 * The mapping in a variant's `internal_notes` for `supplier` (the store's
 * own, store.config.ts, unless named), or why there's none.
 */
export function readMapping(
	internalNotes: string | null | undefined,
	supplier: SupplierId = activeSupplierId(),
): MappingRead {
	if (!internalNotes?.trim()) return { ok: false, problem: "missing" };
	let notes: unknown;
	try {
		notes = JSON.parse(internalNotes);
	} catch {
		return { ok: false, problem: "not_json" };
	}
	if (!isRecord(notes) || !(supplier in notes)) return { ok: false, problem: `no_${supplier}` };
	const problems = mappingProblems(notes[supplier]);
	if (problems.length > 0) {
		return { ok: false, problem: "invalid", detail: problems.join(", ") };
	}
	return { ok: true, mapping: cleanMapping(notes[supplier] as SupplierMapping) };
}

function withoutNulls(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.filter((entry) => entry !== null).map(withoutNulls);
	}
	if (!isRecord(value)) return value;
	return Object.fromEntries(
		Object.entries(value)
			.filter(([, entry]) => entry !== null && entry !== undefined)
			.map(([key, entry]) => [key, withoutNulls(entry)]),
	);
}

// Whop refuses an internal_notes value with this anywhere in it.
const REFUSED_WORD = /null/i;

/**
 * The `internal_notes` text that stores `mapping` under `supplier` (the
 * store's own unless named), with no null values and never the word "null"
 * (Whop refuses it). Other keys of notes that are already JSON are kept,
 * unless one would bring the word in; notes that aren't JSON are replaced,
 * since a mapped variant's notes belong to the store. Throws on an invalid
 * mapping, or one that itself holds the word.
 */
export function mappingNotes(
	mapping: SupplierMapping,
	existingNotes?: string | null,
	supplier: SupplierId = activeSupplierId(),
): string {
	const problems = mappingProblems(mapping);
	if (problems.length > 0) {
		throw new Error(`Not a ${supplier} mapping: ${problems.join(", ")}.`);
	}
	const own = withoutNulls({ [supplier]: cleanMapping(mapping) });
	const alone = JSON.stringify(own);
	if (REFUSED_WORD.test(alone)) {
		throw new Error(`This ${supplier} mapping holds the word "null", which Whop refuses in private notes.`);
	}
	let kept: Record<string, unknown> = {};
	if (existingNotes?.trim()) {
		try {
			const parsed: unknown = JSON.parse(existingNotes);
			if (isRecord(parsed)) kept = parsed;
		} catch {
			kept = {};
		}
	}
	const merged = JSON.stringify(withoutNulls({ ...kept, ...(own as object) }));
	return REFUSED_WORD.test(merged) ? alone : merged;
}
