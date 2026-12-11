import type { ImportCode } from "../import/codes";
import { optionTitle, type ReadBack, type Sealed } from "../import/plan";
import { cleanSku, type PackLine, storeSendsOrders } from "../order-sender";
import {
	chosenPhotos,
	type Draft,
	importCall,
	type ImportTransport,
	type Priced,
	type Quotes,
	type StepFailure,
} from "./import-client";

// Create, as the page and the headless importer run it: one short server
// step at a time, in order, keeping each step's result so "Try again" picks
// up where a failure stopped. The hero is made and published before its
// add-on, so the add-on is checked against the hero's real CJ line.
// Replacing the hero, the new one is made hidden next to the current one,
// and only once every option of the new one exists with its CJ link and real
// stock does one server step (`replace`) archive the current hero and add-on
// and make the new one visible. If the new one can't go live, that step
// makes the old ones visible again, so the store never has nothing to sell.
// Each product is added to the owner's CJ My Products right once it's live
// (after its own publish, or the hero's replace), so a later step that
// fails never leaves a live product out (best effort: a miss is a note,
// never a stop). It's the list Whop Fulfillment's CJ picker appears to
// read; the store's own sender doesn't need it.

export type DraftRole = "hero" | "add-on";

/** A draft as it was when the owner tapped Create. */
export type Frozen = {
	role: DraftRole;
	draft: Draft;
	priced: Priced[];
	/** Each combo's sealed quote, by combo key. */
	quotes: Record<string, Sealed>;
};

export type RunPlan = {
	products: Frozen[];
	descriptor: string;
	line: string;
	/** The hero replaces the store's current hero (and its add-on). */
	replace?: boolean;
};

export type Task = {
	id: string;
	label: string;
	role: DraftRole | null;
	kind:
		| "image"
		| "product"
		| "variant"
		| "compare_at"
		| "replace"
		| "publish"
		| "my_products"
		| "subscribe"
		| "read_back";
	/** image: which photo; variant and compare_at: which combo. */
	ref?: { gallery?: number; vid?: string; comboKey?: string };
};

export type RunState = {
	tasks: Task[];
	/** Each finished task's result: a file, product or variant id, or true. */
	results: Record<string, string | true>;
	current: string | null;
	failed: {
		taskId: string;
		code: ImportCode | "http";
		/** A failed replace only: products still archived that it couldn't put back. */
		archived?: string[];
	} | null;
	readBacks: { role: DraftRole; readBack: ReadBack }[];
	finished: boolean;
	/**
	 * Products a failed replace archived and couldn't make visible again,
	 * kept across tries (a later try can't see them: they're archived) until
	 * a replace finishes, which then counts them as archived.
	 */
	stillArchived: string[];
};

function optionLabel(frozen: Frozen, comboKey: string): string {
	const priced = frozen.priced.find((entry) => entry.combo.key === comboKey);
	if (!priced) return "Option";
	const values = priced.combo.row.values.filter(Boolean).join(" / ");
	const pack = frozen.draft.packs ? `${priced.combo.units} pack` : "";
	return [values, pack].filter(Boolean).join(", ") || "Option";
}

function roleName(role: DraftRole): string {
	return role === "hero" ? "Hero" : "Add-on";
}

/**
 * Every step Create takes, in order. `options.subscribe: false` leaves out
 * CJ's stock subscription (the headless importer, before CJ's pushes are
 * registered at /admin/connect).
 */
