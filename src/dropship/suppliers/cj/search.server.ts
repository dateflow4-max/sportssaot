import { importFailure } from "../../import/supplier-read.server";
import {
	cleanTitle,
	type Failure,
	type SearchHit,
	SHIP_COUNTRY,
	shipsFromOf,
} from "../../import/plan";
import { cjClient } from "./connection.server";
import { cjImageUrl } from "./images";
import { cjFailure } from "./supplier.server";

// The importer's CJ-only reads and its one CJ write, behind the owner gate
// (/api/admin/import, steps.server.ts):
// - search: CJ's keyword search (product/listV2, countryCode US), for a link
//   from another shop ("Find a product on CJ").
// - source: a CJ sourcing request, when CJ doesn't list the product.
// Not part of the Supplier interface: another supplier may have neither.
//
// listV2 and sourcing/create are written from CJ's docs and UNTESTED.

const CJ_CALL_MS = 10_000;

/** CJ's keyword search, US stock only, CJ's own stock first. */
export async function search(keyword: string): Promise<{ ok: true; hits: SearchHit[] } | Failure> {
	const words = keyword.replace(/\s+/g, " ").trim().slice(0, 100);
	if (words.length < 2) return { ok: false, code: "invalid" };
	const client = cjClient({ timeoutMs: CJ_CALL_MS });
	if (!client) return { ok: false, code: "not_connected" };
	try {
		const found = await client.searchProducts({ keyword: words, countryCode: SHIP_COUNTRY, size: 20 });
		const hits: SearchHit[] = found.map((hit) => ({
			pid: hit.pid,
			name: cleanTitle(hit.nameEn).text,
			image: cjImageUrl(hit.image) ? hit.image : null,
			price: hit.sellPrice,
			shipsFrom: shipsFromOf(hit.productType),
			stock: hit.inventory,
			listedNum: hit.listedNum,
			days: hit.deliveryCycle,
		}));
		const rank = (hit: SearchHit) => (hit.shipsFrom === "cj_warehouse" ? 0 : hit.shipsFrom === "unknown" ? 1 : 2);
		hits.sort((a, b) => rank(a) - rank(b));
		return { ok: true, hits };
	} catch (failure) {
		return { ok: false, code: importFailure(cjFailure(failure)) };
	}
}

/**
 * Asks CJ to find a product it doesn't list (a sourcing request), with the
 * owner's own name, photo and link for it. CJ answers in MyCJ.
 */
export async function requestSourcing(input: {
	name: string;
	image: string;
	url: string | null;
	price: number | null;
}): Promise<{ ok: true; requested: boolean } | Failure> {
	const client = cjClient({ timeoutMs: CJ_CALL_MS });
	if (!client) return { ok: false, code: "not_connected" };
	try {
		const id = await client.createSourcing({
			productName: input.name,
			productImage: input.image,
			...(input.url ? { productUrl: input.url } : {}),
			...(input.price !== null ? { price: input.price } : {}),
		});
		return { ok: true, requested: id !== null };
	} catch (failure) {
		return { ok: false, code: importFailure(cjFailure(failure)) };
	}
}
