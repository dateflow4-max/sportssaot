import { Dashboard, RequiredActionsElement } from "@whop/elements-react";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { cjProductPage, orderSender, packLineText, WHOP_FULFILLMENT_INSTALL_URL } from "../order-sender";
import { adminAnswer } from "./AdminFrame";
import { hubCall, useElementToken } from "./hub-client";
import { HubElements } from "./HubElements";
import {
	agentPrompt,
	type GuideId,
	type GuideStep,
	GUIDE_TITLE,
	MYCJ,
	type SetupId,
	type SetupItem,
	type SetupReport,
	setupGuide,
	setupText,
	setupTitle,
} from "./hub-shared";

// The Setup tab, read live on every visit (hub.server.ts `setupReport`):
// - The first-run guide (hub-shared.ts `setupGuide`): Connect CJ, add your
//   product, publish your policies, place your test order, its tracking
//   reaching Whop (the order went all the way through), each a check
//   once done, with exactly one highlighted next step and its button. With
//   Whop Fulfillment sending the orders, its own steps follow; the ones the
//   store can't check are the owner's ("manual") and never block.
// - Once every step is done: "Your store is ready to sell." and the daily
//   items, plus any line that needs a look.
// - Every check, folded away; Whop's own banners for the account (identity,
//   payouts); and the prompt the owner copies into Whop AI or any coding
//   agent.

const MARK: Record<SetupItem["state"], string> = { ok: "✓", todo: "!", unknown: "?", manual: "○" };

function dashboardHref(accountId: string | null): string {
	return accountId ? `https://whop.com/dashboard/${accountId}/` : "https://whop.com/dashboard";
}

function Fix(props: { id: SetupId; item: SetupItem; report: SetupReport }) {
	if (props.item.state === "ok") return null;
	switch (props.id) {
		case "cj_connected":
		case "cj_webhooks":
		case "order_webhook":
			return <Link to="/admin/connect">Open Connect CJ</Link>;
		case "hero_ready":
			return <Link to="/admin/import">Open Add a product</Link>;
		case "wf_install":
			return (
				<a href={WHOP_FULFILLMENT_INSTALL_URL} target="_blank" rel="noreferrer">
					Install Whop Fulfillment
				</a>
			);
		case "test_order":
			return <a href="/">Open the store</a>;
		case "wf_mapping":
			return props.item.lines?.length ? (
				<>
					<ul className="ad-list ad-mono" style={{ margin: "6px 0" }}>
						{props.item.lines.map((line) => (
							<li key={`${line.vid}:${line.units}:${line.option ?? ""}`}>
								{packLineText(line)}
								{line.sku ? null : (
									<>
										{" "}
										<a href={cjProductPage(line.pid, line.product)} target="_blank" rel="noreferrer">
											CJ link
										</a>
									</>
								)}
							</li>
						))}
					</ul>
					<a href={dashboardHref(props.report.accountId)} target="_blank" rel="noreferrer">
						Open your Whop dashboard
					</a>
				</>
			) : props.item.code === "no_product" ? (
				<Link to="/admin/import">Open Add a product</Link>
			) : null;
		case "cj_paid":
			return (
				<a href={MYCJ.orders} target="_blank" rel="noreferrer">
					Open MyCJ orders
				</a>
			);
		case "policies":
			return (
				<a href={dashboardHref(props.report.accountId)} target="_blank" rel="noreferrer">
					Open your Whop dashboard
				</a>
			);
		default:
			return null;
	}
}

function AccountBanners(props: { visible: boolean }) {
	const { token } = useElementToken("setup");
	if (!props.visible || !token) return null;
	return (
		<HubElements>
			<Dashboard accessToken={token.token} accountId={token.accountId}>
				<RequiredActionsElement />
			</Dashboard>
		</HubElements>
	);
}

const GUIDE_MARK: Record<GuideStep["state"], string> = { done: "✓", todo: "", unknown: "?", manual: "○" };

