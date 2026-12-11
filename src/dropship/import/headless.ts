import {
	type DefaultProduct,
	defaultProduct,
	pidOf,
	productForPid,
	todayText,
} from "../../custom/products";
import { STORE_CONFIG } from "../../custom/store.config";
import {
	applyConfigured,
	applyConfiguredAddOn,
	chosenPhotos,
	combosOf,
	type Draft,
	importCall,
	type ImportTransport,
	linesFor,
	newDraft,
	optionProblem,
	type Priced,
	priceCombos,
	type Quotes,
	soldVids,
	type StepFailure,
} from "../admin/import-client";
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
} from "../admin/import-run";
import { PAY_IN_MYCJ_WHOP_FULFILLMENT } from "../admin/hub-shared";
import { type ConnectReport, type ConnectStep, connectCodeText, connectStepTitle, signInCallback } from "../admin/shared";
import {
	cjProductPage,
	type PackLine,
	packLineText,
	storeSendsOrders,
	WHOP_FULFILLMENT_INSTALL_URL,
} from "../order-sender";
import { blockDraft, listingSpecs, otherStatedLines, shortDescription } from "./block-draft";
import { CHECK_TEXT, IMPORT_TEXT, retryable } from "./codes";
import {
	commonLines,
	descriptorFor,
	factWarnings,
	landedCost,
	MAX_IMAGES,
	otherOptionPhotos,
	PACK_SIZES,
	photoOwners,
	POSTAGE_BUFFER,
	profitBeforeAds,
	type PreviewAnswer,
	type QuoteAnswer,
	type ReadBack,
	readLink,
	type SearchHit,
	SHIPS_FROM_TEXT,
	shipsFromText,
	type StoreSummary,
	suggestedPrice,
	THIN_MARGIN,
	usd,
} from "./plan";
import { liveConnected, nextStep, statusAnswers, statusUrl } from "../status-report";
import type { PoliciesOutcome } from "../policies.server";
import { policyNames } from "../../custom/policies/policy-text";

// The importer without its page: the same steps (steps.server.ts), drafts,
// prices, shipping lines and create run (admin/import-client.ts and
// import-run.ts) the owner's /admin/import uses, driven in order with no
// questions, for an agent or a terminal. scripts/import.ts runs it under bun
// with the store's credentials from `whop apps dev`, calling the steps in
// its own process (the transport); nothing here touches a key.
//
// What it decides on its own, where the page would ask:
// - No link: the default product today (products.config.ts).
// - A product with a block in products.config.ts: that block's option in
//   packs of 1 to 3, its prices, name, text and photos in order. Any other
//   product: CJ's US options, the price rule (2.5 x landed cost), CJ's
//   title and text (check them in Whop after).
// - Photos: a block's, in its order. With no block, `photos` (the dry run's
//   numbers for CJ's photos, `--photos 1,2,4`) in that order, kept as
//   picked; else CJ's order without a photo that is only another option's
//   (one the store doesn't sell: another color, a bigger set), unless every
//   photo is one (then CJ's, with a warning). The summary lists them.
// - Never a compare-at price.
// - The cheapest CJ line every item ships on together.
// - A partner supplier's product as the hero only when its block says so,
//   or with `partnerOk`. A block's `caution` is printed with the warnings.
// - Brand names in what the store would show stop it (the page can edit
//   them out; this can't), and so does a block whose photos CJ no longer
//   has (CJ's own first photos may be ones the block left out on purpose).
// - A store that already has a hero stops it, unless `replace`: then the
//   new hero is made hidden, and once every new option checks out, one
//   server step archives the current hero and add-on and shows the new one
//   (or puts the old ones back if it can't). An add-on is then added after
//   the new hero is live. A dry run without `replace` on such a store still
//   prints the plan, as the swap would make it, with the stop.
// - A step that failed because Whop or CJ didn't answer is tried once more.
//   A failed stock subscription is a warning: Connect's "Run the checks"
//   subscribes later. So is a product CJ didn't add to the owner's My
//   Products.
// - With Whop Fulfillment sending the orders (order-sender.ts), the summary
//   ends with what the owner does there, and the exact lines to confirm in
//   its Map products: each option, its CJ SKU and how many it ships. With
//   the store's own sender, none of that is printed.
//
// A dry run also prints what a products.config.ts block needs from CJ's
// listing (CJ's product pages ask a browser to prove it's human, so an
// agent reads it here): every option CJ lists with its vid, CJ's photos
// numbered with whose each is, CJ's title and the facts it states, and,
// for a product with no block yet, a block drafted from them
// (block-draft.ts).
//
// `runHeadlessConnect` then connects CJ on the live store (Connect CJ's own
// steps, which scripts/import.ts hands it), printing its six steps (the
// four CJ and Whop steps, the live store's signing key, and the app's Sign
// in with Whop settings) as /admin/connect shows them, with a next step for
// each that failed.
//
// `runHeadlessFind` is CJ's US warehouse search from a terminal (`bun run
// import -- --find "<words>"`), with what one item lands at, the suggested
// price and its profit.
//
// A link from another shop (Amazon, AliExpress, Alibaba, Temu, a Shopify
// store: anything not on cjdropshipping.com) imports nothing: the store
// ships automatically only through CJ. The run takes plain search words
// from the link's own address (plan.ts `keywordFromUrl`; the other site is
// never opened), runs the same CJ search as --find, and prints the top 3
// matches to pick from, as /admin/import does for such a link.

export type HeadlessOptions = {
	/** A CJ product link, pid or SKU. Null or "default": today's default. */
	link: string | null;
	replace: boolean;
	/** Preview and price only: nothing is created. */
	dryRun: boolean;
	/** Use a partner supplier's product as the hero even without its block. */
	partnerOk: boolean;
	/** Subscribe the products to CJ's stock messages (needs CJ's pushes registered). */
	subscribe: boolean;
	/**
	 * The gallery, by the dry run's numbers for CJ's photos (1 is CJ's
	 * first), in this order. Only for a product with no block (a block's
	 * photos win). Null: CJ's order.
	 */
	photos?: number[] | null;
	/** Connect CJ runs after this import (`runHeadlessConnect`), so it isn't sent to /admin/connect. */
	connectAfter?: boolean;
	/** YYYY-MM-DD, US Eastern. Defaults to today. */
	today?: string;
};

export type HeadlessResult = {
	ok: boolean;
	heroId: string | null;
	addOnId: string | null;
	/** Products the replace archived (restore them in Whop if needed). */
	archived: string[];
	/** The new hero is visible in Whop. */
	heroLive: boolean;
	/** Products this run made that stay hidden (not for sale). */
	hidden: string[];
	/** The link was another shop's: CJ was searched for it, and nothing was imported. */
	otherShop?: true;
	/** The hero made live, for the run's closing lines (`finalBlock`). */
	summary?: ProductSummary;
};

/** A product as the closing lines name it: its title and each pack's price and profit before ads. */
export type ProductSummary = {
	title: string;
	prices: { label: string; price: number; profit: number | null }[];
};

type Deps = { transport: ImportTransport; log: (line: string) => void };

type Ok<T> = T & { ok: true };

function failureText(failure: StepFailure): string {
	return failure.code === "http"
		? `The store answered HTTP ${failure.status ?? "?"}.`
		: IMPORT_TEXT[failure.code];
}

function packLabel(draft: Draft, priced: Priced): string {
	// One CJ option alone sells with no option picker: only its pack size.
	const single = draft.rows.filter((row) => row.include).length === 1;
	const values = single ? "" : priced.combo.row.values.filter(Boolean).join(" / ");
	const pack = draft.packs ? `${priced.combo.units} pack` : "";
	return [values, pack].filter(Boolean).join(", ") || "Option";
}

function summaryOf(draft: Draft, priced: Priced[]): ProductSummary {
	return {
		title: draft.title.trim(),
		prices: priced
			.filter((entry) => entry.price !== null && Number.isFinite(entry.price))
			.map((entry) => ({ label: packLabel(draft, entry), price: entry.price as number, profit: entry.profit })),
	};
}

/**
 * A hero whose single, at the price chosen (a block's), keeps under
 * THIN_MARGIN before ads: one line saying so, with the importer's own
 * suggestion. Null otherwise.
 */
function thinMargin(draft: Draft, priced: Priced[]): string | null {
	const single = priced.find((entry) => entry.combo.units === 1);
	if (!single || single.price === null || !Number.isFinite(single.price) || single.profit === null) return null;
	if (single.profit >= THIN_MARGIN) return null;
	return `Thin margin: the single at ${usd(single.price)} keeps about ${usd(single.profit)} before ads (under ${usd(THIN_MARGIN)}).${single.suggested !== null && single.suggested > single.price ? ` The importer suggests ${usd(single.suggested)}${draft.configured ? ": raise the block's prices in products.config.ts" : ""}.` : ""}`;
}

