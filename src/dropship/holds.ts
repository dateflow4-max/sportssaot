// Why a paid order waits in the owner hub's Needs attention, and what the
// owner does about it. Fixed text only: the hub's page shows these by code,
// so nothing from Whop or CJ is needed to explain a hold. Pure: fulfill.ts
// (server) and the hub's page (browser) both import it.

/** Why an order waits in the hub's Needs attention. */
export type HoldReason =
	| "outside_store"
	| "address_incomplete"
	| "country_not_served"
	| "phone_missing"
	| "unmapped_line"
	| "not_for_sale"
	| "mixed_shipping"
	| "quantity_too_large"
	| "payment_in_review"
	| "whop_key"
	| "whop_rejected"
	| "cj_not_connected"
	| "cj_token_expired"
	| "cj_auth"
	| "cj_balance"
	| "cj_product_unavailable"
	| "cj_out_of_stock"
	// Only shipping lines that would lose money on CJ's costs have the stock.
	| "cj_postage_over"
	| "cj_shipping_line"
	| "cj_quota"
	| "cj_rejected"
	// CJ has the order, but it was deleted or cancelled there while the
	// payment is still paid. Found by the hub, or set by Auto-pay when CJ
	// refused the order at payment and the store deleted it there.
	| "cancelled_at_cj"
	// Paid before `orderSenderSince` (order-sender.ts): the other sender's.
	| "before_switch";

/** Each reason's line in the hub's Needs attention list. */
export const HOLD_TITLE: Record<HoldReason, string> = {
	outside_store: "Ordered outside the store",
	address_incomplete: "Address incomplete",
	country_not_served: "Country not served",
	phone_missing: "No usable phone",
	unmapped_line: "Item not linked to CJ",
	not_for_sale: "Item not for sale in the store",
	mixed_shipping: "Items ship from different CJ warehouses",
	quantity_too_large: "Quantity too large for one CJ order",
	payment_in_review: "Payment disputed or in review",
	whop_key: "Whop refused the store's key",
	whop_rejected: "Whop refused a request",
	cj_not_connected: "CJ not connected",
	cj_token_expired: "CJ connection expired",
	cj_auth: "CJ refused the connection",
	cj_balance: "CJ wallet couldn't pay",
	cj_product_unavailable: "Delisted at CJ",
	cj_out_of_stock: "Out of stock at CJ",
	cj_postage_over: "Shipping costs more than this order brings in",
	cj_shipping_line: "CJ shipping line refused",
	cj_quota: "CJ's daily API points used up",
	cj_rejected: "CJ refused the order",
	cancelled_at_cj: "Cancelled at CJ",
	before_switch: "Paid before the switch",
};

/** What the owner does about each reason. */
export const HOLD_FIX: Record<HoldReason, string> = {
	outside_store:
		"This order didn't come through the store's own checkout (for example Whop's hosted checkout, a variant's purchase link, or a checkout on another site), so the store never checked its price or stock, and any phone on it didn't come from the store. It is never sent to CJ automatically. Check the payment, then refund it, or confirm the buyer's phone and send it from MyCJ by hand.",
	address_incomplete:
		"The delivery address is missing a name, street, city, state or ZIP. Contact the buyer, fix the address on the payment, then retry.",
	country_not_served:
		"The address is outside the countries this store ships to. Refund the buyer or arrange delivery yourself.",
	phone_missing:
		"The payment's phone number isn't one CJ accepts (6 to 32 digits). Ask the buyer for another, then send the order from MyCJ.",
	unmapped_line:
		"An item in this order isn't linked to a CJ product. Link it to CJ under Products, then retry. Nothing was sent, so the order never ships in part.",
	not_for_sale:
		"An item in this order is hidden or archived in the store, so the store's own checkout wouldn't have sold it. Check the payment: refund it, or, if you meant to sell that option, make it visible again and retry.",
	mixed_shipping:
		"The items in this order ship from different CJ warehouses or lines. Send it from MyCJ by hand, and keep add-ons on the hero's warehouse and line.",
	quantity_too_large:
		"The order asks CJ for more items than one order allows. Check it, then send it from MyCJ by hand.",
	payment_in_review:
		"The payment is disputed, partly refunded or in a buyer case. Settle that on Whop first, then retry if it should still ship.",
	whop_key:
		"Whop refused the store's own key. Redeploy the store; if it keeps happening, contact Whop support.",
	whop_rejected: "Whop refused a request the store made. Retry; if it keeps happening, check the store's logs.",
	cj_not_connected: "CJ isn't connected yet. Open Setup and connect CJ, then retry.",
	cj_token_expired: "The CJ connection expired. Reconnect CJ in Settings, then retry.",
	cj_auth:
		"CJ refused the saved connection (CJ revokes access after 30 idle days). Reconnect CJ in Settings, then retry.",
	cj_balance:
		"CJ couldn't take payment from the CJ wallet. Top it up or pay the order on MyCJ, or switch to Pay in CJ.",
	cj_product_unavailable:
		"CJ has delisted this product or option. Hide it in the store, refund or contact the buyer, and pick a replacement.",
	cj_out_of_stock:
		"CJ has no stock for an item in this order in a warehouse that ships it, so the store didn't pay it. If the order is still out of CJ's cart: when the detail says Retry moves it to another line, tap Retry (the store picks the warehouse); if not, retry once CJ restocks, or lower the store's stock, then refund or contact the buyer. If the detail says it's still in CJ's cart, CJ can't move it to another line any more: refund the buyer (the hub's refund deletes it at CJ).",
	cj_postage_over:
		"The only CJ shipping lines with the stock cost more than this order brings in (what the buyer paid, less CJ's price for the items), so the store kept it out of CJ's cart and didn't pay it. To ship it anyway at a loss, open it in MyCJ under Imported, change its shipping line to one the detail names if it isn't on one already (those have the stock), then pay it; or refund the buyer (the hub's refund deletes it at CJ).",
	cj_shipping_line:
		"CJ refused the shipping line or the destination. Check the product's CJ shipping line under Products, then retry.",
	cj_quota: "CJ's daily API points ran out. Retry tomorrow, or send the order from MyCJ.",
	cj_rejected: "CJ refused the order. The detail says why; fix it, then retry or send it from MyCJ.",
	cancelled_at_cj:
		"CJ has this order as deleted or cancelled, but the buyer's payment still stands. Refund the buyer, or place the order again on MyCJ by hand (the store won't send a second order with the same number).",
	before_switch:
		"This order was paid before you switched who sends orders, so the other sender may have sent it already. The store never sends it, deletes it or adds its tracking. Check it in MyCJ and finish it there by hand.",
};
