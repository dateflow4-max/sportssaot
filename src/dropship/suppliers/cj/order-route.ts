import type { LinePrice, OrderCheck, Submitted } from "../supplier";
import { chooseLine, type CjClient, CjError, type CjOrderLine, describeCjError, sameLine } from "./client";

// Routing a CJ order to a warehouse that has its stock, and Auto-pay's
// payment after it. The same steps run on the store's server (the order
// webhook, Retry, Retry all: supplier.server.ts) and in the owner's browser
// (Send waiting orders: send-waiting.ts), so this imports nothing
// server-only. The owner never picks a warehouse.
//
// With merchant logistics (shopLogisticsType 2) the shipping line picks the
// warehouse, and CJ's choice for a line can be one without the stock (Oct
// 17: the first real order, and a duster with a lint roller, intercepted as
// "Insufficient inventory"). So, while the order is CREATED, before CJ's
// cart: getOrderLogisticsInfo lists every line for the order with its
// postage and `hasStock`; the order's own line is kept when it has the
// stock, else it moves to the cheapest line that does (updateLogistics),
// and getOrderDetail is read again to confirm the move. A line whose postage
// is over the order's budget (what the buyer paid less CJ's product cost)
// is never picked. All of it seen working on CJ sandbox orders, Oct 17.

/** Moves a short order to a line that has the stock. Off, a short order waits out of CJ's cart with the line that would ship it. */
export const SWITCH_LINE_WHEN_SHORT: boolean = true;

const priced = (option: CjOrderLine): LinePrice => ({ line: option.name, postage: option.postage });

/**
 * Routes one CJ order still CREATED: keeps its line (`line`, the one it's
 * on now; null when CJ couldn't use the one asked for) when that ships it
 * from stock within `budget`, else, with `move`, moves it to the cheapest
 * line that does and reads it back. Throws only when the line list can't be
 * read; a move CJ refuses or doesn't answer is a `no_stock` with a note.
 */
export async function routeCjOrder(
	client: CjClient,
	orderCode: string,
	input: { line: string | null; budget: number | null; move: boolean },
): Promise<OrderCheck> {
	const choice = chooseLine(await client.orderLogistics(orderCode), input.line, input.budget);
	switch (choice.kind) {
		case "unknown":
			return { kind: "unknown" };
		case "keep":
			return { kind: "ok", line: choice.line.name, postage: choice.line.postage };
		case "no_stock":
			return { kind: "no_stock", line: choice.from?.name ?? input.line, other: null };
		case "over_budget":
			return {
				kind: "over_budget",
				line: choice.from?.name ?? input.line,
				stocked: choice.stocked.map(priced),
				budget: input.budget ?? 0,
			};
		case "switch":
			break;
	}
	const from = choice.from?.name ?? input.line;
	const to = choice.to;
	const short = (note?: string): OrderCheck => ({ kind: "no_stock", line: from, other: priced(to), ...(note ? { note } : {}) });
	if (!input.move || !SWITCH_LINE_WHEN_SHORT) return short();
	if (!to.id) return short("CJ's id for that line wasn't read whole");
	try {
		const moved = await client.updateLogistics({ id: to.id, orderCode, logisticsName: to.name });
		if (moved.refused.length > 0) return short(`CJ refused the move: ${moved.refused.join("; ")}`);
	} catch (failure) {
		// CJ moves only a CREATED order (in the cart it answers 1002).
		return short(`CJ didn't move it: ${describeCjError(failure)}`);
	}
	// Read back: getOrderLogisticsInfo marks no line as the order's, so the
	// order itself says which line it's on now.
	try {
		const detail = await client.getOrderDetail(orderCode);
		if (detail?.logisticName && !sameLine(detail.logisticName, to.name)) {
			return { kind: "no_stock", line: detail.logisticName, other: priced(to), note: `CJ still shows it on ${detail.logisticName}` };
		}
		return { kind: "switched", from, line: to.name, postage: to.postage, confirmed: Boolean(detail?.logisticName) };
	} catch {
		// CJ took the move without a refusal; the read only confirms it.
		return { kind: "switched", from, line: to.name, postage: to.postage, confirmed: false };
	}
}

/**
 * Auto-pay, for a CJ order in the cart: submits it (addCartConfirm). A
 * refusal ("(Hamilton, NJ, US) Insufficient inventory", seen Oct 17) leaves
 * it IN_CART and unpaid, with CJ's reasons. Refused: CJ itemizes it, or
 * answers a `result` other than 0, or a `successCount` of 0 (a clean
 * sandbox submit: 0 and 1; a refused one: 2 and 0). An empty shipment id
 * isn't a refusal: CJ's documented success has one.
 */
export async function submitCjOrder(client: CjClient, orderCode: string): Promise<Submitted> {
	const answer = await client.addCartConfirm([orderCode]);
	const itemized = answer.intercepted
		.filter((entry) => !entry.orderCode || entry.orderCode === orderCode)
		.flatMap((entry) => (entry.reasons.length > 0 ? entry.reasons : ["CJ held it back"]));
	const notTaken = (answer.result !== null && answer.result !== 0) || answer.successCount === 0;
	const refused =
		itemized.length > 0
			? itemized
			: notTaken
				? [`CJ didn't accept it for payment (result ${answer.result ?? "none"}, ${answer.successCount ?? "no"} accepted)`]
				: [];
	return { refused, payment: refused.length > 0 ? null : answer.shipment };
}

/**
 * Auto-pay: pays a submitted CJ order from the wallet, by its shipment
 * (saveGenerateParentOrder, then payBalanceV2, as run on sandbox orders Oct
 * 17), or, for one submitted earlier, by its own id (payBalance, UNTESTED).
 * When saveGenerateParentOrder leaves the order out (it names it in
 * `unMatchOrderCodes` or `interceptOrders`, or answers a `result` other
 * than 0), nothing is paid: it throws, and the order waits unpaid in MyCJ
 * under Awaiting Payment.
 */
export async function payCjOrder(client: CjClient, orderCode: string, shipment: string | null): Promise<void> {
	if (!shipment) {
		await client.payBalance(orderCode);
		return;
	}
	const parent = await client.saveGenerateParentOrder(shipment);
	const left = parent.unmatched.includes(orderCode) || parent.intercepted.includes(orderCode);
	if (left || (parent.result !== null && parent.result !== 0)) {
		throw new CjError({
			endpoint: "/shopping/order/saveGenerateParentOrder",
			status: 200,
			message: `CJ left order ${orderCode} out of the payment (${left ? "listed as not matched or intercepted" : `result ${parent.result}`}), so the wallet wasn't charged. It waits in MyCJ under Awaiting Payment: check it there, then pay or cancel it.`,
		});
	}
	await client.payBalanceV2(shipment, parent.payId);
}
