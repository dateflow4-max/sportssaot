import { storeSendsOrders } from "./order-sender";

// `bun run status` (scripts/status.ts) without its terminal: the LIVE
// store's own /api/setup-status (setup-status.server.ts), asked fresh
// (`?fresh=1`, never the answer the store keeps for 30 seconds), as plain
// yes/no lines, and the one thing to do next. The live store's address comes from
// its app record (its ready whop.site domain), as Connect CJ reads it; the
// status is a plain GET with no credentials. Reads only.
//
// /api/setup-status from a local `whop apps dev` server isn't the live
// store's: that server runs this folder on this computer with the owner's
// CLI login, so its answers (signingKey, orderWebhook, cjWebhooksRegistered
// and others) differ from the live store's. The report says so.

/** Each answer of /api/setup-status, in words, in the order they're printed. */
const ANSWERS: [key: string, words: string][] = [
	["storeKey", "Deployed, and the store reaches Whop"],
	["catalogRead", "The store read its catalog just now"],
	["productsForSale", "Pieces with a price are on the rack"],
	["starterProductsLeft", "Pieces that came with the blueprint are still on the rack"],
	["ownWords", "Reviews, claims and social links are the owner's own"],
	["supportEmail", "Support email set"],
	["promoCodes", "The signup's welcome code exists on Whop"],
	["policiesPublished", "Refund, privacy, terms and shipping policies published on Whop"],
	["signingKey", "Signing key made (checkout takes payments)"],
	["cjConnected", "CJ connected (the optional add-on)"],
	["orderWebhook", "Whop's order webhook set up (needed only with CJ)"],
	["readyForOrders", "Ready for orders"],
];

export type StatusDeps = {
	log: (line: string) => void;
	/** The live store's https://<route>.whop.site address from its app record; null when Whop names none or the app couldn't be read. */
	origin: string | null;
	/** Reading the app record: "ok" (read, maybe with no address), "refused" (Whop said no to this login) or "failed" (no answer). */
	originRead: "ok" | "refused" | "failed";
	/** The app's name (Whop's hosting shows it in the live store's browser tab), when read. */
	appName: string | null;
	/** The name the store's header shows: store.config.ts `name`, else the business's. */
	shownName: string | null;
	/** A plain GET of a public address, with no credentials: its status and JSON, or null when nothing answered. */
	get: (url: string) => Promise<{ status: number; body: unknown } | null>;
};

/** read: the live store answered. not_live: no address to read. unread: its address didn't answer as this code does. */
export type StatusOutcome = "read" | "not_live" | "unread";

const LOCAL_NOTE =
	"This is the live store's own answer. /api/setup-status from a local `whop apps dev` server (localhost) is not the live store's: it runs this folder on this computer with your Whop login, so signingKey, orderWebhook, cjWebhooksRegistered and others differ there. Check setup with `bun run status`.";

/** The live store's /api/setup-status, asked for an answer made now. */
export function statusUrl(origin: string): string {
	return `${origin}/api/setup-status?fresh=1`;
}

/** The yes/no answers of a /api/setup-status reply, or null when it isn't one. */
export function statusAnswers(answer: { status: number; body: unknown } | null): Record<string, boolean> | null {
	if (answer?.status !== 200 || typeof answer.body !== "object" || answer.body === null) return null;
	const answers: Record<string, boolean> = {};
	for (const [key, value] of Object.entries(answer.body as Record<string, unknown>)) {
		if (typeof value === "boolean") answers[key] = value;
	}
	return answers;
}

/**
 * The live store is connected: it has its signing key, CJ is connected and
 * sends it its messages, and (with the store's own sender) Whop's order
 * webhook is set up.
 */
export function liveConnected(answers: Record<string, boolean>): boolean {
	const yes = (key: string) => answers[key] === true;
	return (
		yes("storeKey") &&
		yes("signingKey") &&
		yes("cjConnected") &&
		yes("cjWebhooksVerifiable") &&
		yes("cjWebhooksRegistered") &&
		(yes("orderWebhook") || !storeSendsOrders())
	);
}

/**
 * The one thing to do next, from the live store's answers. Checkout takes
 * payments as soon as the store has its signing key; everything after that
 * is personalizing, never a gate.
 */
