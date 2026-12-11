import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHECK_TEXT, IMPORT_TEXT } from "../import/codes";
import {
	type CheckResult,
	descriptorFor,
	descriptorOk,
	DESCRIPTION_LIMIT,
	type PreviewAnswer,
	type QuoteAnswer,
	readLink,
	type StoreSummary,
	TITLE_LIMIT,
} from "../import/plan";
import { defaultProduct, pidOf, productByKey, productForPid } from "../../custom/products";
import { cjProductPage, packLineText, storeSendsOrders, WHOP_FULFILLMENT_INSTALL_URL } from "../order-sender";
import { adminAnswer } from "./AdminFrame";
import { DraftEditor } from "./DraftEditor";
import { FindOnCj } from "./FindOnCj";
import {
	applyConfigured,
	applyConfiguredAddOn,
	combosOf,
	type Draft,
	importCall,
	linesFor,
	newDraft,
	optionProblem,
	priceCombos,
	type Quotes,
	type StepFailure,
} from "./import-client";
import {
	type Frozen,
	myProductsNote,
	newRun,
	packLinesOf,
	type RunPlan,
	type RunState,
	runMyProductsNote,
	runPlan,
	sealedQuotes,
} from "./import-run";
import { PAY_IN_MYCJ, PAY_IN_MYCJ_WHOP_FULFILLMENT } from "./hub-shared";
import { LinkToCj } from "./LinkToCj";
import { productStatus, productStatusLine } from "./shared";

// Add a product (/admin/import?link=): the owner pastes a CJ product link
// (or a pid or CJ SKU). The store reads CJ and shows a preview; nothing is
// created until the owner taps Create, and then the page runs the store's
// short create steps in order, showing each, and reads everything back.
//
// - A link from another shop gets a plain "we can't ship from there" and
//   CJ's keyword search, plus a CJ sourcing request.
// - The hero comes first; an add-on (pasted below it) must ship from the
//   same place on the same CJ line, so one order is one parcel.
// - With no link, a store with no hero gets its default product's link
//   (products.config.ts). A link to a product with a block there is set
//   from it: its option in packs, its prices (no compare-at), its name,
//   facts and photos in order. The owner can still change everything.
// - "Replace my product": the new hero is made hidden next to the
//   current one, which is archived with its add-on only once every new
//   option checks out, just before the new one goes live.
// - The same steps run headless with `bun run import` (scripts/import.ts).
// - The page leads with one status block: what the store sells now and
//   whether it's linked to CJ, or "No product yet". Then two tabs: paste a
//   CJ link, or find a product on CJ (FindOnCj.tsx).
// - "Advanced: link products made elsewhere" (LinkToCj.tsx), at the
//   bottom, links options that already exist. It opens on its own only
//   when an option of the store's own product can't be sold.
// - The done card follows the store's selling answer, read again after
//   the run: on the home page now, or what's left in the hub.
// - Created, the products are added to the owner's CJ My Products. The
//   done card says what's next: the test order with the store's own
//   sender; with Whop Fulfillment sending the orders, what to do there and
//   the exact lines to confirm in its Map products.
//
// UNTESTED: the create steps have not run against Whop or CJ yet.

type StoreState =
	| { status: "loading" }
	| { status: "ready"; connected: boolean; store: StoreSummary }
	| { status: "failed"; text: string };

type MainState = { kind: "idle" } | { kind: "reading" } | { kind: "failed"; text: string };

/** The Find tab's starting point: a pasted link from another shop, or words. */
type FindStart = { site: string | null; keyword: string; link: string | null; note: string | null };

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

