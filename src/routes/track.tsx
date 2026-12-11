import { createFileRoute } from "@tanstack/react-router";
import { tabTitle } from "../custom/store";
import { TrackPage } from "../dropship/TrackPage";

// Order tracking by email and order number (src/dropship/TrackPage.tsx).
export const Route = createFileRoute("/track")({
	head: () => ({
		// dropship: the store's name in the tab, as in the header.
		meta: [...tabTitle("Track your order"), { name: "robots", content: "noindex" }],
	}),
	component: TrackPage,
});
