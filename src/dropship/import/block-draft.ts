import { type DefaultProduct, pidOf, productByKey } from "../../custom/products";
import { cjProductPage } from "../order-sender";
import { brandNames, cutAtWord, type ImportFacts, MAX_IMAGES, withoutBrandNames } from "./plan";

// A products.config.ts block drafted from what CJ states, for the importer's
// dry run (`bun run import -- "<CJ link>" --dry-run`): CJ's product pages
// ask a browser to prove it's human, so an agent can't read the listing
// there. The draft takes only what CJ's own text and photos give: its title
// with brand words taken out, up to 3 facts and the product's questions
// from the specs CJ states (size, weight, material, what's in the package),
// CJ's photos in CJ's order without other options' photos, the delivery
// window from the quoted line, and the importer's suggested prices. The
// agent checks every line against the listing and rewrites the words
// buyers see before it goes into products.config.ts. Pure: no calls.

export type SpecKind = "size" | "capacity" | "material" | "power" | "weight" | "package";

/** One fact CJ's description states, like "Size: 42 x 8.5cm". */
export type Spec = {
	kind: SpecKind;
	/** The draft's word for it ("Size"), or CJ's own key for one side of it ("Length"). */
	label: string;
	value: string;
	/** CJ's own key, like "Product size". */
	key: string;
	/** The key names the whole fact, not one side of it (a length, a width): only these answer a question. */
	exact: boolean;
};

// Only keys about the product itself: the kind's own word, maybe after
// "product" or "item" ("Product size"). "Cable length", "Charging time" and
// "Battery capacity" are another part's, or not the kind at all.
const ITS = String.raw`(?:(?:product|item)(?:'s)?\s+)?`;
const its = (words: string) => new RegExp(`^${ITS}(?:${words})$`, "i");

