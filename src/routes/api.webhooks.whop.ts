import { createFileRoute } from "@tanstack/react-router";
import { handleWhopWebhook } from "../dropship/whop-webhook.server";

// Whop's order webhook. Fulfillment lives in src/dropship (fulfill.ts).
export const Route = createFileRoute("/api/webhooks/whop")({
	server: {
		handlers: {
			POST: ({ request }) => handleWhopWebhook(request),
		},
	},
});