/** The guide step's button or link. */
function GuideAction(props: { id: GuideId; report: SetupReport; primary: boolean; openOrders?: () => void }) {
	const kind = props.primary ? undefined : "quiet";
	switch (props.id) {
		case "connect":
			return (
				<Link className="ad-button ad-button-sm" data-kind={kind} to="/admin/connect">
					Open Connect CJ
				</Link>
			);
		case "product":
			return (
				<Link className="ad-button ad-button-sm" data-kind={kind} to="/admin/import">
					Add your product
				</Link>
			);
		case "policies":
			return (
				<a
					className="ad-button ad-button-sm"
					data-kind={kind}
					href={dashboardHref(props.report.accountId)}
					target="_blank"
					rel="noreferrer"
				>
					Open your Whop dashboard
				</a>
			);
		case "test_order":
			return (
				<a className="ad-button ad-button-sm" data-kind={kind} href="/">
					Open your store
				</a>
			);
		case "wf_install":
			return (
				<a
					className="ad-button ad-button-sm"
					data-kind="quiet"
					href={WHOP_FULFILLMENT_INSTALL_URL}
					target="_blank"
					rel="noreferrer"
				>
					Install Whop Fulfillment
				</a>
			);
		case "cj_paid":
			return (
				<a className="ad-button ad-button-sm" data-kind="quiet" href={MYCJ.orders} target="_blank" rel="noreferrer">
					Open MyCJ orders
				</a>
			);
		case "first_tracking":
			return props.openOrders ? (
				<button type="button" className="ad-button ad-button-sm" data-kind={kind} onClick={props.openOrders}>
					Check Orders
				</button>
			) : null;
		default:
			return null;
	}
}

function Guide(props: { report: SetupReport; steps: GuideStep[]; next: GuideId | null; openOrders?: () => void }) {
	return (
		<ol className="ad-guide">
			{props.steps.map((entry, index) => {
				const isNext = entry.id === props.next;
				const done = entry.state === "done";
				return (
					<li key={entry.id} className="ad-guide-step" data-next={isNext} data-done={done}>
						<span className="ad-step-mark" aria-hidden="true">
							{GUIDE_MARK[entry.state] || index + 1}
						</span>
						<span>
							<span className="ad-step-title">
								{GUIDE_TITLE[entry.id]}
								{isNext ? <span className="ad-visually-hidden"> (next)</span> : null}
							</span>
							{!done && entry.item && (isNext || entry.state === "manual") ? (
								<span className="ad-step-text">{setupText(entry.item, props.report.sender)}</span>
							) : null}
							{entry.id === "wf_mapping" && entry.item ? (
								<span className="ad-step-text">
									<Fix id="wf_mapping" item={entry.item} report={props.report} />
								</span>
							) : null}
							{!done && (isNext || entry.state === "manual") ? (
								<GuideAction id={entry.id} report={props.report} primary={isNext} openOrders={props.openOrders} />
							) : null}
						</span>
					</li>
				);
			})}
		</ol>
	);
}

/** What the owner does each day once the store sells. */
function Daily(props: { report: SetupReport; openOrders?: () => void }) {
	const wf = props.report.sender === "whop-fulfillment";
	return (
		<ul className="ad-list">
			<li>
				{props.openOrders ? (
					<button type="button" className="ad-link-button" onClick={props.openOrders}>
						Check Orders
					</button>
				) : (
					"Check Orders"
				)}{" "}
				for anything waiting or late.
			</li>
			{props.report.autoPay ? null : (
				<li>
					Pay {wf ? "new" : "today's"} orders in{" "}
					<a href={MYCJ.orders} target="_blank" rel="noreferrer">
						MyCJ
					</a>
					: CJ ships only paid orders.
				</li>
			)}
			{wf ? <li>Map any new pack in Whop Fulfillment (its Needs mapping list).</li> : null}
		</ul>
	);
}

