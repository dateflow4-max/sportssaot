import { isRecord } from "../../http";
import type { SupplierEvent, SupplierWebhook } from "../supplier";
import { cjSignature, sameSignature } from "./client";
import { cjOpenId } from "./connection.server";

// CJ's pushes to /api/webhooks/cj, read: ORDER and LOGISTIC (tracking) and
// STOCK. The store's side (answering, the deadline, adding tracking and
// stock in Whop) is the same for every supplier: supplier-webhook.server.ts,
// which adds tracking only while the store sends the orders itself.
//
// - Only a message whose `sign` header verifies is acted on: Base64 of
//   HMAC-SHA256 over the raw body, keyed by the account's openId
//   (CJ_OPEN_ID). Anything else is answered and ignored.
// - Every request gets a 200 within CJ's 3 seconds, CJ's registration probe
//   included: CJ registers the URL only if it answers 200, and a URL that
//   keeps failing is switched off by CJ. The work gets 2 of them.
//
// UNTESTED: no CJ push has reached a deployed store yet.

export const CJ_WEBHOOK_PATH = "/api/webhooks/cj";

function strings(value: unknown): string[] {
	return Array.isArray(value)
		? value.flatMap((entry) => (typeof entry === "string" ? [entry] : []))
		: [];
}

function tracking(type: "LOGISTIC" | "ORDER", params: Record<string, unknown>): SupplierEvent {
	const trackingNumber = type === "LOGISTIC" ? params.trackingNumber : params.trackNumber;
	if (typeof trackingNumber !== "string" || !trackingNumber.trim()) {
		return { kind: "no_tracking", topic: type };
	}
	const orderNumbers =
		type === "LOGISTIC"
			? strings(params.storeOrderNumbers)
			: strings([params.orderNumber ?? params.orderNum]);
	return {
		kind: "tracking",
		topic: type,
		trackingNumber: trackingNumber.trim(),
		orderNumbers: [...new Set(orderNumbers)],
	};
}

// STOCK: { params: { <vid>: [{ countryCode, storageNum }, ...] } }.
function stock(params: Record<string, unknown>): SupplierEvent {
	const counts = new Map<string, Map<string, number>>();
	for (const [vid, entries] of Object.entries(params)) {
		if (!Array.isArray(entries)) continue;
		const byCountry = new Map<string, number>();
		for (const entry of entries) {
			if (!isRecord(entry) || typeof entry.countryCode !== "string") continue;
			const count = Number(entry.storageNum);
			if (!Number.isFinite(count) || count < 0) continue;
			byCountry.set(
				entry.countryCode.toUpperCase(),
				(byCountry.get(entry.countryCode.toUpperCase()) ?? 0) + count,
			);
		}
		counts.set(vid, byCountry);
	}
	return { kind: "stock", topic: "STOCK", counts };
}

export const cjWebhook: SupplierWebhook = {
	path: CJ_WEBHOOK_PATH,
	answer: { code: 200, result: "success", message: "ok" },
	bodyLimit: 256_000,
	deadlineMs: 2_000,
	async verify(request, rawBody) {
		const openId = cjOpenId();
		const sign = request.headers.get("sign");
		if (!openId || !sign) return false;
		if (!sameSignature(await cjSignature(openId, rawBody), sign.trim())) {
			console.error("[dropship] A CJ webhook push failed its signature check and was ignored.");
			return false;
		}
		return true;
	},
	parse(message) {
		const params = isRecord(message.params) ? message.params : {};
		switch (message.type) {
			case "LOGISTIC":
			case "ORDER":
				return tracking(message.type, params);
			case "STOCK":
				return stock(params);
			default:
				// PRODUCT, VARIANT, MAKEUP and the rest: the hub's backstop and
				// stock audit read them from CJ. TODO(M5): hide a variant whose CJ
				// product or variant is deleted.
				return { kind: "ignored", topic: String(message.type) };
		}
	},
};
