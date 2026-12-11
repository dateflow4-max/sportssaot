import { createServerFn } from "@tanstack/react-start";
import { appendResponseHeader, getRequest } from "../../lib/request.server";
import { adminSession } from "./gate.server";

export type AdminGate = {
	/**
	 * signed_out: the sign-in card. owner: the hub. not_owner: signed in with
	 * a Whop account that doesn't own the store; the page says so and offers
	 * to sign out and use another account, and shows nothing else.
	 * unavailable: Whop couldn't be asked who this is; the page offers to try
	 * again.
	 */
	state: "signed_out" | "owner" | "not_owner" | "unavailable";
	/** The signed-in owner's Whop username or name, to show who's signed in. */
	name: string | null;
	/**
	 * Only under `vite dev`, for a visitor who isn't signed in: shows the hub's
	 * pages without data, so they can be worked on locally (Sign in with Whop
	 * needs the store's real address). Every /api/admin action still answers
	 * 404 to them. Production never sets it.
	 */
	preview: boolean;
};

// The /admin layout's gate, run on the server for every page load and every
// navigation (gate.server.ts checks the token with Whop each time). A
// signed-in visitor who isn't the owner gets only a card saying this Whop
// account doesn't own the store, with no store data; every /api/admin call
// still answers them 404 (gate.server.ts `ownerOnly`).
export const loadAdminGate = createServerFn({ method: "GET" }).handler(
	async (): Promise<AdminGate> => {
		const { session, cookies } = await adminSession(getRequest());
		for (const cookie of cookies) appendResponseHeader("set-cookie", cookie);
		if (session.state === "not_owner") {
			return { state: "not_owner", name: null, preview: false };
		}
		if (session.state === "owner") {
			return { state: "owner", name: session.name, preview: false };
		}
		return {
			state: session.state,
			name: null,
			preview: import.meta.env.DEV && session.state === "signed_out",
		};
	},
);
