import type { PaymentsTableElementHandle } from "@whop/elements-react";
import { Dashboard, PaymentDetailElement, PaymentsTableElement } from "@whop/elements-react";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { HOLD_FIX, HOLD_TITLE } from "../holds";
import { storeSendsOrders } from "../order-sender";
import { STORE_CONFIG } from "../../custom/store.config";
import { adminAnswer } from "./AdminFrame";
import { ago, hubCall, shortDate, useElementToken } from "./hub-client";
import { ElementTokenNote, HubElements } from "./HubElements";
import {
	type AttentionGroup,
	type AttentionReport,
	type AttentionRow,
	type BrowserBatch,
	CJ_CHECK_TEXT,
	type CjCancelCode,
	cjCancelText,
	deletableAtCj,
	GROUP_ORDER,
	GROUP_TEXT,
	GROUP_TITLE,
	hoursText,
	MYCJ,
	PAY_IN_MYCJ,
	PAY_IN_MYCJ_WHOP_FULFILLMENT,
	payOnCj,
	postageLine,
	postageNote,
	type RetryAnswer,
	retryable,
	retryText,
	SPEED_GOAL_HOURS,
	waitingForBrowser,
} from "./hub-shared";
import { type SendWaitingResult, sendWaitingOrders } from "../suppliers/cj/send-waiting";

// The Orders tab: how fast orders get tracking, Needs attention (rebuilt on
// every visit, attention.server.ts) with its actions, and every payment in
// Whop's own payments table and payment detail. Refunds asked for from
// Whop's elements go through the store's own route (/api/admin/refund),
// which deletes the CJ order too while it's unpaid.
//
// With Whop Fulfillment sending the orders (the report's `sender`), Needs
// attention lists paid orders with no tracking, late ones marked, and the
// store's own sender's actions (Retry, Retry all, Post missing tracking,
// Send waiting orders, Delete at CJ) are hidden. A refund is the Whop refund
// only: Whop Fulfillment cancels its own CJ order while it's unpaid at CJ.
// In either mode, "Paid before the switch" rows (paid before
// `orderSenderSince`) have no action: the owner finishes them in MyCJ.

type Tone = "good" | "bad" | "neutral";
type Note = { tone: Tone; text: string };
type Busy = null | "retry_all" | "tracking" | "browser" | { retry: string } | { delete: string };

const ORDERS = "/api/admin/orders";
// Between one Retry and the next: CJ allows one call a second.
const RETRY_GAP_MS = 1_200;
const BROWSER_CHUNK = 25;
const TRACKING_CHUNK = 50;

