import { preloadHints } from "@whop/elements";
import { useEffect } from "react";
import { ENVIRONMENT } from "../lib/checkout/environment";
import { CHECKOUT_SETTINGS } from "../lib/checkout/settings";

// The checkout's payment scripts and connections (Whop's preloadHints) for
// the pages a shopper buys from: the rack and a piece's own page. Not in
// their first load, where they would take a phone's bandwidth from the
// page's own photos and scripts, but 2 seconds after the page has loaded,
// so they are ready by the time someone taps Buy it now. A timer, since iOS
// Safari has no requestIdleCallback. The checkout page puts its own in its
// head (src/routes/checkout.$planId.tsx).

const AFTER_LOAD_MS = 2000;

let warmed = false;

function warm(): void {
	if (warmed) return;
	warmed = true;
	for (const hint of preloadHints({ environment: ENVIRONMENT })) {
		if (document.head.querySelector(`link[rel="${hint.rel}"][href="${hint.href}"]`)) continue;
		const link = document.createElement("link");
		link.rel = hint.rel;
		link.href = hint.href;
		if (hint.as) link.as = hint.as;
		if (hint.crossOrigin) link.crossOrigin = hint.crossOrigin;
		document.head.append(link);
	}
}

export function useWarmCheckout(): void {
	useEffect(() => {
		if (warmed || CHECKOUT_SETTINGS.requireTermsAgreement) return;
		let timer = 0;
		const later = () => {
			timer = window.setTimeout(warm, AFTER_LOAD_MS);
		};
		if (document.readyState === "complete") later();
		else window.addEventListener("load", later, { once: true });
		return () => {
			window.removeEventListener("load", later);
			window.clearTimeout(timer);
		};
	}, []);
}
