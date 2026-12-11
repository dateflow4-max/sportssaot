import { cjProductFromLink } from "../dropship/suppliers/cj/client";
import { DEFAULT_PRODUCTS, type DefaultProduct } from "./products.config";

// Browser-safe readers of the default products (products.config.ts): which
// one is the default today, and which one a CJ product is. Shared by the
// home page, the importer page and the headless importer.

export type { DefaultProduct };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date as YYYY-MM-DD in US Eastern time (the store sells to the US). */
export function todayText(now: Date = new Date()): string {
	try {
		// en-CA writes dates as YYYY-MM-DD.
		return new Intl.DateTimeFormat("en-CA", {
			timeZone: "America/New_York",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(now);
	} catch {
		return now.toISOString().slice(0, 10);
	}
}

/** True while `date` (YYYY-MM-DD) is today or later. A bad date never is. */
export function onOrBefore(today: string, date: string): boolean {
	return DAY.test(date) && today <= date;
}

/** The CJ product a link names, or null. */
export function pidOf(link: string): string | null {
	const ref = cjProductFromLink(link);
	return ref && "pid" in ref ? ref.pid : null;
}

/**
 * The store's default product on `today`: the first block whose `until`
 * date hasn't passed. Null when every block has ended.
 */
export function defaultProduct(today: string = todayText()): DefaultProduct | null {
	return (
		DEFAULT_PRODUCTS.find(
			(product) => product.until === null || onOrBefore(today, product.until),
		) ?? null
	);
}

/** The block for a CJ product id, whatever the date. */
export function productForPid(pid: string | null | undefined): DefaultProduct | null {
	if (!pid) return null;
	const wanted = pid.toLowerCase();
	return (
		DEFAULT_PRODUCTS.find((product) => pidOf(product.cjLink)?.toLowerCase() === wanted) ??
		null
	);
}

/** The block with this key. */
export function productByKey(key: string | null | undefined): DefaultProduct | null {
	return key ? (DEFAULT_PRODUCTS.find((product) => product.key === key) ?? null) : null;
}

/** Every block's CJ product id, lowercased, with its key. */
export function configuredPids(): Map<string, string> {
	const pids = new Map<string, string>();
	for (const product of DEFAULT_PRODUCTS) {
		const pid = pidOf(product.cjLink);
		if (pid && !pids.has(pid.toLowerCase())) pids.set(pid.toLowerCase(), product.key);
	}
	return pids;
}

/** The block's order-by line while its date hasn't passed, else null. */
export function orderByLine(product: DefaultProduct | null, today: string): string | null {
	const line = product?.orderBy;
	return line && line.text.trim() && onOrBefore(today, line.date) ? line.text.trim() : null;
}
