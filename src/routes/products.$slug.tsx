// whop-storefront-overlay: 2 (keep this line: whop-app-new reads it)
import { createFileRoute, getRouteApi, notFound, useRouter } from "@tanstack/react-router";
import { tabTitle } from "../custom/store";
import { loadRack } from "../shop/rack.functions";
import { RackView } from "../shop/ui/Rack";
import { useWarmCheckout } from "../shop/warm-checkout";

// shop: a piece's own address (links, ads, the link preview) opens the rack
// with that piece in the product view. A product the rack doesn't show,
// like the $0 product Whop gives every website app, is not found.
const root = getRouteApi("__root__");

export const Route = createFileRoute("/products/$slug")({
	loader: async ({ params }) => {
		const data = await loadRack();
		const piece = data.pieces.find((entry) => entry.slug === params.slug || entry.id === params.slug);
		if (!piece && !data.unread) throw notFound();
		return { data, slug: piece?.slug ?? params.slug, title: piece?.title ?? null, image: piece?.front ?? null };
	},
	head: ({ loaderData }) => ({
		meta: [
			...tabTitle(loaderData?.title),
			...(loaderData?.image ? [{ property: "og:image", content: loaderData.image }] : []),
		],
	}),
	component: ProductPage,
	errorComponent: ProductLoadFailed,
});

function ProductPage() {
	useWarmCheckout();
	const { data, slug } = Route.useLoaderData();
	const storeName = root.useLoaderData()?.storeName || "Store";
	return <RackView data={data} storeName={storeName} openSlug={slug} />;
}

// A piece the store couldn't read right now is offered again, never shown
// as gone.
function ProductLoadFailed() {
	const router = useRouter();
	return (
		<div className="m-wrap" style={{ paddingBlock: "96px" }}>
			<p role="alert">
				This piece didn't load.{" "}
				<button type="button" className="m-btn m-btn-line" onClick={() => void router.invalidate()}>
					Try again
				</button>
			</p>
		</div>
	);
}
