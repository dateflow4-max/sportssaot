import { createFileRoute } from "@tanstack/react-router";
import { signOut } from "../dropship/admin/sign-in.server";

// Signs the owner out of the hub. POST with JSON from the store's own page.
export const Route = createFileRoute("/api/auth/logout")({
	server: {
		handlers: {
			POST: ({ request }) => signOut(request),
		},
	},
});
