import { useEffect, useRef, useState } from "react";
import { IMPORT_TEXT } from "../import/codes";
import { type SearchHit, SHIPS_FROM_TEXT } from "../import/plan";
import { adminAnswer } from "./AdminFrame";
import { importCall, type StepFailure } from "./import-client";

// Find a product on CJ, the importer page's second tab: CJ's keyword search
// (US stock only, CJ's own stock first) and, folded away, a CJ sourcing
// request for something CJ doesn't list. A pasted link from another shop
// lands here too, with a plain "the store ships only through CJ", and CJ is
// searched at once for the words in that link's address (plan.ts
// `keywordFromUrl`; the other site is never opened), as the terminal's
// importer does for such a link (import/headless.ts).

function failureText(failure: StepFailure): string {
	return failure.code === "http" ? adminAnswer(failure.status ?? 0).text : IMPORT_TEXT[failure.code];
}

export function FindOnCj(props: {
	site: string | null;
	keyword: string;
	link: string | null;
	onPick: (pid: string) => void;
}) {
	const [keyword, setKeyword] = useState(props.keyword);
	const [hits, setHits] = useState<SearchHit[] | null>(null);
	const [busy, setBusy] = useState<null | "search" | "source">(null);
	const [note, setNote] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
	const [name, setName] = useState(props.keyword);
	const [image, setImage] = useState("");
	const [price, setPrice] = useState("");
	const [sourced, setSourced] = useState(false);

	async function runSearch(words = keyword) {
		setBusy("search");
		setNote(null);
		const answer = await importCall<{ ok: true; hits: SearchHit[] }>({ step: "search", keyword: words.trim() });
		if (answer.ok) setHits(answer.hits);
		else setNote({ tone: "bad", text: failureText(answer) });
		setBusy(null);
	}

	// Another shop's link with words in its address: search CJ for them once, at once.
	const searched = useRef(false);
	useEffect(() => {
		if (searched.current || !props.site || props.keyword.trim().length < 2) return;
		searched.current = true;
		void runSearch(props.keyword);
		// Once, for the link this tab opened with (the parent remounts it for another).
	}, []);

	async function runSourcing() {
		const target = price.trim() ? Number(price.replace(/[$,\s]/g, "")) : null;
		if (!name.trim() || !/^https:\/\/\S+$/.test(image.trim()) || image.trim().length > 200) {
			setNote({ tone: "bad", text: "CJ needs a product name and a photo address starting with https:// (200 characters at most)." });
			return;
		}
		if (target !== null && !(Number.isFinite(target) && target > 0)) {
			setNote({ tone: "bad", text: "The target price isn't a number." });
			return;
		}
		setBusy("source");
		setNote(null);
		const answer = await importCall<{ ok: true; requested: boolean }>({
			step: "source",
			name: name.trim(),
			image: image.trim(),
			url: props.link && props.link.length <= 200 && /^https?:\/\//.test(props.link) ? props.link : null,
			price: target === null ? null : Math.round(target * 100) / 100,
		});
		if (answer.ok) {
			setSourced(true);
			setNote({
				tone: "good",
				text: "Sent to CJ. CJ answers in MyCJ under Sourcing, usually within a day. When it finds the product, paste its CJ link here.",
			});
		} else {
			setNote({ tone: "bad", text: failureText(answer) });
		}
		setBusy(null);
	}

	return (
		<div>
			{props.site ? (
				<p className="ad-warn" data-tone="caution">
					This store ships orders automatically only through CJ, so it can't sell from {props.site}.
					{props.site === "Alibaba"
						? " Alibaba sells wholesale, with minimum order quantities: it isn't a dropshipping supplier."
						: ""}{" "}
					{props.keyword.trim().length >= 2
						? "Here's what CJ's US warehouse has for the words in that link. Pick one to preview it."
						: "That link's address has no product words: type what the product is below and search CJ."}
				</p>
			) : null}
			<form
				onSubmit={(event) => {
					event.preventDefault();
					if (keyword.trim().length >= 2) void runSearch();
				}}
			>
				<div className="ad-field">
					<label htmlFor="cj-search">Search CJ's US warehouse</label>
					<input
						id="cj-search"
						className="ad-input"
						value={keyword}
						maxLength={100}
						placeholder="gap duster"
						onChange={(event) => setKeyword(event.target.value)}
						disabled={busy !== null}
					/>
					<span className="ad-hint">A few plain words work best, like "gap duster".</span>
				</div>
				<button type="submit" className="ad-button" disabled={busy !== null || keyword.trim().length < 2}>
					{busy === "search" ? "Searching CJ..." : "Search CJ"}
				</button>
			</form>
			{hits !== null ? (
				hits.length === 0 ? (
					<p className="ad-hint" style={{ marginTop: 12 }}>
						Nothing in CJ's US warehouse for that. Try other words, or ask CJ to find it below.
					</p>
				) : (
					<ul className="ad-hits">
						{hits.map((hit) => (
							<li key={hit.pid} className="ad-hit">
								{hit.image ? (
									<img src={hit.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
								) : (
									<span className="ad-hit-blank" />
								)}
								<div>
									<p className="ad-hit-name">{hit.name || "Untitled CJ product"}</p>
									<div className="ad-badges" style={{ marginBottom: 6 }}>
										<span className="ad-badge" data-tone={hit.shipsFrom === "cj_warehouse" ? "good" : "caution"}>
											{SHIPS_FROM_TEXT[hit.shipsFrom]}
										</span>
										{hit.price ? <span className="ad-badge">CJ price ${hit.price}</span> : null}
										{hit.stock !== null ? (
											<span className="ad-badge">{hit.stock.toLocaleString("en-US")} in stock</span>
										) : null}
										{hit.listedNum !== null ? (
											<span className="ad-badge">Listed by {hit.listedNum.toLocaleString("en-US")}</span>
										) : null}
										{hit.days ? <span className="ad-badge">{hit.days} days</span> : null}
									</div>
									<button type="button" className="ad-button" data-kind="quiet" onClick={() => props.onPick(hit.pid)}>
										Preview this one
									</button>
								</div>
							</li>
						))}
					</ul>
				)
			) : null}

			<details className="ad-more ad-section" open={Boolean(props.site) && hits !== null && hits.length === 0}>
				<summary>Not on CJ? Ask CJ to find it</summary>
				<p className="ad-hint">CJ looks for a supplier and answers in MyCJ, usually within a day.</p>
				<div className="ad-field">
					<label htmlFor="source-name">Product name</label>
					<input
						id="source-name"
						className="ad-input"
						value={name}
						maxLength={200}
						onChange={(event) => setName(event.target.value)}
						disabled={busy !== null || sourced}
					/>
				</div>
				<div className="ad-field">
					<label htmlFor="source-image">Photo address</label>
					<input
						id="source-image"
						className="ad-input"
						inputMode="url"
						placeholder="https://..."
						value={image}
						maxLength={200}
						onChange={(event) => setImage(event.target.value)}
						disabled={busy !== null || sourced}
					/>
					<span className="ad-hint">Right-click the product's photo on the other site and copy its address.</span>
				</div>
				<div className="ad-field">
					<label htmlFor="source-price">Target CJ price (optional, USD)</label>
					<input
						id="source-price"
						className="ad-input ad-input-sm"
						inputMode="decimal"
						value={price}
						onChange={(event) => setPrice(event.target.value)}
						disabled={busy !== null || sourced}
					/>
				</div>
				<button
					type="button"
					className="ad-button"
					data-kind="quiet"
					disabled={busy !== null || sourced}
					onClick={() => void runSourcing()}
				>
					{busy === "source" ? "Sending to CJ..." : sourced ? "Sent to CJ" : "Ask CJ to find it"}
				</button>
			</details>
			{note ? (
				<p className="ad-status" role="status" data-tone={note.tone}>
					{note.text}
				</p>
			) : null}
		</div>
	);
}
