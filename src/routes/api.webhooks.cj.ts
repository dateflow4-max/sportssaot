import { createFileRoute } from "@tanstack/react-router";
import { handleCjWebhook } from "../dropship/suppliers/cj/webhook.server";
import { json } from "../dropship/http";

// CJ's pushes: tracking (ORDER, LOGISTIC; acted on only with the store's
// own sender) and stock (STOCK). Always a 200, so CJ keeps the URL
// registered; only signed pushes are acted on.
export const Route = createFileRoute("/api/webhooks/cj")({
	server: {
		handlers: {
			POST: ({ request }) => handleCjWebhook(request),
			GET: () => json({ code: 200, result: "success", message: "ok" }),
		},
	},
});
