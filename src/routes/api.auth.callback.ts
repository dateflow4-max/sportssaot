import { createFileRoute } from "@tanstack/react-router";
import { finishSignIn } from "../dropship/admin/sign-in.server";

// Whop sends the owner back here. Only the store's owner gets a session.
export const Route = createFileRoute("/api/auth/callback")({
	server: {
		handlers: {
			GET: ({ request }) => finishSignIn(request),
		},
	},
});
