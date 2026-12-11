import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "../lib/request.server";
import { SHOP } from "../custom/shop.config";
import { sameOrigin } from "../dropship/admin/gate.server";
import { logFailure } from "../lib/checkout/order.handlers";
import { storefrontAccountId, whopClient } from "../whop.server";

// The home page's email signup. It saves the email as a `lead` event on the
// store's Whop business (the owner sees it on whop.com, Dashboard, Events,
// and can build an audience from it) and answers with the welcome code from
// src/custom/shop.config.ts. Whop's Leads API needs a Whop user, which a
// shopper who only typed an email doesn't have, so an event is the record.
//
// Nothing is emailed: sending newsletters is the owner's own email tool
// (AGENTS.md, "Email signups").

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

export type SignupAnswer = { ok: true; code: string } | { ok: false; reason: "email" | "failed" };

export const signUp = createServerFn({ method: "POST" })
	.validator((input: unknown): { email: string; page: string | null } => {
		const read = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
		return {
			email: typeof read.email === "string" ? read.email.trim().slice(0, 254) : "",
			page: typeof read.page === "string" ? read.page.slice(0, 500) : null,
		};
	})
	.handler(async ({ data }): Promise<SignupAnswer> => {
		if (!EMAIL.test(data.email)) return { ok: false, reason: "email" };
		const request = getRequest();
		if (!sameOrigin(request)) return { ok: false, reason: "failed" };
		const own = new URL(request.url).origin;
		const page = data.page && data.page.startsWith(own) ? data.page : own;
		// `bun run dev` with no Whop login has no business to save to.
		if (import.meta.env.DEV && !process.env.WHOP_ACCOUNT_ID) return { ok: true, code: SHOP.signup.code };
		try {
			await whopClient({ timeoutInSeconds: 8, maxRetries: 1 }).events.create({
				account_id: storefrontAccountId(),
				event_name: "lead",
				action_source: "website",
				url: page,
				user: { email: data.email },
			});
		} catch (failure) {
			logFailure("Saving an email signup", failure);
			return { ok: false, reason: "failed" };
		}
		return { ok: true, code: SHOP.signup.code };
	});