const KINDS: { kind: SpecKind; label: string; key: RegExp; exact: boolean }[] = [
	{
		kind: "package",
		label: "In the package",
		key: /^(?:(?:packing|package|packaging)\s+(?:lists?|includ\w*|contents?)|packing|package|in the box|what'?s in the box|includ\w*|contents?)$/i,
		exact: true,
	},
	{ kind: "size", label: "Size", key: its(String.raw`size|dimensions?|measurements?`), exact: true },
	{ kind: "size", label: "Size", key: its(String.raw`length|width|height|diameter|thickness`), exact: false },
	{ kind: "weight", label: "Weight", key: its(String.raw`(?:net\s+)?weight`), exact: true },
	{ kind: "material", label: "Material", key: its(String.raw`(?:main\s+)?(?:materials?|fabric)`), exact: true },
	{ kind: "capacity", label: "Capacity", key: its(String.raw`capacity|volume`), exact: true },
	{ kind: "power", label: "Power", key: its(String.raw`power(?:\s+(?:supply|source))?|batter(?:y|ies)|(?:rated\s+)?voltage`), exact: true },
];

/** The facts the draft leads with, in this order. */
const FACT_ORDER: SpecKind[] = ["size", "material", "capacity", "power", "weight", "package"];

const KEY_VALUE = /^([A-Za-z][A-Za-z0-9 /&().'-]{0,40}?)\s*[:：]\s*(.*)$/;

/** CJ's key without a unit after it: "Product Size(cm)" is "Product Size". */
function bareKey(key: string): string {
	return key
		.replace(/\s*[(（][^)）]*[)）]\s*$/, "")
		.replace(/\s+/g, " ")
		.trim();
}

/**
 * The kind a key states, when it's about the product itself. The box's own
 * size or weight, the packed weight and another part's ("Cable length")
 * aren't the product's, so they match none.
 */
function kindOf(key: string): (typeof KINDS)[number] | null {
	const bare = bareKey(key);
	return KINDS.find((entry) => entry.key.test(bare)) ?? null;
}

/** CJ's "42*8.5cm" and "Duster*1" in plain words. */
function cleanValue(value: string): string {
	return value
		.replace(/(\d)\s*\*\s*(?=\d)/g, (_match, digit: string) => `${digit} x `)
		.replace(/\s*\*\s*(\d+)\b/g, " x $1")
		.replace(/\b(\d+)\s*\*\s*/g, (_match, count: string) => `${count} x `)
		.replace(/\s+/g, " ")
		.replace(/[\s,;:.-]+$/, "")
		.trim()
		.slice(0, 120);
}

function linesOf(description: string): string[] {
	return description
		.split("\n")
		.map((line) => line.replace(/^[-*•\s]+/, "").trim())
		.filter(Boolean);
}

/**
 * The facts CJ's description states as "Name: value" lines (or a packing
 * list under its heading): size, capacity, material, power, weight and
 * what's in the package, about the product itself. The first of each, but
 * a whole size ("Product size") over one side of it ("Length"). Never one
 * naming a brand.
 */
export function listingSpecs(description: string): Spec[] {
	const lines = linesOf(description);
	const specs: Spec[] = [];
	const add = (entry: (typeof KINDS)[number], key: string, value: string) => {
		if (!value || brandNames([value]).length > 0) return;
		const at = specs.findIndex((spec) => spec.kind === entry.kind);
		if (at >= 0) {
			if (specs[at]?.exact || !entry.exact) return;
			specs.splice(at, 1);
		}
		const label = entry.exact ? entry.label : key.charAt(0).toUpperCase() + key.slice(1).toLowerCase();
		specs.push({ kind: entry.kind, label, value, key, exact: entry.exact });
	};
	lines.forEach((line, at) => {
		const match = KEY_VALUE.exec(line);
		const entry = match ? kindOf(match[1] ?? "") : null;
		if (!match || !entry) return;
		const key = bareKey(match[1] ?? "");
		const value = cleanValue(match[2] ?? "");
		if (value || entry.kind !== "package") {
			add(entry, key, value);
			return;
		}
		// A packing list's heading: the lines under it, up to the next heading.
		const items: string[] = [];
		for (const next of lines.slice(at + 1)) {
			if (items.length === 4 || KEY_VALUE.test(next)) break;
			items.push(cleanValue(next));
		}
		add(entry, key, items.filter(Boolean).join(", "));
	});
	return specs;
}

/**
 * CJ's other "Name: value" lines, as CJ words them ("Charging time: 2-3
 * hours", "Cable length: 1m"): not in the draft, since they may be about
 * another part or not the product at all. Never one naming a brand.
 */
export function otherStatedLines(description: string, limit = 10): string[] {
	const found: string[] = [];
	for (const line of linesOf(description)) {
		const match = KEY_VALUE.exec(line);
		if (!match || kindOf(match[1] ?? "")) continue;
		const value = cleanValue(match[2] ?? "");
		if (!value || brandNames([line]).length > 0) continue;
		found.push(`${bareKey(match[1] ?? "")}: ${value}`);
		if (found.length === limit) break;
	}
	return found;
}

/**
 * CJ's description without its "Name: value" lines, its headings and a
 * packing list under its heading, cut short. Never a line naming a brand.
 */
export function shortDescription(description: string, limit = 280): string {
	const prose: string[] = [];
	let packingList = false;
	for (const line of linesOf(description)) {
		const match = KEY_VALUE.exec(line);
		if (match) {
			packingList = !(match[2] ?? "").trim() && kindOf(match[1] ?? "")?.kind === "package";
			continue;
		}
		if (!packingList && brandNames([line]).length === 0) prose.push(line);
	}
	return cutAtWord(prose.join(" ").replace(/\s+/g, " ").trim(), limit).text;
}

/** Whole sentences of CJ's prose, short enough for a headline or a fact. */
function sentences(description: string): string[] {
	return shortDescription(description, 2_000)
		.split(/(?<=[.!?])\s+/)
		.map((sentence) => sentence.trim())
		.filter((sentence) => sentence.length >= 20 && sentence.length <= 140);
}

function asSentence(text: string): string {
	const trimmed = text.trim().replace(/[\s,;:]+$/, "");
	if (!trimmed) return "";
	const first = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
	return /[.!?]$/.test(first) ? first : `${first}.`;
}

function slugOf(name: string): string {
	return (
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 40)
			.replace(/-+$/, "") || "new-product"
	);
}

/** A block key no block in products.config.ts uses yet. */
function freeKey(name: string): string {
	const base = slugOf(name);
	let key = base;
	for (let at = 2; productByKey(key); at += 1) key = `${base}-${at}`;
	return key;
}

const NOT_A_UNIT = /^(pcs?|pieces?|sets?|packs?|new|hot|sale|style|type|tool|tools|household|home|kitchen|portable|creative)$/i;

/** "duster" and "dusters": the bundle rows' word for one item. */
function unitOf(name: string): { one: string; many: string } {
	const words = name.toLowerCase().match(/[a-z]{3,}/g) ?? [];
	const one = [...words].reverse().find((word) => !NOT_A_UNIT.test(word)) ?? "item";
	const many = /(s|x|z|ch|sh)$/.test(one)
		? `${one}es`
		: /[^aeiou]y$/.test(one)
			? `${one.slice(0, -1)}ies`
			: `${one}s`;
	return { one, many };
}

/** "3-8" days as words. */
function daysText(aging: string | null): string | null {
	const range = /^\s*(\d{1,2})\s*-\s*(\d{1,2})\s*$/.exec(aging ?? "");
	if (range) return `${range[1]} to ${range[2]} days`;
	const single = /^\s*(\d{1,2})\s*$/.exec(aging ?? "");
	return single ? `about ${single[1]} days` : null;
}

const PHOTOS_FROM: Record<NonNullable<BlockDraftInput["imagesFrom"]>, string> = {
	cj: "CJ's photos in CJ's order, without other options' photos.",
	picked: "The photos --photos picked, in that order (another option's photo too, when named: check each shows this option).",
	others: "Every CJ photo is another option's own (a color or set this block doesn't sell), so these are CJ's, in CJ's order: keep only ones that show what buyers get.",
};

const QUESTIONS: Record<SpecKind, string> = {
	size: "How big is it?",
	capacity: "How much does it hold?",
	material: "What is it made of?",
	power: "How is it powered?",
	weight: "How much does it weigh?",
	package: "What's in the package?",
};

export type BlockDraftInput = {
	facts: Pick<ImportFacts, "pid" | "name" | "description" | "shipsFrom">;
	/** The CJ option the block sells, in packs of 1, 2 and 3, and CJ's text for it. */
	vid: string;
	option: string;
	/** The link the owner gave. */
	link: string;
	/** The photos, in order: CJ's addresses. */
	images: string[];
	/**
	 * Where they came from: CJ's order without other options' photos
	 * ("cj"), picked with --photos ("picked"), or CJ's order because every
	 * photo is another option's ("others").
	 */
	imagesFrom?: "cj" | "picked" | "others";
	/** The importer's suggested prices for 1, 2 and 3; null where CJ didn't quote one. */
	prices: (number | null)[];
	/** The CJ line it ships on, and its days in transit ("3-8"). */
	line: string;
	aging: string | null;
};

export type BlockDraft = {
	/** The constant's name, like RETRACTABLE_GAP_DUSTER. */
	constName: string;
	block: DefaultProduct;
	/** The block as products.config.ts writes it, with notes for the agent. */
	text: string;
};

/** The draft's name: CJ's title without brand words, cut short. */
function draftName(facts: Pick<ImportFacts, "name">): string {
	return cutAtWord(withoutBrandNames(facts.name) || "New product", 60).text;
}

/**
 * The draft's headline: CJ's first whole sentence about the product (no
 * brand line), else its name as a sentence. The importer sets it as the
 * product's Whop headline when the product has no block.
 */
export function draftHeadline(facts: Pick<ImportFacts, "name" | "description">): string {
	return sentences(facts.description)[0] ?? asSentence(draftName(facts));
}

/** A products.config.ts block from CJ's facts (see the top of this file). */
export function blockDraft(input: BlockDraftInput): BlockDraft {
	const { facts } = input;
	const name = draftName(facts);
	const specs = listingSpecs(facts.description);
	const byKind = (kind: SpecKind) => specs.find((spec) => spec.kind === kind) ?? null;
	const prose = sentences(facts.description);
	const headline = draftHeadline(facts);
	const highlights = FACT_ORDER.flatMap((kind) => {
		const spec = byKind(kind);
		return spec ? [`${spec.label}: ${spec.value}`] : [];
	});
	for (const sentence of prose.slice(1)) {
		if (highlights.length >= 3) break;
		highlights.push(sentence.replace(/[.!]$/, ""));
	}
	// A question only from a key that states the whole fact ("Size", not "Length").
	const faq = FACT_ORDER.flatMap((kind) => {
		const spec = byKind(kind);
		if (!spec?.exact) return [];
		const answer = asSentence(spec.value);
		return [{ question: QUESTIONS[kind], answer: kind === "package" ? `${answer} A 2 or 3 pack holds that many.` : answer }];
	});
	const days = daysText(input.aging);
	const images = input.images.slice(0, MAX_IMAGES);
	// The owner's own link when it's CJ's page for this product, else CJ's page address.
	const given = input.link.trim().replace(/[?#].*$/, "");
	const cjLink =
		/^https:\/\//i.test(given) && pidOf(given)?.toLowerCase() === facts.pid.toLowerCase()
			? given
			: cjProductPage(facts.pid, facts.name);
	const prices = [0, 1, 2].map((at) => input.prices[at] ?? 0) as [number, number, number];
	const block: DefaultProduct = {
		key: freeKey(name),
		cjLink,
		vid: input.vid,
		until: null,
		partnerSupplier: false,
		caution: null,
		name,
		headline,
		unit: unitOf(name),
		highlights: highlights.slice(0, 3),
		images,
		faq,
		delivery: days ? `It ships from a US warehouse, then takes ${days} in the mail.` : "It ships from a US warehouse.",
		orderBy: null,
		media: { video: "", image: images[1] ?? images[0] ?? "", title: name, text: headline },
		prices,
		addOn: null,
	};
	const constName = /^[0-9]/.test(block.key) ? `P_${block.key.replace(/-/g, "_").toUpperCase()}` : block.key.replace(/-/g, "_").toUpperCase();
	const q = (text: string) => JSON.stringify(text);
	const listLines = (field: string, values: string[]) =>
		values.length === 0 ? [`\t${field}: [],`] : [`\t${field}: [`, ...values.map((value) => `\t\t${q(value)},`), "\t],"];
	const priceTexts = prices.map((price, at) =>
		input.prices[at] === null || input.prices[at] === undefined
			? `0 /* CJ didn't quote ${at === 0 ? "1 item" : `${at + 1} items`}: set it above landed cost */`
			: price.toFixed(2),
	);
	const lines = [
		`const ${constName}: DefaultProduct = {`,
		`\tkey: ${q(block.key)},`,
		`\tcjLink: ${q(block.cjLink)},`,
		`\t// CJ's option ${q(input.option || input.vid)}, sold in packs of 1, 2 and 3.`,
		`\tvid: ${q(block.vid)},`,
		"\tuntil: null,",
		facts.shipsFrom === "partner"
			? "\t// A partner supplier's listing: true only once the owner accepts it (else they answer at import with --partner-ok)."
			: "\t// CJ's own US stock.",
		"\tpartnerSupplier: false,",
		"\t// What the owner must know before selling it (glass, batteries, small parts, a children's product's certificate), or null.",
		"\tcaution: null,",
		"\t// CJ's title with brand words taken out: make it short and plain.",
		`\tname: ${q(block.name)},`,
		`\theadline: ${q(block.headline)},`,
		`\tunit: { one: ${q(block.unit.one)}, many: ${q(block.unit.many)} },`,
		`\t// Only what CJ states (the facts above). Check each against the listing and its photos${block.highlights.length < 3 ? `; CJ states ${block.highlights.length === 0 ? "none" : "no more"}, so add one only from the listing` : ""}.`,
		...listLines("highlights", block.highlights),
		`\t// ${PHOTOS_FROM[input.imagesFrom ?? "cj"]} Order them: in use, the package, size or how it works, the result.`,
		...listLines("images", images),
		"\tfaq: [",
		...faq.map((entry) => `\t\t{ question: ${q(entry.question)}, answer: ${q(entry.answer)} },`),
		"\t],",
		`\t// CJ's ${input.line} quote: ${input.aging ? `${input.aging} days in transit` : "no days given"}. Add CJ's processing time when the listing states one.`,
		`\tdelivery: ${q(block.delivery)},`,
		"\torderBy: null,",
		"\t// A photo of it in use, or CJ's product video as an mp4 link in `video`.",
		"\tmedia: {",
		`\t\tvideo: "",`,
		`\t\timage: ${q(block.media.image)},`,
		`\t\ttitle: ${q(block.media.title)},`,
		`\t\ttext: ${q(block.media.text)},`,
		"\t},",
		"\t// The importer's suggestion (2.5 x landed cost). Keep each above landed cost; no compare-at price.",
		`\tprices: [${priceTexts.join(", ")}],`,
		"\taddOn: null,",
		"};",
	];
	return { constName, block, text: lines.join("\n") };
}
