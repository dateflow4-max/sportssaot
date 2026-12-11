import {
	BalanceElement,
	Balances,
	BreakdownElement,
	Wallet,
} from "@whop/elements-react";
import { useEffect, useState } from "react";
import { storeSendsOrders } from "../order-sender";
import { STORE_CONFIG } from "../../custom/store.config";
import { hubCall, useElementToken } from "./hub-client";
import { ElementTokenNote, HubElements } from "./HubElements";
import { MYCJ, PAY_IN_MYCJ, PAY_IN_MYCJ_WHOP_FULFILLMENT } from "./hub-shared";

// The Money tab: the store's Whop balance and what's pending or held, from
// Whop's own wallet elements (read-only token: `company:balance:read`), and
// CJ's wallet, which only the store's own sender's Auto-pay draws on by
// itself. Withdrawals stay on whop.com.

type CjWallet =
	| { state: "ok"; amount: number | null; frozen: number | null }
	| { state: "not_connected" | "expired" | "refused" | "unreachable" };

const CJ_WALLET_TEXT: Record<Exclude<CjWallet["state"], "ok">, string> = {
	not_connected: "CJ isn't connected yet.",
	expired: "The CJ connection expired. Reconnect CJ.",
	refused: "CJ refused the saved connection. Reconnect CJ.",
	unreachable: "CJ didn't answer the store just now.",
};

function usd(value: number | null): string {
	return value === null
		? "-"
		: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
}

function WhopBalance() {
	const { token, status } = useElementToken("money");
	if (!token) return <ElementTokenNote status={status} />;
	return (
		<HubElements>
			<Wallet accessToken={token.token} accountId={token.accountId}>
				<Balances accessToken={token.token}>
					{/* The chart would need a stats scope too; the total is enough here. */}
					<BalanceElement accessToken={token.token} hideChart />
					<BreakdownElement />
				</Balances>
			</Wallet>
		</HubElements>
	);
}

export function MoneyTab() {
	const [wallet, setWallet] = useState<CjWallet | null>(null);
	const [payMode, setPayMode] = useState<"pay_in_cj" | "auto_pay" | null>(null);
	useEffect(() => {
		// shop: CJ's wallet only with the CJ option on.
		if (!STORE_CONFIG.cjOption) return;
		void (async () => {
			const answer = await hubCall<{ cj: CjWallet; payMode?: "pay_in_cj" | "auto_pay" }>(
				"/api/admin/hub",
				{ action: "money" },
			);
			if (answer.ok && answer.value.cj) {
				setWallet(answer.value.cj);
				setPayMode(answer.value.payMode ?? null);
			} else setWallet({ state: "unreachable" });
		})();
	}, []);
	return (
		<>
			<section className="ad-card">
				<h2>Whop balance</h2>
				<p className="ad-hint">
					What buyers paid, less Whop's fees: available, pending (with the dates it clears)
					and any reserve. Withdraw on whop.com.
				</p>
				<WhopBalance />
			</section>
			{STORE_CONFIG.cjOption ? (
			<section className="ad-card">
				<h2>CJ wallet</h2>
				{wallet === null ? <p className="ad-hint">Checking...</p> : null}
				{wallet?.state === "ok" ? (
					<div className="ad-stats">
						<div className="ad-stat">
							<span className="ad-stat-label">Balance</span>
							<span className="ad-stat-value">{usd(wallet.amount)}</span>
						</div>
						<div className="ad-stat">
							<span className="ad-stat-label">On hold at CJ</span>
							<span className="ad-stat-value">{usd(wallet.frozen)}</span>
						</div>
					</div>
				) : null}
				{wallet && wallet.state !== "ok" ? (
					<p className="ad-status" data-tone="bad">
						{CJ_WALLET_TEXT[wallet.state]}
					</p>
				) : null}
				<p className="ad-hint" style={{ marginTop: 12 }}>
					{!storeSendsOrders()
						? `Whop Fulfillment sends your orders to CJ unpaid, and nothing pays CJ on its own. ${PAY_IN_MYCJ_WHOP_FULFILLMENT} This wallet works there too.`
						: payMode === "auto_pay"
							? "Auto-pay is on: CJ pays each order from this wallet as it arrives. Keep it funded, or orders wait under Needs attention."
							: `Pay in CJ is on: orders wait unpaid in CJ until you pay them. ${PAY_IN_MYCJ} The wallet is only used by Auto-pay.`}{" "}
					<a href={MYCJ.orders} target="_blank" rel="noreferrer">
						Open MyCJ orders
					</a>
				</p>
			</section>
			) : null}
		</>
	);
}
