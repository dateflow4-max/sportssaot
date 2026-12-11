import { createFileRoute } from "@tanstack/react-router";
import { loadPolicyPage } from "../custom/policies/policy.functions";
import { PolicyView } from "../custom/policies/PolicyView";
import { tabTitle } from "../custom/store";

// The header's Contact link: the store's contact information, as on
// /policies/contact-information.
export const Route = createFileRoute("/pages/contact")({
	loader: () => loadPolicyPage({ data: "contact-information" }),
	// dropship: the store's name in the tab, as in the header.
	head: () => ({ meta: tabTitle("Contact") }),
	component: ContactPage,
});

function ContactPage() {
	return <PolicyView page={Route.useLoaderData()} />;
}
