import { createFileRoute } from "@tanstack/react-router";
import { handleRefund } from "../dropship/admin/actions.server";

// Refunds from the Orders tab. Owner only.
export const Route = createFileRoute("/api/admin/refund")({
	server: {
		handlers: {
			POST: ({ request }) => handleRefund(request),
		},
	},
});