function money(value: number | null): string {
	return value === null || !Number.isFinite(value) ? "?" : usd(value);
}

function pad(text: string, width: number): string {
	return text + " ".repeat(Math.max(2, width - text.length));
}

/** CJ's quotes for every option and pack of the drafts, one call at a time (`known` ones aren't asked again). */
async function quoteAll(
	deps: Deps,
	drafts: { draft: Draft; hero: Draft | null }[],
	known: Quotes = {},
): Promise<Quotes> {
	const quotes: Quotes = { ...known };
	for (const { draft, hero } of drafts) {
		for (const combo of combosOf(draft)) {
			if (quotes[combo.quoteKey]) continue;
			const along = draft.facts.role === "add-on" ? draft.alongside : null;
			const answer = await importCall<QuoteAnswer>(
				{
					step: "quote",
					facts: draft.sealed,
					vid: combo.vid,
					units: combo.units,
					...(along && along !== "store" ? { hero: hero?.sealed ?? null, heroVid: along } : {}),
				},
				{ transport: deps.transport },
			);
			quotes[combo.quoteKey] = answer.ok
				? { status: "ready", quote: answer.quote, sealed: answer.sealed }
				: { status: "failed", code: answer.code };
		}
	}
	return quotes;
}

function quotesFailed(draft: Draft, quotes: Quotes): boolean {
	return combosOf(draft).some((combo) => quotes[combo.quoteKey]?.status !== "ready");
}

/** What stops this draft from being created, in words. */
function problems(name: string, draft: Draft, priced: Priced[], block: DefaultProduct | null): string[] {
	const found: string[] = [];
	const issue = optionProblem(draft);
	if (issue) found.push(`${name}: ${issue}`);
	if (priced.length === 0) found.push(`${name}: nothing to sell (no option with US stock on this line).`);
	for (const entry of priced) {
		if (entry.price === null) found.push(`${name}, ${packLabel(draft, entry)}: no price (CJ didn't quote it).`);
		else if (entry.problem === "Below landed cost.") {
			found.push(
				`${name}, ${packLabel(draft, entry)}: ${money(entry.price)} is under CJ's landed cost of ${money(entry.landed)}${block ? ". Raise it in products.config.ts" : ""}.`,
			);
		} else if (entry.problem) found.push(`${name}, ${packLabel(draft, entry)}: ${entry.problem}`);
	}
	if (!draft.photos.some(Boolean)) found.push(`${name}: CJ has no photos for it.`);
	return found;
}

/** "the Black option" or "the Black and White options": whose photo it is. */
function ownersText(keys: string[]): string {
	const named = [...new Set(keys.map((key) => key.trim() || "an unnamed"))];
	return named.length === 1 ? `the ${named[0]} option` : `the ${named.slice(0, -1).join(", ")} and ${named[named.length - 1]} options`;
}

/** "the Black option's", "the Black and White options'". */
function possessive(owners: string): string {
	return owners.endsWith("s") ? `${owners}'` : `${owners}'s`;
}

/**
 * The gallery for a product with no block: `picked` (the dry run's numbers
 * for CJ's photos, 1 first) in that order, as picked (another option's
 * photo noted); else CJ's order without a photo that is only the photo of
 * options the draft doesn't sell, or, when every photo is one, CJ's order
 * with a warning. Up to MAX_IMAGES. `stops`: what keeps `picked` from
 * being used.
 */
function pickGallery(draft: Draft, picked: number[] | null): { draft: Draft; notes: string[]; stops: string[] } {
	const { images } = draft.facts;
	const owners = photoOwners(draft.facts);
	const others = otherOptionPhotos(draft.facts, soldVids(draft));
	const notes: string[] = [];
	const stops: string[] = [];
	let order: number[];
	if (picked && picked.length > 0) {
		const wrong = picked.filter((number) => !Number.isInteger(number) || number < 1 || number > images.length);
		if (wrong.length > 0) {
			stops.push(
				`--photos ${wrong.join(", ")}: CJ has ${images.length} photo${images.length === 1 ? "" : "s"} for this product, numbered 1 to ${images.length} in the dry run.`,
			);
		}
		const wanted = [...new Set(picked.filter((number) => !wrong.includes(number)).map((number) => number - 1))];
		// Picked by hand: kept, as a block's `images` are.
		for (const index of wanted.filter((entry) => others.has(entry))) {
			notes.push(
				`Photo ${index + 1} is the photo of ${ownersText((owners[index] ?? []).map((owner) => owner.key))}, which this store doesn't sell: kept, since --photos names it. Check it shows what buyers get.`,
			);
		}
		order = wanted;
		if (order.length > MAX_IMAGES) stops.push(`--photos picks at most ${MAX_IMAGES} photos; it names ${order.length}.`);
	} else {
		const every = images.map((_, index) => index);
		order = every.filter((index) => !others.has(index));
		if (others.size > 0 && order.length === 0) {
			order = every;
			notes.push(
				`Every one of CJ's photos for it is another option's own (one this store doesn't sell), so CJ's photos are kept in CJ's order: check each before selling, or pick them with --photos.`,
			);
		} else if (others.size > 0) {
			const numbers = [...others].map((index) => index + 1).join(", ");
			notes.push(
				`Photo${others.size === 1 ? "" : "s"} ${numbers} ${others.size === 1 ? "is the photo of an option" : "are photos of options"} this store doesn't sell, so ${others.size === 1 ? "it's" : "they're"} left out (--photos can pick ${others.size === 1 ? "it" : "them"}).`,
			);
		}
	}
	order = order.slice(0, MAX_IMAGES);
	return { draft: { ...draft, photos: images.map((_, index) => order.includes(index)), order }, notes, stops };
}

/** The gallery the run copies to Whop, numbered as the dry run numbers CJ's photos. */
function photoList(deps: Deps, draft: Draft, source: string): void {
	const gallery = chosenPhotos(draft);
	deps.log(
		`Photos, in gallery order (${gallery.length} of CJ's ${draft.facts.images.length}, ${source}; the numbers are CJ's, as the dry run lists them):`,
	);
	if (gallery.length === 0) deps.log("  none");
	for (const index of gallery) deps.log(`  ${index + 1}. ${draft.facts.images[index]}`);
}

function describeDraft(deps: Deps, name: string, draft: Draft, priced: Priced[]): void {
	const { facts } = draft;
	deps.log(`${name}: ${draft.title}`);
	if (draft.headline.trim()) deps.log(`  Headline: ${draft.headline.trim()}`);
	deps.log(
		`  CJ product ${facts.pid}. ${shipsFromText(facts)}${facts.supplierName && facts.shipsFrom === "partner" ? ` (${facts.supplierName})` : ""}.`,
	);
	const stock = facts.variants
		.filter((variant) => draft.rows.some((row) => row.include && row.vid === variant.vid))
		.map((variant) => `${variant.key || "the option"}: ${variant.usStock}`)
		.join(", ");
	deps.log(
		`  CJ's US stock: ${stock || "none"} (${facts.warehouse ? "CJ's own stock in the warehouse it ships from" : facts.stockSource === "warehouse" ? "CJ's warehouse count" : "CJ's listing count"}).`,
	);
	deps.log(`  ${pad("Option", 22)}${pad("Price", 10)}${pad("Stock", 8)}${pad("Landed", 10)}Profit before ads (estimate)`);
	for (const entry of priced) {
		deps.log(
			`  ${pad(packLabel(draft, entry), 22)}${pad(money(entry.price), 10)}${pad(String(entry.combo.stock), 8)}${pad(money(entry.landed), 10)}${money(entry.profit)}`,
		);
	}
}

/**
 * The fields a read-back found different from what was sent, in words
 * (checks Whop can't show on reads, `ok: null`, aren't counted).
 */
function readBackMisses(name: string, frozen: Frozen | undefined, readBack: ReadBack): string[] {
	const misses: string[] = [];
	for (const check of readBack.product) {
		if (check.ok === false) misses.push(`${name}: ${CHECK_TEXT[check.id] ?? check.id} doesn't match.`);
	}
	for (const variant of readBack.variants) {
		const priced = frozen?.priced.find(
			(entry) => entry.combo.vid === variant.vid && entry.combo.units === variant.units,
		);
		const label = frozen && priced ? packLabel(frozen.draft, priced) : `${variant.units} pack`;
		for (const check of variant.checks) {
			if (check.ok === false) misses.push(`${name}, ${label}: ${CHECK_TEXT[check.id] ?? check.id} doesn't match.`);
		}
	}
	return misses;
}

