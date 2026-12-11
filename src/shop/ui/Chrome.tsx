import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { SHOP } from "../../custom/shop.config";
import { STORE_CONFIG } from "../../custom/store.config";

// The storefront's announcement bar, header and footer. Nothing here links
// to /admin: the owner reaches it by its address.

export function AnnouncementBar() {
	const claims = STORE_CONFIG.announcement;
	if (claims.length === 0) return null;
	return (
		<div className="m-bar">
			{claims.map((claim) => (
				<span key={claim}>{claim}</span>
			))}
		</div>
	);
}

/** The store's logo: its mark (store.config.ts `logo`) beside its name. */
export function Lockup(props: { name: string }) {
	const { mark, lowercase, stacked } = STORE_CONFIG.logo;
	const name = lowercase ? props.name.toLowerCase() : props.name;
	return (
		<span className="m-lockup">
			{mark.trim() ? <svg className="m-mark" viewBox="18 19 64 64" fill="currentColor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: mark }} /> : null}
			{/* shop: a two-word name sets on two lines, like a hang tag */}
			<span>{stacked ? name.replace(" ", "\n") : name}</span>
		</span>
	);
}

function MenuIcon(props: { open: boolean }) {
	return (
		<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
			{props.open ? <path d="M5 5l14 14M19 5L5 19" /> : <path d="M3 7h18M3 12h18M3 17h18" />}
		</svg>
	);
}

function NavLinks(props: { onPick?: () => void }) {
	return (
		<>
			{SHOP.nav.map((link) =>
				"params" in link ? (
					<Link key={link.label} to={link.to} params={link.params} onClick={props.onPick}>
						{link.label}
					</Link>
				) : (
					<Link key={link.label} to={link.to} onClick={props.onPick}>
						{link.label}
					</Link>
				),
			)}
		</>
	);
}

export function ShopHeader(props: {
	storeName: string;
	cartCount: number;
	onCartOpen: () => void;
}) {
	const [menu, setMenu] = useState(false);
	return (
		<header className="m-head">
			<div className="m-head-row">
				<button type="button" className="m-icon m-menu-btn" aria-expanded={menu} aria-label={menu ? "Close menu" : "Open menu"} onClick={() => setMenu(!menu)}>
					<MenuIcon open={menu} />
				</button>
				<nav className="m-nav" aria-label="Shop">
					<NavLinks />
				</nav>
				<Link to="/" className="m-brand" aria-label={`${props.storeName} home`} onClick={() => setMenu(false)}>
					<Lockup name={props.storeName} />
				</Link>
				<div className="m-actions">
					<button type="button" className="m-bag-btn" onClick={props.onCartOpen} aria-label={`Open bag, ${props.cartCount} items`}>
						Bag ({props.cartCount})
					</button>
				</div>
			</div>
			{menu ? (
				<nav className="m-mobile-nav" aria-label="Shop">
					<NavLinks onPick={() => setMenu(false)} />
				</nav>
			) : null}
		</header>
	);
}

const SOCIAL_NAMES = { instagram: "Instagram", tiktok: "TikTok", pinterest: "Pinterest" } as const;

export function ShopFooter(props: { storeName: string }) {
	const socials = Object.entries(SHOP.footer.socials).filter(([, href]) => href.trim());
	// shop: one row of links, the © line and the socials; nothing decorative.
	return (
		<footer className="m-foot">
			<nav className="m-foot-links" aria-label="Help">
				<Link to="/track">Track your order</Link>
				<a href="/policies/shipping-policy">Shipping</a>
				<a href="/policies/refund-policy">Returns</a>
				<Link to="/pages/about-us">About</Link>
				<Link to="/pages/contact">Contact</Link>
				<a href="/policies/privacy-policy">Privacy</a>
				<a href="/policies/terms-of-service">Terms</a>
			</nav>
			<div className="m-foot-base">
				<span>
					© {new Date().getFullYear()} {props.storeName}
				</span>
				<nav aria-label="Follow">
					{socials.map(([name, href]) => (
						<a key={name} href={href} target="_blank" rel="noreferrer">
							{SOCIAL_NAMES[name as keyof typeof SOCIAL_NAMES] ?? name}
						</a>
					))}
				</nav>
			</div>
		</footer>
	);
}
