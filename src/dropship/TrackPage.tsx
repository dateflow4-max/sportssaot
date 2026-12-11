import { useState } from "react";
import { StorePage } from "../custom/policies/PolicyView";
import { supportEmail } from "../custom/store";
import { STORE_CONFIG } from "../custom/store.config";
import type { TrackedOrder } from "./track.server";

// /track: the buyer enters the email they paid with and the order number from
// Whop's receipt. Whop sends no shipping emails, so this page is where
// tracking lives. The lookup is a POST, so neither value lands in a URL.

const TRACK_STYLES = `
.tk-form { display: grid; gap: 14px; margin: 20px 0 0; }
.tk-field { display: grid; gap: 6px; }
.tk-field label { font-size: 14px; font-weight: 600; }
.tk-input { width: 100%; min-height: 48px; padding: 0 14px; border: 1px solid var(--sp-line); border-radius: 12px; background: var(--color-page); color: var(--sp-ink); font: inherit; font-size: 16px; box-sizing: border-box; }
.tk-input:focus { outline: 2px solid var(--sp-accent); outline-offset: 1px; }
.tk-result { margin-top: 28px; padding: 20px; border: 1px solid var(--sp-line); border-radius: 14px; }
.tk-result h2 { margin: 0 0 12px; }
.tk-items { margin: 0 0 16px; padding-left: 20px; color: var(--color-text-soft); }
.tk-number { font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
`;

const STATUS_TEXT: Record<string, string> = {
	unknown: "Shipped. The carrier hasn't scanned it yet.",
	pre_transit: "Shipped. The carrier has the label and will pick it up soon.",
	in_transit: "On its way.",
	out_for_delivery: "Out for delivery today.",
	delivered: "Delivered.",
	available_for_pickup: "Ready for pickup at the carrier.",
	return_to_sender: "Being returned to the sender. Contact us.",
	failure: "The carrier had a problem delivering it. Contact us.",
	cancelled: "The shipment was cancelled. Contact us.",
	error: "The carrier reported a problem. Contact us.",
};

type Lookup =
	| { state: "idle" }
	| { state: "busy" }
	| { state: "miss" }
	| { state: "unavailable" }
	| { state: "found"; order: TrackedOrder };

function isTrackedOrder(value: unknown): value is TrackedOrder {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { order?: unknown }).order === "string" &&
		Array.isArray((value as { items?: unknown }).items)
	);
}

function placedOn(iso: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime())
		? ""
		: date.toLocaleDateString("en-US", {
				year: "numeric",
				month: "long",
				day: "numeric",
			});
}

function Result(props: { order: TrackedOrder }) {
	const { order } = props;
	const shipment = order.shipment;
	const placed = placedOn(order.placedAt);
	return (
		<section className="tk-result" aria-live="polite">
			<h2>Order {order.order}</h2>
			{placed ? <p className="sp-note">Placed {placed}</p> : null}
			{order.items.length > 0 ? (
				<ul className="tk-items">
					{order.items.map((item, index) => (
						<li key={`${item.title}-${index}`}>
							{item.title}
							{item.quantity > 1 ? ` x ${item.quantity}` : ""}
						</li>
					))}
				</ul>
			) : null}
			{shipment ? (
				<>
					<p>
						<strong>
							{STATUS_TEXT[shipment.status] ?? "Shipped."}
						</strong>
					</p>
					<p>
						{shipment.carrier ? `${shipment.carrier} tracking number: ` : "Tracking number: "}
						<span className="tk-number">{shipment.trackingNumber}</span>
					</p>
					{shipment.url ? (
						<p>
							<a href={shipment.url} target="_blank" rel="noreferrer">
								Follow the parcel
							</a>
						</p>
					) : null}
				</>
			) : (
				<p>
					We're preparing your order. Its tracking number appears here once it
					ships. {STORE_CONFIG.deliveryEstimate}
				</p>
			)}
		</section>
	);
}

function StillStuck() {
	const email = supportEmail();
	return email ? (
		<>
			Still stuck? Email <a href={`mailto:${email}`}>{email}</a>.
		</>
	) : (
		<>
			Still stuck? <a href="/policies/contact-information">Contact us</a>.
		</>
	);
}

export function TrackPage() {
	const [email, setEmail] = useState("");
	const [order, setOrder] = useState("");
	const [lookup, setLookup] = useState<Lookup>({ state: "idle" });

	async function find() {
		setLookup({ state: "busy" });
		try {
			const response = await fetch("/api/track", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ email: email.trim(), order: order.trim() }),
				cache: "no-store",
			});
			if (response.status === 404) {
				setLookup({ state: "miss" });
				return;
			}
			const body: unknown = response.ok ? await response.json() : null;
			setLookup(
				isTrackedOrder(body)
					? { state: "found", order: body }
					: { state: "unavailable" },
			);
		} catch {
			setLookup({ state: "unavailable" });
		}
	}

	return (
		<StorePage>
			<style>{TRACK_STYLES}</style>
			<h1>Track your order</h1>
			<p>Enter your email and order number.</p>
			<form
				className="tk-form"
				onSubmit={(event) => {
					event.preventDefault();
					void find();
				}}
			>
				<div className="tk-field">
					<label htmlFor="tk-email">Email</label>
					<input
						id="tk-email"
						className="tk-input"
						type="email"
						autoComplete="email"
						required
						value={email}
						onChange={(event) => setEmail(event.target.value)}
					/>
				</div>
				<div className="tk-field">
					<label htmlFor="tk-order">Order number</label>
					<input
						id="tk-order"
						className="tk-input"
						type="text"
						autoComplete="off"
						autoCapitalize="characters"
						spellCheck={false}
						required
						value={order}
						onChange={(event) => setOrder(event.target.value)}
					/>
				</div>
				<button
					type="submit"
					className="sp-button sp-button-primary"
					disabled={lookup.state === "busy" || !email.trim() || !order.trim()}
				>
					{lookup.state === "busy" ? "Looking..." : "Find my order"}
				</button>
			</form>
			{lookup.state === "miss" ? (
				<p role="alert" className="sp-alert" style={{ marginTop: 20 }}>
					We couldn't find an order with that email and order number. Check
					both against your receipt. <StillStuck />
				</p>
			) : null}
			{lookup.state === "unavailable" ? (
				<p role="alert" className="sp-alert" style={{ marginTop: 20 }}>
					We couldn't look that up just now. Try again in a minute.
				</p>
			) : null}
			{lookup.state === "found" ? <Result order={lookup.order} /> : null}
		</StorePage>
	);
}
