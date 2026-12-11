import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { isPolicySlug, type PolicyPage } from "../home/types";
import { loadPolicy } from "../store.server";

// A policy page's content: the business's published Whop document first,
// then the store's own settings. Any other slug is a 404.
export const loadPolicyPage = createServerFn({ method: "GET" })
	.validator((slug: string): unknown => slug)
	.handler(async ({ data }): Promise<PolicyPage> => {
		if (typeof data !== "string" || !isPolicySlug(data)) throw notFound();
		return loadPolicy(data);
	});