/** The read-back in one line when every field matches, else each field that differs. */
function readBackLines(deps: Deps, misses: string[], checked: number): void {
	if (checked === 0) return;
	if (misses.length === 0) {
		deps.log("Read back from Whop: every field matches.");
		return;
	}
	deps.log(`Read back from Whop: ${misses.length} field${misses.length === 1 ? " differs" : "s differ"}:`);
	for (const text of misses) deps.log(`  ${text}`);
}

const RETRY_MS = 3_000;
/** A finished task's result when it failed and the run went on without it. */
const SKIPPED = "skipped";

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs one create plan to its end, a line per finished step. A step that
 * failed because Whop or CJ didn't answer is tried once more; a failed CJ
 * stock subscription is noted in `warnings` and the run goes on.
 */
async function create(
	deps: Deps,
	plan: RunPlan,
	subscribe: boolean,
	warnings: string[],
): Promise<RunState> {
	const printed = new Set<string>();
	let attempt = 0;
	const report = (next: RunState) => {
		for (const task of next.tasks) {
			if (next.results[task.id] !== undefined && next.results[task.id] !== SKIPPED && !printed.has(task.id)) {
				printed.add(task.id);
				// A product CJ didn't confirm adding to My Products is a note, not a stop.
				const noted = task.kind === "my_products" && myProductsNote(next.results[task.id]) !== null;
				deps.log(`  ${noted ? "note    " : "ok      "}${task.label}`);
			}
		}
		const key = next.failed ? `failed:${next.failed.taskId}:${attempt}` : null;
		if (next.failed && key && !printed.has(key)) {
			printed.add(key);
			const task = next.tasks.find((entry) => entry.id === next.failed?.taskId);
			deps.log(`  failed  ${task?.label ?? next.failed.taskId}`);
			deps.log(
				`          ${next.failed.code === "http" ? "The store didn't answer." : IMPORT_TEXT[next.failed.code]}`,
			);
		}
	};
	let state = newRun(plan, { subscribe });
	let retried = false;
	for (;;) {
		state = await runPlan(plan, state, report, deps.transport);
		const failed = state.failed;
		if (state.finished || !failed) return state;
		const task = state.tasks.find((entry) => entry.id === failed.taskId);
		if (task?.kind === "subscribe") {
			warnings.push(
				"CJ stock messages: the subscription failed, so Whop's stock doesn't follow CJ's yet. Open /admin/connect and tap Run the checks: it subscribes these products.",
			);
			state = { ...state, failed: null, results: { ...state.results, [task.id]: SKIPPED } };
			continue;
		}
		if (!retried && (failed.code === "http" || retryable(failed.code))) {
			retried = true;
			attempt += 1;
			deps.log("          Trying that step again in a few seconds.");
			await sleep(RETRY_MS);
			continue;
		}
		return state;
	}
}

function plural(ids: string[], one: string, many: string): string {
	return ids.length === 1 ? one : many;
}

/**
 * With Whop Fulfillment sending the orders: what the owner does there, and
 * the lines to confirm in its Map products, one Confirm each.
 */
function whopFulfillmentSteps(deps: Deps, lines: PackLine[], lead: string): void {
	deps.log("");
	deps.log(lead);
	deps.log(
		`  1. Install Whop Fulfillment on the business: ${WHOP_FULFILLMENT_INSTALL_URL} Pick CJ Dropshipping under "Who fulfills your orders?" and paste your CJ API key in its own box (the store keeps its own connection too). Open it later from the business's Whop dashboard: its entry in the business's sidebar opens an empty member page.`,
	);
	deps.log(
		"  2. Place your test order: one item, $10 to $50, your own card, through this store. The product shows up in Whop Fulfillment after its first sale.",
	);
	deps.log("  3. Map your packs in Whop Fulfillment, one Confirm each:");
	for (const line of lines) {
		deps.log(`       ${packLineText(line)}`);
		if (!line.sku) deps.log(`         CJ link: ${cjProductPage(line.pid, line.product)}`);
	}
	deps.log(
		"     A pack that hasn't sold yet shows up in Whop Fulfillment after its first order, so check its Needs mapping list daily, or enter the CJ SKU by hand.",
	);
	deps.log(
		`  4. Pay the order: Whop Fulfillment sends it to CJ unpaid. ${PAY_IN_MYCJ_WHOP_FULFILLMENT} Once CJ ships it, Whop Fulfillment posts the tracking to Whop.`,
	);
}

/** What a run that stopped left in Whop, in words. */
function stoppedLines(run: RunState, heroId: string | null, addOnId: string | null): string[] {
	const lines: string[] = [];
	const done = (id: string) => run.results[id] !== undefined;
	const heroLive = done("hero:replace") || done("hero:publish");
	const failed = run.failed;
	if (failed?.taskId === "hero:replace") {
		if (failed.archived?.length) {
			const ids = failed.archived;
			lines.push(
				`The current product couldn't be made visible again: ${ids.join(", ")} ${plural(ids, "is", "are")} archived, so the store may have nothing on sale. Restore ${plural(ids, "it", "them")} in Whop now (Products, Archived).`,
			);
		} else {
			lines.push("The current product is still live: nothing stayed archived.");
		}
	} else if (run.tasks.some((task) => task.id === "hero:replace") && !done("hero:replace")) {
		lines.push("The current product is untouched and still live.");
	}
	if (heroId && !heroLive) {
		lines.push(
			`The new product stays hidden in Whop (${heroId}) and isn't for sale. Delete it there before you run this again: another run makes a new one.`,
		);
	} else if (heroId) {
		lines.push(`The hero is live in Whop (${heroId}).`);
	}
	if (addOnId && !done("add-on:publish")) {
		lines.push(
			`The add-on stays hidden in Whop (${addOnId}) and isn't for sale: delete it there, or add the add-on at /admin/import.`,
		);
	}
	if (heroLive && failed?.taskId.endsWith(":read_back")) {
		lines.push("Only the read-back didn't finish: check the product's fields in Whop.");
	}
	return lines;
}

function frozenOf(role: "hero" | "add-on", draft: Draft, quotes: Quotes, line: string): Frozen | null {
	const priced = priceCombos(draft, quotes, line);
	const sealed = sealedQuotes(priced, quotes);
	return sealed ? { role, draft, priced, quotes: sealed } : null;
}

/**
 * The dry run's facts from CJ's listing for a products.config.ts block:
 * every option CJ lists with its vid (the ones sold marked), CJ's photos
 * numbered with whose each is, CJ's title, the facts it states and its
 * description, cut short. For a product with no block yet, then a block
 * drafted from them, selling `draftVid`'s option in packs at the importer's
 * suggested prices (quoting the packs it hasn't quoted yet).
 */
