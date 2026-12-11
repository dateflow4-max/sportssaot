import { createFileRoute } from "@tanstack/react-router";
import { handleHub } from "../dropship/admin/actions.server";

// The Setup and Money tabs, and the Whop element tokens. Owner only.
export const Route = createFileRoute("/api/admin/hub")({
	server: {
		handlers: {
			POST: ({ request }) => handleHub(request),
		},
	},
});