export function planTasks(plan: RunPlan, options: { subscribe?: boolean } = {}): Task[] {
	const tasks: Task[] = [];
	for (const frozen of plan.products) {
		const { role, draft } = frozen;
		const name = roleName(role);
		const gallery = chosenPhotos(draft);
		gallery.forEach((index, order) => {
			tasks.push({
				id: `${role}:photo:${index}`,
				label: `${name}: photo ${order + 1} of ${gallery.length}`,
				role,
				kind: "image",
				ref: { gallery: index },
			});
		});
		for (const priced of frozen.priced) {
			const { combo } = priced;
			if (combo.row.photo && combo.variant.image) {
				tasks.push({
					id: `${role}:option-photo:${combo.key}`,
					label: `${name}: photo for ${optionLabel(frozen, combo.key)}`,
					role,
					kind: "image",
					ref: { vid: combo.vid, comboKey: combo.key },
				});
			}
		}
		tasks.push({ id: `${role}:product`, label: `${name}: create the product (hidden)`, role, kind: "product" });
		for (const priced of frozen.priced) {
			const key = priced.combo.key;
			tasks.push({
				id: `${role}:variant:${key}`,
				label: `${name}: option ${optionLabel(frozen, key)}`,
				role,
				kind: "variant",
				ref: { comboKey: key },
			});
			if (priced.compareAt !== null) {
				tasks.push({
					id: `${role}:compare:${key}`,
					label: `${name}: compare-at price for ${optionLabel(frozen, key)}`,
					role,
					kind: "compare_at",
					ref: { comboKey: key },
				});
			}
		}
		const myProducts: Task = {
			id: `${role}:my_products`,
			label: `${name}: add it to your CJ My Products`,
			role,
			kind: "my_products",
		};
		// Right once it's live: the replace shows a replacing hero.
		if (role === "hero" && plan.replace) {
			tasks.push({
				id: "hero:replace",
				label: "Archive the current product (and its add-on) and show this one",
				role,
				kind: "replace",
			});
			tasks.push(myProducts);
		}
		tasks.push({ id: `${role}:publish`, label: `${name}: make it visible`, role, kind: "publish" });
		if (!(role === "hero" && plan.replace)) tasks.push(myProducts);
	}
	if (options.subscribe !== false) {
		tasks.push({ id: "subscribe", label: "CJ sends stock changes for these products", role: null, kind: "subscribe" });
	}
	for (const frozen of plan.products) {
		tasks.push({
			id: `${frozen.role}:read_back`,
			label: `${roleName(frozen.role)}: read every field back`,
			role: frozen.role,
			kind: "read_back",
		});
	}
	return tasks;
}

export function newRun(plan: RunPlan, options: { subscribe?: boolean } = {}): RunState {
	return {
		tasks: planTasks(plan, options),
		results: {},
		current: null,
		failed: null,
		readBacks: [],
		finished: false,
		stillArchived: [],
	};
}

type Ok<T> = T & { ok: true };

async function uploadPhoto(
	frozen: Frozen,
	task: Task,
	place: number,
	transport: ImportTransport | undefined,
): Promise<string | StepFailure> {
	const source =
		task.ref?.gallery !== undefined
			? { kind: "gallery", index: task.ref.gallery }
			: { kind: "variant", vid: task.ref?.vid };
	const first = await importCall<Ok<{ fileId: string; ready: boolean }>>(
		{
			step: "image",
			facts: frozen.draft.sealed,
			source,
			place,
		},
		{ transport },
	);
	if (!first.ok) return first;
	if (first.ready) return first.fileId;
	// Whop is still processing it: ask a few more times.
	for (let attempt = 0; attempt < 8; attempt += 1) {
		await new Promise((resolve) => setTimeout(resolve, 1_500));
		const again = await importCall<Ok<{ fileId: string; ready: boolean }>>(
			{
				step: "image_check",
				fileId: first.fileId,
			},
			{ transport },
		);
		if (!again.ok) return again;
		if (again.ready) return again.fileId;
	}
	return { ok: false, code: "image_failed" };
}

function expectedFor(frozen: Frozen, results: RunState["results"], line: string) {
	return frozen.priced.map((priced) => ({
		variantId: String(results[`${frozen.role}:variant:${priced.combo.key}`] ?? ""),
		vid: priced.combo.vid,
		units: priced.combo.units,
		price: priced.price,
		compareAt: priced.compareAt,
		line,
		image: Boolean(results[`${frozen.role}:option-photo:${priced.combo.key}`]),
	}));
}

