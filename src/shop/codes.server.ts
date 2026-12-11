import { SHOP } from "../custom/shop.config";
import { logFailure } from "../lib/checkout/order.handlers";
import { storefrontAccountId, whopClient } from "../whop.server";

// The promo code the store hands out: the signup's welcome code
// (`signup.code`, its percent read from the code: "WELCOME10" is 10% off,
// new customers only, once each). Whop's copy of a store doesn't copy promo
// codes, so the store makes it when it's missing, with its own key, after
// answering the first home or Shop page an isolate serves (and again at most
// every ten minutes until it exists). The owner never has to.
// A code someone archived or paused on whop.com is left alone: only a code
// the business has never had is made.

const AGAIN_AFTER_MS = 10 * 60_000;
const CALLS = { timeoutInSeconds: 8, maxRetries: 1 };

let checkedAt = 0;
let allThere = false;

type Wanted = { code: string; percent: number; newOnly: boolean };

function wantedCodes(): Wanted[] {
	const wanted: Wanted[] = [];
	const welcome = /(\d{1,2})/.exec(SHOP.signup.code)?.[1];
	if (SHOP.signup.code && welcome) {
		wanted.push({ code: SHOP.signup.code, percent: Number(welcome), newOnly: true });
	}
	return wanted;
}

/** Makes the store's promo codes that the business doesn't have yet. Never throws. */
export async function ensurePromoCodes(): Promise<void> {
	const now = Date.now();
	if (allThere || now - checkedAt < AGAIN_AFTER_MS) return;
	checkedAt = now;
	if (import.meta.env.DEV && !process.env.WHOP_ACCOUNT_ID) return;
	const wanted = wantedCodes();
	if (wanted.length === 0) {
		allThere = true;
		return;
	}
	try {
		const accountId = storefrontAccountId();
		const client = whopClient(CALLS);
		const page = await client.promoCodes.list({ account_id: accountId, first: 100 });
		const had = new Set(page.data.map((entry) => entry.code?.toUpperCase()).filter(Boolean));
		const missing = wanted.filter((entry) => !had.has(entry.code.toUpperCase()));
		for (const entry of missing) {
			await client.promoCodes.create({
				account_id: accountId,
				code: entry.code,
				amount_off: entry.percent,
				promo_type: "percentage",
				base_currency: "usd",
				promo_duration_months: 1,
				unlimited_stock: true,
				new_users_only: entry.newOnly,
				one_per_customer: entry.newOnly,
			});
			console.log(`[shop] Made the promo code ${entry.code} (${entry.percent}% off).`);
		}
		allThere = true;
	} catch (failure) {
		logFailure("Making the store's promo codes", failure);
	}
}
