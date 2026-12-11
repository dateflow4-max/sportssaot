import { Link } from "@tanstack/react-router";
import { NAV_FONT } from "./Header";

const footerLinks = [
	// dropship: tracking first, and every policy page the store has.
	{ label: "Track your order", to: "/track" },
	{ label: "Refund policy", to: "/policies/refund-policy" },
	{ label: "Privacy policy", to: "/policies/privacy-policy" },
	{ label: "Shipping policy", to: "/policies/shipping-policy" },
	{ label: "Terms of service", to: "/policies/terms-of-service" },
	{ label: "Contact", to: "/policies/contact-information" },
];

// dropship: the store owner's way in to the hub at /admin, small and last.
// It's the owner's Sign in with Whop; buyers never need an account.
const ownerLink = { label: "Owner sign-in", to: "/admin" } as const;

// dropship: the business's name.
export function Footer({ storeName }: { storeName?: string } = {}) {
	return (
		<footer
			style={{
				marginTop: "auto",
				padding: "2rem",
				borderTop: "1px solid var(--color-kit-line)",
				display: "flex",
				flexWrap: "wrap",
				gap: "1rem",
				justifyContent: "center",
				// dropship: the header's font.
				fontFamily: NAV_FONT,
				fontSize: "14px",
				letterSpacing: "0.02em",
			}}
		>
			<span style={{ fontWeight: 600, flexBasis: "100%", textAlign: "center" }}>
				{storeName || "Store"}
			</span>
			{footerLinks.map((link) => (
				<Link
					key={link.to}
					to={link.to}
					style={{ textDecoration: "none", color: "inherit" }}
				>
					{link.label}
				</Link>
			))}
			<Link
				to={ownerLink.to}
				title="For the store's owner. Shoppers don't need an account."
				style={{ textDecoration: "none", color: "inherit" }}
			>
				{ownerLink.label}
			</Link>
		</footer>
	);
}