function pause(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function isReport(value: unknown): value is AttentionReport {
	return typeof value === "object" && value !== null && Array.isArray((value as AttentionReport).rows);
}

function answerNote(answer: RetryAnswer): Note {
	if (answer.kind === "hold") {
		return {
			tone: "bad",
			text: `${HOLD_TITLE[answer.reason]}. ${HOLD_FIX[answer.reason]}${answer.detail ? ` (${answer.detail})` : ""}`,
		};
	}
	return retryText(answer);
}

function browserNote(entry: SendWaitingResult["results"][number]): Note {
	const { outcome, code } = entry;
	switch (outcome) {
		case "created":
			return { tone: "good", text: entry.paid ? "Sent to CJ from this browser and paid from the CJ wallet." : "Sent to CJ from this browser." };
		case "already_at_cj":
			return { tone: "good", text: entry.paid ? "CJ already had this order; paid from the CJ wallet." : "CJ already has this order." };
		case "tracking_found":
			return { tone: "good", text: "CJ has tracking for it; adding it on Whop." };
		case "refused":
			return {
				tone: "bad",
				text: entry.detail ?? `CJ refused the order (code ${code ?? "unknown"}). Retry shows why, or send it from MyCJ.`,
			};
		case "connection_refused":
			return { tone: "bad", text: "CJ refused the saved connection. Reconnect CJ on Connect CJ." };
		case "no_stock":
			return {
				tone: "bad",
				text: `${HOLD_TITLE.cj_out_of_stock}: CJ has it, kept out of CJ's cart and unpaid. ${HOLD_FIX.cj_out_of_stock}${entry.detail ? ` (${entry.detail})` : ""}`,
			};
		case "too_costly":
			return {
				tone: "bad",
				text: `${HOLD_TITLE.cj_postage_over}: CJ has it (MyCJ under Imported), kept out of CJ's cart. ${HOLD_FIX.cj_postage_over}${entry.detail ? ` (${entry.detail})` : ""}`,
			};
		case "not_paid":
			return { tone: "bad", text: entry.detail ?? "In CJ's cart, but not paid from the CJ wallet. Pay it in MyCJ." };
		default:
			return { tone: "bad", text: entry.detail ?? "CJ is busy. Wait a minute, then try again." };
	}
}

function SpeedCard(props: { report: AttentionReport }) {
	const { speed, payMode, sender } = props.report;
	const slow = speed.medianHours !== null && speed.medianHours > SPEED_GOAL_HOURS;
	return (
		<section className="ad-card">
			<h2>Time from payment to tracking</h2>
			<p className="ad-hint">
				Orders paid in the last {props.report.days} days. The goal is a median of about{" "}
				{SPEED_GOAL_HOURS} h, like the best automated stores on Whop.
			</p>
			<div className="ad-stats">
				<div className="ad-stat">
					<span className="ad-stat-label">Median</span>
					<span className="ad-stat-value" data-tone={speed.medianHours === null ? undefined : slow ? "caution" : "good"}>
						{hoursText(speed.medianHours)}
					</span>
				</div>
				<div className="ad-stat">
					<span className="ad-stat-label">90% within</span>
					<span className="ad-stat-value">{hoursText(speed.p90Hours)}</span>
				</div>
				<div className="ad-stat">
					<span className="ad-stat-label">With tracking</span>
					<span className="ad-stat-value">{speed.tracked}</span>
				</div>
				<div className="ad-stat">
					<span className="ad-stat-label">Still waiting</span>
					<span className="ad-stat-value">{speed.waiting}</span>
				</div>
			</div>
			{speed.tracked === 0 ? (
				<p className="ad-hint">No orders with tracking yet.</p>
			) : speed.waiting > 0 ? (
				<p className="ad-hint">Orders still waiting aren't counted yet, so the figures can rise as they ship.</p>
			) : null}
			{slow && sender === "whop-fulfillment" ? (
				<p className="ad-warn" data-tone="caution">
					CJ ships an order only once it's paid, and Whop Fulfillment sends each one unpaid. Pay
					the day's orders every morning. {PAY_IN_MYCJ_WHOP_FULFILLMENT}
				</p>
			) : slow && payMode === "pay_in_cj" ? (
				<p className="ad-warn" data-tone="caution">
					CJ ships an order only once it's paid. Pay the day's batch every morning, or switch to
					Auto-pay with a funded CJ wallet. {PAY_IN_MYCJ}
				</p>
			) : null}
		</section>
	);
}

function OrderRow(props: {
	row: AttentionRow;
	note: Note | undefined;
	busy: Busy;
	onRetry: (paymentId: string) => void;
	onDelete: (paymentId: string) => void;
	onDetail: (paymentId: string) => void;
}) {
	const { row } = props;
	const busy = props.busy;
	const retrying = typeof busy === "object" && busy !== null && "retry" in busy && busy.retry === row.paymentId;
	const deleting = typeof busy === "object" && busy !== null && "delete" in busy && busy.delete === row.paymentId;
	// Out of stock at CJ (a reason): its line is changed in MyCJ before paying.
	const pay =
		row.group !== "unpaid_at_cj"
			? null
			: row.reason
				? { href: MYCJ.imported, text: "In MyCJ under Imported, not in CJ's cart.", link: "Open MyCJ" }
				: { ...payOnCj(row.cjStatus), link: "Pay on CJ" };
	const postage = postageNote(row);
	return (
		<li className="ad-order">
			<div className="ad-order-main">
				<p className="ad-order-title">
					<strong>{row.buyer ?? "Order"}</strong>
					{row.place ? ` · ${row.place}` : ""}
					{` · ${row.items} ${row.items === 1 ? "item" : "items"}`}
					{row.total ? ` · ${row.total}` : ""}
				</p>
				<p className="ad-small ad-mono">
					{row.paymentId} · paid {ago(row.paidAt)}
					{row.cjOrderCode ? ` · CJ ${row.cjOrderCode}${row.cjStatus ? ` (${row.cjStatus})` : ""}` : ""}
				</p>
				{row.cjWarehouse ? <p className="ad-small">CJ warehouse: {row.cjWarehouse}</p> : null}
				{row.postage !== null ? <p className="ad-small">{postageLine(row.postage)}</p> : null}
				{postage ? (
					<span className="ad-badge" data-tone="caution">
						{postage}
					</span>
				) : null}
				{row.late ? (
					<span className="ad-badge" data-tone="bad">
						Late: promised to ship by {shortDate(row.shipBy)}
					</span>
				) : null}
				{row.reason && row.group !== "outside_store" ? (
					<p className="ad-order-text">
						<strong>{HOLD_TITLE[row.reason]}.</strong> {HOLD_FIX[row.reason]}
					</p>
				) : null}
				{row.group === "outside_store" ? (
					<p className="ad-order-text">{HOLD_FIX.outside_store}</p>
				) : null}
				{row.detail ? (
					<p className={row.group === "before_switch" ? "ad-order-text" : "ad-small"}>{row.detail}</p>
				) : null}
				{row.group === "before_switch" ? (
					<p className="ad-order-text">
						<a href={MYCJ.orders} target="_blank" rel="noreferrer">
							Open MyCJ
						</a>
					</p>
				) : null}
				{row.group === "refunded_unpaid_at_cj" ? (
					<p className="ad-order-text">
						{row.refund === "partial" ? "Partly refunded on Whop. " : "Refunded on Whop. "}
						{deletableAtCj(row)
							? "CJ still holds the order unpaid: don't pay it on MyCJ."
							: "CJ has it as Awaiting Payment: cancel it on MyCJ, and don't pay it."}{" "}
						<a href={MYCJ.orders} target="_blank" rel="noreferrer">
							Open MyCJ
						</a>
					</p>
				) : null}
				{pay ? (
					<p className="ad-order-text">
						{pay.text}{" "}
						<a href={pay.href} target="_blank" rel="noreferrer">
							{pay.link}
						</a>
					</p>
				) : null}
				{row.tracking ? (
					<p className="ad-order-text">
						CJ tracking: <span className="ad-mono">{row.tracking}</span>
					</p>
				) : null}
				{props.note ? (
					<p className="ad-status" data-tone={props.note.tone} role="status">
						{props.note.text}
					</p>
				) : null}
			</div>
			<div className="ad-order-actions">
				{retryable(row) ? (
					<button
						type="button"
						className="ad-button ad-button-sm"
						data-kind="quiet"
						disabled={props.busy !== null}
						onClick={() => props.onRetry(row.paymentId)}
					>
						{retrying ? "Retrying..." : "Retry"}
					</button>
				) : null}
				{deletableAtCj(row) ? (
					<button
						type="button"
						className="ad-button ad-button-sm"
						data-kind="quiet"
						disabled={props.busy !== null}
						onClick={() => props.onDelete(row.paymentId)}
					>
						{deleting ? "Deleting..." : "Delete at CJ"}
					</button>
				) : null}
				<button type="button" className="ad-link-button" onClick={() => props.onDetail(row.paymentId)}>
					Details
				</button>
			</div>
		</li>
	);
}

function AllOrders(props: {
	selected: string | null;
	onSelect: (paymentId: string | null) => void;
	onRefund: (paymentIds: string[]) => Promise<void>;
	tableRef: RefObject<PaymentsTableElementHandle | null>;
	storeSends: boolean;
}) {
	const { token, status } = useElementToken("orders");
	const detailRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (props.selected) detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
	}, [props.selected]);
	return (
		<section className="ad-card">
			<h2>All orders</h2>
			<p className="ad-hint">
				{!STORE_CONFIG.cjOption
					? "Every payment, with the buyer's address and its tracking. Ship each paid order, then add its tracking number to the payment."
					: props.storeSends
					? "Every payment, with its tracking, from Whop. Refunds made here also delete the CJ order while it's unpaid."
					: "Every payment, with its tracking, from Whop. Refunds made here refund the buyer on Whop. Whop Fulfillment cancels its CJ order only while it's still unpaid at CJ (with its Auto-cancel on refund setting on, the default). An order already paid in MyCJ has to be cancelled there by hand."}
			</p>
			{!token ? (
				<ElementTokenNote status={status} />
			) : (
				<HubElements>
					<Dashboard accessToken={token.token} accountId={token.accountId}>
						<div ref={detailRef}>
							{props.selected ? (
								<div className="ad-detail">
									<div className="ad-row ad-between">
										<h3>Payment</h3>
										<button type="button" className="ad-link-button" onClick={() => props.onSelect(null)}>
											Close
										</button>
									</div>
									<PaymentDetailElement
										key={props.selected}
										paymentId={props.selected}
										showJourney={false}
										onRefundRequested={({ paymentId }) => void props.onRefund([paymentId])}
									/>
								</div>
							) : null}
						</div>
						<PaymentsTableElement
							ref={props.tableRef}
							showTracking
							onPaymentSelected={({ paymentId }) => props.onSelect(paymentId)}
							onRefundRequested={({ paymentIds }) => void props.onRefund(paymentIds)}
						/>
					</Dashboard>
				</HubElements>
			)}
		</section>
	);
}

