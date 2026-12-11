import { useEffect, useState } from "react";
import { STORE_CONFIG } from "../../custom/store.config";
import { MoneyTab } from "./MoneyTab";
import { OrdersTab, useAttention } from "./OrdersTab";
import { SetupTab } from "./SetupTab";

// The hub's tabs. Each reads live when it opens, through the owner-gated
// /api/admin routes: Orders (time to tracking, Needs attention and every
// payment), Money (Whop's balance, and CJ's wallet when connected) and the
// optional supplier guide (Connect CJ or Whop Fulfillment, Whop's account
// banners and the agent prompt). Needs attention is rebuilt on every visit to /admin,
// whichever tab opens, so the Orders tab shows how many orders wait.
// Connect CJ and Add a product have their own pages.

// shop: orders first (the owner ships them, or a supplier does); the
// supplier guide (Connect CJ, Whop Fulfillment) is optional and last.
const ALL_TABS = [
	{ id: "orders", label: "Orders" },
	{ id: "money", label: "Money" },
	{ id: "setup", label: "Supplier" },
] as const;
const TABS = ALL_TABS.filter((entry) => entry.id !== "setup" || STORE_CONFIG.cjOption);

type TabId = (typeof ALL_TABS)[number]["id"];

function isTab(value: string): value is TabId {
	return TABS.some((entry) => entry.id === value);
}

export function AdminHub() {
	const [tab, setTab] = useState<TabId>("orders");
	// Rebuilt on every visit, whichever tab opens first.
	const attention = useAttention();
	const waiting = attention.report?.rows.length ?? 0;
	const late = attention.report?.rows.filter((row) => row.late).length ?? 0;
	// `#orders` and the like open that tab, so a link can point at it.
	useEffect(() => {
		const wanted = window.location.hash.replace(/^#/, "");
		if (isTab(wanted)) setTab(wanted);
	}, []);
	const choose = (id: TabId) => {
		setTab(id);
		try {
			window.history.replaceState(window.history.state, "", `#${id}`);
		} catch {
			// The tab still changes.
		}
	};
	return (
		<>
			<div className="ad-tabs" role="tablist" aria-label="Hub">
				{TABS.map((entry) => (
					<button
						key={entry.id}
						type="button"
						role="tab"
						id={`ad-tab-${entry.id}`}
						aria-selected={entry.id === tab}
						aria-controls={`ad-panel-${entry.id}`}
						className="ad-tab"
						onClick={() => choose(entry.id)}
					>
						{entry.label}
						{entry.id === "orders" && waiting > 0 ? (
							<span className="ad-count" data-tone={late > 0 ? "bad" : undefined}>
								{waiting}
								<span className="ad-visually-hidden"> waiting{late > 0 ? `, ${late} late` : ""}</span>
							</span>
						) : null}
					</button>
				))}
			</div>
			<div role="tabpanel" id={`ad-panel-${tab}`} aria-labelledby={`ad-tab-${tab}`} className="ad-panel">
				{tab === "setup" ? <SetupTab openOrders={() => choose("orders")} /> : null}
				{tab === "orders" ? <OrdersTab attention={attention} reload={attention.load} /> : null}
				{tab === "money" ? <MoneyTab /> : null}
			</div>
		</>
	);
}