/** Runs one task; answers its result, or why it failed. */
async function runTask(
	plan: RunPlan,
	state: RunState,
	task: Task,
	transport: ImportTransport | undefined,
): Promise<{ result: string | true; readBack?: ReadBack } | StepFailure> {
	const frozen = plan.products.find((entry) => entry.role === task.role) ?? null;
	const results = state.results;
	const call = <T extends { ok: true }>(body: Record<string, unknown>) => importCall<T>(body, { transport });
	// Only the hero replaces; an add-on never does.
	const replace = task.role === "hero" && plan.replace === true;
	switch (task.kind) {
		case "image": {
			if (!frozen) return { ok: false, code: "invalid" };
			const place = state.tasks.filter((entry) => entry.kind === "image" && entry.role === task.role).indexOf(task) + 1;
			const done = await uploadPhoto(frozen, task, place, transport);
			return typeof done === "string" ? { result: done } : done;
		}
		case "product": {
			if (!frozen) return { ok: false, code: "invalid" };
			const imageIds = state.tasks
				.filter((entry) => entry.kind === "image" && entry.role === task.role && entry.ref?.gallery !== undefined)
				.map((entry) => results[entry.id])
				.filter((id): id is string => typeof id === "string");
			const answer = await call<Ok<{ productId: string }>>({
				step: "product",
				facts: frozen.draft.sealed,
				title: frozen.draft.title.trim(),
				description: frozen.draft.description.trim(),
				headline: frozen.draft.headline.trim(),
				descriptor: plan.descriptor,
				imageIds,
				...(replace ? { replace: true } : {}),
			});
			return answer.ok ? { result: answer.productId } : answer;
		}
		case "variant": {
			const priced = frozen?.priced.find((entry) => entry.combo.key === task.ref?.comboKey);
			const productId = results[`${task.role}:product`];
			const quote = priced ? frozen?.quotes[priced.combo.key] : undefined;
			if (!frozen || !priced || typeof productId !== "string" || !quote) return { ok: false, code: "invalid" };
			const photo = results[`${task.role}:option-photo:${priced.combo.key}`];
			// One CJ option alone sells without an option picker.
			const single = frozen.draft.rows.filter((row) => row.include).length === 1;
			const answer = await call<Ok<{ variantId: string }>>({
				step: "variant",
				facts: frozen.draft.sealed,
				quote,
				productId,
				vid: priced.combo.vid,
				units: priced.combo.units,
				price: priced.price,
				compareAt: priced.compareAt,
				line: plan.line,
				optionNames: single ? [] : frozen.draft.optionNames.map((name) => name.trim()),
				values: single ? [] : priced.combo.row.values.map((value) => value.trim()),
				packs: frozen.draft.packs,
				imageId: typeof photo === "string" ? photo : null,
				...(replace ? { replace: true } : {}),
			});
			return answer.ok ? { result: answer.variantId } : answer;
		}
		case "compare_at": {
			const priced = frozen?.priced.find((entry) => entry.combo.key === task.ref?.comboKey);
			const productId = results[`${task.role}:product`];
			const variantId = priced ? results[`${task.role}:variant:${priced.combo.key}`] : undefined;
			if (!priced || typeof productId !== "string" || typeof variantId !== "string") {
				return { ok: false, code: "invalid" };
			}
			const answer = await call<Ok<object>>({
				step: "compare_at",
				productId,
				variantId,
				compareAt: priced.compareAt,
			});
			return answer.ok ? { result: true } : answer;
		}
		case "replace": {
			const productId = results[`${task.role}:product`];
			if (typeof productId !== "string") return { ok: false, code: "invalid" };
			const answer = await call<Ok<{ archived: string[] }>>({ step: "replace", productId });
			return answer.ok ? { result: answer.archived.join(",") || true } : answer;
		}
		case "publish": {
			const productId = results[`${task.role}:product`];
			if (typeof productId !== "string") return { ok: false, code: "invalid" };
			const answer = await call<Ok<object>>({ step: "publish", productId, role: task.role });
			return answer.ok ? { result: true } : answer;
		}
		case "my_products": {
			// This product only. Best effort: whatever CJ answers, the run goes
			// on, and the result says how it went (`myProductsNote`).
			if (!frozen) return { ok: false, code: "invalid" };
			const pids = [frozen.draft.facts.pid];
			const answer = await call<Ok<{ added: number; notAdded: number }>>({ step: "my_products", pids });
			if (!answer.ok) return { result: "failed" };
			return { result: answer.notAdded > 0 ? "not_added" : answer.added > 0 ? "added" : "none" };
		}
		case "subscribe": {
			const answer = await call<Ok<{ products: number }>>({ step: "subscribe" });
			return answer.ok ? { result: true } : answer;
		}
		case "read_back": {
			const productId = results[`${task.role}:product`];
			if (!frozen || typeof productId !== "string") return { ok: false, code: "invalid" };
			const answer = await call<Ok<{ readBack: ReadBack }>>({
				step: "read_back",
				facts: frozen.draft.sealed,
				productId,
				descriptor: plan.descriptor,
				headline: frozen.draft.headline.trim(),
				galleryCount: state.tasks.filter(
					(entry) => entry.kind === "image" && entry.role === task.role && entry.ref?.gallery !== undefined,
				).length,
				packs: frozen.draft.packs,
				expected: expectedFor(frozen, results, plan.line),
			});
			return answer.ok ? { result: true, readBack: answer.readBack } : answer;
		}
	}
}