async function blockInputs(
	deps: Deps,
	input: {
		hero: Draft;
		block: DefaultProduct | null;
		link: string;
		quotes: Quotes;
		line: string;
		aging: string | null;
		photos: number[] | null;
	},
): Promise<void> {
	const { hero, block } = input;
	const { facts } = hero;
	const sold = soldVids(hero);
	const stockOf = (vid: string) => facts.variants.find((variant) => variant.vid === vid)?.usStock ?? null;
	// The block draft sells one option in packs: the one sold with the most stock.
	const draftVid = block
		? null
		: ([...sold].sort((a, b) => (stockOf(b) ?? 0) - (stockOf(a) ?? 0))[0] ?? null);
	const listed =
		facts.listed?.options ??
		facts.variants.map((variant) => ({ vid: variant.vid, key: variant.key, image: variant.image, stocked: true }));
	deps.log("");
	deps.log(
		"CJ's listing, for a products.config.ts block (CJ's product pages ask a browser to prove it's human, so read the listing here, not on CJ's site):",
	);
	deps.log(`  Title: ${facts.name}`);
	deps.log("  Options CJ lists (vid, CJ's option):");
	for (const option of listed) {
		const stock = stockOf(option.vid);
		const state = sold.has(option.vid)
			? `sold, ${stock ?? "?"} in stock where it ships from${option.vid === draftVid ? "; the block draft's option" : ""}${block?.vid === option.vid ? "; products.config.ts's block sells it" : ""}`
			: option.stocked
				? "not sold"
				: "not sold: no stock where it ships from";
		deps.log(`    ${pad(option.vid, 24)}${pad(option.key || "(no option)", 26)}${state}`);
	}
	if (facts.listed && !facts.listed.complete) {
		deps.log("    (CJ's full option list didn't load: only the options in stock where it ships from are listed.)");
	}
	const cut = facts.listed?.cut ?? 0;
	if (cut > 0) {
		deps.log(`    (${cut} more option${cut === 1 ? "" : "s"} CJ lists ${cut === 1 ? "is" : "are"} left out here, none of them in stock where it ships from.)`);
	}
	const owners = photoOwners(facts);
	deps.log("  CJ's photos, in CJ's order (the numbers --photos takes):");
	if (facts.images.length === 0) deps.log("    none");
	facts.images.forEach((url, index) => {
		const whose = owners[index] ?? [];
		const shown = whose.length === 0
			? "the product's own"
			: `${possessive(ownersText(whose.map((owner) => owner.key)))} own (${whose.some((owner) => sold.has(owner.vid)) ? "sold" : "not sold: left out unless picked"})`;
		deps.log(`    ${index + 1}. ${url}  ${shown}`);
	});
	const specs = listingSpecs(facts.description);
	deps.log("  What CJ states:");
	if (specs.length === 0) deps.log("    no size, weight, material or package contents in CJ's text");
	for (const spec of specs) {
		const own = spec.key.toLowerCase() === spec.label.toLowerCase() ? "" : ` (CJ: ${spec.key})`;
		deps.log(`    ${spec.label}${own}: ${spec.value}`);
	}
	const rest = otherStatedLines(facts.description);
	if (rest.length > 0) {
		deps.log("  Other lines CJ states (not in the draft; use one only if it's about the product itself):");
		for (const text of rest) deps.log(`    ${text}`);
	}
	const short = shortDescription(facts.description);
	if (short) deps.log(`  CJ's description, cut short: ${short}`);
	if (block) {
		deps.log(`products.config.ts already has a block for this product (${block.key}): the import uses it.`);
		return;
	}
	if (!draftVid) return;
	// Its prices: packs of 1, 2 and 3 of that option, on the run's line.
	const one: Draft = {
		...hero,
		rows: hero.rows.map((row) => ({ ...row, include: row.vid === draftVid })),
		packs: true,
		prices: {},
		compares: {},
	};
	const quotes = await quoteAll(deps, [{ draft: one, hero: null }], input.quotes);
	const priced = priceCombos(one, quotes, input.line);
	const prices = PACK_SIZES.map((units) => {
		const entry = priced.find((candidate) => candidate.combo.units === units);
		return entry?.price !== undefined && entry.price !== null && Number.isFinite(entry.price) ? entry.price : null;
	});
	// Its photos: --photos as picked; else CJ's order without photos of
	// other options, or all of CJ's when every one is another option's.
	const others = otherOptionPhotos(facts, new Set([draftVid]));
	const every = facts.images.map((_, index) => index);
	const own = every.filter((index) => !others.has(index));
	const named = input.photos?.length
		? [...new Set(input.photos.filter((number) => Number.isInteger(number) && number >= 1 && number <= facts.images.length).map((number) => number - 1))]
		: null;
	const imagesFrom = named ? "picked" : own.length > 0 || every.length === 0 ? "cj" : "others";
	const images = (named ?? (own.length > 0 ? own : every)).map((index) => facts.images[index] as string);
	const draft = blockDraft({
		facts,
		vid: draftVid,
		option: listed.find((option) => option.vid === draftVid)?.key ?? "",
		link: input.link,
		images,
		imagesFrom,
		prices,
		line: input.line,
		aging: input.aging,
	});
	deps.log("");
	deps.log(
		"A products.config.ts block drafted from CJ's facts. Check every line against the listing above and rewrite the words buyers see, then put it in src/custom/products.config.ts and first in DEFAULT_PRODUCTS. Then run this dry run again with the same link (the block's option, photos and prices win) and show the owner that summary before importing:",
	);
	deps.log("");
	for (const line of draft.text.split("\n")) deps.log(line);
	deps.log("");
}

/** Previews and sets the block's add-on, or says why it's left out. */
async function previewAddOn(
	deps: Deps,
	block: DefaultProduct,
	hero: Draft | null,
): Promise<Draft | null> {
	const addOn = block.addOn;
	if (!addOn) return null;
	const answer = await importCall<PreviewAnswer>(
		{ step: "preview", link: addOn.cjLink, role: "add-on", hero: hero?.sealed ?? null },
		{ transport: deps.transport },
	);
	if (!answer.ok) {
		deps.log(`Add-on ${addOn.name}: left out. ${failureText(answer)}`);
		return null;
	}
	const applied = applyConfiguredAddOn(newDraft(answer.facts, answer.sealed), block);
	if (!applied) {
		deps.log(`Add-on ${addOn.name}: left out. CJ no longer lists the option products.config.ts names in US stock.`);
		return null;
	}
	if (!answer.facts.hero?.sameSource) {
		deps.log(`Add-on ${addOn.name}: left out. It ships from a different place than the hero, so it can't share its parcel.`);
		return null;
	}
	const along = hero ? (hero.rows.find((row) => row.include)?.vid ?? null) : "store";
	return { ...applied.draft, alongside: along };
}

/**
 * Imports one product (and its block's add-on) into the store, as
 * /admin/import would with its defaults, printing a short summary through
 * `deps.log`. Every step goes through `deps.transport`.
 */
