// What the store reads from a product's Whop metadata, beyond Whop's own
// fields (title, headline, description, gallery, options and prices).
// Metadata is public and travels with the product when someone copies the
// store, so keep it to display hints. Set it on whop.com (the product's
// metadata) or with `whop products update <prod_id> --metadata '{...}'`.
//
// Each product is one piece on the rack (src/shop/rack.ts):
//
// | Key          | What it does                                              |
// |--------------|-----------------------------------------------------------|
// | `era`        | The era pill ("’90s", "Y2K")                              |
// | `condition`  | The condition pill ("8/10")                               |
// | `size`       | The piece's one size ("L"); else its `size` option        |
// | `pit_to_pit` | Pit to pit in inches, measured flat ("24")                |
// | `length`     | Length in inches, collar to hem ("26")                    |
// | `waist`      | Pants: waist in inches, measured flat and doubled ("34")  |
// | `inseam`     | Pants: inseam in inches ("30")                            |
// | `tag_size`   | The size on its label, when it differs ("XL"): Details    |
// | `line`       | A short line under the name (unused on the rack)          |
// | `tag`        | A small label ("New")                                     |
// | `sort`       | Its place on the rack, lowest first (then by name)        |
// | `starter`    | "1": the piece came with the blueprint; `bun run status` counts these |
// | `kind`       | "top", "bottom" or "layer": the Shop page's filters       |
// | `frames`     | "1": this piece has a frame sequence in                 |
// |              | public/frames/<source_slug>/ turning front to side;     |
// |              | its gallery holds front, side and middle photos. The    |
// |              | rack and product view play the frames (rack-engine)     |
//
// Anything else in metadata is ignored here.

export type ShopMeta = {
	line: string | null;
	tag: string | null;
	sort: number;
	starter: boolean;
	kind: "top" | "bottom" | "layer" | null;
	era: string | null;
	condition: string | null;
	size: string | null;
	pitToPit: string | null;
	length: string | null;
	waist: string | null;
	inseam: string | null;
	/** The size its label says, shown in Details when it differs. */
	tagSize: string | null;
	/** The gallery is a front-to-side frame sequence to animate, not photos. */
	frames: boolean;
};

const TEXT_LIMIT = 80;
const SHORT_LIMIT = 16;
const LAST = 1_000_000;

function text(value: unknown, limit = TEXT_LIMIT): string | null {
	if (typeof value !== "string" && typeof value !== "number") return null;
	const trimmed = String(value).trim();
	return trimmed ? trimmed.slice(0, limit) : null;
}

function number(value: unknown): number | null {
	const parsed =
		typeof value === "number"
			? value
			: typeof value === "string" && value.trim()
				? Number(value)
				: Number.NaN;
	return Number.isFinite(parsed) ? parsed : null;
}

// A measurement as the tag shows it: "24", "21.5". Anything that isn't a
// number of inches (a stray "in", a typo) shows as it was written.
function inches(value: unknown): string | null {
	const raw = text(value, SHORT_LIMIT);
	if (!raw) return null;
	const bare = raw.replace(/\s*(in|inch|inches|")\.?$/i, "");
	return /^\d{1,3}(\.\d{1,2})?$/.test(bare) ? bare : raw;
}

export function shopMeta(metadata: unknown): ShopMeta {
	const read =
		typeof metadata === "object" && metadata !== null && !Array.isArray(metadata)
			? (metadata as Record<string, unknown>)
			: {};
	return {
		line: text(read.line),
		tag: text(read.tag),
		sort: number(read.sort) ?? LAST,
		starter: text(read.starter) === "1",
		kind: read.kind === "top" || read.kind === "bottom" || read.kind === "layer" ? read.kind : null,
		era: text(read.era, SHORT_LIMIT),
		condition: text(read.condition, SHORT_LIMIT),
		size: text(read.size, SHORT_LIMIT),
		pitToPit: inches(read.pit_to_pit),
		length: inches(read.length),
		waist: inches(read.waist),
		inseam: inches(read.inseam),
		tagSize: text(read.tag_size, SHORT_LIMIT),
		frames: text(read.frames) === "1",
	};
}