export function SetupTab(props: { openOrders?: () => void }) {
	const [report, setReport] = useState<SetupReport | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const [origin, setOrigin] = useState<string | null>(null);

	const load = useCallback(async () => {
		setError(null);
		const answer = await hubCall<SetupReport>("/api/admin/hub", { action: "setup" });
		if (answer.ok && Array.isArray(answer.value.items)) setReport(answer.value);
		else setError(answer.ok ? adminAnswer(502).text : adminAnswer(answer.status).text);
	}, []);

	useEffect(() => {
		setOrigin(window.location.origin);
		void load();
	}, [load]);

	const guide = report ? setupGuide(report) : null;
	const prompt = agentPrompt(
		report?.origin ?? (origin?.startsWith("https://") ? origin : null),
		report?.sender ?? orderSender(),
	);

	return (
		<>
			<section className="ad-card">
				<div className="ad-row ad-between">
					<h2>{guide?.ready ? "Your store is ready to sell." : "Set up your store"}</h2>
					{report ? (
						<button type="button" className="ad-link-button" onClick={() => void load()}>
							Check again
						</button>
					) : null}
				</div>
				{error ? (
					<p className="ad-status" data-tone="bad" role="alert">
						{error}{" "}
						<button type="button" className="ad-link-button" onClick={() => void load()}>
							Try again
						</button>
					</p>
				) : null}
				{!report && !error ? <p className="ad-hint">Checking...</p> : null}
				{report && guide && !guide.ready ? (
					<Guide report={report} steps={guide.steps} next={guide.next} openOrders={props.openOrders} />
				) : null}
				{report && guide?.ready ? (
					<>
						<p style={{ marginTop: 12 }}>Each day:</p>
						<Daily report={report} openOrders={props.openOrders} />
					</>
				) : null}
				{report && guide && guide.others.length > 0 ? (
					<div className="ad-section">
						<h3>Needs a look</h3>
						<ul className="ad-steps" style={{ marginTop: 0 }}>
							{guide.others.map((entry) => (
								<li key={entry.id} className="ad-step" data-state={entry.state === "todo" ? "failed" : "waiting"}>
									<span className="ad-step-mark" aria-hidden="true">
										{MARK[entry.state]}
									</span>
									<span>
										<span className="ad-step-title">{setupTitle(entry.id, report.sender)}</span>
										<span className="ad-step-text">{setupText(entry, report.sender)}</span>
										<span className="ad-step-text">
											<Fix id={entry.id} item={entry} report={report} />
										</span>
									</span>
								</li>
							))}
						</ul>
					</div>
				) : null}
				{report ? (
					<details className="ad-more ad-section">
						<summary>Every check</summary>
						<ul className="ad-steps" style={{ marginTop: 0 }}>
							{report.items.map((entry) => (
								<li
									key={entry.id}
									className="ad-step"
									data-state={entry.state === "ok" ? "ok" : entry.state === "todo" ? "failed" : "waiting"}
								>
									<span className="ad-step-mark" aria-hidden="true">
										{MARK[entry.state]}
									</span>
									<span>
										<span className="ad-step-title">{setupTitle(entry.id, report.sender)}</span>
										<span className="ad-step-text">{setupText(entry, report.sender)}</span>
										<span className="ad-step-text">
											<Fix id={entry.id} item={entry} report={report} />
										</span>
									</span>
								</li>
							))}
						</ul>
					</details>
				) : null}
			</section>

			<section className="ad-card">
				<h2>Your Whop account</h2>
				<p>Anything Whop needs from you, like identity checks or payout details, shows here.</p>
				<AccountBanners visible={report !== null} />
			</section>

			<section className="ad-card">
				<h2>Working with an AI agent</h2>
				<p>Paste this into Whop AI or a coding agent working on this store. It keeps your keys out of the chat.</p>
				<div className="ad-row">
					<button
						type="button"
						className="ad-button"
						data-kind="quiet"
						onClick={async () => {
							try {
								await navigator.clipboard.writeText(prompt);
								setCopied(true);
								setTimeout(() => setCopied(false), 2_000);
							} catch {
								setCopied(false);
							}
						}}
					>
						{copied ? "Copied" : "Copy the prompt"}
					</button>
				</div>
				<details className="ad-more ad-section">
					<summary>Show the prompt</summary>
					<pre className="ad-pre">{prompt}</pre>
				</details>
			</section>
		</>
	);
}