/**
 * Runs every task not yet done, in order, reporting each change. Stops at
 * the first failure; calling it again goes on from there. `transport`: how
 * steps reach the server (the page's /api/admin/import when left out).
 */
export async function runPlan(
	plan: RunPlan,
	start: RunState,
	report: (state: RunState) => void,
	transport?: ImportTransport,
): Promise<RunState> {
	let state: RunState = { ...start, failed: null };
	for (const task of state.tasks) {
		if (state.results[task.id] !== undefined) continue;
		state = { ...state, current: task.id };
		report(state);
		const outcome = await runTask(plan, state, task, transport);
		const kept = state.stillArchived ?? [];
		if ("ok" in outcome) {
			const stillArchived = [...new Set([...kept, ...(outcome.archived ?? [])])];
			state = {
				...state,
				current: null,
				stillArchived,
				failed: {
					taskId: task.id,
					code: outcome.code,
					...(task.kind === "replace" && stillArchived.length > 0 ? { archived: stillArchived } : {}),
				},
			};
			report(state);
			return state;
		}
		// A replace that finished archived what earlier tries left archived too.
		const result =
			task.kind === "replace" && kept.length > 0
				? [...new Set([...(typeof outcome.result === "string" ? outcome.result.split(",") : []), ...kept])]
						.filter(Boolean)
						.join(",")
				: outcome.result;
		state = {
			...state,
			stillArchived: task.kind === "replace" ? [] : kept,
			results: { ...state.results, [task.id]: result },
			readBacks:
				outcome.readBack && task.role
					? [...state.readBacks.filter((entry) => entry.role !== task.role), { role: task.role, readBack: outcome.readBack }]
					: state.readBacks,
		};
		report(state);
	}
	state = { ...state, current: null, finished: true };
	report(state);
	return state;
}

/** What one My Products step left to check, in words; null when nothing. */
export function myProductsNote(result: string | true | undefined): string | null {
	if (result !== "not_added" && result !== "failed") return null;
	return storeSendsOrders()
		? "CJ didn't confirm adding every product to your My Products (it may be there already). Orders don't depend on it."
		: "CJ didn't confirm adding every product to your My Products (it may be there already). Check My Products on CJ: Whop Fulfillment's CJ picker lists items from there, or enter the CJ SKU by hand.";
}

/** The run's My Products note, over every product's step; null when nothing. */
export function runMyProductsNote(results: RunState["results"]): string | null {
	return myProductsNote(results["hero:my_products"]) ?? myProductsNote(results["add-on:my_products"]);
}

/**
 * The lines the owner confirms in Whop Fulfillment's Map products, one per
 * option made: the option as Whop names it (create.server.ts gives it
 * plan.ts `optionTitle`), CJ's SKU and how many CJ items it ships.
 */
export function packLinesOf(products: Pick<Frozen, "draft" | "priced">[]): PackLine[] {
	return products.flatMap(({ draft, priced }) => {
		// One CJ option alone sells with no option picker: only its pack size.
		const single = draft.rows.filter((row) => row.include).length === 1;
		return priced.map((entry) => ({
			product: draft.title.replace(/\s+/g, " ").trim(),
			option: optionTitle(single ? [] : entry.combo.row.values, draft.packs, entry.combo.units),
			sku: cleanSku(entry.combo.variant.sku),
			pid: draft.facts.pid,
			vid: entry.combo.vid,
			units: entry.combo.units,
		}));
	});
}

/** Quotes as Create sends them: each combo's sealed quote. */
export function sealedQuotes(priced: Priced[], quotes: Quotes): Record<string, Sealed> | null {
	const sealed: Record<string, Sealed> = {};
	for (const entry of priced) {
		const state = quotes[entry.combo.quoteKey];
		if (state?.status !== "ready") return null;
		sealed[entry.combo.key] = state.sealed;
	}
	return sealed;
}
