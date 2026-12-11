// whop-storefront-overlay: 2 (keep this line: whop-app-new reads it)
import { createFileRoute } from "@tanstack/react-router";
import { SHOP } from "../custom/shop.config";
import { tabTitle } from "../custom/store";
import { loadShop } from "../shop/catalog.functions";
import { AllPieces } from "../shop/ui/AllPieces";

// shop: every piece as a grid (src/shop/ui/AllPieces.tsx), whatever the
// label in the address: the header's Products link opens /collections/all.
// Each card opens the piece's own page.
export const Route = createFileRoute("/collections/$label")({
	loader: () => loadShop(),
	head: () => ({ meta: tabTitle(SHOP.products.title) }),
	component: CollectionPage,
});

function CollectionPage() {
	return <AllPieces catalog={Route.useLoaderData()} />;
}