export function ImportForm(props: { initialLink: string }) {
	const [link, setLink] = useState(props.initialLink);
	const [storeState, setStoreState] = useState<StoreState>({ status: "loading" });
	const [main, setMain] = useState<MainState>({ kind: "idle" });
	const [tab, setTab] = useState<"paste" | "find">("paste");
	const [find, setFind] = useState<FindStart>({ site: null, keyword: "", link: null, note: null });
	// Whether the home page sells the hero now (the selling gate's rule); null: unknown.
	const [selling, setSelling] = useState<boolean | null>(null);
	const [hero, setHero] = useState<Draft | null>(null);
	const [addOn, setAddOn] = useState<Draft | null>(null);
	const [addOnLink, setAddOnLink] = useState("");
	const [addOnNote, setAddOnNote] = useState<string | null>(null);
	const [addOnBusy, setAddOnBusy] = useState(false);
	const [quotes, setQuotes] = useState<Quotes>({});
	const [lineChoice, setLineChoice] = useState("");
	const [descriptor, setDescriptor] = useState("");
	const [plan, setPlan] = useState<RunPlan | null>(null);
	const [run, setRun] = useState<RunState | null>(null);
	const [running, setRunning] = useState(false);
	const [replace, setReplace] = useState(false);
	const [configNotes, setConfigNotes] = useState<string[]>([]);
	const quoting = useRef(false);
	const autoRan = useRef(false);
	const prefilled = useRef(false);

	const store = storeState.status === "ready" ? storeState.store : null;
	const connected = storeState.status === "ready" && storeState.connected;
	// Replacing applies only while the store has a hero to replace.
	const replacing = replace && Boolean(store?.hero);
	// What a pasted link becomes: the hero (also when replacing it), or the
	// add-on once a hero exists.
	const mainRole: "hero" | "add-on" | null = !store
		? null
		: !store.hero || replacing
			? "hero"
			: !store.addOn
				? "add-on"
				: null;
	const locked = plan !== null;

	const loadStore = useCallback(async () => {
		const answer = await importCall<{
			ok: true;
			connected: boolean;
			store: StoreSummary;
			selling?: boolean | null;
		}>({ step: "store", selling: true });
		setStoreState(
			answer.ok
				? { status: "ready", connected: answer.connected, store: answer.store }
				: { status: "failed", text: failureText(answer) },
		);
		if (answer.ok) setSelling(answer.selling ?? null);
		return answer.ok ? answer : null;
	}, []);

	useEffect(() => {
		void loadStore();
	}, [loadStore]);

	// No link given and no hero yet: the store's default product.
	useEffect(() => {
		if (prefilled.current || props.initialLink.trim() || !store) return;
		prefilled.current = true;
		if (!store.hero) setLink((current) => current || defaultProduct()?.cjLink || "");
	}, [store, props.initialLink]);

	const previewMain = useCallback(
		async (input: string) => {
			const read = readLink(input);
			if (read.kind === "empty") return;
			if (read.kind === "other") {
				setMain({ kind: "idle" });
				setFind({ site: read.site, keyword: read.keyword, link: input.trim(), note: null });
				setTab("find");
				return;
			}
			if (read.kind === "cj_page" || read.kind === "words") {
				setMain({ kind: "idle" });
				setFind({
					site: null,
					keyword: read.keyword,
					link: null,
					note:
						read.kind === "cj_page"
							? "That CJ page isn't one product's page. Open the product and paste its address (it ends in -p- and a number, then .html), or search here."
							: null,
				});
				setTab("find");
				return;
			}
			if (!mainRole) {
				setMain({
					kind: "failed",
					text: "Your store already has its product and add-on. Tick Replace my product to swap the product.",
				});
				return;
			}
			setMain({ kind: "reading" });
			const answer = await importCall<PreviewAnswer>({ step: "preview", link: input.trim(), role: mainRole });
			if (!answer.ok) {
				setMain({ kind: "failed", text: failureText(answer) });
				return;
			}
			setMain({ kind: "idle" });
			setStoreState({ status: "ready", connected: true, store: answer.store });
			let draft = newDraft(answer.facts, answer.sealed);
			const notes: string[] = [];
			if (mainRole === "hero") {
				// A product with a block in products.config.ts is set from it.
				const block = productForPid(answer.facts.pid);
				const applied = block ? applyConfigured(draft, block) : null;
				if (block && applied) {
					draft = applied.draft;
					notes.push(
						`Filled in from the store's setup for ${block.name}: packs of 1 to 3 at its prices, its title, text and photos.`,
						...applied.notes,
						...(block.caution?.trim() ? [block.caution.trim()] : []),
					);
					if (block.addOn && !replacing && !answer.store.addOn) setAddOnLink(block.addOn.cjLink);
				} else if (block) {
					notes.push(`CJ no longer has the usual option for ${block.name} in US stock. Check the options below.`);
				}
				setHero(draft);
				setAddOn(null);
			} else {
				// The store's hero block's add-on, when this is it.
				const block = productForPid(answer.store.hero?.pids[0]);
				const applied =
					block?.addOn && pidOf(block.addOn.cjLink)?.toLowerCase() === answer.facts.pid.toLowerCase()
						? applyConfiguredAddOn(draft, block)
						: null;
				if (applied) draft = applied.draft;
				setAddOn(draft);
			}
			setConfigNotes(notes);
			setDescriptor((current) => current || descriptorFor(answer.store.storeName || answer.facts.name));
		},
		[mainRole, replacing],
	);

	// A link in the address (from an agent or the hub) is read once: a CJ
	// link as soon as the store is known, any other at once.
	useEffect(() => {
		if (autoRan.current || !props.initialLink.trim()) return;
		if (readLink(props.initialLink).kind === "cj" && (!store || !connected)) return;
		autoRan.current = true;
		void previewMain(props.initialLink);
	}, [store, connected, props.initialLink, previewMain]);

	async function previewAddOn() {
		const read = readLink(addOnLink);
		if (read.kind !== "cj" || !hero) {
			setAddOnNote("Paste a CJ product link for the add-on.");
			return;
		}
		setAddOnBusy(true);
		setAddOnNote(null);
		const answer = await importCall<PreviewAnswer>({
			step: "preview",
			link: addOnLink.trim(),
			role: "add-on",
			hero: hero.sealed,
		});
		if (answer.ok) {
			const draft = newDraft(answer.facts, answer.sealed);
			// The hero's block's add-on, when this is it.
			const block = productByKey(hero.configured);
			const applied =
				block?.addOn && pidOf(block.addOn.cjLink)?.toLowerCase() === answer.facts.pid.toLowerCase()
					? applyConfiguredAddOn(draft, block)
					: null;
			setAddOn(applied ? applied.draft : draft);
		} else setAddOnNote(failureText(answer));
		setAddOnBusy(false);
	}

	// The hero option an add-on is quoted with: the store's hero, or the
	// first option the hero draft sells.
	const heroAlong =
		mainRole === "add-on" ? "store" : (hero?.rows.find((row) => row.include)?.vid ?? null);
	useEffect(() => {
		if (addOn && addOn.alongside !== heroAlong) setAddOn({ ...addOn, alongside: heroAlong });
	}, [addOn, heroAlong]);

	// CJ's shipping quotes, one call at a time (CJ allows one a second), for
	// every option and pack size the drafts would make. An add-on's are for
	// it in the hero's parcel.
	useEffect(() => {
		if (quoting.current) return;
		const wanted = [hero, addOn].flatMap((draft) =>
			draft && (draft.facts.role !== "add-on" || draft.alongside)
				? combosOf(draft).map((combo) => ({ draft, combo }))
				: [],
		);
		const next = wanted.find(({ combo }) => !quotes[combo.quoteKey]);
		if (!next) return;
		quoting.current = true;
		setQuotes((current) => ({ ...current, [next.combo.quoteKey]: { status: "loading" } }));
		const along = next.draft.facts.role === "add-on" ? next.draft.alongside : null;
		void importCall<QuoteAnswer>({
			step: "quote",
			facts: next.draft.sealed,
			vid: next.combo.vid,
			units: next.combo.units,
			...(along && along !== "store" ? { hero: hero?.sealed ?? null, heroVid: along } : {}),
		}).then((answer) => {
			quoting.current = false;
			setQuotes((current) => ({
				...current,
				[next.combo.quoteKey]: answer.ok
					? { status: "ready", quote: answer.quote, sealed: answer.sealed }
					: { status: "failed", code: answer.code },
			}));
		});
	}, [hero, addOn, quotes]);

	const drafts = [hero, addOn];
	const lineInfo = linesFor(drafts, quotes);
	// The current items' line binds new ones, unless they're being replaced.
	const storeLine = replacing ? null : (store?.line?.line ?? null);
	const allowed = storeLine ? lineInfo.lines.filter((entry) => entry === storeLine) : lineInfo.lines;
	const line = allowed.includes(lineChoice) ? lineChoice : (allowed[0] ?? null);
	const heroPriced = hero ? priceCombos(hero, quotes, line) : [];
	const addOnPriced = addOn ? priceCombos(addOn, quotes, line) : [];
	const totalQuotes = drafts.reduce((sum, draft) => sum + (draft ? combosOf(draft).length : 0), 0);
	const readyQuotes = drafts.reduce(
		(sum, draft) =>
			sum + (draft ? combosOf(draft).filter((combo) => quotes[combo.quoteKey]?.status === "ready").length : 0),
		0,
	);

	function blockers(): string[] {
		const reasons: string[] = [];
		if (!hero && !addOn) return ["Preview a product first."];
		if (!connected) reasons.push("Connect CJ first.");
		if (lineInfo.waiting) reasons.push("Waiting for CJ's shipping quotes.");
		else if (lineInfo.missing) reasons.push("CJ didn't quote every option.");
		else if (!line) reasons.push("No CJ shipping line ships every chosen option together.");
		if (!descriptorOk(descriptor)) reasons.push("Fix the card statement name.");
		for (const [draft, priced, name] of [
			[hero, heroPriced, "product"],
			[addOn, addOnPriced, "add-on"],
		] as const) {
			if (!draft) continue;
			const title = draft.title.trim();
			if (!title || title.length > TITLE_LIMIT) reasons.push(`The ${name} needs a title.`);
			if (draft.description.length > DESCRIPTION_LIMIT) reasons.push(`The ${name}'s description is too long.`);
			if (!draft.photos.some(Boolean)) reasons.push(`Pick at least one photo for the ${name}.`);
			const issue = optionProblem(draft);
			if (issue) reasons.push(`${name === "product" ? "Product" : "Add-on"}: ${issue}`);
			if (priced.length === 0) reasons.push(`The ${name} has nothing to sell.`);
			if (priced.some((entry) => entry.problem || entry.price === null)) {
				reasons.push(`Fix the ${name}'s prices.`);
			}
			if (name === "product" && draft.facts.shipsFrom === "partner" && !draft.partnerOk) {
				reasons.push("Confirm the partner supplier's product, or pick one CJ ships itself.");
			}
			if (name === "add-on" && !draft.facts.hero?.sameSource) {
				reasons.push("The add-on ships from a different place than your product.");
			}
		}
		if (hero && store?.hero && !replacing) {
			reasons.push("Your store already has a product. Tick Replace my product to swap it.");
		}
		if (replacing && addOn) reasons.push("Add the add-on after the new product is live: remove it here for now.");
		return [...new Set(reasons)];
	}

	async function create() {
		if (!line) return;
		const products: Frozen[] = [];
		for (const [role, draft] of [
			["hero", hero],
			["add-on", addOn],
		] as const) {
			if (!draft) continue;
			const priced = priceCombos(draft, quotes, line);
			const sealed = sealedQuotes(priced, quotes);
			if (!sealed) return;
			products.push({ role, draft, priced, quotes: sealed });
		}
		const next: RunPlan = { products, descriptor, line, replace: replacing && Boolean(hero) };
		const state = newRun(next);
		setPlan(next);
		setRun(state);
		setRunning(true);
		// Read again once the run ends: until then, unknown.
		setSelling(null);
		const finished = await runPlan(next, state, setRun);
		setRunning(false);
		if (finished.finished) void loadStore();
	}

	async function retry() {
		if (!plan || !run) return;
		setRunning(true);
		setSelling(null);
		const finished = await runPlan(plan, run, setRun);
		setRunning(false);
		if (finished.finished) void loadStore();
	}

	function startOver() {
		setPlan(null);
		setRun(null);
		setHero(null);
		setAddOn(null);
		setAddOnLink("");
		setLink("");
		setReplace(false);
		setConfigNotes([]);
		setMain({ kind: "idle" });
		setTab("paste");
		void loadStore();
	}

	const reasons = blockers();
	const linkRead = readLink(link);
	const allGreen =
		run?.finished &&
		run.readBacks.every(
			(entry) =>
				entry.readBack.product.every((item) => item.ok !== false) &&
				entry.readBack.variants.every((variant) => variant.checks.every((item) => item.ok !== false)),
		);

	const status = storeState.status === "ready" ? productStatus(store, selling) : null;
	const heroPids = store?.hero?.pids ?? [];
	const statusLine = status ? productStatusLine(status) : null;
	const isDefault = !store?.hero && !props.initialLink.trim() && link === defaultProduct()?.cjLink;

	return (
		<>
			<section className="ad-card">
				<h2>Your product</h2>
				{storeState.status === "loading" ? <p className="ad-hint">Checking the store...</p> : null}
				{storeState.status === "failed" ? (
					<p className="ad-status" data-tone="bad">
						{storeState.text}
					</p>
				) : null}
				{statusLine ? (
					<p className="ad-lead" data-tone={statusLine.tone ?? undefined}>
						<span aria-hidden="true">{statusLine.mark}</span>
						<span>{statusLine.text}</span>
					</p>
				) : null}
				{heroPids.length === 1 && store?.hero ? (
					<p className="ad-hint">
						<a href={cjProductPage(heroPids[0] as string, store.hero.title)} target="_blank" rel="noreferrer">
							See it on CJ ↗
						</a>
					</p>
				) : heroPids.length > 1 ? (
					<p className="ad-hint">Linked to {heroPids.length} CJ products.</p>
				) : null}
				{status?.state === "linked" && status.selling === false ? (
					<p className="ad-next">
						<Link to="/admin">See what's left in the hub</Link>
					</p>
				) : null}
				{status?.state === "selling" ? (
					<p className="ad-next">
						<Link to="/admin">See what's next in the hub</Link>
					</p>
				) : null}
				{status?.state === "partly" ? (
					<p className="ad-hint">Link the rest under Advanced, at the bottom of this page.</p>
				) : null}
				{status?.state === "stock" ? (
					<p className="ad-hint">Tap Link again on those options under Advanced, at the bottom of this page.</p>
				) : null}
				{(status?.state === "selling" || status?.state === "linked") && status.addOnWaiting ? (
					<p className="ad-hint">Link the add-on under Advanced, at the bottom of this page.</p>
				) : null}
				{storeState.status === "ready" && !connected ? (
					<p className="ad-warn" data-tone="bad">
						CJ isn't connected yet. <Link to="/admin/connect">Connect CJ</Link> first.
					</p>
				) : null}
			</section>

			{storeState.status === "ready" && !locked ? (
				<section className="ad-card">
					<h2>
						{mainRole === "hero"
							? store?.hero
								? "Replace your product"
								: "Add your product"
							: mainRole === "add-on"
								? "Add an add-on (optional)"
								: "Change your product"}
					</h2>
					<p>
						{mainRole === "hero"
							? "Nothing is made until you check the preview and tap Create."
							: mainRole === "add-on"
								? "A small extra buyers can add to their order. It ships with your product from CJ."
								: "Your store has its product and add-on."}
					</p>
					{store?.hero ? (
						<label className="ad-check">
							<input
								type="checkbox"
								checked={replace}
								disabled={main.kind === "reading"}
								onChange={(event) => {
									setReplace(event.target.checked);
									setHero(null);
									setAddOn(null);
									setConfigNotes([]);
								}}
							/>
							<span>
								Replace my product. The new one goes live once it checks out; your current product
								{store.addOn ? " and its add-on are" : " is"} archived in Whop (you can restore{" "}
								{store.addOn ? "them" : "it"} there).
							</span>
						</label>
					) : null}
					{mainRole ? (
						<>
							<div className="ad-tabs" role="tablist" aria-label="How to add it">
								<button
									type="button"
									role="tab"
									className="ad-tab"
									aria-selected={tab === "paste"}
									onClick={() => setTab("paste")}
								>
									Paste a CJ link
								</button>
								<button
									type="button"
									role="tab"
									className="ad-tab"
									aria-selected={tab === "find"}
									onClick={() => setTab("find")}
								>
									Find a product on CJ
								</button>
							</div>
							{tab === "paste" ? (
								<form
									onSubmit={(event) => {
										event.preventDefault();
										void previewMain(link);
									}}
								>
									{isDefault ? (
										<p className="ad-hint">
											Filled in: the store's default product, {defaultProduct()?.name}. Tap Preview, or
											paste another link.
										</p>
									) : null}
									<div className="ad-field">
										<label htmlFor="cj-link">CJ product link</label>
										<input
											id="cj-link"
											className="ad-input"
											type="text"
											inputMode="url"
											autoComplete="off"
											placeholder="https://cjdropshipping.com/product/...-p-....html"
											value={link}
											onChange={(event) => setLink(event.target.value)}
											disabled={main.kind === "reading"}
										/>
										<span className="ad-hint">
											{linkRead.kind === "cj"
												? "pid" in linkRead.ref
													? `CJ product ${linkRead.ref.pid}`
													: `CJ product SKU ${linkRead.ref.productSku}`
												: "Copy it from the product's page on cjdropshipping.com."}
										</span>
									</div>
									<button
										type="submit"
										className="ad-button"
										disabled={
											main.kind === "reading" ||
											!link.trim() ||
											(linkRead.kind === "cj" && !connected)
										}
									>
										{main.kind === "reading"
											? "Reading CJ..."
											: linkRead.kind === "cj" || linkRead.kind === "empty"
												? "Preview"
												: "Search CJ for it"}
									</button>
								</form>
							) : (
								<>
									{find.note ? (
										<p className="ad-warn" data-tone="caution">
											{find.note}
										</p>
									) : null}
									<FindOnCj
										key={`${find.site ?? ""}|${find.keyword}`}
										site={find.site}
										keyword={find.keyword}
										link={find.link}
										onPick={(pid) => {
											setLink(pid);
											setTab("paste");
											void previewMain(pid);
										}}
									/>
								</>
							)}
						</>
					) : null}
					{main.kind === "failed" ? (
						<p className="ad-status" role="status" data-tone="bad">
							{main.text}
						</p>
					) : null}
				</section>
			) : null}

			{hero && configNotes.length > 0 ? (
				<ul className="ad-list" style={{ marginTop: 16 }}>
					{configNotes.map((note) => (
						<li key={note}>{note}</li>
					))}
				</ul>
			) : null}

			{hero ? (
				<DraftEditor role="hero" draft={hero} priced={heroPriced} line={line} disabled={locked} onChange={setHero} />
			) : null}

			{hero && !store?.addOn && !replacing && !locked ? (
				<section className="ad-card">
					<h2>Add-on (optional)</h2>
					<p>A small extra buyers can add. It must ship with your product, in the same parcel.</p>
					<div className="ad-field">
						<label htmlFor="addon-link">Add-on's CJ link</label>
						<input
							id="addon-link"
							className="ad-input"
							inputMode="url"
							value={addOnLink}
							onChange={(event) => setAddOnLink(event.target.value)}
							disabled={addOnBusy}
						/>
					</div>
					<button
						type="button"
						className="ad-button"
						data-kind="quiet"
						disabled={addOnBusy || !addOnLink.trim()}
						onClick={() => void previewAddOn()}
					>
						{addOnBusy ? "Reading CJ..." : addOn ? "Preview a different add-on" : "Preview the add-on"}
					</button>
					{addOnNote ? (
						<p className="ad-status" data-tone="bad">
							{addOnNote}
						</p>
					) : null}
				</section>
			) : null}

			{addOn ? (
				<DraftEditor
					role="add-on"
					draft={addOn}
					priced={addOnPriced}
					line={line}
					disabled={locked}
					onChange={setAddOn}
					onRemove={hero ? () => setAddOn(null) : undefined}
				/>
			) : null}

			{hero || addOn ? (
				<section className="ad-card">
					<h2>Create</h2>
					<div className="ad-field">
						<label htmlFor="cj-line">CJ shipping line</label>
						{allowed.length > 0 ? (
							<select
								id="cj-line"
								className="ad-select"
								value={line ?? ""}
								disabled={locked}
								onChange={(event) => setLineChoice(event.target.value)}
							>
								{allowed.map((entry) => (
									<option key={entry} value={entry}>
										{entry}
									</option>
								))}
							</select>
						) : null}
						<span className="ad-hint">
							{lineInfo.waiting
								? `Getting CJ's shipping quotes (${readyQuotes} of ${totalQuotes})...`
								: lineInfo.missing
									? "CJ didn't quote some options."
									: allowed.length === 0
										? storeLine
											? `Your store ships on ${storeLine}, and CJ doesn't offer it for every option here. Untick the ones that differ, or pick another product.`
											: "No CJ line ships every option here together. Untick the ones that differ."
										: "Every item ships on this one line, so an order is one parcel. Cheapest first."}
						</span>
						{lineInfo.missing && !locked ? (
							<button
								type="button"
								className="ad-link-button"
								onClick={() =>
									setQuotes((current) =>
										Object.fromEntries(Object.entries(current).filter(([, state]) => state.status !== "failed")),
									)
								}
							>
								Ask CJ again
							</button>
						) : null}
					</div>
					<div className="ad-field">
						<label htmlFor="descriptor">Card statement name</label>
						<input
							id="descriptor"
							className="ad-input ad-mono"
							value={descriptor}
							maxLength={22}
							disabled={locked}
							onChange={(event) => setDescriptor(event.target.value.toUpperCase())}
						/>
						<span className="ad-hint">
							What buyers see on their card statement: WHOP* and up to 17 letters, digits or spaces.
						</span>
						{descriptor && !descriptorOk(descriptor) ? (
							<span className="ad-status" data-tone="bad">
								Start with WHOP*, then 1 to 17 capital letters, digits or spaces.
							</span>
						) : null}
					</div>
					{!locked ? (
						<>
							{reasons.length > 0 ? (
								<ul className="ad-list" style={{ marginBottom: 12 }}>
									{reasons.map((reason) => (
										<li key={reason}>{reason}</li>
									))}
								</ul>
							) : (
								<p className="ad-hint">
									Create makes the product in Whop with every option linked to CJ, then checks each one.
								</p>
							)}
							<button type="button" className="ad-button" disabled={reasons.length > 0} onClick={() => void create()}>
								Create
							</button>
						</>
					) : null}

					{run ? (
						<>
							<ol className="ad-progress" aria-live="polite">
								{run.tasks.map((task) => {
									// A product CJ didn't confirm adding to My Products: a note, not a stop.
									const noted = task.kind === "my_products" && myProductsNote(run.results[task.id]) !== null;
									const state =
										run.results[task.id] !== undefined
											? noted
												? "noted"
												: "done"
											: run.failed?.taskId === task.id
												? "failed"
												: run.current === task.id
													? "current"
													: "waiting";
									return (
										<li key={task.id} data-state={state === "noted" ? "waiting" : state}>
											<span aria-hidden="true">
												{state === "done"
													? "✓"
													: state === "noted"
														? "·"
														: state === "failed"
															? "!"
															: state === "current"
																? "…"
																: "○"}
											</span>
											<span>{task.label}</span>
										</li>
									);
								})}
							</ol>
							{run.failed ? (
								<>
									<p className="ad-status" role="alert" data-tone="bad">
										{run.failed.code === "http" ? adminAnswer(0).text : IMPORT_TEXT[run.failed.code]}
									</p>
									{run.failed.archived?.length ? (
										<p className="ad-warn" data-tone="bad">
											Archived and not put back: {run.failed.archived.join(", ")}. Until the new product is live
											or {run.failed.archived.length === 1 ? "it is" : "they are"} restored, the store may have
											nothing on sale. Try again from here, or restore{" "}
											{run.failed.archived.length === 1 ? "it" : "them"} in Whop (Products, Archived).
										</p>
									) : null}
									<div className="ad-row" style={{ marginTop: 12 }}>
										<button type="button" className="ad-button" disabled={running} onClick={() => void retry()}>
											Try again from here
										</button>
										<button
											type="button"
											className="ad-button"
											data-kind="quiet"
											disabled={running}
											onClick={startOver}
										>
											Start over
										</button>
									</div>
									<p className="ad-hint" style={{ marginTop: 8 }}>
										Starting over keeps anything already made in Whop, hidden. Delete it there if you
										don't want it.
									</p>
								</>
							) : null}
						</>
					) : null}
				</section>
			) : null}

			{run?.finished ? (
				<section className="ad-card">
					<h2>{allGreen ? "Done: every option is linked to CJ ✓" : "Created, with marks to check"}</h2>
					<p>
						{!allGreen ? (
							"Some fields read back differently: the marks say which. Fix them in Whop, or link the option again under Advanced."
						) : selling === true ? (
							"It's on your home page now."
						) : selling === false ? (
							<>
								Not on sale yet: <Link to="/admin">see what's left in the hub</Link>.
							</>
						) : (
							"Check your home page in a minute."
						)}
					</p>
					{run.readBacks.map(({ role, readBack }) => {
						const frozen = plan?.products.find((entry) => entry.role === role);
						return (
							<div key={role} className="ad-section">
								<h3>{role === "hero" ? "Your product" : "Add-on"}</h3>
								<Checks checks={readBack.product} />
								{readBack.variants.map((variant) => {
									const priced = frozen?.priced.find(
										(entry) => entry.combo.vid === variant.vid && entry.combo.units === variant.units,
									);
									const name = [
										priced?.combo.row.values.filter(Boolean).join(" / "),
										frozen?.draft.packs ? `${variant.units} pack` : "",
									]
										.filter(Boolean)
										.join(", ");
									return (
										<div key={variant.variantId}>
											<strong>{name || "Option"}</strong>
											<Checks checks={variant.checks} />
										</div>
									);
								})}
							</div>
						);
					})}
					{runMyProductsNote(run.results) ? (
						<p className="ad-warn" data-tone="caution">
							{runMyProductsNote(run.results)}
						</p>
					) : null}
					{!storeSendsOrders() && plan ? (
						<div className="ad-section">
							<h3>Next: Whop Fulfillment sends your orders to CJ</h3>
							<ol className="ad-list" style={{ marginBottom: 12 }}>
								<li>
									<a href={WHOP_FULFILLMENT_INSTALL_URL} target="_blank" rel="noreferrer">
										Install Whop Fulfillment
									</a>{" "}
									on your business, pick CJ Dropshipping under "Who fulfills your orders?" and paste
									your CJ API key in its own box. Open it later from your business's Whop dashboard:
									its entry in the business's sidebar opens an empty member page.
								</li>
								<li>
									Place your test order: one item, $10 to $50, your own card, through this store. Your
									product shows up in Whop Fulfillment after its first sale.
								</li>
								<li>
									Map your packs in Whop Fulfillment, one Confirm each:
									<ul className="ad-list ad-mono" style={{ margin: "6px 0" }}>
										{packLinesOf(plan.products).map((line) => (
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
									A pack that hasn't sold yet shows up in Whop Fulfillment after its first order, so
									check its Needs mapping list daily, or enter the CJ SKU by hand.
								</li>
								<li>Pay the order: Whop Fulfillment sends it to CJ unpaid. {PAY_IN_MYCJ_WHOP_FULFILLMENT}</li>
							</ol>
							<p className="ad-hint">The Setup tab in the hub keeps these lines for later.</p>
						</div>
					) : null}
					{storeSendsOrders() ? (
						<div className="ad-section">
							<h3>{selling === false ? "Then: your test order" : "Next: your test order"}</h3>
							<p>
								{selling === false ? "Once the store sells it, buy" : "Buy"} one item, $10 to $50, on your
								own card, through this store. Then pay it, unless Auto-pay is on. {PAY_IN_MYCJ} Its order
								number at CJ is its Whop payment id.
							</p>
						</div>
					) : null}
					<div className="ad-row">
						<a className="ad-button" href="/">
							Open the store
						</a>
						<button type="button" className="ad-button" data-kind="quiet" onClick={startOver}>
							Add another product
						</button>
					</div>
				</section>
			) : null}

			<LinkToCj store={store} onLinked={() => void loadStore()} />
		</>
	);
}