export async function runHeadlessImport(options: HeadlessOptions, deps: Deps): Promise<HeadlessResult> {
	const result: HeadlessResult = { ok: false, heroId: null, addOnId: null, archived: [], heroLive: false, hidden: [] };
	const call = <T extends { ok: true }>(body: Record<string, unknown>) =>
		importCall<T>(body, { transport: deps.transport });
	const today = options.today ?? todayText();

	// 1. The store as it stands.
	const opened = await call<Ok<{ connected: boolean; store: StoreSummary }>>({ step: "store" });
	if (!opened.ok) {
		deps.log(`Couldn't read the store: ${failureText(opened)}`);
		return result;
	}
	if (!opened.connected) {
		deps.log(IMPORT_TEXT.not_connected);
		return result;
	}
	const store = opened.store;

	// 2. What to import.
	let link = options.link?.trim() || "default";
	let block: DefaultProduct | null = null;
	if (link.toLowerCase() === "default") {
		block = defaultProduct(today);
		if (!block) {
			deps.log("No product in products.config.ts is the default today. Give a CJ product link.");
			return result;
		}
		link = block.cjLink;
		deps.log(
			`No link given: importing the default product, ${block.name}${block.until ? ` (the default through ${block.until})` : ""}.`,
		);
	} else {
		const read = readLink(link);
		if (read.kind === "other") {
			await otherShopMatches(deps, read.site, read.keyword);
			result.otherShop = true;
			return result;
		}
		if (read.kind !== "cj") {
			deps.log("That isn't a CJ product link (it ends in -p-<id>.html), a CJ product id or a CJ SKU.");
			return result;
		}
		block = productForPid(pidOf(link));
	}

	// 3. The current hero. A dry run still shows the plan, as the swap would
	// make it, and says the import needs --replace.
	let replace = options.replace;
	let heroStop: string | null = null;
	if (store.hero && !replace) {
		const swap = `This store already has a hero: ${store.hero.title}. Run again with --replace to swap it: the new one is made hidden, and the current one (and its add-on) is archived once the new one checks out.`;
		if (!options.dryRun) {
			deps.log(swap);
			return result;
		}
		heroStop = swap;
		replace = true;
	}
	if (!store.hero && replace) {
		deps.log("There's no hero to replace: importing this as the store's first product.");
		replace = false;
	}

	// 4. The hero's preview and draft.
	const preview = await call<PreviewAnswer>({ step: "preview", link, role: "hero" });
	if (!preview.ok) {
		deps.log(`CJ preview failed: ${failureText(preview)}`);
		return result;
	}
	block = block ?? productForPid(preview.facts.pid);
	let hero = newDraft(preview.facts, preview.sealed);
	const notes: string[] = [];
	const blockStops: string[] = [];
	if (block) {
		const applied = applyConfigured(hero, block);
		if (!applied) {
			deps.log(
				`CJ no longer lists the option products.config.ts names for ${block.name} (${block.vid}) in its US stock. Pick another option on CJ and update the block, or import at /admin/import.`,
			);
			return result;
		}
		hero = applied.draft;
		if (applied.stalePhotos) blockStops.push(...applied.notes);
		else notes.push(...applied.notes);
		if (block.caution?.trim()) notes.push(block.caution.trim());
		if (options.photos?.length) {
			notes.push(`--photos is left out: products.config.ts's block for ${block.name} picks the photos (its \`images\`).`);
		}
	} else {
		// Never a compare-at price; CJ's own title and text are kept.
		hero = { ...hero, compareFactor: "1" };
		notes.push(
			options.dryRun
				? "CJ's own title and text would be kept. Write a products.config.ts block first: the dry run drafts one below."
				: "CJ's own title and text were kept. Check them in Whop, and write a products.config.ts block for the home page's facts.",
		);
		const gallery = pickGallery(hero, options.photos ?? null);
		hero = gallery.draft;
		notes.push(...gallery.notes);
		blockStops.push(...gallery.stops);
	}
	if (hero.facts.shipsFrom === "partner" && !hero.partnerOk) {
		if (options.partnerOk) hero = { ...hero, partnerOk: true };
		else {
			blockStops.push(
				`${SHIPS_FROM_TEXT.partner}, not CJ's own warehouse: its stock count is the supplier's feed and it ships in its own parcel. Run with --partner-ok only once the owner accepts it as the hero${block?.caution?.trim() ? " (read them the warning above)" : ""}, or pick a product CJ ships from its own US warehouse.`,
			);
		}
	}

	// 5. The block's add-on, quoted in the hero's parcel. Replacing, it's
	// added after the new hero is live, against the new hero.
	let addOn: Draft | null = null;
	if (block?.addOn && !replace) {
		if (store.addOn) deps.log(`Add-on: the store already has one (${store.addOn.title}), so ${block.addOn.name} is left out.`);
		else addOn = await previewAddOn(deps, block, hero);
	}

	// 6. Quotes and the one line every item ships on.
	let quotes = await quoteAll(deps, [{ draft: hero, hero: null }, ...(addOn ? [{ draft: addOn, hero }] : [])]);
	if (quotesFailed(hero, quotes)) {
		const failed = combosOf(hero)
			.map((combo) => quotes[combo.quoteKey])
			.find((state) => state?.status === "failed");
		deps.log(`CJ didn't quote shipping for every option: ${failed?.status === "failed" ? failureText({ ok: false, code: failed.code }) : ""}`);
		return result;
	}
	if (addOn && quotesFailed(addOn, quotes)) {
		deps.log(`Add-on ${addOn.title}: left out, CJ didn't quote it in the hero's parcel.`);
		addOn = null;
	}
	const storeLine = replace ? null : (store.line?.line ?? null);
	const linesOf = (drafts: (Draft | null)[]) =>
		linesFor(drafts, quotes).lines.filter((entry) => !storeLine || entry === storeLine);
	let lines = linesOf([hero, addOn]);
	if (lines.length === 0 && addOn) {
		deps.log(`Add-on ${addOn.title}: left out, no CJ line ships it with the hero.`);
		addOn = null;
		lines = linesOf([hero]);
	}
	const line = lines[0] ?? null;
	if (!line) {
		deps.log(
			storeLine
				? `The store's items ship on ${storeLine}, and CJ doesn't offer it for this product.`
				: "No CJ shipping line ships every option together.",
		);
		return result;
	}
	const heroPriced = priceCombos(hero, quotes, line);
	const addOnPriced = addOn ? priceCombos(addOn, quotes, line) : [];
	const aging = heroPriced[0]?.aging;

	// 7. The summary, and what stops it.
	deps.log("");
	describeDraft(deps, "Hero", hero, heroPriced);
	if (addOn) describeDraft(deps, "Add-on", addOn, addOnPriced);
	deps.log(`Shipping: ${line}${aging ? `, ${aging} days in transit` : ""}. One order ships as one parcel.`);
	deps.log(
		`Landed cost: CJ's price, CJ's shipping quote (the higher of a near and a far US address) and a ${usd(POSTAGE_BUFFER)} buffer per order: MyCJ has asked more postage than CJ showed on the order (up to ${usd(POSTAGE_BUFFER)} more on one order). Profit is an estimate.`,
	);
	const descriptor = descriptorFor(store.storeName || hero.title);
	deps.log(
		`Card statement name: ${descriptor}${STORE_CONFIG.name.trim() ? "" : " (the business's name: set `name` in src/custom/store.config.ts before the import to use the store's own; it's fixed when the product is made)"}. Compare-at price: none.`,
	);
	photoList(deps, hero, block ? "picked by products.config.ts's block" : options.photos?.length ? "picked with --photos" : "CJ's order");
	const shown = (draft: Draft) => [draft.title, draft.headline, draft.description, ...draft.rows.flatMap((row) => row.values)];
	// A configured draft's title and text are the block's, not CJ's cut ones.
	const warningsOf = (draft: Draft) =>
		factWarnings(
			draft.configured ? { ...draft.facts, titleCut: false, descriptionCut: false } : draft.facts,
			shown(draft),
		);
	const warnings = [...warningsOf(hero), ...(addOn ? warningsOf(addOn) : [])];
	const stops = [
		...(heroStop ? [heroStop] : []),
		...blockStops,
		...problems("Hero", hero, heroPriced, block).filter(
			// The stale-photo stop already says why no photo is picked.
			(text) => !(blockStops.length > 0 && text === "Hero: CJ has no photos for it."),
		),
		...(addOn ? problems("Add-on", addOn, addOnPriced, block) : []),
		...warnings.filter((warning) => warning.tone === "bad").map((warning) => warning.text),
	];
	const thin = thinMargin(hero, heroPriced);
	const cautions = [
		...new Set([
			...notes,
			...warnings.filter((warning) => warning.tone !== "bad").map((warning) => warning.text),
			...(thin ? [thin] : []),
		]),
	];
	if (cautions.length > 0) {
		deps.log("Warnings:");
		for (const text of cautions) deps.log(`  - ${text}`);
	}
	if (options.dryRun) {
		await blockInputs(deps, { hero, block, link, quotes, line, aging: aging ?? null, photos: options.photos ?? null });
	}
	if (stops.length > 0) {
		deps.log("Not created:");
		for (const text of stops) deps.log(`  - ${text}`);
		return result;
	}
	if (options.dryRun) {
		deps.log("Dry run: nothing was created.");
		if (options.connectAfter) deps.log("After the import, Connect CJ runs on the live store (the same steps as /admin/connect).");
		if (!storeSendsOrders()) {
			whopFulfillmentSteps(
				deps,
				packLinesOf([
					{ draft: hero, priced: heroPriced },
					...(addOn ? [{ draft: addOn, priced: addOnPriced }] : []),
				]),
				"After the import, Whop Fulfillment (it sends this store's paid orders to CJ):",
			);
		}
		result.ok = true;
		return result;
	}

	// 8. Create: the hero (and add-on), each read back field by field.
	deps.log("");
	deps.log(replace ? "Creating (replacing the current product):" : "Creating:");
	const products: Frozen[] = [];
	for (const [role, draft] of [
		["hero", hero],
		["add-on", addOn],
	] as const) {
		if (!draft) continue;
		const frozen = frozenOf(role, draft, quotes, line);
		if (!frozen) {
			deps.log("A shipping quote went missing. Run the import again.");
			return result;
		}
		products.push(frozen);
	}
	const plan: RunPlan = { products, descriptor, line, replace };
	const runWarnings: string[] = [];
	const run = await create(deps, plan, options.subscribe, runWarnings);
	const listed = runMyProductsNote(run.results);
	if (listed) runWarnings.push(listed);
	// The options made live, for Whop Fulfillment's Map products.
	const made: Frozen[] = products.filter((frozen) =>
		frozen.role === "hero"
			? run.results["hero:replace"] !== undefined || run.results["hero:publish"] !== undefined
			: run.results["add-on:publish"] !== undefined,
	);
	const idOf = (state: RunState, id: string) =>
		typeof state.results[id] === "string" && state.results[id] !== SKIPPED ? (state.results[id] as string) : null;
	result.heroId = idOf(run, "hero:product");
	result.addOnId = idOf(run, "add-on:product");
	result.heroLive = run.results["hero:replace"] !== undefined || run.results["hero:publish"] !== undefined;
	if (result.heroId && !result.heroLive) result.hidden.push(result.heroId);
	if (result.addOnId && run.results["add-on:publish"] === undefined) result.hidden.push(result.addOnId);
	const retired = run.results["hero:replace"];
	if (typeof retired === "string") result.archived = retired.split(",").filter(Boolean);
	const misses: string[] = [];
	let checked = 0;
	if (run.finished) {
		for (const { role, readBack } of run.readBacks) {
			checked += 1;
			misses.push(...readBackMisses(role === "hero" ? "Hero" : "Add-on", products.find((entry) => entry.role === role), readBack));
		}
	}

	// 9. Replacing: the block's add-on, against the new hero, on its line.
	let addOnStopped = false;
	if (run.finished && replace && block?.addOn) {
		let late = await previewAddOn(deps, block, null);
		if (late) {
			quotes = await quoteAll(deps, [{ draft: late, hero: null }]);
			const lateLines = quotesFailed(late, quotes) ? [] : linesFor([late], quotes).lines;
			if (!lateLines.includes(line)) {
				deps.log(`Add-on ${late.title}: left out, it can't ship on the hero's line (${line}).`);
				late = null;
			}
		}
		const frozen = late ? frozenOf("add-on", late, quotes, line) : null;
		if (late && frozen) {
			const issues = problems("Add-on", late, frozen.priced, block);
			if (issues.length > 0) {
				for (const text of issues) deps.log(`  - ${text}`);
			} else {
				deps.log("");
				deps.log("Adding the add-on:");
				const second = await create(deps, { products: [frozen], descriptor, line }, options.subscribe, runWarnings);
				const lateId = idOf(second, "add-on:product");
				const lateLive = second.results["add-on:publish"] !== undefined;
				const lateListed = runMyProductsNote(second.results);
				if (lateListed) runWarnings.push(lateListed);
				if (lateLive) made.push(frozen);
				if (second.finished) {
					result.addOnId = lateId;
					for (const { readBack } of second.readBacks) {
						checked += 1;
						misses.push(...readBackMisses("Add-on", frozen, readBack));
					}
				} else {
					addOnStopped = true;
					result.addOnId = lateLive ? lateId : null;
					if (lateId && !lateLive) result.hidden.push(lateId);
					deps.log(
						`Add-on: stopped before the end. ${lateId && !lateLive ? `It stays hidden in Whop (${lateId}) and isn't for sale: delete it there, or add the add-on at /admin/import.` : lateLive ? `It is live (${lateId}), but the read-back didn't finish: check it in Whop.` : "Nothing was made for it."}`,
					);
				}
			}
		}
	}

	// 10. Where it stands.
	deps.log("");
	readBackLines(deps, misses, checked);
	const wrong = misses.length;
	const archivedLine = () => {
		if (result.archived.length > 0) {
			deps.log(`Archived in Whop (restore there if needed): ${result.archived.join(", ")}.`);
		}
	};
	if (!run.finished) {
		deps.log("Stopped before the end.");
		for (const text of stoppedLines(run, result.heroId, result.addOnId)) deps.log(text);
		archivedLine();
		for (const text of new Set(runWarnings)) deps.log(text);
		// What went live still needs mapping in Whop Fulfillment.
		if (!storeSendsOrders() && made.length > 0) {
			whopFulfillmentSteps(deps, packLinesOf(made), "For what went live, Whop Fulfillment (it sends this store's paid orders to CJ):");
		}
		return result;
	}
	result.ok = wrong === 0 && !addOnStopped;
	const heroFrozen = products.find((entry) => entry.role === "hero");
	if (heroFrozen && result.heroLive) result.summary = summaryOf(heroFrozen.draft, heroFrozen.priced);
	deps.log(
		`${wrong > 0 ? "Created, with fields to check" : addOnStopped ? "The hero is done; the add-on isn't" : "Done"}: hero ${result.heroId}${result.addOnId ? `, add-on ${result.addOnId}` : ""}.`,
	);
	archivedLine();
	for (const text of new Set(runWarnings)) deps.log(text);
	if (!options.subscribe && !options.connectAfter) {
		deps.log(
			"CJ stock messages: not subscribed yet. Open /admin/connect (or tap Run the checks there) once CJ is connected on the live store: it registers CJ's pushes and subscribes these products.",
		);
	}
	if (!storeSendsOrders()) {
		whopFulfillmentSteps(deps, packLinesOf(made), "Next, Whop Fulfillment (it sends this store's paid orders to CJ):");
	}
	return result;
}