export function nextStep(origin: string, answers: Record<string, boolean>): string {
	const yes = (key: string) => answers[key] === true;
	if (!yes("storeKey")) {
		return "The live store doesn't reach Whop yet: a deploy may still be finishing. Run `bun run status` again in a minute; if it stays no, deploy again when the owner says.";
	}
	if (!yes("catalogRead")) return "The live store couldn't read its catalog just now: run `bun run status` again in a minute.";
	if (!yes("signingKey")) {
		return `Checkout needs the store's signing key, which the store makes on its first visit: open ${origin} once, then run \`bun run status\` again. If it stays no, the owner signs in once at ${origin}/admin (with the Whop account that owns the business), which makes it too.`;
	}
	if (!yes("productsForSale")) {
		return "Hang a rack: the store shows every visible product with a price on the Whop business as a piece (AGENTS.md, \"Hanging a rack\").";
	}
	if (yes("cjConnected") && !yes("orderWebhook")) {
		return `CJ is connected but Whop's order webhook isn't set up: the owner opens ${origin}/admin/connect, signed in with Whop, and taps Run the checks.`;
	}
	if (!yes("promoCodes")) {
		return "Selling. The signup's welcome code isn't on Whop yet: the store makes it on its first home page visit. If it stays missing, create it (AGENTS.md, \"The welcome code\"); until then the code does nothing at checkout.";
	}
	if (yes("starterProductsLeft")) {
		return "Selling. To make it the owner's: hang their own pieces, then hide the ten that came with the blueprint (AGENTS.md, \"Hanging a rack\").";
	}
	if (!yes("ownWords")) {
		return "Selling. To make it the owner's: replace the reviews, rating, review count, \"Verified buyer\" tags, fabric and fit claims and social links in src/custom/shop.config.ts and src/custom/catalog.config.ts, then set `ownWords: true` and deploy (AGENTS.md, \"Make it yours\").";
	}
	if (!yes("supportEmail")) return "Selling. Set `supportEmail` in src/custom/store.config.ts to the email buyers write to, then deploy.";
	if (!yes("policiesPublished")) {
		return "Selling. The owner publishes refund, privacy, terms and shipping policies in the business's settings on whop.com.";
	}
	return `Selling, and it's the owner's own. Place one test order on ${origin} on the owner's own card, then drive traffic.`;
}

/**
 * Prints the live store's address, its /api/setup-status as yes/no lines
 * and the next step, then notes the local status isn't the live one, and
 * (when it isn't the store's name) the app's name in the browser tab.
 */
export async function runStatusReport(deps: StatusDeps): Promise<StatusOutcome> {
	const { log, origin } = deps;
	log("");
	if (!origin) {
		if (deps.originRead === "ok") {
			log("Live store: not deployed yet (the app has no whop.site address ready).");
			log("Next: deploy the store (the owner's Deploy button, or `whop apps deploy` from this folder when the owner says), then run `bun run status` again.");
		} else {
			log(
				deps.originRead === "refused"
					? "Live store: unknown. Your Whop login can't read the store's app, so its address isn't known here."
					: "Live store: unknown. Whop didn't answer when asked for the store's address.",
			);
			log(
				`Next: ${deps.originRead === "failed" ? "run `bun run status` again in a minute, or " : ""}ask the owner for the store's address (on its Deploy page) and open https://<route>.whop.site/api/setup-status there.`,
			);
		}
		return "not_live";
	}
	log(`Live store: ${origin}`);
	const answer = await deps.get(statusUrl(origin));
	const read = statusAnswers(answer);
	if (!read) {
		log(`Its /api/setup-status didn't answer (${answer ? `HTTP ${answer.status}` : "no answer"}).`);
		log(
			"Next: if the store was just deployed, run `bun run status` again in a minute. If it still doesn't answer, it may run code from before /api/setup-status: deploy this folder when the owner says.",
		);
		return "unread";
	}
	const answers = read;
	const missing = ANSWERS.map(([key]) => key).filter((key) => !(key in answers));
	log("Its /api/setup-status, read just now:");
	for (const [key, words] of ANSWERS) {
		if (key in answers) log(`  ${answers[key] ? "yes" : "no "}  ${words} (${key})`);
	}
	// Answers a newer version of this code gives.
	for (const key of Object.keys(answers).filter((entry) => !ANSWERS.some(([known]) => known === entry))) {
		log(`  ${answers[key] ? "yes" : "no "}  ${key}`);
	}
	log(
		`Next: ${
			missing.length > 0
				? `the live store runs an older version of this code (its status has no ${missing.slice(0, 3).join(", ")}): deploy this folder when the owner says, then run \`bun run status\` again.`
				: nextStep(origin, answers)
		}`,
	);
	if (answers.cjConnected === true && answers.cjTokenFresh === false) {
		log(
			'Also: CJ\'s connection ends within 30 days. The owner saves the key again (AGENTS.md, "Your CJ key"), then `bun run import -- --connect-only` with their yes.',
		);
	}
	log(LOCAL_NOTE);
	const app = deps.appName?.trim();
	const shown = deps.shownName?.trim();
	if (app && shown && app !== shown) {
		log(
			`Browser tab: Whop's hosting shows the app's name, "${app}", in the live store's tab, while its header shows "${shown}". For the two to match, the owner renames the app to "${shown}" in its settings on whop.com.`,
		);
	}
	return "read";
}
