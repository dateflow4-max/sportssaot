// The Supplier contract, checked offline: `bun scripts/supplier-check.ts [id]`
// (the store's own supplier when no id is given). SUPPLIERS.md, "Test it".
//
// It checks only what can be checked without a network or a key: the
// supplier is registered and has its webhook route, unsigned pushes are
// refused, pushes it doesn't know are read as "ignored" instead of
// throwing, the order body carries the Whop payment id as the order number
// and survives JSON, the store-wide order rules hold, photos come only from
// https addresses, a connected session's optional calls (addToCatalog and
// listOptions included) are calls, and the mapping round-trips under the
// supplier's id.
// Any network call fails the run. Prints PASS or FAIL per check and exits 1 on
// any FAIL. Never prints a key or token.
//
//   bun scripts/supplier-check.ts
//   bun scripts/supplier-check.ts cj --link "<a product link>" --image "<a photo address>"

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { supplierFor } from "../src/dropship/suppliers/index.server";
import { mappingNotes, readMapping, type SupplierMapping } from "../src/dropship/suppliers/mapping";
import {
	activeSupplierId,
	isSupplierId,
	type OrderDraft,
	SUPPLIER_IDS,
} from "../src/dropship/suppliers/supplier";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2).filter((arg) => arg !== "--");
function flag(name: string): string | null {
	const at = args.indexOf(name);
	return at >= 0 ? (args[at + 1] ?? null) : null;
}
const named = args.find((arg, index) => !arg.startsWith("--") && !args[index - 1]?.startsWith("--"));

let failures = 0;
function check(label: string, ok: boolean, detail = ""): void {
	if (!ok) failures += 1;
	console.log(`${ok ? "PASS" : "FAIL"} ${label}${!ok && detail ? `: ${detail}` : ""}`);
}
async function quietly<T>(work: () => T | Promise<T>): Promise<{ value?: T; threw?: string }> {
	const error = console.error;
	console.error = () => {};
	try {
		return { value: await work() };
	} catch (failure) {
		return { threw: failure instanceof Error ? failure.message : String(failure) };
	} finally {
		console.error = error;
	}
}

// Nothing here may reach a network.
let networkCalls = 0;
globalThis.fetch = (async () => {
	networkCalls += 1;
	throw new Error("supplier-check makes no network calls");
}) as unknown as typeof fetch;

const id = named ?? activeSupplierId();
if (!isSupplierId(id)) {
	console.error(`"${id}" isn't in SUPPLIER_IDS (${SUPPLIER_IDS.join(", ")}) in src/dropship/suppliers/supplier.ts.`);
	process.exit(1);
}
const supplier = supplierFor(id);
console.log(`Checking supplier "${id}" (${supplier?.name ?? "not registered"}).`);

// --- Registration ------------------------------------------------------------------
check("registered under its own id", supplier?.id === id, `index.server.ts gives ${String(supplier?.id)}`);
if (!supplier) process.exit(1);
check("has its folder", existsSync(join(root, "src/dropship/suppliers", id, "supplier.server.ts")));
check("has a name and a dashboard", Boolean(supplier.name.trim()) && Boolean(supplier.dashboard.trim()));
const hook = supplier.webhook;
const routeFile = join(root, "src/routes", `${hook.path.replace(/^\//, "").replaceAll("/", ".")}.ts`);
check("its webhook route exists", hook.path.startsWith("/api/webhooks/") && existsSync(routeFile), `no ${routeFile.slice(root.length + 1)}`);
check(
	"its webhook answers in time",
	hook.deadlineMs >= 500 && hook.deadlineMs <= 4_000 && hook.bodyLimit > 0 && hook.bodyLimit <= 1_000_000,
	`deadline ${hook.deadlineMs} ms, body limit ${hook.bodyLimit}`,
);
check("its webhook answer is JSON", JSON.stringify(hook.answer) !== undefined);

