import { storefrontAccountId, whopClient } from "../whop.server";
import { type AfterAnswer, afterAnswerRunner } from "./after-answer.server";
import { bodyText, isRecord, json, within } from "./http";
import { paidBeforeSwitch, storeSendsOrders } from "./order-sender";
import { readMapping, warehouseKey } from "./suppliers/mapping";
import type { Supplier, SupplierEvent } from "./suppliers/supplier";
import { updateStoreVariant } from "./variants.server";

// A supplier's pushes (CJ's to /api/webhooks/cj): tracking and stock. The
// supplier says whether a push is really its own and what it says
// (`Supplier.webhook`, suppliers/cj/push.server.ts); this file is the
// store's side, the same for every supplier:
//
// - Every request gets a 200 with the supplier's answer body, within its
//   deadline, signed or not: a supplier registers a URL only if it answers,
//   and switches off one that keeps failing.
// - Only a push the supplier's `verify` accepts is acted on.
// - The work runs under the supplier's deadline. Whatever doesn't finish is
//   left to the hub's backstop, which re-checks the supplier on each /admin
//   visit. The supplier isn't called back per push (that saves its calls),
//   except for the warehouse read below.
// - A stock push counts a whole country (CJ's: every warehouse, its own
//   stock and the factory's). An option whose mapping names its warehouse
//   (`wh`) is capped at the push's count at once (one warehouse never holds
//   more than its country, so a push saying 0 always zeroes it), then set
//   from the supplier's count in its warehouse, read again after the answer
//   (`warehouseStock`), so the push itself stays within its deadline. A
//   read that fails leaves the cap.
// - With Whop Fulfillment sending the orders (order-sender.ts), only stock
//   pushes are acted on. Whop Fulfillment posts each order's tracking to
//   Whop itself, so the store's own shipment create would only conflict
//   with it; order and tracking pushes still get their 200, so the supplier
//   keeps the address.
//
// UNTESTED: no supplier push has reached a deployed store yet.

const PAYMENT_ID = /^pay_[A-Za-z0-9]{1,64}$/;
const TRACKING_NUMBER = /^[A-Za-z0-9-]{6,40}$/;

// Whop reads that fit in the push's deadline: no retries, a short timeout.
const QUICK = { timeoutInSeconds: 2, maxRetries: 0 };

type Outcome = { action: string; count: number };

// A payment no parcel is owed for. Disputed, partly refunded and in-review
// payments still get their tracking: it's the evidence a dispute needs.
const NOTHING_SHIPS = new Set(["refunded", "auto_refunded", "canceled"]);

/**
 * Adds the tracking number to a payment as its Whop shipment: only this
 * store's paid payment that isn't fully refunded, paid since
 * `orderSenderSince` (an earlier one was the other sender's), and only
 * while it has none (Whop allows one per payment). Also used by the hub's
 * "Post missing tracking". `from` names the supplier in the log line.
 */
export async function postTracking(
	paymentId: string,
	trackingNumber: string,
	signal: AbortSignal,
	from: string,
): Promise<boolean> {
	if (!PAYMENT_ID.test(paymentId) || !TRACKING_NUMBER.test(trackingNumber)) {
		return false;
	}
	const client = whopClient(QUICK);
	const payment = await client.payments.retrieve(
		{ id: paymentId },
		{ abortSignal: signal },
	);
	if (
		payment.account_id !== storefrontAccountId() ||
		payment.status !== "paid" ||
		NOTHING_SHIPS.has(payment.substatus) ||
		payment.shipment_id ||
		paidBeforeSwitch(payment)
	) {
		return false;
	}
	await client.shipments.create(
		{ payment_id: paymentId, tracking_number: trackingNumber },
		{ abortSignal: signal },
	);
	console.log(`[dropship] ${paymentId}: tracking from ${from} added on Whop.`);
	return true;
}

async function onTracking(
	supplier: Supplier,
	event: Extract<SupplierEvent, { kind: "tracking" }>,
	signal: AbortSignal,
): Promise<Outcome> {
	let added = 0;
	// One parcel's tracking per payment. A split parcel's second number
	// needs the owner (the hub shows it).
	for (const paymentId of new Set(event.orderNumbers)) {
		if (signal.aborted) break;
		try {
			if (await postTracking(paymentId, event.trackingNumber, signal, supplier.name)) added += 1;
		} catch (failure) {
			console.error(
				`[dropship] ${paymentId}: tracking from ${supplier.name} not added yet.`,
				failure instanceof Error ? failure.message : String(failure),
			);
		}
	}
	return { action: "tracking", count: added };
}

// A warehouse read after a stock push: CJ's stock calls are spaced a second
// apart, so this is plenty for a store's few items.
const WAREHOUSE_READ_MS = 8_000;

type WarehouseOption = { id: string; stock: number | null; vid: string; wh: string; from: string; units: number };

/**
 * After the answer: each option mapped to a warehouse, set from the
 * supplier's count there, floor(stock / units). An item the supplier can't
 * break down by warehouse, or whose read fails, keeps the cap the push set.
 */
