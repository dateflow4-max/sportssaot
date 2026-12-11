import { createFileRoute } from "@tanstack/react-router";
import { AboutView } from "../custom/policies/PolicyView";
import { tabTitle } from "../custom/store";

export const Route = createFileRoute("/pages/about-us")({
	// dropship: the store's name in the tab, as in the header.
	head: () => ({ meta: tabTitle("About us") }),
	component: AboutView,
});
