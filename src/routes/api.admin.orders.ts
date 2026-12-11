import { createFileRoute } from "@tanstack/react-router";
import { handleOrders } from "../dropship/admin/actions.server";

// The Orders tab: Needs attention, Retry, tracking and Send waiting orders. Owner only.
export const Route = createFileRoute("/api/admin/orders")({
	server: {
		handlers: {
			POST: ({ request }) => handleOrders(request),
		},
	},
});
