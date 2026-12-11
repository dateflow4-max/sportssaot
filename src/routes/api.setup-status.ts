import { createFileRoute } from "@tanstack/react-router";
import { json } from "../dropship/http";
import { setupStatus } from "../dropship/setup-status.server";

// How far setup has got, as yes/no values only (setup-status.server.ts).
// An agent on the owner's computer reads it with curl. A plain ask may get
// an answer up to 30 seconds old; `?fresh=1` gets one made now (what `bun
// run status` and the terminal's Connect CJ ask).
export const Route = createFileRoute("/api/setup-status")({
	server: {
		handlers: {
			GET: async ({ request }) => json(await setupStatus(request)),
		},
	},
});
