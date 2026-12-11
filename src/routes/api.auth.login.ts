import { createFileRoute } from "@tanstack/react-router";
import { startSignIn } from "../dropship/admin/sign-in.server";

// Sign in with Whop for the owner hub: off to Whop with PKCE and a nonce.
export const Route = createFileRoute("/api/auth/login")({
	server: {
		handlers: {
			GET: ({ request }) => startSignIn(request),
		},
	},
});
