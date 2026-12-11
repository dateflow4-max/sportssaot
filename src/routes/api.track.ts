import { createFileRoute } from "@tanstack/react-router";
import { bodyText, isRecord, json } from "../dropship/http";
import { lookUpOrder } from "../dropship/track.server";

// /track's lookup. The same 404 for every miss, whatever the reason.
const MISS = { error: "not_found" };

export const Route = createFileRoute("/api/track")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const raw = await bodyText(request, 4_000);
				let body: unknown = null;
				try {
					body = raw ? JSON.parse(raw) : null;
				} catch {
					body = null;
				}
				if (!isRecord(body)) return json(MISS, 404);
				const answer = await lookUpOrder(body.email, body.order);
				if (answer.kind === "found") return json(answer.order);
				if (answer.kind === "unavailable") {
					return json({ error: "unavailable" }, 503);
				}
				return json(MISS, 404);
			},
		},
	},
});
