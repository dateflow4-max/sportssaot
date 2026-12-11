import { Link } from "@tanstack/react-router";
import { CHECKOUT_SETTINGS } from "../../lib/checkout/settings";
import { CountryPicker } from "./CountryPicker";

type HeaderProps = {
	onCartOpen: () => void;
	cartCount: number;
	buyerCountry?: string;
	// dropship: the business's name (store.config.ts, else Whop's).
	storeName?: string;
};

// dropship: the store's nav font (loaded in __root.tsx), letter-spaced like a
// shop's: links on the left, the name in the middle, the cart on the right.
export const NAV_FONT =
	'"Poppins", system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif';

const navLink = {
	textDecoration: "none",
	color: "inherit",
	letterSpacing: "0.06em",
	whiteSpace: "nowrap",
} as const;

export function Header({ onCartOpen, cartCount, buyerCountry, storeName }: HeaderProps) {
	return (
		<header
			style={{
				display: "grid",
				gridTemplateColumns: "1fr auto 1fr",
				alignItems: "center",
				gap: "0.75rem",
				minHeight: "72px",
				padding: "0 clamp(1rem, 4vw, 2rem)",
				borderBottom: "1px solid var(--color-kit-line)",
				background: "var(--color-page)",
				color: "var(--color-page-fg)",
				fontFamily: NAV_FONT,
				fontSize: "clamp(13px, 3.4vw, 15px)",
			}}
		>
			{/* dropship: a phone keeps the name centered: only Track Order stays on the
			    left (the name goes home, and Contact is in the footer). */}
			<style>{"@media (max-width: 480px) { .hdr-wide { display: none; } }"}</style>
			<nav style={{ display: "flex", gap: "clamp(0.9rem, 3vw, 2rem)", alignItems: "center", minWidth: 0 }}>
				{/* dropship: the store sells one product on its home page, so there is no
				    Shop link: Home and the name both go home. Track Order opens /track. */}
				<Link to="/" style={navLink} className="hdr-wide">
					Home
				</Link>
				<Link to="/track" style={navLink}>
					Track Order
				</Link>
				<Link to="/pages/contact" style={navLink} className="hdr-wide">
					Contact
				</Link>
			</nav>
			{/* dropship: the business's name as the wordmark, centered, cut short
			    rather than wrapped. */}
			<Link
				to="/"
				style={{
					fontSize: "clamp(1.1rem, 4.6vw, 1.55rem)",
					fontWeight: 600,
					letterSpacing: "0.01em",
					textDecoration: "none",
					color: "inherit",
					maxWidth: "46vw",
					overflow: "hidden",
					textOverflow: "ellipsis",
					whiteSpace: "nowrap",
				}}
			>
				{storeName || "Store"}
			</Link>
			<div style={{ display: "flex", gap: "1rem", alignItems: "center", justifyContent: "flex-end" }}>
				{CHECKOUT_SETTINGS.adaptivePricing ? (
					<CountryPicker buyerCountry={buyerCountry} />
				) : null}
				{/* dropship: a bag icon with the item count, like a shop's. */}
				<button
					type="button"
					onClick={onCartOpen}
					aria-label={cartCount > 0 ? `Cart, ${cartCount} item${cartCount === 1 ? "" : "s"}` : "Cart"}
					style={{
						position: "relative",
						display: "grid",
						placeItems: "center",
						width: "40px",
						height: "40px",
						padding: 0,
						border: 0,
						background: "none",
						color: "inherit",
						cursor: "pointer",
					}}
				>
					<svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
						<path d="M5 8h14l-1 12H6L5 8Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
						<path d="M9 10V7a3 3 0 0 1 6 0v3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
					</svg>
					{cartCount > 0 ? (
						<span
							aria-hidden="true"
							style={{
								position: "absolute",
								top: "2px",
								right: 0,
								minWidth: "18px",
								height: "18px",
								padding: "0 5px",
								borderRadius: "9px",
								background: "var(--color-page-fg)",
								color: "var(--color-page)",
								fontSize: "11px",
								fontWeight: 600,
								lineHeight: "18px",
								textAlign: "center",
							}}
						>
							{cartCount}
						</span>
					) : null}
				</button>
			</div>
		</header>
	);
}
