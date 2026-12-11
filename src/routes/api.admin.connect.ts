import { createFileRoute } from "@tanstack/react-router";
import { handleConnect } from "../dropship/admin/actions.server";

// Connect CJ. Owner only.
export const Route = createFileRoute("/api/admin/connect")({
	server: {
		handlers: {
			POST: ({ request }) => handleConnect(request),
		},
	},
});
