import { isRecord } from "../http";
import { requestSourcing, search } from "../suppliers/cj/search.server";
import { activeSupplier } from "../suppliers/index.server";
import type { ImportCode } from "./codes";
import {
	addToMyProducts,
	createProduct,
	createVariant,
	type ExpectedVariant,
	imageCheck,
	type ImageSource,
	linkableProducts,
	linkVariant,
	publish,
	readBack,
	retireForReplace,
	setCompareAt,
	subscribe,
	uploadImage,
} from "./create.server";
import { type Failure, type ImportRole, readLink } from "./plan";
import { readStore, whopFailure } from "./store-read.server";
import { openFacts, openQuote, preview, quote } from "./supplier-read.server";

// POST /api/admin/import: one importer step per call, named by `step`.
// Reached only through actions.server.ts `handleImport`, behind the owner
// gate. Every input is checked here; anything unexpected is "invalid".
//
// Reads: store, preview, quote, search, products.
// Writes (UNTESTED until a scratch store): image, image_check, product,
// variant, compare_at, replace, publish, subscribe, my_products (the
// imported products added to the owner's CJ My Products), read_back (a
// read), link, and source (a CJ sourcing request).
//
// preview and quote read through the store's supplier
// (supplier-read.server.ts); search and source are CJ's own
// (suppliers/cj/search.server.ts), and a pasted link is read as a CJ link
// (plan.ts `readLink`).

type Answer = { status: number; body: unknown };

function invalid(): Answer {
	return { status: 400, body: { ok: false, code: "invalid" satisfies ImportCode } };
}

function done(body: unknown): Answer {
	return { status: 200, body };
}

const ROLES: readonly ImportRole[] = ["hero", "add-on", "link"];
const VID = /^[A-Za-z0-9-]{1,64}$/;
const SHORT = 200;

function str(value: unknown, limit = SHORT): string | null {
	return typeof value === "string" && value.length <= limit ? value : null;
}

