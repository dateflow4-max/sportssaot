import { createServerFn } from "@tanstack/react-start";
import { logFailure } from "../lib/checkout/order.handlers";
import { afterAnswerRunner } from "../dropship/after-answer.server";
import { ensurePromoCodes } from "./codes.server";
import { loadCatalog } from "./catalog.server";
import { type Piece, pieceOf } from "./rack";

// A piece's own page (/piece/<slug>): every piece the store shows, as the
// rack reads them (src/shop/rack.ts), each with its whole Whop gallery and
// its label's size, from the store's own catalog (catalog.server.ts, kept 30
// seconds). The page picks its piece and the ones still for sale.

// The store's own promo codes are made, if missing, after the answer
// (codes.server.ts), as the rack does: an ad's first visit can land here.
async function codesAfterAnswer(): Promise<void> {
	const after = await afterAnswerRunner();
	after("Making the store's promo codes", ensurePromoCodes);
}

export type PagePiece = Piece & {
	/** The gallery in Whop's order: front, side, then back, tag and flaws. */
	photos: string[];
	/** The size its label says (metadata `tag_size`). */
	tagSize: string | null;
};

export type PiecesData = {
	pieces: PagePiece[];
	/** The catalog didn't load: the page offers to try again. */
	unread?: true;
};

export const loadPieces = createServerFn({ method: "GET" }).handler(async (): Promise<PiecesData> => {
	await codesAfterAnswer();
	try {
		const catalog = await loadCatalog();
		if (catalog.unread) return { pieces: [], unread: true };
		const pieces = catalog.items
			.map((item): PagePiece => {
				const piece = pieceOf(item);
				// A frames piece's animation sequence lives in
				// public/frames/, not its gallery (Whop galleries cap at
				// 8): its page shows the gallery's front, side and
				// middle photos.
				const photos =
					piece.frames.length > 2
						? [...new Set([piece.front, piece.side, item.photos[2]])].filter(
								(url): url is string => Boolean(url),
							)
						: item.photos.length > 0
							? item.photos
							: piece.front
								? [piece.front]
								: [];
				return { ...piece, photos, tagSize: item.meta.tagSize };
			})
			.filter((piece) => piece.front);
		return { pieces };
	} catch (failure) {
		logFailure("Loading the pieces", failure);
		throw failure;
	}
});