// --- Connect CJ from the terminal --------------------------------------------------

/** What the live store's /api/setup-status says, as far as Connect needs it. */
export type LiveStore = {
	storeSendsOrders: boolean;
	orderWebhook: boolean;
	orderWebhookSecret: boolean;
	/** The live store has its signing key (STORE_SIGNING_KEY), so its checkout can take payments. */
	signingKey: boolean;
	/** CJ sends the live store every message its order sender needs. */
	cjWebhooksRegistered: boolean;
};

export type ConnectDeps = {
	log: (line: string) => void;
	/** The live store's https://<route>.whop.site address, from its app record; null when Whop names none or the app couldn't be read. */
	origin: string | null;
	/** Reading the app record: "ok" (read, maybe with no address), "refused" (Whop said no to this login) or "failed" (no answer). */
	originRead: "ok" | "refused" | "failed";
	/** A plain GET of a public address, with no credentials: its status and JSON, or null when nothing answered. */
	get: (url: string) => Promise<{ status: number; body: unknown } | null>;
	/** Connect CJ's own steps (connect.server.ts `connectFromTerminal`), pointed at the live store. */
	connect: (origin: string, live: LiveStore) => Promise<ConnectReport>;
	/**
	 * Publishes the store's policies the business's Whop account is missing
	 * (policies.server.ts `publishMissingPolicies`). Left out: not tried.
	 */
	policies?: (origin: string) => Promise<PoliciesOutcome>;
	/** Waits between reads of the live store's status (offline checks pass one that doesn't wait). */
	sleep?: (ms: number) => Promise<void>;
};

/** connected: the live store's fresh status shows it connected. skipped: nothing written (not live with this code, or its address unknown). */
export type ConnectOutcome = "connected" | "failed" | "skipped";

export type ConnectResult = {
	outcome: ConnectOutcome;
	/** The live store's address, when known. */
	origin: string | null;
	/** The live store's /api/setup-status, read fresh after Connect; null when it wasn't read. */
	answers: Record<string, boolean> | null;
};

const CONNECT_ONLY = "bun run import -- --connect-only";
const KEY_AGAIN = `Save your CJ key again (AGENTS.md, "Your CJ key"), then run ${CONNECT_ONLY}.`;
const STATE_LABEL: Record<ConnectStep["state"], string> = {
	ok: "ok      ",
	failed: "failed  ",
	waiting: "not yet ",
	skipped: "skipped ",
};
/** How long Connect waits for the live store to see what it just saved, and how often it looks. */
const SETTLE_MS = 60_000;
const SETTLE_EVERY_MS = 5_000;

/**
 * The live store's answer, read as this code's /api/setup-status: its yes/no
 * values, with `storeKey` true (Whop hosting calls Whop for it). Null for
 * anything else (not deployed, an older version of this code, or no answer).
 */
function liveStoreOf(answer: { status: number; body: unknown } | null): LiveStore | null {
	const body = statusAnswers(answer);
	if (!body) return null;
	const named = ["storeKey", "signingKey", "cjConnected", "cjWebhooksRegistered", "orderWebhook", "orderWebhookSecret", "storeSendsOrders"];
	if (!named.every((name) => typeof body[name] === "boolean") || body.storeKey !== true) return null;
	return {
		storeSendsOrders: body.storeSendsOrders === true,
		orderWebhook: body.orderWebhook === true,
		orderWebhookSecret: body.orderWebhookSecret === true,
		signingKey: body.signingKey === true,
		cjWebhooksRegistered: body.cjWebhooksRegistered === true,
	};
}

/**
 * A step as the terminal shows it. The order webhook step that failed only
 * because Whop refused the owner's CLI login (it gets 403 on webhooks),
 * while the live store reports its order webhook set up, is ok: nothing is
 * missing. Each ok step that says what it found gets that as its note.
 */
function shownStep(entry: ConnectStep, live: LiveStore, storeSends: boolean): { entry: ConnectStep; note: string | null } {
	if (entry.id === "order_webhook" && live.orderWebhook && (entry.code === "whop_refused" || entry.code === "live_ok")) {
		return { entry: { ...entry, state: "ok", code: "live_ok" }, note: "already set up on the store" };
	}
	if (entry.id === "cj_webhooks" && entry.code === "registered_live") {
		return { entry, note: "already registered on the store" };
	}
	// What Connect changed on Whop's order webhook (created, fixed, replaced) or the app's sign-in.
	const changed =
		entry.state === "ok" && ((entry.id === "order_webhook" && entry.code !== "ok") || entry.code === "sign_in_fixed")
			? connectCodeText(entry.code, storeSends)
			: undefined;
	return { entry, note: changed ? `${changed.charAt(0).toLowerCase()}${changed.slice(1)}` : null };
}