function num(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function strings(value: unknown, most: number, limit = SHORT): string[] | null {
	if (!Array.isArray(value) || value.length > most) return null;
	const list = value.map((entry) => str(entry, limit));
	return list.every((entry): entry is string => entry !== null) ? list : null;
}

/** An optional flag: absent is false; anything but a boolean is null. */
function flag(value: unknown): boolean | null {
	if (value === undefined) return false;
	return typeof value === "boolean" ? value : null;
}

function cents(value: number): boolean {
	return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

function priceOf(value: unknown): number | null {
	const found = num(value);
	return found !== null && cents(found) ? Math.round(found * 100) / 100 : null;
}

function imageSource(value: unknown): ImageSource | null {
	if (!isRecord(value)) return null;
	if (value.kind === "gallery" && Number.isInteger(value.index) && (value.index as number) >= 0) {
		return { kind: "gallery", index: value.index as number };
	}
	const vid = str(value.vid, 64);
	if (value.kind === "variant" && vid && VID.test(vid)) return { kind: "variant", vid };
	return null;
}

function expectedList(value: unknown): ExpectedVariant[] | null {
	if (!Array.isArray(value) || value.length === 0 || value.length > 60) return null;
	const list: ExpectedVariant[] = [];
	for (const entry of value) {
		if (!isRecord(entry)) return null;
		const variantId = str(entry.variantId, 80);
		const vid = str(entry.vid, 64);
		const line = str(entry.line, 50);
		const price = priceOf(entry.price);
		const compareAt = entry.compareAt === null ? null : priceOf(entry.compareAt);
		if (
			!variantId ||
			!vid ||
			!line ||
			price === null ||
			(entry.compareAt !== null && compareAt === null) ||
			!Number.isInteger(entry.units) ||
			typeof entry.image !== "boolean"
		) {
			return null;
		}
		list.push({ variantId, vid, units: entry.units as number, price, compareAt, line, image: entry.image });
	}
	return list;
}

async function run(body: Record<string, unknown>): Promise<Answer> {
	switch (body.step) {
		case "store": {
			try {
				const store = await readStore();
				const connected = activeSupplier().connection().state === "connected";
				// `selling` (the page's status block asks): whether the home page
				// sells the hero now, by the selling gate's own rule. Null when
				// Whop didn't answer.
				if (body.selling !== true) return done({ ok: true, connected, store: store.summary });
				let selling: boolean | null = false;
				if (connected && store.hero) {
					const { readyToSell } = await import("../selling.server");
					selling = await readyToSell(store.accountId, store.hero.id).catch(() => null);
				}
				return done({ ok: true, connected, store: store.summary, selling });
			} catch (failure) {
				return done({ ok: false, code: whopFailure(failure) } satisfies Failure);
			}
		}
		case "preview": {
			const link = str(body.link, 2_000);
			const role = ROLES.find((entry) => entry === body.role);
			const read = link ? readLink(link) : null;
			// Link to CJ names the option it links, left out of the store's warehouse.
			const variantId =
				role === "link" && body.variantId !== undefined && body.variantId !== null ? str(body.variantId, 80) : undefined;
			// `listed: false`: skip reading every option CJ lists (CJ's search pricing its hits).
			const listed = body.listed === undefined ? true : typeof body.listed === "boolean" ? body.listed : null;
			if (!read || read.kind !== "cj" || !role || variantId === null || listed === null) return invalid();
			return done(await preview(read.ref, role, body.hero ?? null, variantId, listed && role !== "link"));
		}
		case "quote": {
			const vid = str(body.vid, 64);
			const units = num(body.units);
			const heroVid = body.heroVid === undefined || body.heroVid === null ? null : str(body.heroVid, 64);
			if (!vid || !VID.test(vid) || units === null || (body.heroVid !== undefined && body.heroVid !== null && !heroVid)) return invalid();
			return done(await quote(body.facts, vid, units, { sealed: body.hero ?? null, vid: heroVid }));
		}
		case "search": {
			const keyword = str(body.keyword, 100);
			if (!keyword) return invalid();
			return done(await search(keyword));
		}
		case "source": {
			const name = str(body.name, 200)?.trim();
			const image = str(body.image, 200)?.trim();
			const url = body.url === null ? null : str(body.url, 200)?.trim();
			const price = body.price === null ? null : priceOf(body.price);
			if (!name || !image || !/^https:\/\/\S+$/.test(image) || url === undefined) return invalid();
			if (url !== null && !/^https?:\/\/\S+$/.test(url)) return invalid();
			if (body.price !== null && (price === null || price <= 0 || price > 10_000)) return invalid();
			return done(await requestSourcing({ name, image, url, price }));
		}
		case "products":
			return done(await linkableProducts());
		case "image": {
			const facts = await openFacts(body.facts);
			const source = imageSource(body.source);
			const place = num(body.place);
			if (!facts) return done({ ok: false, code: "expired" } satisfies Failure);
			if (!source || place === null) return invalid();
			return done(await uploadImage(facts, source, place));
		}
		case "image_check": {
			const fileId = str(body.fileId, 80);
			return fileId ? done(await imageCheck(fileId)) : invalid();
		}
		case "product": {
			const facts = await openFacts(body.facts);
			if (!facts) return done({ ok: false, code: "expired" } satisfies Failure);
			const title = str(body.title, 200);
			const description = str(body.description, 4_000);
			// Optional: a page from before headlines sends none.
			const headline = body.headline === undefined ? "" : str(body.headline, 400);
			const descriptor = str(body.descriptor, 40);
			const imageIds = strings(body.imageIds, 8, 80);
			const replace = flag(body.replace);
			if (title === null || description === null || headline === null || !descriptor || !imageIds || replace === null) {
				return invalid();
			}
			return done(await createProduct(facts, { title, description, headline, descriptor, imageIds, replace }));
		}
		case "variant": {
			const facts = await openFacts(body.facts);
			const quoted = await openQuote(body.quote);
			if (!facts || !quoted) return done({ ok: false, code: "expired" } satisfies Failure);
			const productId = str(body.productId, 80);
			const vid = str(body.vid, 64);
			const line = str(body.line, 50);
			const price = priceOf(body.price);
			const compareAt = body.compareAt === null ? null : priceOf(body.compareAt);
			const optionNames = strings(body.optionNames, 6, 60);
			const values = strings(body.values, 6, 60);
			const imageId = body.imageId === null ? null : str(body.imageId, 80);
			const replace = flag(body.replace);
			if (
				replace === null ||
				!productId ||
				!vid ||
				!line ||
				price === null ||
				(body.compareAt !== null && compareAt === null) ||
				!Number.isInteger(body.units) ||
				!optionNames ||
				!values ||
				typeof body.packs !== "boolean" ||
				imageId === undefined ||
				(body.imageId !== null && imageId === null)
			) {
				return invalid();
			}
			return done(
				await createVariant(facts, quoted, {
					productId,
					vid,
					units: body.units as number,
					price,
					compareAt,
					line,
					optionNames,
					values,
					packs: body.packs,
					imageId,
					replace,
				}),
			);
		}
		case "compare_at": {
			const productId = str(body.productId, 80);
			const variantId = str(body.variantId, 80);
			const compareAt = body.compareAt === null ? null : priceOf(body.compareAt);
			if (!productId || !variantId || (body.compareAt !== null && compareAt === null)) return invalid();
			return done(await setCompareAt({ productId, variantId, compareAt }));
		}
		case "replace": {
			const productId = str(body.productId, 80);
			if (!productId) return invalid();
			return done(await retireForReplace(productId));
		}
		case "publish": {
			const productId = str(body.productId, 80);
			const role = ROLES.find((entry) => entry === body.role);
			if (!productId || !role) return invalid();
			return done(await publish(productId, role));
		}
		case "subscribe":
			return done(await subscribe());
		case "my_products": {
			const pids = strings(body.pids, 10, 64);
			if (!pids || pids.length === 0 || !pids.every((pid) => VID.test(pid))) return invalid();
			return done(await addToMyProducts([...new Set(pids)]));
		}
		case "read_back": {
			const facts = await openFacts(body.facts);
			if (!facts) return done({ ok: false, code: "expired" } satisfies Failure);
			const productId = str(body.productId, 80);
			const descriptor = str(body.descriptor, 40);
			// Null: not checked (a page from before headlines).
			const headline = body.headline === undefined ? null : str(body.headline, 400);
			const galleryCount = num(body.galleryCount);
			const expected = expectedList(body.expected);
			if (
				!productId ||
				!descriptor ||
				(body.headline !== undefined && headline === null) ||
				galleryCount === null ||
				!expected ||
				typeof body.packs !== "boolean"
			) {
				return invalid();
			}
			return done(
				await readBack(facts, { productId, descriptor, headline, galleryCount, packs: body.packs, expected }),
			);
		}
		case "link": {
			const facts = await openFacts(body.facts);
			const quoted = await openQuote(body.quote);
			if (!facts || !quoted) return done({ ok: false, code: "expired" } satisfies Failure);
			const variantId = str(body.variantId, 80);
			const vid = str(body.vid, 64);
			const line = str(body.line, 50);
			if (!variantId || !vid || !line || !Number.isInteger(body.units)) return invalid();
			return done(await linkVariant(facts, quoted, { variantId, vid, units: body.units as number, line }));
		}
		default:
			return invalid();
	}
}

/** One importer step, as the status and JSON body to answer with. */
export async function importStep(body: unknown): Promise<Answer> {
	if (!isRecord(body) || typeof body.step !== "string") return invalid();
	return run(body);
}
