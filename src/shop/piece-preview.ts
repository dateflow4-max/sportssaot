import { SHOP } from "../custom/shop.config";
import type { PagePiece } from "./piece.functions";

// A piece's link preview line, apart from the page itself: the route's head
// reads it, and anything the route file imports ships with every page.

/** "Y2K Pit Crew Racing Jacket, size L, condition 8/10. One of one. US shipping included." */
export function previewLine(piece: PagePiece): string {
	const name = `${piece.era ? `${piece.era} ` : ""}${piece.title}`;
	const facts = [name, piece.size ? `size ${piece.size}` : null, piece.condition ? `condition ${piece.condition}` : null].filter(Boolean).join(", ");
	return `${facts}. One of one. ${SHOP.piece.shipping}`;
}