// --- Connection --------------------------------------------------------------------
const connection = await quietly(() => supplier.connection());
check("connection() reads", !connection.threw && ["missing", "expired", "connected"].includes(connection.value?.state ?? ""), connection.threw);
const session = await quietly(() => supplier.session({ timeoutMs: 1_000 }));
check(
	"session() only when connected",
	!session.threw && (connection.value?.state === "connected") === (session.value !== null),
	session.threw ?? `connection ${connection.value?.state}, session ${session.value === null ? "none" : "given"}`,
);
// The optional calls (the routing, cart, submit and wallet payment, stock
// subscription, the owner's product list, every option a product lists),
// when a connected session has them, are calls. Not made.
if (session.value) {
	const calls = session.value as unknown as Record<string, unknown>;
	for (const name of ["checkOrder", "addToCart", "submitOrder", "payOrder", "subscribeStock", "addToCatalog", "listOptions"]) {
		if (name in calls) check(`session.${name} is a call when given`, typeof calls[name] === "function");
	}
}

// --- Links and photos --------------------------------------------------------------
for (const input of ["", "hello", "https://example.com/item/1", "javascript:alert(1)"]) {
	const read = await quietly(() => supplier.productFromLink(input));
	check(`productFromLink(${JSON.stringify(input)}) is null`, !read.threw && read.value === null, read.threw ?? JSON.stringify(read.value));
}
const link = flag("--link");
if (link) {
	const read = await quietly(() => supplier.productFromLink(link));
	check("productFromLink(--link) reads a product", !read.threw && read.value !== null, read.threw);
}
for (const input of [null, "", "http://example.com/a.jpg", "https://example.com/a.jpg", "https://user:pass@example.com/a.jpg"]) {
	const read = await quietly(() => supplier.isImageUrl(input));
	check(`isImageUrl(${JSON.stringify(input)}) is false`, !read.threw && read.value === false, read.threw);
}
const image = flag("--image");
if (image) check("isImageUrl(--image) is true", supplier.isImageUrl(image) && image.startsWith("https://"));

// --- Orders ------------------------------------------------------------------------
const mapping: SupplierMapping = { pid: "P1", vid: "V1", units: 1, cost: 4.1, ship: 6.44, from: "US", line: "Standard" };
const draft = (changes: Partial<OrderDraft> = {}): OrderDraft => ({
	orderNumber: "pay_checkorder1",
	country: "US",
	address: { name: "Ada Buyer", line1: "1 Main St", line2: "Apt 4", city: "Austin", state: "TX", postal_code: "78701" },
	phone: "+14155552671",
	mode: "unpaid",
	lines: [{ lineId: "li_1", quantity: 2, mapping }],
	...changes,
});
for (const mode of ["unpaid", "paid"] as const) {
	const built = await quietly(() => supplier.buildOrder(draft({ mode })));
	const body = built.value?.ok ? built.value.body : null;
	check(`buildOrder (${mode}) builds an order`, Boolean(body), built.threw ?? JSON.stringify(built.value));
	if (body) {
		const text = JSON.stringify(body);
		check(`buildOrder (${mode}) uses the payment id as the order number`, text.includes('"pay_checkorder1"'));
		check(`buildOrder (${mode}) body survives JSON`, JSON.stringify(JSON.parse(text)) === text);
		check(`buildOrder (${mode}) sends the supplier's item`, text.includes('"V1"'));
	}
}
const refusals: [string, Partial<OrderDraft>, string][] = [
	["no items", { lines: [] }, "unmapped_line"],
	["no quantity", { lines: [{ lineId: "li_1", quantity: 0, mapping }] }, "unmapped_line"],
	["two shipping lines", { lines: [{ lineId: "li_1", quantity: 1, mapping }, { lineId: "li_2", quantity: 1, mapping: { ...mapping, vid: "V2", line: "Express" } }] }, "mixed_shipping"],
	["two warehouses", { lines: [{ lineId: "li_1", quantity: 1, mapping }, { lineId: "li_2", quantity: 1, mapping: { ...mapping, vid: "V2", from: "CN" } }] }, "mixed_shipping"],
	["two warehouses in one country", { lines: [{ lineId: "li_1", quantity: 1, mapping: { ...mapping, wh: "W1" } }, { lineId: "li_2", quantity: 1, mapping: { ...mapping, vid: "V2", wh: "W2" } }] }, "mixed_shipping"],
	["no street", { address: { name: "Ada", line1: " ", city: "Austin", state: "TX", postal_code: "78701" } }, "address_incomplete"],
	["no phone", { phone: "" }, "phone_missing"],
];
for (const [label, changes, reason] of refusals) {
	const built = await quietly(() => supplier.buildOrder(draft(changes)));
	check(`buildOrder holds: ${label}`, !built.threw && built.value?.ok === false && built.value.reason === reason, built.threw ?? JSON.stringify(built.value));
}

