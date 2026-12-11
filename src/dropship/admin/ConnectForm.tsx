import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StoreSummary } from "../import/plan";
import { storeSendsOrders } from "../order-sender";
import { CjAuthError, CjThrottleError, getAccessToken } from "../suppliers/cj/client";
import { adminAnswer, postAdmin } from "./AdminFrame";
import { importCall } from "./import-client";
import {
	CJ_KEY_PAGE,
	CONNECT_CODE_TEXT,
	type ConnectReport,
	type ConnectStep,
	connectCodeText,
	connectStepTitle,
	type ProductStatus,
	productStatus,
} from "./shared";

// Connect CJ: the owner pastes their CJ API key, and the store's server
// checks it with CJ, saves CJ's token as private app secrets, points CJ's
// tracking and stock messages at the store (stock only while Whop
// Fulfillment sends the orders), and checks Whop's order webhook
// (suppliers/cj/connect.server.ts). The page leads with where it stands,
// then says what's next (add the product, or open the hub once it sells).
//
// - The key goes to the store's server once, over HTTPS, and is never kept
//   there or sent back. This page clears it once CJ has accepted it.
// - If CJ doesn't answer the store's server, this browser asks CJ for the
//   token itself (CJ allows it) and sends only the token.
// - A key saved as the CJ_API_KEY secret (Whop AI's secret card) is
//   connected as soon as this page opens.
// - Once connected, the key form folds away under "Change the key".
//
// UNTESTED: not yet run against a deployed store or a real CJ account.

const KEY_SHAPE = /^CJ\d*@api@[A-Za-z0-9]{8,}$/;

type Notice = { tone: "good" | "bad" | "neutral"; text: string } | null;
type Busy = null | "connect" | "secret" | "recheck";

const MARK: Record<ConnectStep["state"], string> = {
	ok: "✓",
	failed: "!",
	waiting: "○",
	skipped: "-",
};

function isReport(value: unknown): value is ConnectReport {
	return (
		typeof value === "object" &&
		value !== null &&
		"steps" in value &&
		Array.isArray((value as { steps: unknown }).steps)
	);
}

// Who sends the orders, as this build of the store says (order-sender.ts).
const STORE_SENDS = storeSendsOrders();

function stepText(entry: ConnectStep): string {
	return (
		connectCodeText(entry.code, STORE_SENDS) ??
		(entry.state === "failed" ? "That didn't work. Try again in a minute." : "Not done yet.")
	);
}

async function connectCall(
	body: Record<string, unknown>,
): Promise<{ report: ConnectReport | null; status: number }> {
	try {
		const answer = await postAdmin("/api/admin/connect", body);
		return { report: isReport(answer.body) ? answer.body : null, status: answer.status };
	} catch {
		return { report: null, status: 0 };
	}
}

/** Where to find the CJ key, in three steps. */
export function GetCjKey() {
	return (
		<div className="ad-keybox">
			<ol>
				<li>
					<a href={CJ_KEY_PAGE} target="_blank" rel="noreferrer">
						Open CJ's API page
					</a>{" "}
					(sign in to CJ first).
				</li>
				<li>
					Click API at the top right, then Add API with the type API Key if you don't have one. If CJ asks
					you to install API first: Apps, Install App, then API under Others.
				</li>
				<li>Copy the key and paste it below.</li>
			</ol>
			<p className="ad-hint">Paste it only here, never in a chat.</p>
		</div>
	);
}

/** What's next once CJ is connected: the product, or the hub once it sells. */
function NextStep(props: { status: ProductStatus | null }) {
	const status = props.status;
	if (!status) return null;
	switch (status.state) {
		case "selling":
			return (
				<p className="ad-next">
					Your store is selling {status.hero}. <Link to="/admin">Open the hub</Link>
				</p>
			);
		case "linked":
			return status.selling === false ? (
				<p className="ad-next">
					Next: <Link to="/admin">finish setup in the hub</Link>
				</p>
			) : (
				<p className="ad-next">
					Your product: {status.hero}. <Link to="/admin">Open the hub</Link>
				</p>
			);
		case "partly":
			return (
				<p className="ad-next">
					Next: <Link to="/admin/import">link your product to CJ</Link>
				</p>
			);
		case "stock":
			return (
				<p className="ad-next">
					Next: <Link to="/admin/import">link your product to CJ again</Link>
				</p>
			);
		case "no_options":
			return (
				<p className="ad-next">
					Next: <Link to="/admin/import">add or replace your product</Link>
				</p>
			);
		default:
			return (
				<p className="ad-next">
					Next: <Link to="/admin/import">add your product</Link>
				</p>
			);
	}
}

