import { createFileRoute, redirect } from "@tanstack/react-router";
import { STORE_CONFIG } from "../custom/store.config";
import { tabTitle } from "../custom/store";
import { ImportForm } from "../dropship/admin/ImportForm";

// `?link=` prefills the form, so an agent can hand the owner a ready link.
// The link is a product page, never anything about a buyer.
// shop: only with the CJ option on (store.config.ts `cjOption`).
export const Route = createFileRoute("/admin/import")({
	beforeLoad: () => {
		if (!STORE_CONFIG.cjOption) throw redirect({ to: "/admin" });
	},
	validateSearch: (search: Record<string, unknown>): { link?: string } =>
		typeof search.link === "string" && search.link.length <= 2_000
			? { link: search.link }
			: {},
	// dropship: the store's name in the tab, as in the header.
	head: () => ({ meta: tabTitle("Import from CJ") }),
	component: ImportRoute,
});

function ImportRoute() {
	const { link } = Route.useSearch();
	return <ImportForm initialLink={link ?? ""} />;
}
