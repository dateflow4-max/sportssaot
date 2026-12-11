import { useEffect, useRef, useState } from "react";
import { CHECK_TEXT, IMPORT_TEXT } from "../import/codes";
import {
	type CheckResult,
	type ImportFacts,
	landedCost,
	type LinkableProduct,
	type LinkableVariant,
	type PreviewAnswer,
	profitBeforeAds,
	type QuoteAnswer,
	readLink,
	type Sealed,
	shipsFromText,
	type StoreSummary,
	usd,
} from "../import/plan";
import { STORE_CONFIG } from "../../custom/store.config";
import { adminAnswer } from "./AdminFrame";
import { importCall, type StepFailure } from "./import-client";

// Link to CJ (the importer page's "Advanced: link products made elsewhere"):
// for options that already exist (for example ones Whop AI built), the
// owner pastes the CJ link, picks the CJ option, the pack size and the
// store's line, and the store writes the private CJ mapping and switches
// the option to CJ's real US stock. The same rules as an import: one-time
// options only, and one CJ line for the whole store.
//
// The store's visible products are read when the page opens. Only the
// store's own (its hero and add-on) count: the section opens on its own
// when one of their options can't be sold (not linked, or set to unlimited
// stock), and says so in one line when none is. Any other product on the
// business is listed apart, plainly, as not sold on the store's page.

function failureText(failure: StepFailure): string {
	return failure.code === "http" ? adminAnswer(failure.status ?? 0).text : IMPORT_TEXT[failure.code];
}

function Checks(props: { checks: CheckResult[] }) {
	return (
		<ul className="ad-checks">
			{props.checks.map((entry) => (
				<li key={entry.id} data-ok={String(entry.ok)}>
					<span aria-hidden="true">{entry.ok === true ? "✓" : entry.ok === false ? "!" : "·"}</span>
					<span>
						{CHECK_TEXT[entry.id] ?? entry.id}
						{entry.ok === false ? ": doesn't match" : ""}
					</span>
				</li>
			))}
		</ul>
	);
}

