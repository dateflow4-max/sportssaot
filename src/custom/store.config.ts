// The store's own settings: the words and colors buyers see. Edit freely.
//
// This file is public: it ships in the site's source archive and its text
// is in every page. Never put costs, supplier product ids, keys or anyone's
// personal details in it. Prices, stock and products come from the store's Whop
// catalog at runtime, never from here. The storefront's own words and page
// photos (hero, reviews, the set offer, socials) are in shop.config.ts.
//
// Every claim here must be true. No countdown timers, no "only today"
// sales, no invented former prices and no reviews the store didn't get:
// they are deceptive under US rules, and they turn buyers into disputes.

import { BRAND } from "../blueprint/brand";
import type { OrderSender } from "../dropship/order-sender";
import type { ThemeName } from "./home/theme";
import type { SupplierId } from "../dropship/suppliers/supplier";

// Keep it honest: buyers dispute orders that arrive later than promised. The
// order page, /track and the shipping policy show it; keep it in line with
// the promises in shop.config.ts (`promises`).
const DELIVERY_ESTIMATE = "Every piece ships in 1 to 2 business days and usually arrives 3 to 5 business days after that.";

export const STORE_CONFIG = {
	// The store's name: the header, footer, checkout and order pages, and the
	// browser tab (on the live store Whop shows the app's name there instead:
	// name the app the same on whop.com). Set it in src/blueprint/brand.ts
	// (`name`). Empty: the Whop business's name.
	name: BRAND.name,
	// The logo: `mark` is SVG shapes drawn in a 100 by 100 box (the header,
	// footer and checkout draw it in the text color), shown beside the name;
	// `lowercase` sets the name in lower case. public/brand/ holds the same
	// mark as the favicon, the home-screen icon and the 1024 px icon Whop
	// uses for the app and the business (AGENTS.md, "Make it yours"). An
	// empty `mark` shows the name alone.
	logo: {
		mark: '<circle cx="50" cy="51" r="31" fill="none" stroke="currentColor" stroke-width="5"/><path d="M43 37a7 7 0 1 1 7 7v5l20 17H30l20-17" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>',
		lowercase: true,
		// A two-word name sets on two lines in the header and footer.
		stacked: true,
	},
	// Not used by the storefront: each product's line comes from Whop.
	headline: "",
	// The checkout and order pages' colors and fonts: "maren", the
	// storefront's own (src/shop/styles.ts), or "neutral". home/theme.ts
	// holds them.
	theme: "maren" as ThemeName,
	// Buttons, links and highlights. Empty: the theme's own color. A hex
	// color (src/blueprint/brand.ts `colors.accent`) replaces it.
	accentColor: BRAND.colors.accent,
	deliveryEstimate: DELIVERY_ESTIMATE,
	// The most days after payment an order takes to leave the supplier, with
	// its tracking number. The owner hub marks an order with no tracking by
	// then as late. The US mail-order rule: ship within the time the store
	// states (30 days if it states none), or tell the buyer and offer a
	// refund. Keep it in line with the delivery estimate above.
	shipWithinDays: 2,
	// Where buyers write with questions about an order: set it in
	// src/blueprint/brand.ts (`supportEmail`). Replace it before taking
	// orders. An address at example.com is treated as unset and never shown
	// to buyers.
	supportEmail: BRAND.supportEmail,
	// Shown on the home page. Keep it in line with the refund policy the store
	// publishes in Whop.
	guarantee: {
		title: "Returns within 14 days if it isn't as described.",
		body: "Every piece is measured flat and graded before it goes on the rack. If yours arrives different from its listing (size, measurements or condition), email us your order number within 14 days of delivery and send it back for a full refund. Each piece is one of one, so there are no exchanges.",
	},
	// Two or three short, true claims in a bar at the top of the home page,
	// repeated once mid-page. It scrolls, and stands still for buyers who
	// ask their device for less motion. Empty: no bar.
	announcement: [] as string[],

	// The built-in CJ Dropshipping option. false: nothing about CJ shows
	// anywhere (no CJ pages, tabs or lines in the owner hub); the store sells
	// its Whop products and the owner ships them. The owner's agent turns it
	// on when the owner wants CJ with their own CJ account (AGENTS.md,
	// "Connect a supplier").
	cjOption: false,
	// Who would ship mapped options: "cj". SUPPLIERS.md says how to add
	// another supplier.
	supplier: "cj" as SupplierId,
	// Who sends paid orders to the supplier. "store": the store's built-in
	// sender, the blueprint's setting: it sends each paid order to CJ, adds
	// the tracking, and can auto-pay from a funded CJ wallet.
	// "whop-fulfillment": an option for owners who already use Whop's
	// Whop Fulfillment app, which then sends the orders, and the store sends
	// nothing. Exactly one sender: AGENTS.md, "Exactly one sender".
	orderSender: "store" as OrderSender,
	// The day the sender above took over, as YYYY-MM-DD (US Eastern). The
	// store never sends, deletes or adds tracking for a paid order from
	// before it: the hub lists those as "Paid before the switch". Change it
	// to today's date whenever you switch orderSender (AGENTS.md, "Exactly
	// one sender": drain the current sender first).
	orderSenderSince: "2026-10-16",

	// The pack rows on the product page. Savings are worked out against the
	// single's price times the pack size, never a made-up compare-at price.
	bundles: {
		title: "Bundle and save",
		// The pack the product page opens on (its `pack` option's number):
		// 1, 2 or 3.
		preselect: 2,
	},
	// Show a variant's compare-at price (its strike-through price in Whop)
	// beside its price. Leave false unless the product really sold at that
	// price: an invented former price is deceptive (US FTC 16 CFR 233).
	compareAtPrices: false,
	// Card marks under the buy button. Keep only cards the checkout takes:
	// "visa", "mastercard", "amex", "discover". Add "paypal" only once
	// PayPal shows on the store's own checkout page (Whop offers it per
	// account): the mark says it's paid there.
	paymentIcons: ["visa", "mastercard", "amex", "discover"],
	// The store's own questions, after the product's. `{support}` becomes the
	// support email (or "us" while it is unset), `{delivery}` the delivery
	// estimate and `{guarantee}` the guarantee above.
	faq: [
		{
			question: "When will it arrive?",
			answer:
				"{delivery} Your order leaves our supplier's warehouse once it's packed, and you can follow it with its tracking number.",
		},
		{
			question: "Can I return it?",
			answer:
				"{guarantee} The refund policy linked at the bottom of this page has the full terms.",
		},
		{
			question: "How do I track my order?",
			answer:
				"Open Track your order and enter the email you paid with and the order number from your receipt. Tracking appears there once your order ships. We don't send shipping emails.",
		},
		{
			question: "Where do you ship?",
			answer: "To addresses in the United States.",
		},
	],
	// The home page shows "Only N left" at or below this many.
	lowStockAt: 10,
	// How the home page finds its products in the Whop catalog. The importer
	// writes these labels, and a variant attribute named `packOption` whose
	// value starts with the number of units (`1`, `2 pack`, `3-Pack`).
	heroLabel: "hero",
	addOnLabel: "add-on",
	packOption: "pack",
	// Text for a policy page when the business hasn't published that policy
	// in Whop. A published one always wins. Empty: the page says the policy
	// isn't published yet.
	policyText: {
		"refund-policy": "",
		"privacy-policy": "",
		"terms-of-service": "",
		"shipping-policy": "",
	},
};
