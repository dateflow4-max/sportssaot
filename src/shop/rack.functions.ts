import { createServerFn } from "@tanstack/react-start";
import { logFailure } from "../lib/checkout/order.handlers";
import { afterAnswerRunner } from "../dropship/after-answer.server";
import { ensurePromoCodes } from "./codes.server";
import { loadCatalog } from "./catalog.server";
import { onTheRack, type Piece } from "./rack";

// The home page's rack: every piece the store shows (src/shop/rack.ts), read
// from the store's own Whop catalog (catalog.server.ts, kept 30 seconds).

// The store's own promo codes are made, if missing, after the answer
// (codes.server.ts), as the Shop page does.
async function codesAfterAnswer(): Promise<void> {
	const after = await afterAnswerRunner();
	after("Making the store's promo codes", ensurePromoCodes);
}

export type RackData = {
	pieces: Piece[];
	/** The catalog didn't load: the page offers to try again. */
	unread?: true;
};

export const loadRack = createServerFn({ method: "GET" }).handler(async (): Promise<RackData> => {
	await codesAfterAnswer();
	try {
		const catalog = await loadCatalog();
		if (catalog.unread) return { pieces: [], unread: true };
		return { pieces: onTheRack(catalog.items) };
	} catch (failure) {
		logFailure("Loading the rack", failure);
		throw failure;
	}
});
