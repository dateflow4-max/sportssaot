import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "../../lib/request.server";

// The address the store is served at (its whop.site address or its own
// domain), so the link preview's picture has the full address apps need.
export const loadOrigin = createServerFn({ method: "GET" }).handler(
	async (): Promise<string> => new URL(getRequest().url).origin,
);