// --- Failures ----------------------------------------------------------------------
for (const failure of [new Error("boom"), "text", undefined, { code: 1 }]) {
	const read = await quietly(() => supplier.failure(failure));
	check(
		`failure(${failure instanceof Error ? "Error" : JSON.stringify(failure) ?? "undefined"}) is "unknown"`,
		!read.threw &&
			read.value?.kind === "unknown" &&
			read.value.transient === false &&
			read.value.duplicate === false &&
			typeof read.value.detail === "string",
		read.threw ?? JSON.stringify(read.value),
	);
}

// --- Webhooks ----------------------------------------------------------------------
const pushBody = JSON.stringify({ type: "ORDER", params: { trackNumber: "1Z999AA10123456784", orderNumber: "pay_checkorder1" } });
const unsigned: Record<string, string>[] = [{}, { sign: "bm90IGEgc2lnbmF0dXJl" }, { "x-signature": "abc", authorization: "Bearer x" }];
for (const headers of unsigned) {
	const verified = await quietly(() =>
		hook.verify(new Request(`https://store.example${hook.path}`, { method: "POST", body: pushBody, headers }), pushBody),
	);
	check(`an unsigned push is refused (${Object.keys(headers).join(", ") || "no headers"})`, !verified.threw && verified.value === false, verified.threw);
}
for (const message of [{}, { type: 1 }, { params: null }, { type: "SOMETHING_NEW", params: [] }, { type: "STOCK", params: "x" }]) {
	const event = await quietly(() => hook.parse(message as Record<string, unknown>));
	check(
		`parse(${JSON.stringify(message)}) reads without throwing`,
		!event.threw && ["tracking", "no_tracking", "stock", "ignored"].includes(event.value?.kind ?? "") && typeof event.value?.topic === "string",
		event.threw ?? JSON.stringify(event.value),
	);
}

// --- The mapping -------------------------------------------------------------------
const notes = await quietly(() => mappingNotes(mapping, '{"kept":"yes"}', id));
const read = notes.value ? readMapping(notes.value, id) : null;
check("the mapping round-trips under its id", Boolean(read?.ok && JSON.stringify(read.mapping) === JSON.stringify(mapping)), notes.threw);
check("the notes keep other keys and hold no null", Boolean(notes.value?.includes('"kept"') && !/null/i.test(notes.value ?? "")));
check(`the notes are keyed "${id}"`, Boolean(notes.value && id in JSON.parse(notes.value)));
const withWarehouse: SupplierMapping = { ...mapping, wh: "W1" };
const whNotes = await quietly(() => mappingNotes(withWarehouse, null, id));
const whRead = whNotes.value ? readMapping(whNotes.value, id) : null;
check("a mapping with its warehouse (wh) round-trips", Boolean(whRead?.ok && JSON.stringify(whRead.mapping) === JSON.stringify(withWarehouse)), whNotes.threw);
const mixed = await quietly(() =>
	supplier.buildOrder(draft({ lines: [{ lineId: "li_1", quantity: 1, mapping: withWarehouse }, { lineId: "li_2", quantity: 1, mapping: { ...mapping, vid: "V2" } }] })),
);
check("an order mixing a mapping with a warehouse and one without (from before wh) still builds", !mixed.threw && mixed.value?.ok === true, mixed.threw ?? JSON.stringify(mixed.value));

check("made no network calls", networkCalls === 0, `${networkCalls} attempted`);
console.log(failures === 0 ? `\nAll checks passed for "${id}".` : `\n${failures} check${failures === 1 ? "" : "s"} failed for "${id}".`);
process.exit(failures === 0 ? 0 : 1);