function LinkPanel(props: { variant: LinkableVariant; store: StoreSummary | null; onLinked?: () => void }) {
	const [link, setLink] = useState("");
	const [facts, setFacts] = useState<{ facts: ImportFacts; sealed: Sealed } | null>(null);
	const [vid, setVid] = useState("");
	const [units, setUnits] = useState("1");
	const [quote, setQuote] = useState<QuoteAnswer | null>(null);
	const [line, setLine] = useState("");
	const [busy, setBusy] = useState<null | "preview" | "quote" | "link">(null);
	const [note, setNote] = useState<{ tone: "good" | "bad"; text: string } | null>(null);
	const [checks, setChecks] = useState<CheckResult[] | null>(null);
	const storeLine = props.store?.line ?? null;
	const storeLineName = storeLine?.line ?? null;
	const unitCount = Number(units);
	const unitsOk = Number.isInteger(unitCount) && unitCount >= 1 && unitCount <= 10;

	async function preview() {
		const read = readLink(link);
		if (read.kind !== "cj") {
			setNote({ tone: "bad", text: "Paste a cjdropshipping.com product link, a CJ product id or a CJ SKU." });
			return;
		}
		setBusy("preview");
		setNote(null);
		setQuote(null);
		const answer = await importCall<PreviewAnswer>({
			step: "preview",
			link: link.trim(),
			role: "link",
			variantId: props.variant.id,
		});
		if (answer.ok) {
			setFacts({ facts: answer.facts, sealed: answer.sealed });
			setVid(answer.facts.variants[0]?.vid ?? "");
		} else {
			setNote({ tone: "bad", text: failureText(answer) });
		}
		setBusy(null);
	}

	// A fresh quote whenever the CJ option or the pack size changes.
	useEffect(() => {
		if (!facts || !vid || !unitsOk) return;
		let live = true;
		setBusy("quote");
		setQuote(null);
		void importCall<QuoteAnswer>({ step: "quote", facts: facts.sealed, vid, units: unitCount }).then((answer) => {
			if (!live) return;
			setBusy(null);
			if (answer.ok) {
				setQuote(answer);
				const offered = answer.quote.options.map((option) => option.line);
				setLine(storeLineName && offered.includes(storeLineName) ? storeLineName : (offered[0] ?? ""));
			} else {
				setNote({ tone: "bad", text: failureText(answer) });
			}
		});
		return () => {
			live = false;
		};
	}, [facts, vid, unitCount, unitsOk, storeLineName]);

	const variantFacts = facts?.facts.variants.find((entry) => entry.vid === vid) ?? null;
	const option = quote?.quote.options.find((entry) => entry.line === line) ?? null;
	const landed = variantFacts && option ? landedCost(variantFacts.cost, unitCount, option.price) : null;
	const lineRefused = storeLine !== null && line !== "" && line !== storeLine.line;
	const ready = facts && variantFacts && option && unitsOk && !lineRefused && busy === null && !checks;

	async function linkIt() {
		if (!facts || !quote) return;
		setBusy("link");
		setNote(null);
		const answer = await importCall<{ ok: true; checks: CheckResult[] }>(
			{
				step: "link",
				facts: facts.sealed,
				quote: quote.sealed,
				variantId: props.variant.id,
				vid,
				units: unitCount,
				line,
			},
			{ retries: 1 },
		);
		if (answer.ok) {
			setChecks(answer.checks);
			const allOk = answer.checks.every((entry) => entry.ok !== false);
			setNote(
				allOk
					? { tone: "good", text: "Linked to CJ ✓ It ships through CJ with CJ's real stock." }
					: { tone: "bad", text: "Saved, but some marks below don't match. Check them." },
			);
			if (allOk) props.onLinked?.();
		} else {
			setNote({ tone: "bad", text: failureText(answer) });
		}
		setBusy(null);
	}

	return (
		<div className="ad-section" style={{ marginTop: 8 }}>
			<div className="ad-field">
				<label htmlFor={`link-${props.variant.id}`}>CJ product link</label>
				<input
					id={`link-${props.variant.id}`}
					className="ad-input"
					inputMode="url"
					value={link}
					onChange={(event) => setLink(event.target.value)}
					disabled={busy !== null || checks !== null}
				/>
			</div>
			<button
				type="button"
				className="ad-button"
				data-kind="quiet"
				disabled={busy !== null || !link.trim() || checks !== null}
				onClick={() => void preview()}
			>
				{busy === "preview" ? "Reading CJ..." : "Read CJ"}
			</button>
			{facts ? (
				<>
					<div className="ad-badges" style={{ marginTop: 12 }}>
						<span className="ad-badge" data-tone={facts.facts.shipsFrom === "cj_warehouse" ? "good" : "caution"}>
							{shipsFromText(facts.facts)}
						</span>
						<span className="ad-badge">{facts.facts.name}</span>
					</div>
					<div className="ad-row">
						<label className="ad-field" style={{ flex: "1 1 220px" }}>
							<span className="ad-hint">CJ option</span>
							<select
								className="ad-select"
								value={vid}
								disabled={busy !== null || checks !== null}
								onChange={(event) => setVid(event.target.value)}
							>
								{facts.facts.variants.map((entry) => (
									<option key={entry.vid} value={entry.vid}>
										{entry.key || entry.vid} ({entry.usStock} {facts.facts.warehouse ? "in its CJ warehouse" : "in the US"}, {usd(entry.cost)})
									</option>
								))}
							</select>
						</label>
						<label className="ad-field">
							<span className="ad-hint">CJ items per sale</span>
							<input
								className="ad-input ad-input-sm"
								inputMode="numeric"
								value={units}
								disabled={busy !== null || checks !== null}
								onChange={(event) => setUnits(event.target.value)}
							/>
						</label>
					</div>
					{quote ? (
						<label className="ad-field">
							<span className="ad-hint">CJ shipping line</span>
							<select
								className="ad-select"
								value={line}
								disabled={busy !== null || checks !== null}
								onChange={(event) => setLine(event.target.value)}
							>
								{quote.quote.options.map((entry) => (
									<option key={entry.line} value={entry.line}>
										{entry.line}: {usd(entry.price)}
										{entry.aging ? `, ${entry.aging} days` : ""}
									</option>
								))}
							</select>
						</label>
					) : busy === "quote" ? (
						<p className="ad-hint">Getting CJ's shipping quote...</p>
					) : null}
					{lineRefused && storeLine ? (
						<p className="ad-warn" data-tone="bad">
							The store's other items ship on {storeLine.line}. Every item must share it, so pick that
							line (or a CJ option that offers it).
						</p>
					) : null}
					{landed !== null && variantFacts ? (
						<p className="ad-hint">
							Landed cost {usd(landed)}; {Math.floor(variantFacts.usStock / unitCount).toLocaleString("en-US")} for sale.
							{props.variant.price !== null
								? ` At its price of ${usd(props.variant.price)}, profit before ads is about ${usd(profitBeforeAds(props.variant.price, landed))} (an estimate).`
								: ""}
						</p>
					) : null}
					<button type="button" className="ad-button" disabled={!ready} onClick={() => void linkIt()}>
						{busy === "link" ? "Linking..." : "Link to CJ"}
					</button>
				</>
			) : null}
			{note ? (
				<p className="ad-status" role="status" data-tone={note.tone}>
					{note.text}
				</p>
			) : null}
			{checks ? <Checks checks={checks} /> : null}
		</div>
	);
}

