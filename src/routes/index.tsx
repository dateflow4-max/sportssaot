import { createFileRoute, getRouteApi, useNavigate, useRouter } from "@tanstack/react-router";
import { LINK_PREVIEW } from "../custom/link-preview";
import { tabTitle } from "../custom/store";
import { loadRack } from "../shop/rack.functions";
import { RackView } from "../shop/ui/Rack";
import { useWarmCheckout } from "../shop/warm-checkout";

// The store's home page: the rack (src/shop/ui/Rack.tsx). Its pieces come
// from the store's Whop catalog on every visit (src/shop/rack.functions.ts);
// the words from src/custom/shop.config.ts. `?piece=<slug>` opens a piece,
// so the back button closes it again.
const root = getRouteApi("__root__");

export const Route = createFileRoute("/")({
	validateSearch: (search: Record<string, unknown>): { piece?: string } =>
		typeof search.piece === "string" && search.piece ? { piece: search.piece.slice(0, 120) } : {},
	loaderDeps: () => ({}),
	staleTime: 30_000,
	loader: () => loadRack(),
	head: () => ({
		meta: [
			...tabTitle(null),
			{ name: "description", content: LINK_PREVIEW.description },
		],
	}),
	component: HomeRoute,
	errorComponent: HomeLoadFailed,
});

function HomeRoute() {
	useWarmCheckout();
	const data = Route.useLoaderData();
	const { piece } = Route.useSearch();
	const storeName = root.useLoaderData()?.storeName || "Store";
	const navigate = useNavigate();
	return (
		<RackView
			data={data}
			storeName={storeName}
			openSlug={piece ?? null}
			onOpenSlug={(slug, swapped) => {
				if ((slug ?? null) === (piece ?? null)) return;
				void navigate({ to: "/", search: slug ? { piece: slug } : {}, replace: swapped, resetScroll: false });
			}}
		/>
	);
}

// A catalog Whop didn't answer in time is offered again, never shown as a
// store with no pieces.
function HomeLoadFailed() {
	const router = useRouter();
	return (
		<div className="m-wrap" style={{ paddingBlock: "96px" }}>
			<p role="alert">
				This store didn't load.{" "}
				<button type="button" className="m-btn m-btn-line" onClick={() => void router.invalidate()}>
					Try again
				</button>
			</p>
		</div>
	);
}