/** What the owner does about a step that isn't ok, from a terminal. */
function connectNext(entry: ConnectStep, page: string): string {
	const retry = `Run ${CONNECT_ONLY} again in a minute, or open ${page} and tap Run the checks.`;
	if (entry.id === "sign_in") {
		// Whop's own settings page is the fix when this login can't make it.
		const fix = `On whop.com, open the app's settings, set its OAuth client type to Public and add ${signInCallback(new URL(page).origin)} to its redirect URIs. Until then, signing in to ${page.replace(/\/connect$/, "")} fails.`;
		switch (entry.code) {
			case "sign_in_unreachable":
				return `Whop didn't answer. Run ${CONNECT_ONLY} again in a minute.`;
			case "sign_in_unread":
				return `Whop didn't show the app's sign-in settings, so nothing was changed. ${fix}`;
			default:
				return `Your Whop login can't change the app's sign-in settings from here. ${fix}`;
		}
	}
	switch (entry.code) {
		case "refused":
			return `CJ refused the key. Make a new key on CJ, save it with the command in AGENTS.md ("Your CJ key"), then run ${CONNECT_ONLY}.`;
		case "expired":
			return `CJ's saved token has expired. ${KEY_AGAIN}`;
		case "not_connected":
			return `CJ isn't connected. ${KEY_AGAIN}`;
		case "token_refused":
			return `CJ refused the store's token. ${KEY_AGAIN}`;
		case "no_open_id":
			return `CJ didn't give the store your account id, so its messages can't be verified. ${KEY_AGAIN}`;
		case "save_refused":
			return entry.id === "save"
				? `Your Whop login can't save the store's settings from here. Open ${page} once, signed in with Whop: it connects with your saved key on its own.`
				: entry.id === "signing_key"
					? `Your Whop login can't save the store's signing key from here. Open ${page} once, signed in with Whop: signing in makes it.`
					: `Your Whop login can't save the store's settings from here. Open ${page} and tap Run the checks.`;
		case "signing_hidden":
			return `Your Whop login can't read the store's secrets, so no signing key was made over one that may already exist. Open ${page} once, signed in with Whop: signing in makes it.`;
		case "whop_refused":
			return `Your Whop login can't change the store's order webhook from here. Open ${page} and tap Run the checks.`;
		case "live_only":
			return `The live store checks its own order webhook: open ${page} and tap Run the checks.`;
		case "busy":
			return `CJ is busy for now. ${retry}`;
		case "unreachable":
			return `CJ didn't answer. ${retry}`;
		case "url_refused":
			return `CJ couldn't reach the store's webhook address. ${retry}`;
		case "whop_unreachable":
		case "save_unreachable":
			return `Whop didn't answer. ${retry}`;
		default:
			return `That didn't work. ${retry}`;
	}
}

/** The policies step's line, and what to do when it didn't finish. */
function policiesLines(outcome: PoliciesOutcome): string[] {
	const title = "Store policies on Whop (refund, privacy, terms, shipping)";
	if (outcome.state === "already") return [`  ${STATE_LABEL.ok}${title}: already published`];
	if (outcome.state === "published") {
		return [`  ${STATE_LABEL.ok}${title}: published ${policyNames(outcome.published)}, from the store's own policy pages`];
	}
	const where =
		"Add them in the business's settings on whop.com (refund, privacy, terms of service and shipping policy, each a PDF): the store's /policies pages have the text.";
	return outcome.state === "refused"
		? [`  ${STATE_LABEL.failed}${title}`, `          Whop refused your login for the business's settings. ${where}`]
		: [
				`  ${STATE_LABEL.failed}${title}${outcome.published.length > 0 ? `: published ${policyNames(outcome.published)} only` : ""}`,
				`          Whop didn't finish. Run ${CONNECT_ONLY} again in a minute, or: ${where}`,
			];
}

const STATUS_WORDS: [key: string, words: string][] = [
	["signingKey", "signing key"],
	["cjConnected", "CJ connected"],
	["cjWebhooksRegistered", "CJ's messages"],
	["orderWebhook", "order webhook"],
	["heroShipsAutomatically", "product for sale"],
	["policiesPublished", "policies"],
];

/**
 * Reads the live store's status fresh until it shows the store connected,
 * or SETTLE_MS pass: secrets just saved take a moment to reach the live
 * store. Null when it never answered.
 */
async function settledStatus(deps: ConnectDeps, origin: string): Promise<Record<string, boolean> | null> {
	const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
	let answers = statusAnswers(await deps.get(statusUrl(origin)));
	let waited = 0;
	while (!(answers && liveConnected(answers)) && waited < SETTLE_MS) {
		if (waited === 0) deps.log("Waiting for the live store to pick up its new settings (up to a minute)...");
		await sleep(SETTLE_EVERY_MS);
		waited += SETTLE_EVERY_MS;
		answers = statusAnswers(await deps.get(statusUrl(origin))) ?? answers;
	}
	return answers;
}

/**
 * Connect CJ on the live store from a terminal: first checks that
 * `<origin>/api/setup-status` answers as this code does (asked fresh, so
 * never the answer the store keeps for 30 seconds), and that the live
 * store sends orders the way this folder says (Connect points CJ's
 * messages by the sender), else skips with nothing written. When the
 * store's app couldn't be read (`originRead`), it says that, not to deploy:
 * the store may well be live. Then runs Connect CJ's own steps and prints
 * them, each failure with what to do; publishes the store's policies Whop
 * is missing (`policies`); and reads the live store's status again, fresh,
 * waiting up to a minute for it to see what was just saved. "connected"
 * when that fresh status shows the store connected (status-report.ts
 * `liveConnected`). The next step is the caller's closing lines
 * (`finalBlock`).
 */
export async function runHeadlessConnect(deps: ConnectDeps): Promise<ConnectResult> {
	const storeSends = storeSendsOrders();
	deps.log("");
	const live = deps.origin ? liveStoreOf(await deps.get(statusUrl(deps.origin))) : null;
	if (!deps.origin && deps.originRead !== "ok") {
		// The app record wasn't read: the store may well be live, so no deploy advice.
		deps.log(
			deps.originRead === "refused"
				? "Connect CJ: skipped, nothing written. Your Whop login can't read the store's app here, so this run doesn't know the store's address."
				: "Connect CJ: skipped, nothing written. Whop didn't answer when asked for the store's address.",
		);
		return { outcome: "skipped", origin: null, answers: null };
	}
	if (!deps.origin || !live) {
		deps.log(`Connect CJ: skipped. The store isn't live with this code${deps.origin ? ` at ${deps.origin}` : ""} yet.`);
		return { outcome: "skipped", origin: deps.origin, answers: null };
	}
	const page = `${deps.origin}/admin/connect`;
	if (live.storeSendsOrders !== storeSends) {
		deps.log(
			`Connect CJ: skipped. The live store at ${deps.origin} sends orders ${live.storeSendsOrders ? "itself" : "through Whop Fulfillment"}, but orderSender in this folder says ${storeSends ? "the store" : "Whop Fulfillment"}, and CJ's messages differ per sender.`,
		);
		return { outcome: "skipped", origin: deps.origin, answers: null };
	}
	deps.log(`Connect CJ on ${deps.origin} (the same steps as /admin/connect):`);
	const report = await deps.connect(deps.origin, live);
	let stepsOk = true;
	for (const raw of report.steps) {
		const { entry, note } = shownStep(raw, live, storeSends);
		if (entry.state !== "ok") stepsOk = false;
		deps.log(`  ${STATE_LABEL[entry.state]}${connectStepTitle(entry.id, storeSends)}${note ? `: ${note}` : ""}`);
		if (entry.state === "failed" || entry.state === "waiting") deps.log(`          ${connectNext(entry, page)}`);
	}
	if (deps.policies) {
		for (const line of policiesLines(await deps.policies(deps.origin))) deps.log(line);
	}
	if (report.keyWaiting && report.steps.some((entry) => entry.id === "save" && entry.state === "ok")) {
		deps.log(`Your CJ_API_KEY secret is still saved: open ${page} once and it's used up there.`);
	}
	const answers = await settledStatus(deps, deps.origin);
	if (answers) {
		const shown = STATUS_WORDS.filter(([key]) => key in answers && (key !== "orderWebhook" || storeSends));
		deps.log(
			`The live store, read just now: ${shown.map(([key, words]) => `${words} ${answers[key] ? "yes" : "no"}`).join(", ")}.`,
		);
	} else {
		deps.log(`The live store's ${statusUrl(deps.origin)} didn't answer just now.`);
	}
	const connected = answers ? liveConnected(answers) : stepsOk;
	if (connected) deps.log("CJ is connected.");
	return { outcome: connected ? "connected" : "failed", origin: deps.origin, answers };
}