async function warehouseStock(supplier: Supplier, accountId: string, options: WarehouseOption[]): Promise<void> {
	const session = supplier.session({ timeoutMs: WAREHOUSE_READ_MS });
	if (!session?.warehouseStock) return;
	// By item, the supplier's counts keyed by warehouseKey; null when not known.
	const byItem = new Map<string, Map<string, number> | null>();
	let updated = 0;
	for (const option of options) {
		const key = `${option.vid}\u0000${option.from}`;
		if (!byItem.has(key)) {
			let counts: Map<string, number> | null = null;
			try {
				const read = await session.warehouseStock(option.vid, option.from);
				counts = read ? new Map([...read].map(([id, count]) => [warehouseKey(id), count])) : null;
			} catch (failure) {
				console.error(
					`[dropship] ${supplier.name} stock push: ${option.vid}'s stock by warehouse not read; its option keeps the push's count.`,
					supplier.failure(failure).detail,
				);
			}
			byItem.set(key, counts);
		}
		const counts = byItem.get(key);
		if (!counts) continue;
		const here = counts.get(warehouseKey(option.wh));
		if (here === undefined && counts.size > 0) {
			// The supplier may leave out a warehouse it has emptied.
			console.error(`[dropship] ${supplier.name} stock push: ${option.vid} lists no stock in its option's warehouse ${option.wh}; set to 0.`);
		}
		const stock = Math.floor((here ?? 0) / option.units);
		if (option.stock === stock) continue;
		try {
			await updateStoreVariant(option.id, { stock }, { accountId });
			updated += 1;
		} catch (failure) {
			console.error(
				`[dropship] ${supplier.name} stock push: option ${option.id} not updated.`,
				failure instanceof Error ? failure.message : String(failure),
			);
		}
	}
	console.log(`[dropship] ${supplier.name} stock push: ${updated} option${updated === 1 ? "" : "s"} set from ${supplier.name}'s count in their warehouse.`);
}

/**
 * Sets each variant mapped to this supplier's item from the supplier's
 * count in the variant's own warehouse country: floor(stock / units).
 * One whose mapping names its warehouse is capped at that count now and
 * read again after the answer (`warehouseStock`). Variants on unlimited
 * stock are left alone.
 */
async function onStock(
	supplier: Supplier,
	counts: Map<string, Map<string, number>>,
	signal: AbortSignal,
	later: AfterAnswer,
): Promise<Outcome> {
	if (counts.size === 0) return { action: "stock", count: 0 };
	const accountId = storefrontAccountId();
	const client = whopClient(QUICK);
	// A one-product store has few variants; the first page holds them all.
	const page = await client.variants.list(
		{ account_id: accountId, first: 100 },
		{ abortSignal: signal },
	);
	let updated = 0;
	const byWarehouse: WarehouseOption[] = [];
	for (const variant of page.data) {
		if (signal.aborted) break;
		const mapping = readMapping(variant.internal_notes, supplier.id);
		if (!mapping.ok || variant.unlimited_stock) continue;
		const count = counts.get(mapping.mapping.vid)?.get(mapping.mapping.from);
		if (count === undefined) continue;
		const { wh, vid, from, units } = mapping.mapping;
		const stock = Math.floor(count / units);
		if (wh) {
			// The country's count is a ceiling for one warehouse's.
			let now = variant.stock;
			if (now === null || now > stock) {
				await updateStoreVariant(variant.id, { stock }, { signal, accountId });
				updated += 1;
				now = stock;
			}
			byWarehouse.push({ id: variant.id, stock: now, vid, wh, from, units });
			continue;
		}
		if (variant.stock === stock) continue;
		// Through variants.server.ts: a PATCH that leaves custom_fields out
		// wipes them, so it reads the variant and sends them back.
		await updateStoreVariant(variant.id, { stock }, { signal, accountId });
		updated += 1;
	}
	if (byWarehouse.length > 0) {
		later(`Reading ${supplier.name}'s stock by warehouse`, () => warehouseStock(supplier, accountId, byWarehouse));
	}
	return { action: "stock", count: updated };
}

function act(supplier: Supplier, event: SupplierEvent, signal: AbortSignal, later: AfterAnswer): Promise<Outcome> {
	switch (event.kind) {
		case "tracking":
			// Whop Fulfillment posts its orders' tracking itself.
			if (!storeSendsOrders()) return Promise.resolve({ action: "ignored", count: 0 });
			return onTracking(supplier, event, signal);
		case "stock":
			return onStock(supplier, event.counts, signal, later);
		case "no_tracking":
			return Promise.resolve({ action: "no_tracking", count: 0 });
		case "ignored":
			return Promise.resolve({ action: "ignored", count: 0 });
	}
}

/** One push from `supplier`: always its 200 answer; acted on only when verified. */
export async function handleSupplierWebhook(
	supplier: Supplier,
	request: Request,
): Promise<Response> {
	// Asked for first, while the request is open (after-answer.server.ts).
	const later = await afterAnswerRunner();
	const hook = supplier.webhook;
	const raw = await bodyText(request, hook.bodyLimit);
	if (raw === null) {
		// Answered 200 like every other request: a supplier switches off a
		// topic whose pushes keep failing.
		console.error(`[dropship] A ${supplier.name} webhook push was too large to read and was ignored.`);
		return json(hook.answer);
	}
	let message: unknown;
	try {
		message = raw.trim() ? JSON.parse(raw) : null;
	} catch {
		message = null;
	}
	if (!isRecord(message)) return json(hook.answer);
	if (!(await hook.verify(request, raw))) return json(hook.answer);

	const controller = new AbortController();
	let topic = "unknown";
	const work = (async () => {
		const event = hook.parse(message);
		topic = event.topic;
		return act(supplier, event, controller.signal, later);
	})().catch((failure: unknown) => {
		console.error(
			`[dropship] ${supplier.name} ${topic} push not handled; the hub's backstop will catch up.`,
			failure instanceof Error ? failure.message : String(failure),
		);
		return { action: "failed", count: 0 };
	});
	const outcome = await within<Outcome>(work, hook.deadlineMs, {
		action: "deadline",
		count: 0,
	});
	if (outcome.action === "deadline") controller.abort();
	return json(hook.answer);
}
