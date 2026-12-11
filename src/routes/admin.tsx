import { createFileRoute, Outlet, useRouterState } from "@tanstack/react-router";
import {
	AdminFrame,
	GateUnavailableCard,
	NotOwnerCard,
	SignInCard,
} from "../dropship/admin/AdminFrame";
import { tabTitle } from "../custom/store";
import { loadAdminGate } from "../dropship/admin/admin.functions";
import { signInError } from "../dropship/admin/shared";

// The owner hub. The gate runs on the server for every visit
// (src/dropship/admin/gate.server.ts): Sign in with Whop, the token checked
// with Whop each time, and the store's owner only. A Whop account that
// isn't the owner's (signed in, or turned away by the sign-in with
// `?signin=not_owner`) gets only a card saying so, with a way to sign out
// and use another account. `?signin=` carries a fixed code from a sign-in
// that didn't finish.
export const Route = createFileRoute("/admin")({
	validateSearch: (search: Record<string, unknown>): { signin?: string } =>
		typeof search.signin === "string" && search.signin.length <= 20
			? { signin: search.signin }
			: {},
	loader: () => loadAdminGate(),
	head: () => ({
		// dropship: the store's name in the tab, as in the header.
		meta: [...tabTitle("Store admin"), { name: "robots", content: "noindex" }],
	}),
	component: AdminLayout,
});

function AdminLayout() {
	const gate = Route.useLoaderData();
	const { signin } = Route.useSearch();
	const here = useRouterState({ select: (state) => state.location.href });
	const path = useRouterState({ select: (state) => state.location.pathname });
	if (gate.state === "unavailable") return <GateUnavailableCard />;
	if (gate.state === "not_owner" || (gate.state === "signed_out" && signin === "not_owner")) {
		return <NotOwnerCard returnTo={path} />;
	}
	if (gate.state !== "owner" && !gate.preview) {
		return <SignInCard returnTo={here} error={signInError(signin)} />;
	}
	return (
		<AdminFrame preview={gate.state !== "owner"} name={gate.name}>
			<Outlet />
		</AdminFrame>
	);
}
