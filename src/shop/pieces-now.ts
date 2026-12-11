import { loadPieces, type PiecesData } from "./piece.functions";

// The pieces a piece page swaps between, read once in the browser and kept
// 30 seconds (as the catalog is), so tapping a piece under the buy box swaps
// it in at once instead of reading Whop again. The server reads them fresh
// for every page it draws.

const KEEP_MS = 30_000;
let kept: { at: number; data: Promise<PiecesData> } | null = null;

export function piecesNow(): Promise<PiecesData> {
	if (typeof window === "undefined") return loadPieces();
	if (!kept || Date.now() - kept.at > KEEP_MS) {
		const data = loadPieces();
		const forget = () => {
			if (kept?.data === data) kept = null;
		};
		data.then((read) => (read.unread ? forget() : undefined), forget);
		kept = { at: Date.now(), data };
	}
	return kept.data;
}

/** The pieces the server drew the page with become the browser's copy. */
export function keepPieces(data: PiecesData): void {
	if (typeof window === "undefined" || data.unread || kept) return;
	kept = { at: Date.now(), data: Promise.resolve(data) };
}