export type AttentionState = {
	report: AttentionReport | null;
	loading: boolean;
	error: string | null;
};

/**
 * Needs attention, asked for once per /admin visit by the hub (so the Orders
 * tab's label can show the count) and again on "Check again" and after
 * each action.
 */
export function useAttention(): AttentionState & { load: () => Promise<void> } {
	const [state, setState] = useState<AttentionState>({ report: null, loading: true, error: null });
	const load = useCallback(async () => {
		setState((current) => ({ ...current, loading: true, error: null }));
		const answer = await hubCall<AttentionReport>(ORDERS, { action: "attention" });
		if (answer.ok && isReport(answer.value)) {
			setState({ report: answer.value, loading: false, error: null });
		} else {
			setState((current) => ({
				...current,
				loading: false,
				error: answer.ok ? adminAnswer(502).text : adminAnswer(answer.status).text,
			}));
		}
	}, []);
	useEffect(() => {
		void load();
	}, [load]);
	return { ...state, load };
}

export function OrdersTab(props: { attention: AttentionState; reload: () => Promise<void> }) {
	const { report, loading, error: loadError } = props.attention;
	const load = props.reload;
	const [busy, setBusy] = useState<Busy>(null);
	const [notice, setNotice] = useState<Note | null>(null);
	const [notes, setNotes] = useState<Record<string, Note>>({});
	const [selected, setSelected] = useState<string | null>(null);
	const tableRef = useRef<PaymentsTableElementHandle | null>(null);
	// Who sends the orders: the report's, else (before the first one) the
	// store's own build's.
	const storeSends = report ? report.sender === "store" : storeSendsOrders();

	const note = (paymentId: string, value: Note) =>
		setNotes((current) => ({ ...current, [paymentId]: value }));

	async function retryOne(paymentId: string): Promise<RetryAnswer | null> {
		const answer = await hubCall<RetryAnswer>(ORDERS, { action: "retry", paymentId });
		if (answer.ok && typeof answer.value.kind === "string") {
			note(paymentId, answerNote(answer.value));
			return answer.value;
		}
		note(paymentId, { tone: "bad", text: adminAnswer(answer.ok ? 502 : answer.status).text });
		return null;
	}

	async function retry(paymentId: string) {
		setBusy({ retry: paymentId });
		await retryOne(paymentId);
		setBusy(null);
	}

	async function deleteAtCj(paymentId: string) {
		const row = report?.rows.find((entry) => entry.paymentId === paymentId);
		const ok = window.confirm(
			row?.refund === "partial"
				? "This payment is only partly refunded, so the buyer may still be owed the item. Delete its CJ order anyway? It won't ship."
				: "Delete this refunded order at CJ? It won't ship, and it won't be in your next MyCJ batch.",
		);
		if (!ok) return;
		setBusy({ delete: paymentId });
		const answer = await hubCall<{ cj: CjCancelCode }>(ORDERS, {
			action: "delete_at_cj",
			paymentId,
			confirm: true,
		});
		note(
			paymentId,
			answer.ok && typeof answer.value.cj === "string"
				? cjCancelText(answer.value.cj)
				: { tone: "bad", text: adminAnswer(answer.ok ? 502 : answer.status).text },
		);
		setBusy(null);
		await load();
	}

	async function retryAll() {
		const ids = (report?.rows ?? []).filter(retryable).map((row) => row.paymentId);
		if (ids.length === 0) return;
		setBusy("retry_all");
		let busyAnswers = 0;
		for (const [index, id] of ids.entries()) {
			setNotice({ tone: "neutral", text: `Retrying ${index + 1} of ${ids.length}...` });
			const answer = await retryOne(id);
			if (answer?.kind === "retry" && answer.reason === "cj_throttled") busyAnswers += 1;
			// CJ refusing the server again and again: stop, and point at the browser path.
			if (busyAnswers >= 3) {
				setNotice({
					tone: "bad",
					text: "CJ keeps refusing the store's server. Use Send waiting orders to send them from this browser.",
				});
				setBusy(null);
				await load();
				return;
			}
			if (index < ids.length - 1) await pause(RETRY_GAP_MS);
		}
		setNotice({ tone: "good", text: "Retried every order that can be. Each shows how it went." });
		setBusy(null);
		await load();
	}

	async function postTracking() {
		const ids = (report?.rows ?? [])
			.filter((row) => row.group === "tracking_not_on_whop")
			.map((row) => row.paymentId)
			.slice(0, TRACKING_CHUNK);
		if (ids.length === 0) return;
		setBusy("tracking");
		setNotice({ tone: "neutral", text: "Adding CJ's tracking on Whop..." });
		const answer = await hubCall<{ posted: string[]; cj: string }>(ORDERS, {
			action: "post_tracking",
			paymentIds: ids,
		});
		if (answer.ok && Array.isArray(answer.value.posted)) {
			const posted = answer.value.posted.length;
			setNotice(
				answer.value.cj === "checked"
					? { tone: posted > 0 ? "good" : "neutral", text: `Added tracking to ${posted} ${posted === 1 ? "order" : "orders"}.` }
					: {
							tone: "bad",
							text: `Added tracking to ${posted}. CJ didn't answer the store's server for the rest; Send waiting orders reads it from this browser.`,
						},
			);
		} else {
			setNotice(adminAnswer(answer.ok ? 502 : answer.status));
		}
		setBusy(null);
		await load();
	}

	async function sendFromBrowser() {
		const ids = (report?.rows ?? []).filter(waitingForBrowser).map((row) => row.paymentId);
		if (ids.length === 0) return;
		setBusy("browser");
		let sent = 0;
		let tracked = 0;
		let carted = 0;
		let short = 0;
		for (let start = 0; start < ids.length; start += BROWSER_CHUNK) {
			const chunk = ids.slice(start, start + BROWSER_CHUNK);
			setNotice({ tone: "neutral", text: "Getting the orders ready..." });
			const prepared = await hubCall<BrowserBatch | { error: string }>(ORDERS, {
				action: "browser_batch",
				paymentIds: chunk,
			});
			if (!prepared.ok || "error" in prepared.value || typeof prepared.value.token !== "string") {
				setNotice(
					prepared.ok && "error" in prepared.value
						? { tone: "bad", text: "CJ isn't connected, or its connection expired. Open Connect CJ." }
						: adminAnswer(prepared.ok ? 502 : prepared.status),
				);
				setBusy(null);
				if (start > 0) await load();
				return;
			}
			const batch = prepared.value;
			for (const held of batch.notSent) note(held.paymentId, answerNote(held.answer));
			const result = await sendWaitingOrders(batch, (progress) =>
				setNotice({
					tone: "neutral",
					text: `${progress.step}: ${Math.min(start + progress.done, ids.length)} of ${ids.length}...`,
				}),
			);
			for (const entry of result.results) note(entry.paymentId, browserNote(entry));
			sent += result.results.filter((entry) => entry.outcome === "created" || entry.createdNow).length;
			short += result.results.filter((entry) => entry.outcome === "no_stock" || entry.outcome === "too_costly").length;
			carted += result.carted;
			if (result.tracking.length > 0) {
				const posted = await hubCall<{ posted: string[] }>(ORDERS, {
					action: "browser_tracking",
					items: result.tracking,
				});
				if (posted.ok && Array.isArray(posted.value.posted)) tracked += posted.value.posted.length;
			}
			if (result.stopped) {
				setNotice({
					tone: "bad",
					text:
						result.stopped === "connection_refused"
							? "CJ refused the saved connection. Reconnect CJ on Connect CJ."
							: "CJ is busy. Wait a minute, then send the rest.",
				});
				setBusy(null);
				await load();
				return;
			}
		}
		setNotice({
			tone: short > 0 ? "bad" : "good",
			text: `Sent ${sent} ${sent === 1 ? "order" : "orders"} to CJ from this browser${tracked > 0 ? ` and added tracking to ${tracked}` : ""}.${short > 0 ? ` ${short} couldn't ship from CJ's stock at a profit and stayed out of CJ's cart: each one says why.` : ""}${report?.payMode === "pay_in_cj" && carted > 0 ? ` ${PAY_IN_MYCJ}` : ""}`,
		});
		setBusy(null);
		await load();
	}

	async function refund(paymentIds: string[]) {
		const ids = [...new Set(paymentIds)];
		if (ids.length === 0) return;
		const cjPart = !STORE_CONFIG.cjOption
			? "the payment is closed"
			: storeSends
			? "an unpaid CJ order is deleted"
			: "Whop Fulfillment cancels its CJ order only while it's still unpaid at CJ. An order already paid in MyCJ has to be cancelled there by hand";
		const ok = window.confirm(
			ids.length === 1
				? `Refund this payment in full? The buyer gets their money back, and ${cjPart}. This can't be undone.`
				: `Refund these ${ids.length} payments in full? The buyers get their money back, and ${cjPart}. This can't be undone.`,
		);
		if (!ok) return;
		let refunded = 0;
		const paidAtCj: string[] = [];
		for (const paymentId of ids) {
			const answer = await hubCall<{ code: string; cj: string | null }>("/api/admin/refund", {
				paymentId,
				confirm: true,
			});
			if (answer.ok && answer.value.code === "refunded") {
				refunded += 1;
				if (answer.value.cj === "too_late") paidAtCj.push(paymentId);
				note(
					paymentId,
					answer.value.cj === "failed"
						? { tone: "bad", text: "Refunded. CJ couldn't be asked to delete its order: check Needs attention." }
						: answer.value.cj === "before_switch"
							? { tone: "bad", text: `Refunded. ${cjCancelText("before_switch").text}` }
							: STORE_CONFIG.cjOption && !storeSends
								? { tone: "good", text: "Refunded. If you already paid its order in MyCJ, cancel it there by hand." }
								: { tone: "good", text: "Refunded." },
				);
			} else {
				note(paymentId, {
					tone: "bad",
					text:
						answer.ok && answer.value.code === "not_refundable"
							? "Whop says this payment can't be refunded."
							: "The refund didn't go through. Try again, or refund it on whop.com.",
				});
			}
		}
		setNotice({
			tone: refunded === ids.length ? "good" : "bad",
			text: `Refunded ${refunded} of ${ids.length}.${paidAtCj.length > 0 ? ` CJ won't delete the order for ${paidAtCj.join(", ")} any more: cancel it on MyCJ and don't pay it. If CJ was paid already, request cancellation there; CJ may keep its cost.` : ""}`,
		});
		void tableRef.current?.refresh();
		await load();
	}

	const rows = report?.rows ?? [];
	const late = rows.filter((row) => row.late).length;
	const groups = GROUP_ORDER.map((group) => ({
		group,
		rows: rows.filter((row) => row.group === group),
	})).filter((entry) => entry.rows.length > 0);
	const canRetry = rows.some(retryable);
	const hasTracking = rows.some((row) => row.group === "tracking_not_on_whop");
	const canSend = rows.some(waitingForBrowser);

	// shop: without the CJ option, the orders themselves and nothing about CJ.
	if (!STORE_CONFIG.cjOption) {
		return (
			<>
				{notice ? (
					<p className="ad-status" data-tone={notice.tone === "neutral" ? undefined : notice.tone}>
						{notice.text}
					</p>
				) : null}
				<AllOrders selected={selected} onSelect={setSelected} onRefund={refund} tableRef={tableRef} storeSends={storeSends} />
			</>
		);
	}

	return (
		<>
			{report ? <SpeedCard report={report} /> : null}
			<section className="ad-card">
				<div className="ad-row ad-between">
					<h2>Needs attention</h2>
					<button type="button" className="ad-link-button" disabled={loading || busy !== null} onClick={() => void load()}>
						{loading ? "Checking..." : "Check again"}
					</button>
				</div>
				{loadError ? (
					<p className="ad-status" data-tone="bad" role="alert">
						{loadError}
					</p>
				) : null}
				{!report && loading ? (
					<p className="ad-hint">
						Checking the last 30 days of orders with {storeSends ? "Whop and CJ" : "Whop"}...
					</p>
				) : null}
				{report ? (
					<>
						<div className="ad-badges">
							<span className="ad-badge" data-tone={rows.length === 0 ? "good" : "caution"}>
								{rows.length === 0 ? "Nothing waiting" : `${rows.length} waiting`}
							</span>
							{late > 0 ? (
								<span className="ad-badge" data-tone="bad">
									{late} late versus promised
								</span>
							) : null}
							{groups.map((entry) => (
								<span key={entry.group} className="ad-badge">
									{GROUP_TITLE[entry.group]}: {entry.rows.length}
								</span>
							))}
						</div>
						<p className="ad-hint">
							{CJ_CHECK_TEXT[report.cj]} An order is late once it has no tracking{" "}
							{report.shipWithinDays} days after payment (shipWithinDays in the store's
							settings). The US mail-order rule wants late orders shipped, or the buyer told
							and offered a refund.
						</p>
						{!report.complete ? (
							<p className="ad-warn" data-tone="caution">
								Whop's list was too long to read in time: only orders back to{" "}
								{shortDate(report.readBackTo)} were checked.
							</p>
						) : null}
						{rows.length > 0 && storeSends ? (
							<div className="ad-row" style={{ margin: "12px 0" }}>
								<button
									type="button"
									className="ad-button"
									disabled={busy !== null || !canRetry}
									onClick={() => void retryAll()}
								>
									{busy === "retry_all" ? "Retrying..." : "Retry all"}
								</button>
								<button
									type="button"
									className="ad-button"
									data-kind="quiet"
									disabled={busy !== null || !hasTracking}
									onClick={() => void postTracking()}
								>
									{busy === "tracking" ? "Adding..." : "Post missing tracking"}
								</button>
								<button
									type="button"
									className="ad-button"
									data-kind="quiet"
									disabled={busy !== null || !canSend}
									onClick={() => void sendFromBrowser()}
								>
									{busy === "browser" ? "Sending..." : "Send waiting orders"}
								</button>
							</div>
						) : null}
						{rows.length > 0 && storeSends ? (
							<p className="ad-hint">
								Send waiting orders makes the CJ calls from this browser, for when CJ refuses
								the store's server. Keep this page open until it finishes.
							</p>
						) : null}
						{notice ? (
							<p className="ad-status" data-tone={notice.tone} role="status">
								{notice.text}
							</p>
						) : null}
						{groups.map((entry) => (
							<div key={entry.group} className="ad-section">
								<h3>
									{GROUP_TITLE[entry.group as AttentionGroup]} ({entry.rows.length})
								</h3>
								<p className="ad-hint">{GROUP_TEXT[entry.group]}</p>
								<ul className="ad-orders">
									{entry.rows.map((row) => (
										<OrderRow
											key={row.paymentId}
											row={row}
											note={notes[row.paymentId]}
											busy={busy}
											onRetry={(id) => void retry(id)}
											onDelete={(id) => void deleteAtCj(id)}
											onDetail={setSelected}
										/>
									))}
								</ul>
							</div>
						))}
					</>
				) : null}
			</section>
			<AllOrders
				selected={selected}
				onSelect={setSelected}
				onRefund={refund}
				tableRef={tableRef}
				storeSends={storeSends}
			/>
		</>
	);
}