/**
 * The run's closing lines: the product and its prices with what each keeps
 * before ads, the live store's address, and the one thing left (from the
 * live store's fresh status when it was read, status-report.ts `nextStep`).
 */
export function finalBlock(
	log: (line: string) => void,
	input: {
		product: ProductSummary | null;
		connect: ConnectResult | null;
		/** Said instead of the status's next step (a failed import, say). */
		next?: string | null;
	},
): void {
	const { product, connect } = input;
	const origin = connect?.origin ?? null;
	const page = origin ? `${origin}/admin/connect` : "https://<route>.whop.site/admin/connect";
	let next = input.next ?? null;
	if (!next && connect) {
		if (connect.answers && origin) next = nextStep(origin, connect.answers);
		else if (connect.outcome === "skipped" && !origin) {
			next = `Open ${page}, signed in with Whop: it runs the same steps. Or run ${CONNECT_ONLY} again in a minute.`;
		} else if (connect.outcome === "skipped") {
			next = `Deploy the store first (the owner's Deploy button, or whop apps deploy when the owner says), then run ${CONNECT_ONLY}. Or open ${page}.`;
		} else {
			next = `Open ${page}, signed in with Whop, and tap Run the checks.`;
		}
	}
	log("");
	log("Where it stands:");
	if (product) {
		log(`  Product: ${product.title}`);
		log(
			`  Prices: ${product.prices
				.map((entry) => `${entry.label} ${usd(entry.price)}${entry.profit !== null ? ` (about ${usd(entry.profit)} profit before ads)` : ""}`)
				.join(", ")}`,
		);
	}
	log(`  Live store: ${origin ?? "not known here (bun run status reads it)"}`);
	if (next) log(`  Next: ${next}`);
}

// --- Find a product on CJ ----------------------------------------------------------

/** Hits printed by `runHeadlessFind`: each costs a few CJ calls to price. */
const FIND_MOST = 5;
/** Matches printed for another shop's link. */
const OTHER_SHOP_MOST = 3;
/** Another shop's link: when all its words find nothing, the first this many are searched once more. */
const FEWER_WORDS = 3;

/** A cjdropshipping.com product link the importer reads (`-p-<pid>.html`). */
function cjProductLink(hit: SearchHit): string {
	return cjProductPage(hit.pid, hit.name);
}

/**
 * What one item of the product's cheapest US option lands at, on the line
 * the importer would pick, then the importer's suggested price and what a
 * sale keeps before ads, in words.
 */
async function landedLines(deps: Deps, pid: string): Promise<string[]> {
	// Pricing a hit needs no list of every option (one more CJ call each).
	const preview = await importCall<PreviewAnswer>(
		{ step: "preview", link: pid, role: "hero", listed: false },
		{ transport: deps.transport },
	);
	if (!preview.ok) return [`Landed cost: not read. ${failureText(preview)}`];
	const variant = [...preview.facts.variants].sort((a, b) => a.cost - b.cost)[0];
	if (!variant) return ["Landed cost: no option in CJ's US warehouse."];
	const quoted = await importCall<QuoteAnswer>(
		{ step: "quote", facts: preview.sealed, vid: variant.vid, units: 1 },
		{ transport: deps.transport },
	);
	if (!quoted.ok) return [`Landed cost: CJ didn't quote shipping. ${failureText(quoted)}`];
	const line = commonLines([quoted.quote.options])[0];
	const option = quoted.quote.options.find((entry) => entry.line === line);
	if (!option) return ["Landed cost: CJ has no US-to-US shipping line for it."];
	const landed = landedCost(variant.cost, 1, option.price);
	const price = suggestedPrice(landed);
	return [
		`Landed cost, one item: ${usd(landed)} (CJ ${usd(variant.cost)}, shipping ${usd(option.price)} on ${option.line}${option.aging ? `, ${option.aging} days` : ""}, and a ${usd(POSTAGE_BUFFER)} buffer).`,
		`Suggested price ${usd(price)}: about ${usd(profitBeforeAds(price, landed))} profit per sale before ads (an estimate).`,
	];
}

/** CJ's keyword search, US stock only, CJ's own stock first; null (said why) when it failed. */
async function searchCj(deps: Deps, words: string): Promise<SearchHit[] | null> {
	const found = await importCall<Ok<{ hits: SearchHit[] }>>(
		{ step: "search", keyword: words },
		{ transport: deps.transport },
	);
	if (!found.ok) {
		deps.log(`CJ's search failed: ${failureText(found)}`);
		return null;
	}
	return found.hits;
}

/** The first `most` hits, each with its link, CJ's price and US stock, landed cost and suggested profit. */
async function printHits(deps: Deps, hits: SearchHit[], most: number): Promise<SearchHit[]> {
	const shown = hits.slice(0, most);
	for (const [index, hit] of shown.entries()) {
		deps.log("");
		deps.log(`${index + 1}. ${hit.name || "Untitled CJ product"}`);
		deps.log(`   ${cjProductLink(hit)}`);
		deps.log(
			`   ${SHIPS_FROM_TEXT[hit.shipsFrom]}. CJ price ${hit.price ? `$${hit.price}` : "not given"}, US stock ${hit.stock ?? "not given"}${hit.listedNum !== null ? `, listed by ${hit.listedNum} stores` : ""}.`,
		);
		for (const text of await landedLines(deps, hit.pid)) deps.log(`   ${text}`);
	}
	return shown;
}

/**
 * CJ's keyword search, US stock only, CJ's own stock first (the same search
 * as /admin/import's Find a product on CJ tab), printing the first hits with their
 * link, CJ price, US stock, what one item lands at and the suggested price's
 * profit. Reads only.
 */
export async function runHeadlessFind(words: string, deps: Deps): Promise<boolean> {
	const hits = await searchCj(deps, words);
	if (hits === null) return false;
	if (hits.length === 0) {
		deps.log("Nothing in CJ's US warehouse for that. Try other plain words: what it is, not a shop's whole title.");
		return true;
	}
	deps.log(`CJ's US warehouse for "${words}": ${Math.min(hits.length, FIND_MOST)} of ${hits.length}, CJ's own stock first.`);
	for (const hit of await printHits(deps, hits, FIND_MOST)) {
		deps.log(`   Dry run: bun run import -- "${cjProductLink(hit)}" --dry-run`);
	}
	return true;
}

/**
 * Another shop's link: says the store ships automatically only through CJ,
 * searches CJ's US warehouse for the words in the link's address (never
 * opening the other site; all of them, then the first few when all find
 * nothing) and prints the top 3 matches to pick from. Reads only.
 */
async function otherShopMatches(deps: Deps, site: string, keyword: string): Promise<void> {
	deps.log(
		`That link is from ${site}. This store ships orders automatically only through CJ, so it imports only CJ products: nothing was read from ${site}.`,
	);
	if (site === "Alibaba") {
		deps.log("Alibaba sells wholesale, with minimum order quantities: it isn't a dropshipping supplier.");
	}
	const find = 'bun run import -- --find "<a few plain words>"';
	if (!keyword) {
		deps.log(`The link's address has no product words to search CJ with. Say what the product is in a few plain words, then search CJ: ${find}`);
		return;
	}
	let words = keyword;
	deps.log(`Searching CJ's US warehouse for the words in the link: "${words}".`);
	let hits = await searchCj(deps, words);
	if (hits === null) return;
	const fewer = keyword.split(" ").slice(0, FEWER_WORDS).join(" ");
	if (hits.length === 0 && fewer !== keyword) {
		words = fewer;
		deps.log(`Nothing for all of those words. Searching for "${words}".`);
		hits = await searchCj(deps, words);
		if (hits === null) return;
	}
	if (hits.length === 0) {
		deps.log(`Nothing in CJ's US warehouse for "${words}". Search with other plain words (what it is, not the shop's whole title): ${find}`);
		return;
	}
	deps.log(`The top ${Math.min(hits.length, OTHER_SHOP_MOST)} of ${hits.length} matches in CJ's US warehouse, CJ's own stock first:`);
	await printHits(deps, hits, OTHER_SHOP_MOST);
	deps.log("");
	deps.log('Pick one and run the dry run with its link: bun run import -- "<its CJ link>" --dry-run');
	deps.log(`None of these? Search with other words: ${find}`);
}
