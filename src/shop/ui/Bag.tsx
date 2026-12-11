import { Link } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { CartLine } from "../../lib/cart";
import { useCartStore } from "../../lib/cart";
import { type Amount, checkoutSearchFor } from "../../lib/checkout/order";
import { priceText } from "./Cards";

// The bag: its pieces (each one of one, with its size), their subtotal as
// the rack showed the prices, and Checkout, where Whop prices the order
// itself.

function lineTotal(line: CartLine): Amount | null {
	return line.shown ? { units: line.shown.units * line.quantity, money: line.shown.money } : null;
}

function subtotalOf(lines: readonly CartLine[]): Amount | null {
	const totals = lines.map(lineTotal);
	const first = totals[0];
	if (!first || totals.some((total) => !total || total.money.currency !== first.money.currency)) return null;
	return { units: totals.reduce((sum, total) => sum + (total?.units ?? 0), 0), money: first.money };
}

export function Bag(props: { open: boolean; onClose: () => void }) {
	const { open, onClose } = props;
	const lines = useCartStore((state) => state.lines);
	const removeLine = useCartStore((state) => state.removeLine);
	const closeRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!open) return;
		closeRef.current?.focus();
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") onClose();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [open, onClose]);

	if (!open) return null;

	const count = lines.reduce((sum, line) => sum + line.quantity, 0);
	const subtotal = subtotalOf(lines);
	const checkout = checkoutSearchFor(lines);

	return (
		<div className="m-scrim" onClick={onClose}>
			<aside className="m-bag" role="dialog" aria-modal="true" aria-labelledby="m-bag-title" onClick={(event) => event.stopPropagation()}>
				<div className="m-bag-head">
					<span id="m-bag-title">Your bag ({count})</span>
					<button ref={closeRef} type="button" className="m-icon" aria-label="Close bag" onClick={onClose}>
						<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
							<path d="M5 5l14 14M19 5L5 19" />
						</svg>
					</button>
				</div>
				<div className="m-bag-lines">
					{lines.length === 0 ? (
						<div className="m-bag-empty">
							<span>Your bag is empty.</span>
							<Link className="m-under" to="/" onClick={onClose}>
								Keep shopping
							</Link>
						</div>
					) : (
						lines.map((line) => {
							const total = lineTotal(line);
							return (
								<div key={line.planId} className="m-bag-line">
									<span className="m-thumb">{line.image ? <img src={line.image} alt="" /> : null}</span>
									<div className="m-bag-info">
										<div className="m-bag-name">
											<span>{line.title}</span>
											{total ? <span>{priceText(total)}</span> : null}
										</div>
										{line.detail ? <span className="m-bag-meta">{line.detail}</span> : null}
										<div className="m-bag-row">
											{/* shop: every piece is one of one, so a line is always one */}
											<span className="m-one">One of one</span>
											<button type="button" className="m-remove" onClick={() => removeLine(line.planId)}>
												Remove
											</button>
										</div>
									</div>
								</div>
							);
						})
					)}
				</div>
				{lines.length > 0 && checkout ? (
					<div className="m-bag-foot">
						{subtotal ? (
							<div className="m-sum m-sum-total">
								<span>Subtotal</span>
								<span>{priceText(subtotal)}</span>
							</div>
						) : null}
						<span className="m-note">Tax calculated at checkout.</span>
						<Link
							className="m-btn m-btn-block"
							style={{ minHeight: 54, fontSize: 15 }}
							to="/checkout/$planId"
							params={{ planId: checkout.planId }}
							search={{
								quantity: checkout.quantity,
								items: checkout.items,
							}}
							onClick={onClose}
						>
							Checkout{subtotal ? ` · ${priceText(subtotal)}` : ""}
						</Link>
					</div>
				) : null}
			</aside>
		</div>
	);
}