/**
 * An option of the store's own product that can't be sold: not linked to
 * CJ, or linked but set to unlimited stock (the selling gate wants CJ's real
 * stock; linking again sets it).
 */
function needsWork(variant: LinkableVariant): boolean {
	return variant.visibility === "visible" && (!variant.mapped || variant.unlimitedStock);
}

/** Visible products only, with their visible options. */
function shown(products: LinkableProduct[]): LinkableProduct[] {
	return products
		.filter((product) => product.visibility === "visible")
		.map((product) => ({
			...product,
			variants: product.variants.filter((variant) => variant.visibility === "visible"),
		}))
		.filter((product) => product.variants.length > 0);
}

/**
 * Where a linked option ships from, in words. One linked before the store
 * kept the warehouse (Oct 17) ships from wherever CJ picks: Link again ties
 * it to the warehouse that holds its stock.
 */
function shipsFromWords(mapped: NonNullable<LinkableVariant["mapped"]>): string {
	const where = mapped.from === "US" ? "CJ's US warehouse" : `CJ's warehouse in ${mapped.from}`;
	return mapped.wh ? `ships from ${where}` : `ships from ${where}; Link again to tie it to the one holding its stock`;
}

/** One option's line: linked or not, and for the store's own product, what to do. */
function variantStatus(variant: LinkableVariant, own: boolean): { text: string; bad: boolean } {
	if (variant.mapped && !variant.unlimitedStock) {
		return {
			text: `Linked to CJ ✓ (${variant.mapped.units} per sale${variant.stock !== null ? `, ${variant.stock} in stock` : ""}, ${shipsFromWords(variant.mapped)})`,
			bad: false,
		};
	}
	if (variant.mapped) {
		return own
			? { text: "Uses unlimited stock, so it can't be sold. Tap Link again to use CJ's real stock.", bad: true }
			: { text: "Linked to CJ, with unlimited stock", bad: false };
	}
	if (!own) return { text: variant.oneTime ? "Not linked" : "Not a one-time price, so it can't be linked", bad: false };
	return variant.oneTime
		? { text: "Not linked, so it can't be sold. Link it to CJ, or hide it in Whop.", bad: true }
		: { text: "Not a one-time price, so it can't be sold. Hide it in Whop.", bad: true };
}

