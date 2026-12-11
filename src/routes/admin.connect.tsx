import { createFileRoute, redirect } from "@tanstack/react-router";
import { STORE_CONFIG } from "../custom/store.config";
import { tabTitle } from "../custom/store";
import { ConnectForm } from "../dropship/admin/ConnectForm";

// shop: only with the CJ option on (store.config.ts `cjOption`).
export const Route = createFileRoute("/admin/connect")({
	beforeLoad: () => {
		if (!STORE_CONFIG.cjOption) throw redirect({ to: "/admin" });
	},
	// dropship: the store's name in the tab, as in the header.
	head: () => ({ meta: tabTitle("Connect CJ") }),
	component: ConnectForm,
});
