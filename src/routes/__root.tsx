import type { ReactNode } from "react";
import { useEffect } from "react";
import {
	createRootRoute,
	HeadContent,
	Outlet,
	Scripts,
	useRouterState,
} from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useCartStore } from "../lib/cart";
import { locatedOrUnknown } from "../lib/checkout/countries";
import { buyerCountry } from "../lib/checkout/order.server";
import { ORDER_COMPLETE_PATH } from "../lib/checkout/shared";
// dropship: the business's name in the header and footer.
import { loadStoreName } from "../custom/layout/store-name.functions";
import { loadOrigin } from "../custom/layout/link-preview.functions";
import { LINK_PREVIEW } from "../custom/link-preview";
// shop: the store's look, header, footer and bag.
import { FONT_PRELOADS, SHOP_STYLES } from "../shop/styles";
import { Bag } from "../shop/ui/Bag";
import { AnnouncementBar, ShopFooter, ShopHeader } from "../shop/ui/Chrome";
// This file replaces the one the scaffold generated, which is where the global
// stylesheet was imported: without this line Tailwind and the reset never load.
import styles from "../styles.css?url";
// shop: the store's colors (src/blueprint/theme.css), on every page, checkout
// included, as written there.
import themeCss from "../blueprint/theme.css?raw";

function RootDocument({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<HeadContent />
				<style>{themeCss}</style>
			</head>
			{/* Scripts belongs inside body: as a sibling of body the browser moves
			    it on parse, and the relocated nodes no longer match hydration. */}
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	);
}

// Read when the server renders the first page: Cloudflare places the buyer by
// IP, which doesn't change between pages, so navigating never reads it again.
const loadBuyerCountry = createServerFn({ method: "GET" }).handler(() => ({
	buyerCountry: buyerCountry() ?? null,
}));

function RootLayout() {
	const located = Route.useLoaderData();
	const cartOpen = useCartStore((state) => state.open);
	const openCart = useCartStore((state) => state.openCart);
	const closeCart = useCartStore((state) => state.closeCart);
	const cartCount = useCartStore((state) =>
		state.lines.reduce((total, line) => total + line.quantity, 0),
	);
	useEffect(() => {
		void useCartStore.persist.rehydrate();
	}, []);
	// Checkout and order confirmation draw their own header, and store links
	// there would pull the buyer away mid-purchase.
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const focused =
		pathname.startsWith("/checkout") ||
		pathname.startsWith(ORDER_COMPLETE_PATH);

	if (focused) return <Outlet />;

	return (
		<div
			className="dc"
			style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}
		>
			<style>{SHOP_STYLES}</style>
			<AnnouncementBar />
			<ShopHeader
				onCartOpen={openCart}
				cartCount={cartCount}
				storeName={located.storeName || "Store"}
			/>
			<main style={{ flex: 1 }}>
				<Outlet />
			</main>
			<ShopFooter storeName={located.storeName || "Store"} />
			<Bag open={cartOpen} onClose={closeCart} />
		</div>
	);
}

export const Route = createRootRoute({
	head: ({ loaderData }) => ({
		meta: [
			{ charSet: "utf-8" },
			{ content: "width=device-width, initial-scale=1", name: "viewport" },
			// dropship: the business's name, not "Store".
			{ title: loaderData?.storeName ?? "Store" },
			// dropship: the link preview (src/custom/link-preview.ts).
			{ property: "og:type", content: "website" },
			{ property: "og:site_name", content: loaderData?.storeName ?? "Store" },
			{ property: "og:title", content: loaderData?.storeName ?? "Store" },
			{ property: "og:description", content: LINK_PREVIEW.description },
			{ property: "og:image", content: `${loaderData?.origin ?? ""}${LINK_PREVIEW.image}` },
			{ name: "twitter:card", content: "summary_large_image" },
		],
		links: [
			{ rel: "stylesheet", href: styles },
			// shop: the storefront's fonts, served from the store (src/shop/styles.ts).
			...FONT_PRELOADS.map((href) => ({ rel: "preload", href, as: "font", type: "font/woff2", crossOrigin: "anonymous" as const })),
			// shop: the logo's mark as the tab and home-screen icon (public/brand/).
			{ rel: "icon", href: "/brand/favicon.svg", type: "image/svg+xml" },
			{ rel: "icon", href: "/brand/favicon-32.png", sizes: "32x32", type: "image/png" },
			{ rel: "apple-touch-icon", href: "/brand/apple-touch-icon.png" },
		],
	}),
	// dropship: the business's name, read once with the buyer's country.
	loader: async () => {
		const [located, storeName, origin] = await Promise.all([
			locatedOrUnknown(loadBuyerCountry()),
			loadStoreName().catch(() => null),
			loadOrigin().catch(() => null),
		]);
		return { ...located, storeName, origin };
	},
	staleTime: Number.POSITIVE_INFINITY,
	component: RootLayout,
	shellComponent: RootDocument,
});
