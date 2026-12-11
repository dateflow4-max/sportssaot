import { createFileRoute } from "@tanstack/react-router";
import { handleImport } from "../dropship/admin/actions.server";

// The paste-a-link importer, one step per call. Owner only.
export const Route = createFileRoute("/api/admin/import")({
	server: {
		handlers: {
			POST: ({ request }) => handleImport(request),
		},
	},
});