export function LinkToCj(props: { store: StoreSummary | null; onLinked?: () => void }) {
	const [products, setProducts] = useState<LinkableProduct[] | null>(null);
	const [busy, setBusy] = useState(false);
	const [note, setNote] = useState<string | null>(null);
	const [open, setOpen] = useState<string | null>(null);

	async function load() {
		setBusy(true);
		setNote(null);
		const answer = await importCall<{ ok: true; products: LinkableProduct[] }>({ step: "products" });
		if (answer.ok) setProducts(shown(answer.products));
		else setNote(failureText(answer));
		setBusy(false);
	}

	// Read once, when the page opens.
	const loaded = useRef(false);
	useEffect(() => {
		if (loaded.current) return;
		loaded.current = true;
		void load();
	});

	// The store sells only its hero and add-on: only their options count.
	const ownIds = new Set([props.store?.hero?.id, props.store?.addOn?.id].filter(Boolean));
	const own = products?.filter((product) => ownIds.has(product.id)) ?? [];
	const others = products?.filter((product) => !ownIds.has(product.id)) ?? [];
	const waiting = own.flatMap((product) => product.variants.filter(needsWork)).length;
	const allLinked = own.length > 0 && waiting === 0;
	const noHero = props.store !== null && !props.store.hero;

	function list(items: LinkableProduct[], mine: boolean) {
		return items.map((product) => (
			<div key={product.id} className="ad-section">
				<h3>{product.title}</h3>
				<ul className="ad-variants">
					{product.variants.map((variant) => {
						const line = variantStatus(variant, mine);
						return (
							<li key={variant.id} className="ad-variant">
								<div className="ad-row" style={{ justifyContent: "space-between" }}>
									<span>
										<strong>{variant.name}</strong>
										{variant.price !== null ? ` ${usd(variant.price)}` : ""}
										<span
											className={line.bad ? "ad-negative" : "ad-small"}
											style={{ display: "block", fontSize: 13 }}
										>
											{line.text}
										</span>
									</span>
									{variant.oneTime ? (
										<button
											type="button"
											className="ad-link-button"
											onClick={() => setOpen(open === variant.id ? null : variant.id)}
										>
											{open === variant.id ? "Close" : variant.mapped ? "Link again" : "Link to CJ"}
										</button>
									) : null}
								</div>
								{open === variant.id ? (
									<LinkPanel
										variant={variant}
										store={props.store}
										onLinked={() => {
											void load();
											props.onLinked?.();
										}}
									/>
								) : null}
							</li>
						);
					})}
				</ul>
			</div>
		));
	}

	return (
		<section className="ad-card">
			<details className="ad-more" open={waiting > 0}>
				<summary>Advanced: link products made elsewhere</summary>
				<p className="ad-hint">
					For a product made outside this page, like one Whop AI built. Products added here are linked
					already.
				</p>
				<button type="button" className="ad-button ad-button-sm" data-kind="quiet" disabled={busy} onClick={() => void load()}>
					{busy ? "Reading the store..." : "Read again"}
				</button>
				{products?.length === 0 ? <p className="ad-hint" style={{ marginTop: 12 }}>No products on sale yet.</p> : null}
				{list(own, true)}
				{others.length > 0 ? (
					<>
						<h3 style={{ marginTop: 16 }}>Other products on your Whop</h3>
						<p className="ad-hint">
							{noHero
								? `Not on this store's page yet: the store sells the product labeled "${STORE_CONFIG.heroLabel}" in Whop.`
								: "Not sold on this store's page."}
						</p>
						{list(others, false)}
					</>
				) : null}
			</details>
			{note ? (
				<p className="ad-status" data-tone="bad">
					{note}
				</p>
			) : null}
			{allLinked ? <p className="ad-hint">Everything your store sells is linked to CJ.</p> : null}
		</section>
	);
}
