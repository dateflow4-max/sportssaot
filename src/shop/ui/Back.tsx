import { Link, useRouter } from "@tanstack/react-router";

// The plain "Back" over a piece, on the rack and on the piece's own page: to
// the page before when the shopper came from this site, and otherwise (an
// ad, a shared link) to every piece, /collections/all, so they always have
// somewhere to go.

/** The page before this one, in this tab, is one of this site's. */
function cameFromHere(canGoBack: boolean): boolean {
	if (canGoBack) return true;
	try {
		return window.history.length > 1 && new URL(document.referrer).origin === window.location.origin;
	} catch {
		return false;
	}
}

export function BackLink(props: { className: string; "data-r"?: string; tabIndex?: number }) {
	const router = useRouter();
	return (
		<Link
			className={props.className}
			data-r={props["data-r"]}
			tabIndex={props.tabIndex}
			to="/collections/$label"
			params={{ label: "all" }}
			onClick={(event) => {
				if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
				if (!cameFromHere(router.history.canGoBack())) return;
				event.preventDefault();
				router.history.back();
			}}
		>
			<svg viewBox="0 0 12 12" aria-hidden="true">
				<path d="M11.5 6H1M5.5 1.5 1 6l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
			</svg>
			Back
		</Link>
	);
}
