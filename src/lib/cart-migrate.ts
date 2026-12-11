import type { Amount } from "./checkout/order";
import { lineQuantity } from "./checkout/order";
import { isRecord } from "./checkout/shared";

// A line carries no price: checkout prices the cart again.
export type CartLine = {
	planId: string;
	title: string;
	quantity: number;
	image?: string;
	// dropship: one item's price as the page showed it, for the cart drawer
	// to show before (or without) a quote. Display only: checkout prices the
	// order itself.
	shown?: Amount;
	// shop: what the bag shows (color, size, pack). Display only:
	// checkout charges the plan.
	detail?: string;
	kind?: "top" | "bottom" | "layer";
	slug?: string;
	color?: string;
	size?: string;
};

const KINDS = ["top", "bottom", "layer"] as const;

function isKind(value: unknown): value is (typeof KINDS)[number] {
	return typeof value === "string" && (KINDS as readonly string[]).includes(value);
}

function text(line: Record<string, unknown>, key: "detail" | "slug" | "color" | "size"): Partial<CartLine> {
	const value = line[key];
	return typeof value === "string" && value ? { [key]: value.slice(0, 120) } : {};
}

export const CART_VERSION = 2;

// Version 1 lines also kept a price in cents, which nothing read. A saved
// quantity the cart could have written (a whole number) is held to the line
// rule (`lineQuantity`); any other drops the line.
export function migrateSavedCart(saved: unknown): { lines: CartLine[] } {
	const lines =
		isRecord(saved) && Array.isArray(saved.lines) ? saved.lines : [];
	return {
		lines: lines.flatMap((line): CartLine[] => {
			if (
				!isRecord(line) ||
				typeof line.planId !== "string" ||
				typeof line.title !== "string" ||
				typeof line.quantity !== "number" ||
				!Number.isInteger(line.quantity)
			) {
				return [];
			}
			const quantity = lineQuantity(line.quantity);
			if (quantity < 1) return [];
			return [
				{
					planId: line.planId,
					title: line.title,
					quantity,
					...(typeof line.image === "string" ? { image: line.image } : {}),
					...(isRecord(line.shown) && typeof line.shown.units === "number" && isRecord(line.shown.money)
						? { shown: line.shown as unknown as Amount }
						: {}),
					...(isKind(line.kind) ? { kind: line.kind } : {}),
					...text(line, "detail"),
					...text(line, "slug"),
					...text(line, "color"),
					...text(line, "size"),
				},
			];
		}),
	};
}