export function ConnectForm() {
	const [report, setReport] = useState<ConnectReport | null>(null);
	const [loading, setLoading] = useState(true);
	const [key, setKey] = useState("");
	const [busy, setBusy] = useState<Busy>(null);
	const [notice, setNotice] = useState<Notice>(null);
	const [product, setProduct] = useState<ProductStatus | null>(null);
	const autoRan = useRef(false);

	const settle = useCallback((answer: { report: ConnectReport | null; status: number }) => {
		if (answer.report) {
			setReport(answer.report);
			return answer.report;
		}
		setNotice(
			answer.status === 0
				? { tone: "bad", text: "The store didn't answer. Try again." }
				: adminAnswer(answer.status),
		);
		return null;
	}, []);

	// A key waiting as a secret is connected once per page visit, on its own.
	const fromSecret = useCallback(async () => {
		autoRan.current = true;
		setBusy("secret");
		setNotice({ tone: "neutral", text: "Found your saved CJ key. Connecting..." });
		const done = settle(await connectCall({ action: "from_secret" }));
		setNotice(done ? null : { tone: "bad", text: "Connecting with the saved key didn't finish." });
		setBusy(null);
	}, [settle]);

	useEffect(() => {
		let live = true;
		void (async () => {
			const answer = await connectCall({ action: "status" });
			if (!live) return;
			setLoading(false);
			const current = settle(answer);
			if (current?.keyWaiting && !autoRan.current) await fromSecret();
		})();
		return () => {
			live = false;
		};
	}, [settle, fromSecret]);

	const keyStep = report?.steps.find((entry) => entry.id === "key");
	const connected = keyStep?.state === "ok";
	const allOk = Boolean(report?.steps.every((entry) => entry.state === "ok"));

	// Once CJ is connected: the store's product, for what's next.
	useEffect(() => {
		if (!connected) return;
		let live = true;
		void importCall<{ ok: true; store: StoreSummary; selling?: boolean | null }>(
			{ step: "store", selling: true },
			{ retries: 0 },
		).then((answer) => {
			if (live && answer.ok) setProduct(productStatus(answer.store, answer.selling ?? null));
		});
		return () => {
			live = false;
		};
	}, [connected]);

	async function connect() {
		const apiKey = key.trim();
		if (!KEY_SHAPE.test(apiKey)) {
			setNotice({ tone: "bad", text: CONNECT_CODE_TEXT.bad_shape ?? "That isn't a CJ key." });
			return;
		}
		setBusy("connect");
		setNotice({ tone: "neutral", text: "Checking the key with CJ..." });
		let answer = await connectCall({ action: "connect", apiKey });
		if (answer.report?.tryBrowser) {
			// The store's server couldn't reach CJ: ask CJ from this browser and
			// send only the token.
			setNotice({ tone: "neutral", text: "CJ didn't answer the store. Asking CJ from this browser..." });
			try {
				const token = await getAccessToken(apiKey);
				answer = await connectCall({
					action: "connect_token",
					accessToken: token.accessToken,
					expiresAt: token.expiresAt,
					openId: token.openId,
				});
			} catch (failure) {
				setNotice({
					tone: "bad",
					text:
						failure instanceof CjAuthError
							? (CONNECT_CODE_TEXT.refused ?? "CJ refused this key.")
							: failure instanceof CjThrottleError
								? (CONNECT_CODE_TEXT.busy ?? "CJ is busy.")
								: (CONNECT_CODE_TEXT.unreachable ?? "CJ didn't answer."),
				});
			}
		}
		const done = settle(answer);
		const accepted = done?.steps.find((entry) => entry.id === "key");
		if (accepted?.state === "ok") {
			setKey("");
			// The status line says it's connected, and what's next.
			setNotice(
				done?.steps.every((entry) => entry.state === "ok")
					? null
					: { tone: "neutral", text: "CJ accepted the key. A check below needs a look." },
			);
		} else if (done) {
			setNotice(null);
		}
		setBusy(null);
	}

	async function runChecks() {
		setBusy("recheck");
		setNotice({ tone: "neutral", text: "Running the checks..." });
		const done = settle(await connectCall({ action: "recheck" }));
		if (done) setNotice(null);
		setBusy(null);
	}

	const daysLeft = connected ? (report?.daysLeft ?? null) : null;

	const keyForm = (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void connect();
			}}
		>
			<div className="ad-field">
				<label htmlFor="cj-key">CJ API key</label>
				<input
					id="cj-key"
					className="ad-input ad-mono"
					type="password"
					autoComplete="off"
					autoCapitalize="off"
					spellCheck={false}
					value={key}
					onChange={(event) => setKey(event.target.value)}
					disabled={busy !== null}
				/>
			</div>
			<button type="submit" className="ad-button" disabled={busy !== null || !key.trim()}>
				{busy === "connect" ? "Connecting..." : connected ? "Save the new key" : "Connect CJ"}
			</button>
		</form>
	);

	return (
		<>
			<section className="ad-card" aria-busy={loading || busy !== null}>
				<h2>Connect CJ</h2>
				{loading ? (
					<p className="ad-hint">Checking...</p>
				) : connected ? (
					<>
						<p className="ad-lead" data-tone={allOk ? "good" : "caution"}>
							<span aria-hidden="true">{allOk ? "✓" : "!"}</span>
							<span>
								CJ is connected.
								{daysLeft !== null ? ` It works for ${daysLeft} more day${daysLeft === 1 ? "" : "s"}.` : ""}
							</span>
						</p>
						{allOk ? <NextStep status={product} /> : null}
					</>
				) : (
					<p>
						{STORE_SENDS
							? "Your store needs your CJ key once, to send orders to CJ and keep stock real."
							: "Your store needs your CJ key once, to add products and keep stock real. Whop Fulfillment asks for the same key in its own box."}
					</p>
				)}
				{daysLeft !== null && daysLeft <= 30 ? (
					<p className="ad-warn" data-tone="caution">
						Your CJ connection ends in {daysLeft} day{daysLeft === 1 ? "" : "s"}. Paste your key again
						under Change the key.
					</p>
				) : null}
				{notice ? (
					<p
						className="ad-status"
						role="status"
						data-tone={notice.tone === "neutral" ? undefined : notice.tone}
					>
						{notice.text}
					</p>
				) : null}
				{report && !loading ? (
					<ol className="ad-steps">
						{report.steps.map((entry) => (
							<li key={entry.id} className="ad-step" data-state={entry.state}>
								<span className="ad-step-mark" aria-hidden="true">
									{MARK[entry.state]}
								</span>
								<span>
									<span className="ad-step-title">{connectStepTitle(entry.id, STORE_SENDS)}</span>
									{entry.state === "ok" ? null : (
										<span className="ad-step-text">{stepText(entry)}</span>
									)}
								</span>
							</li>
						))}
					</ol>
				) : null}
			</section>

			{connected ? (
				<section className="ad-card">
					<details className="ad-more">
						<summary>Change the key</summary>
						<GetCjKey />
						{keyForm}
					</details>
				</section>
			) : (
				<section className="ad-card">
					<h2>Get your CJ key</h2>
					<GetCjKey />
					{keyForm}
				</section>
			)}

			<section className="ad-card">
				<h2>Run the checks again</h2>
				<p>
					Turns CJ's and Whop's order messages back on if they stop. No key needed.
				</p>
				<button
					type="button"
					className="ad-button"
					data-kind="quiet"
					disabled={busy !== null || loading}
					onClick={() => void runChecks()}
				>
					{busy === "recheck" ? "Checking..." : "Run the checks"}
				</button>
			</section>
		</>
	);
}
