import { useState } from "react";
import { SHOP } from "../../custom/shop.config";
import { keepLinkCodes } from "../../lib/checkout/link-codes";
import type { HomeData } from "../catalog.functions";
import { signUp } from "../signup.functions";
import { Stars } from "./Cards";
import { ProductPageView } from "./Pages";

// The home page is the store's product: its photos, options, packs and buy
// buttons (Pages.tsx `ProductPageView`), then reviews and the email signup.
// The product is the first one in the catalog's order; its words come from
// Whop and src/custom/catalog.config.ts, the rest from
// src/custom/shop.config.ts.

export function RatingLine() {
	const reviews = SHOP.reviews;
	if (!reviews.rating) return null;
	return (
		<span className="m-rating">
			<Stars size={14} />
			<span>
				{reviews.rating} out of 5{reviews.count ? ` from ${reviews.count} reviews` : ""}
			</span>
		</span>
	);
}

export function Reviews() {
	const reviews = SHOP.reviews;
	if (reviews.items.length === 0) return null;
	return (
		<section className="m-sec" id="reviews" style={{ paddingTop: 80, paddingBottom: 80, gap: 32 }}>
			<div className="m-sec-head" style={{ alignItems: "flex-end" }}>
				<div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
					<h2 className="m-h2">{reviews.title}</h2>
					<RatingLine />
				</div>
			</div>
			<div className="m-reviews">
				{reviews.items.map((review) => (
					<article key={review.who} className="m-review">
						<p>{review.quote}</p>
						<footer>
							<span>{review.who}</span>
							<span>{review.fit}</span>
						</footer>
					</article>
				))}
			</div>
		</section>
	);
}

export function Signup() {
	const signup = SHOP.signup;
	const [email, setEmail] = useState("");
	const [state, setState] = useState<"idle" | "busy" | "done" | "email" | "failed">("idle");
	const [code, setCode] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const submit = async () => {
		setState("busy");
		try {
			const answer = await signUp({ data: { email, page: window.location.href } });
			if (!answer.ok) {
				setState(answer.reason);
				return;
			}
			setCode(answer.code || null);
			// The welcome code goes with every checkout from this tab.
			if (answer.code) keepLinkCodes({ promoCode: answer.code }, () => window.sessionStorage);
			setState("done");
		} catch {
			setState("failed");
		}
	};
	return (
		<section className="m-signup">
			<div className="m-signup-copy">
				<h2 className="m-h2">{signup.title}</h2>
			</div>
			{state === "done" ? (
				<div className="m-signup-done" aria-live="polite">
					{code ? (
						<>
							<span className="m-signup-note" style={{ fontSize: 14 }}>
								{signup.success}
							</span>
							<div style={{ display: "flex", gap: 8 }}>
								<span className="m-code">{code}</span>
								<button
									type="button"
									className="m-btn m-btn-light"
									onClick={() => {
										void navigator.clipboard?.writeText(code).then(() => setCopied(true), () => setCopied(false));
									}}
								>
									{copied ? "Copied" : "Copy"}
								</button>
							</div>
							<span className="m-signup-note">{signup.note}</span>
						</>
					) : (
						<span className="m-signup-note" style={{ fontSize: 15 }}>
							You're on the list.
						</span>
					)}
				</div>
			) : (
				<form
					onSubmit={(event) => {
						event.preventDefault();
						void submit();
					}}
				>
					<label htmlFor="m-email" className="m-sr">
						Email address
					</label>
					<input id="m-email" type="email" required autoComplete="email" placeholder="Email address" value={email} onChange={(event) => setEmail(event.target.value)} />
					<button type="submit" className="m-btn m-btn-light" disabled={state === "busy"}>
						{state === "busy" ? "Signing up" : "Sign up"}
					</button>
					{state === "email" || state === "failed" ? (
						<span role="alert" className="m-signup-note" style={{ flexBasis: "100%", fontSize: 13 }}>
							{state === "email" ? "That email doesn't look right. Check it and try again." : "That didn't go through. Try again in a moment."}
						</span>
					) : null}
				</form>
			)}
		</section>
	);
}

export function HomeView(props: { data: HomeData }) {
	const { product, unread } = props.data;
	return (
		<>
			{product ? (
				<ProductPageView data={product} color={null} home />
			) : (
				<p role={unread ? "alert" : undefined} className="m-empty">
					{unread ? "The shop didn't load. Refresh the page to try again." : "New pieces are on their way. Check back soon."}
				</p>
			)}
			<Reviews />
			<Signup />
		</>
	);
}
