import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { NAV_FONT } from "../../components/layout/Header";
import { type CartLine, useCartStore } from "../../lib/cart";
import { money } from "../../lib/checkout/order";
import { NOT_OPEN_YET, storeName } from "../store";

// A disabled mirror of the checkout for `demo-` lines only (none in this
// store's own pages; kept for the storefront kit). Nothing reaches Whop, a
// supplier or a card.

export const PREVIEW_PLAN_PREFIX = "demo-";

export function isPreviewPlan(planId: string): boolean {
	return planId.startsWith(PREVIEW_PLAN_PREFIX);
}

function lineTotal(line: CartLine) {
	return line.shown
		? { units: line.shown.units * line.quantity, money: line.shown.money }
		: null;
}

const CSS = `
.pc { min-height: 100vh; background: #fff; color: #111; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
.pc-top { display: flex; justify-content: center; padding: 18px 16px; border-bottom: 1px solid #eee; font-family: ${NAV_FONT}; font-size: 22px; font-weight: 600; }
.pc-top a { color: inherit; text-decoration: none; }
.pc-grid { display: grid; grid-template-columns: 1fr; }
@media (min-width: 900px) { .pc-grid { grid-template-columns: 1fr 1fr; min-height: calc(100vh - 66px); } }
.pc-form { padding: 28px 16px 48px; }
.pc-form-in, .pc-sum-in { max-width: 460px; margin: 0 auto; }
@media (min-width: 900px) { .pc-form-in { margin: 0 48px 0 auto; } .pc-sum-in { margin: 0 auto 0 48px; } }
.pc-note { margin: 12px 0 0; color: #707070; font-size: 13px; text-align: center; }
.pc h2 { margin: 0 0 10px; }
.pc h2 ~ h2 { margin-top: 26px; }
.pc h2 { font-size: 18px; font-weight: 700; }
.pc-field { width: 100%; height: 50px; margin: 0 0 10px; padding: 0 14px; border: 1px solid #dedede; border-radius: 8px; background: #fafafa; color: #707070; font: inherit; font-size: 14px; }
.pc-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.pc-pay { width: 100%; height: 52px; margin-top: 18px; border: 0; border-radius: 8px; background: #c9c9c9; color: #fff; font: inherit; font-size: 16px; font-weight: 700; cursor: not-allowed; }
.pc-sum { order: -1; padding: 28px 16px; background: #f5f5f5; border-bottom: 1px solid #eee; }
@media (min-width: 900px) { .pc-sum { order: 0; } }
@media (min-width: 900px) { .pc-sum { border-bottom: 0; border-left: 1px solid #e6e6e6; } }
.pc-line { display: grid; grid-template-columns: 56px 1fr auto; gap: 12px; align-items: center; margin-bottom: 14px; font-size: 14px; }
.pc-photo { position: relative; width: 56px; height: 56px; border-radius: 8px; border: 1px solid #e2e2e2; background: #fff center / cover no-repeat; }
.pc-qty { position: absolute; top: -8px; right: -8px; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; background: #111; color: #fff; font-size: 12px; line-height: 20px; text-align: center; }
.pc-totals { margin-top: 18px; padding-top: 14px; border-top: 1px solid #e2e2e2; font-size: 14px; }
.pc-totals p { display: flex; justify-content: space-between; margin: 0 0 8px; }
.pc-total { font-size: 18px; font-weight: 700; }
.pc-empty { font-size: 14px; }
`;

export function PreviewCheckout() {
	const lines = useCartStore((state) => state.lines);
	// The cart lives in the browser's storage: read after mount, so the
	// server's render and the first client render match.
	const [shown, setShown] = useState<CartLine[] | null>(null);
	useEffect(() => setShown(lines.filter((line) => isPreviewPlan(line.planId))), [lines]);
	const name = storeName("Store");
	const totals = (shown ?? []).map(lineTotal);
	const first = totals[0];
	const subtotal =
		first && totals.every((total) => total && total.money.currency === first.money.currency)
			? { units: totals.reduce((sum, total) => sum + (total?.units ?? 0), 0), money: first.money }
			: null;
	const count = (shown ?? []).reduce((sum, line) => sum + line.quantity, 0);

	return (
		<div className="pc">
			<style>{CSS}</style>
			<div className="pc-top">
				<Link to="/">{name}</Link>
			</div>
			<div className="pc-grid">
				<section className="pc-form" aria-label="Checkout">
					<div className="pc-form-in">
						<h2>Contact</h2>
						<input className="pc-field" placeholder="Email" disabled />
						<h2>Delivery</h2>
						<input className="pc-field" placeholder="Full name" disabled />
						<input className="pc-field" placeholder="Address" disabled />
						<div className="pc-row">
							<input className="pc-field" placeholder="City" disabled />
							<input className="pc-field" placeholder="ZIP code" disabled />
						</div>
						<input className="pc-field" placeholder="Phone" disabled />
						<h2>Payment</h2>
						<input className="pc-field" placeholder="Card number" disabled />
						<div className="pc-row">
							<input className="pc-field" placeholder="MM / YY" disabled />
							<input className="pc-field" placeholder="CVC" disabled />
						</div>
						<button type="button" className="pc-pay" disabled>
							Pay now
						</button>
						<p className="pc-note" role="status">
							{NOT_OPEN_YET}
						</p>
					</div>
				</section>
				<section className="pc-sum" aria-label="Order summary">
					<div className="pc-sum-in">
						{shown === null ? null : shown.length === 0 ? (
							<p className="pc-empty">
								Your cart is empty. <Link to="/">Back to the store</Link>
							</p>
						) : (
							<>
								{shown.map((line, index) => {
									const total = totals[index];
									return (
										<div key={line.planId} className="pc-line">
											<span
												className="pc-photo"
												style={line.image ? { backgroundImage: `url(${JSON.stringify(line.image)})` } : undefined}
											>
												<span className="pc-qty">{line.quantity}</span>
											</span>
											<span>{line.title}</span>
											<span>{total ? money(total.units, total.money) : ""}</span>
										</div>
									);
								})}
								<div className="pc-totals">
									<p>
										<span>
											Subtotal · {count} item{count === 1 ? "" : "s"}
										</span>
										<span>{subtotal ? money(subtotal.units, subtotal.money) : ""}</span>
									</p>
									<p>
										<span>Shipping</span>
										<span>Included</span>
									</p>
									<p>
										<span>Tax</span>
										<span>Added at checkout</span>
									</p>
									<p className="pc-total">
										<span>Total</span>
										<span>{subtotal ? money(subtotal.units, subtotal.money) : ""}</span>
									</p>
								</div>
							</>
						)}
					</div>
				</section>
			</div>
		</div>
	);
}
