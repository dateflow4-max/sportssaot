// The importer from a terminal, for agents: the store's own importer
// (src/dropship/import, the same steps and draft code /admin/import uses)
// run headless under bun, with the owner's own Whop login and the store's
// CJ connection, then Connect CJ on the live store (the same server steps
// /admin/connect runs). It prints a short summary and exits.
//
//   bun run import                    the default product (products.config.ts), then Connect CJ
//   bun run import -- <CJ link>       a CJ product link, id or SKU
//   bun run import -- <link> --replace  swap the store's current product
//   bun run import -- --connect-only  Connect CJ only, no import
//   bun run import -- --find "<words>"  search CJ's US warehouse; creates nothing
//   bun run import -- <another shop's link>  imports nothing: the store ships
//                                     only through CJ, so it searches CJ for the words in
//                                     the link's address and prints the top 3 matches
//   printf '%s' '<CJ key>' | bun run import -- --connect-only --cj-key-stdin
//                                     the owner's CJ key from stdin (with any of the above)
//
// Flags: --replace, --dry-run (preview and prices only; connects nothing;
// prints CJ's options, photos and facts and drafts a products.config.ts
// block), --photos 1,2,4 (the gallery by the dry run's numbers, for a
// product with no block), --partner-ok, --no-subscribe, --no-connect (the
// import only), --connect-only, --find, --cj-key-stdin.
//
// --cj-key-stdin: the owner's CJ API key, read from stdin (one line,
// trimmed), used exactly as a waiting CJ_API_KEY secret is: traded for
// CJ's token in this run's memory, and with Connect CJ the token (never the
// key) is saved as the store's secrets. A dry run or --find uses the token
// for its reads only and saves nothing. The key is never printed, logged or
// written to a file; a value not shaped like a CJ key is refused before
// anything runs. It reaches the run under `whop apps dev` as IMPORT_CJ_KEY,
// in that process's environment only (whop-dev.ts never passes on one
// exported in the shell), and the run takes it out of its environment as
// soon as it reads it.
//
// The output ends with where it stands: the product, its prices and what
// each keeps before ads, the live store's address and the one thing left,
// from the live store's /api/setup-status read fresh after Connect CJ.
//
// Exit codes: 0 done (the product imported, and the live store's fresh
// status shows it connected); 1 the import, or a check before it, failed
// (another shop's link too: its CJ matches are printed, nothing is
// imported); 2 a flag or the stdin key is wrong; 3 the import is done (or
// wasn't asked for) but the live store isn't connected yet: the lines above
// it say what to do.
//
// Connect CJ runs only from `bun run import`, whose run leaves out the Whop
// and CJ values exported in this shell (IMPORT_ENV_CLEAN): run spelled out
// (`IMPORT_RUN=1 ... whop apps dev`) it would save such values as the
// store's, so that way it imports only. And only once the live store
// answers /api/setup-status as this code does, with the same order sender
// as this folder; else it's skipped with nothing written. It saves CJ's
// token as the app's secrets, then deletes the CJ_API_KEY secret, points
// CJ's messages at the live store, subscribes the store's products to CJ's
// stock messages, checks Whop's order webhook, and makes sure the app lets
// the owner sign in at the live store (a public client, its callback among
// the redirect URIs) (connect.server.ts `connectFromTerminal`). Then it
// publishes the store's refund, privacy, terms and shipping policies to the
// business's Whop account when they're missing there, as PDFs of the
// store's own policy pages (policies.server.ts), never over one the
// business has. Running it again is harmless: the same values are saved and
// registered again (with --connect-only, CJ's messages the live store
// already reports registered are left as they are).
//
// Credentials, never typed or pasted: this always runs itself under
// `whop apps dev` (scripts/whop-dev.ts, shared with `bun run status`),
// which starts the project's dev script with WHOP_API_KEY (a short-lived
// token minted from the CLI login: a user token with an OAuth login),
// WHOP_ACCOUNT_ID (the business of the app in whop.app.json, read from the
// app record), WHOP_APP_ID and the app's secrets. scripts/dev.mjs sees
// IMPORT_RUN=1 with IMPORT_LINK and runs this instead of the dev server.
// Whop and CJ values exported in this shell are left out of that run, so
// the business, the app and Whop's address always come from the app
// itself; the Whop CLI's own WHOP_CONFIG_DIR and WHOP_CLI_* stay, so it
// uses the login this shell picked, which the run prints before any write.
// CJ: the CJ_API_KEY secret when one waits (a new key: a
// connect deletes it), traded for a token in this process's memory, else the
// token saved by an earlier connect (CJ_ACCESS_TOKEN). The token is never
// printed, logged or written anywhere but the app's secrets, by Connect CJ.
//
// Before any write it checks: Whop's address is Whop's; the app is the one
// whop.app.json names; neither the app nor its business is listed in
// `.import-deny.local` (an optional, git-ignored list of ids this folder must
// never import into, one per line: a template's own source app, say); the
// business is the app's own; and the login can act on it.

import { oauthClientId } from "../src/dropship/admin/oauth.server";
import { CjError, type CjToken, getAccessToken } from "../src/dropship/suppliers/cj/client";
import { connectFromTerminal, looksLikeCjKey } from "../src/dropship/suppliers/cj/connect.server";
import {
	type ConnectResult,
	finalBlock,
	runHeadlessConnect,
	runHeadlessFind,
	runHeadlessImport,
} from "../src/dropship/import/headless";
import { publishMissingPolicies } from "../src/dropship/policies.server";
import { storeSendsOrders } from "../src/dropship/order-sender";
import { importStep } from "../src/dropship/import/steps.server";
import { storeSiteOrigin } from "../src/dropship/store-app.server";
import {
	checkAccount,
	checkTarget,
	type DevRun,
	devRun,
	env,
	loginText,
	off,
	on,
	publicGet,
	relaunchUnderWhopDev,
	type RunWords,
} from "./whop-dev";

const WORDS: RunWords = { command: "bun run import", nothing: " Nothing was created." };

// --photos 1,2,4 (or --photos=1,2,4): taken out first, so its numbers aren't read as a link.
const argv = process.argv.slice(2).filter((arg) => arg !== "--");
let photosText: string | null = null;
const args: string[] = [];
for (let at = 0; at < argv.length; at += 1) {
	const arg = argv[at] as string;
	const next = argv[at + 1];
	if (arg === "--photos") {
		const given = next !== undefined && !next.startsWith("--");
		photosText = given ? next : "";
		if (given) at += 1;
	} else if (arg.startsWith("--photos=")) {
		photosText = arg.slice("--photos=".length);
	} else {
		args.push(arg);
	}
}
const flags = new Set(args.filter((arg) => arg.startsWith("--")));
// The IMPORT_* values ride to the run under `whop apps dev`, which alone
// reads them: one left exported in this shell never changes a run.
const riding = on("IMPORT_RUN");
const known = new Set([
	"--replace",
	"--dry-run",
	"--partner-ok",
	"--no-subscribe",
	"--no-connect",
	"--connect-only",
	"--find",
	"--cj-key-stdin",
]);
const unknown = [...flags].filter((flag) => !known.has(flag));
if (unknown.length > 0) {
	console.error(`Unknown flag ${unknown.join(", ")}. Flags: ${[...known, "--photos"].join(", ")}.`);
	process.exit(2);
}
// The gallery, by the dry run's numbers. It rides to the run under `whop
// apps dev` as IMPORT_PHOTOS, which only that run reads.
const photosSpelled = photosText ?? (riding ? env("IMPORT_PHOTOS") : null);
if (photosSpelled !== null && !/^\s*\d{1,3}(\s*,\s*\d{1,3})*\s*$/.test(photosSpelled)) {
	console.error("--photos takes the dry run's photo numbers, in the order you want them, like: --photos 1,2,4");
	process.exit(2);
}
const photos = photosSpelled === null ? null : photosSpelled.split(",").map((number) => Number(number.trim()));
if (photos && (flags.has("--find") || flags.has("--connect-only"))) {
	console.error("--photos goes with an import (or its dry run), not with --find or --connect-only.");
	process.exit(2);
}
const positional = args.filter((arg) => !arg.startsWith("--"));
// --find "<words>": CJ's search, reads only. Its words ride to the run under
// `whop apps dev` as IMPORT_FIND, which only that run reads.
const find = flags.has("--find")
	? positional.join(" ").trim()
	: riding
		? (env("IMPORT_FIND") ?? "")
		: "";
if (flags.has("--find") && find.length < 2) {
	console.error('--find needs a few words to search CJ for, like: bun run import -- --find "gap duster"');
	process.exit(2);
}
const link = (find ? null : positional[0]) ?? (riding ? env("IMPORT_LINK") : null) ?? "default";
const options = {
	link,
	replace: flags.has("--replace") || (riding && on("IMPORT_REPLACE")),
	dryRun: flags.has("--dry-run") || (riding && on("IMPORT_DRY_RUN")),
	partnerOk: flags.has("--partner-ok") || (riding && on("IMPORT_PARTNER_OK")),
	noSubscribe: flags.has("--no-subscribe") || (riding && off("IMPORT_SUBSCRIBE")),
	photos,
};
// Connect CJ after the import ("on", the default), never ("off": --no-connect)
// or alone ("only": --connect-only). The flags win. They ride to the run
// under `whop apps dev` as IMPORT_CONNECT, which only that run reads, so a
// value left exported in this shell never reaches the run.
if (flags.has("--connect-only") && flags.has("--no-connect")) {
	console.error("--connect-only and --no-connect contradict each other: pick one.");
	process.exit(2);
}
const connectRide = riding ? env("IMPORT_CONNECT") : null;
const connect: "on" | "off" | "only" = flags.has("--connect-only")
	? "only"
	: flags.has("--no-connect")
		? "off"
		: connectRide === "only"
			? "only"
			: /^(0|false|no)$/i.test(connectRide ?? "")
				? "off"
				: "on";
// Connect alone imports nothing and writes as it connects, so it runs alone
// (the CJ key from stdin is how it connects, so that one goes with it).
if (
	connect === "only" &&
	(positional.length > 0 ||
		[...flags].some((flag) => flag !== "--connect-only" && flag !== "--cj-key-stdin") ||
		options.dryRun)
) {
	console.error(
		"--connect-only runs Connect CJ alone: no link and no other flags but --cj-key-stdin. Run `bun run import -- --connect-only`.",
	);
	process.exit(2);
}

/** The first line of stdin, trimmed; null when stdin is a terminal (nothing was piped). */
async function stdinLine(): Promise<string | null> {
	if (process.stdin.isTTY) return null;
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of process.stdin) {
		const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
		chunks.push(bytes);
		size += bytes.length;
		if (size > 4_096) break;
	}
	return (Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0] ?? "").trim();
}

const PIPE_KEY = "printf '%s' '<CJ API key>' | bun run import -- --connect-only --cj-key-stdin";

// Started by the owner or an agent: run again under `whop apps dev`, so the
// CLI provides the credentials, and everything Whop-related comes from the
// app in whop.app.json, never from this shell (whop-dev.ts).
if (!(on("IMPORT_RUN") && env("WHOP_APP_ID"))) {
	// The CJ key from stdin, checked here so a wrong one stops before anything runs. Never printed.
	let stdinKey: string | null = null;
	if (flags.has("--cj-key-stdin")) {
		stdinKey = await stdinLine();
		if (!stdinKey) {
			console.error(`--cj-key-stdin reads the CJ API key from a pipe, and none came. Run it like: ${PIPE_KEY}`);
			process.exit(2);
		}
		if (!looksLikeCjKey(stdinKey)) {
			console.error(
				'That isn\'t a CJ API key (one looks like "CJ1234567@api@" and then letters and digits). Copy it again from CJ (AGENTS.md, "Your CJ key"): nothing was run.',
			);
			process.exit(2);
		}
	}
	relaunchUnderWhopDev({
		...(stdinKey ? { IMPORT_CJ_KEY: stdinKey } : {}),
		IMPORT_RUN: "1",
		IMPORT_LINK: options.link,
		IMPORT_REPLACE: options.replace ? "1" : "0",
		IMPORT_DRY_RUN: options.dryRun ? "1" : "0",
		IMPORT_PARTNER_OK: options.partnerOk ? "1" : "0",
		IMPORT_SUBSCRIBE: options.noSubscribe ? "0" : "auto",
		IMPORT_CONNECT: connect === "only" ? "only" : connect === "off" ? "0" : "1",
		...(find ? { IMPORT_FIND: find } : {}),
		...(photos ? { IMPORT_PHOTOS: photos.join(",") } : {}),
	});
}

// Under `whop apps dev` from here on: Whop's own address, the business and
// the app (whop-dev.ts), and which Whop login, said before any write.
console.log(loginText());
const found = devRun(WORDS);
if (found === null) process.exit(1);
const run: DevRun = found;
const { accountId, appId } = run;

// The CJ key `bun run import` read from stdin (--cj-key-stdin), out of this
// process's environment at once: held only in memory. Only a run started by
// `bun run import` (IMPORT_ENV_CLEAN) takes one.
const stdinKey = on("IMPORT_ENV_CLEAN") ? env("IMPORT_CJ_KEY") : null;
delete process.env.IMPORT_CJ_KEY;

/**
 * The CJ connection, in memory. A CJ_API_KEY secret, when one waits, is
 * traded for a token: Connect CJ deletes it once used, so a waiting one is
 * new (a first key, or a renewal). Else the token an earlier connect saved.
 * `traded`: the token just got for the key, which Connect CJ saves.
 * `saved`: the store already holds an unexpired token of its own.
 */
async function connectCj(): Promise<{
	ok: boolean;
	traded: CjToken | null;
	saved: boolean;
	from: "stdin" | "secret" | null;
}> {
	const token = env("CJ_ACCESS_TOKEN");
	const expiresAt = env("CJ_TOKEN_EXPIRES_AT");
	const saved = token !== null && !(expiresAt !== null && Date.parse(expiresAt) <= Date.now());
	const from = stdinKey ? "stdin" : env("CJ_API_KEY") ? "secret" : null;
	const key = stdinKey ?? env("CJ_API_KEY");
	if (key) {
		try {
			const traded = await getAccessToken(key, { timeoutMs: 10_000 });
			// This process only: never printed or logged, and saved only by Connect CJ.
			process.env.CJ_ACCESS_TOKEN = traded.accessToken;
			if (traded.expiresAt) process.env.CJ_TOKEN_EXPIRES_AT = traded.expiresAt;
			else delete process.env.CJ_TOKEN_EXPIRES_AT;
			return { ok: true, traded, saved, from };
		} catch (failure) {
			const code = failure instanceof CjError ? (failure.code ?? failure.status ?? "no answer") : "no answer";
			console.error(
				from === "stdin"
					? `CJ refused the key from stdin (${code}). Check the key on CJ and pipe it again${saved ? "; until then this run uses the store's saved connection" : ""}.`
					: `CJ refused the CJ_API_KEY secret (${code}). Check the key on CJ and save it again with the command in AGENTS.md${saved ? "; until then this run uses the store's saved connection" : ""}.`,
			);
			return { ok: saved, traded: null, saved, from: null };
		}
	}
	if (saved) return { ok: true, traded: null, saved, from: null };
	console.error(
		`No CJ connection: the store has neither a CJ_API_KEY secret nor a saved CJ token. Save the key once with the command in AGENTS.md ("Your CJ key"), or pipe it to this run (${PIPE_KEY}), then run this again.`,
	);
	return { ok: false, traded: null, saved, from: null };
}

/**
 * Connect CJ on the live store, with the CJ token this run holds. The
 * secrets go to the app the store's code names (APP_ID, else WHOP_APP_ID):
 * only whop.app.json's, which checkTarget confirmed.
 */
async function connectStore(traded: CjToken | null): Promise<ConnectResult> {
	if (oauthClientId() !== appId) {
		console.error(
			`This run's APP_ID isn't ${appId}, the app in whop.app.json, so Connect CJ didn't run: it would save the store's settings on another app. Remove APP_ID from the app's secrets, or open /admin/connect on the live store.`,
		);
		return { outcome: "failed", origin: null, answers: null };
	}
	const site = await storeSiteOrigin();
	return runHeadlessConnect({
		log: (line) => console.log(line),
		origin: site.origin,
		originRead: site.read,
		get: publicGet,
		connect: (at, live) =>
			connectFromTerminal(new Request(`${at}/admin/connect`), traded, live, { keepRegistered: connect === "only" }),
		policies: (at) => publishMissingPolicies(at),
	});
}

async function main(): Promise<number> {
	if (!(await checkTarget(run, WORDS))) return 1;
	const business = await checkAccount(run, WORDS);
	if (business === null) return 1;
	console.log(`Whop business: ${business} (${accountId}), app ${appId}.`);
	const cj = await connectCj();
	// --connect-only goes on without CJ: the store's signing key and its
	// sign-in settings don't need it (the sign-in card sends the owner here),
	// and Connect CJ reports the key as not connected yet.
	if (!cj.ok && connect !== "only") return 1;
	console.log(
		!cj.ok
			? "CJ: not connected. Checking the store's signing key and sign-in settings anyway."
			: cj.traded
				? `CJ: ${cj.from === "stdin" ? "the key from stdin" : "the CJ_API_KEY secret"}, traded for a token held in memory for this run.`
				: "CJ: the store's saved connection.",
	);
	if (find) {
		const found = await runHeadlessFind(find, {
			transport: async (body) => importStep(body),
			log: (line) => console.log(line),
		});
		return found ? 0 : 1;
	}
	// Run spelled out, this run may hold values exported in the shell: Connect
	// CJ would save them as the store's, so it's skipped (see the top).
	const clean = on("IMPORT_ENV_CLEAN");
	const skipped = () => {
		console.log("");
		console.log(
			"Connect CJ: skipped. Run `bun run import -- --connect-only`, which leaves out Whop and CJ values exported in this shell.",
		);
	};
	if (connect === "only") {
		if (!clean) {
			skipped();
			return 3;
		}
		const connected = await connectStore(cj.ok ? cj.traded : null);
		finalBlock((line) => console.log(line), { product: null, connect: connected });
		return connected.outcome === "connected" ? 0 : 3;
	}
	const connectAfter = connect === "on" && clean;
	// CJ's stock messages go where Connect pointed them; before that there's
	// nowhere for them to go, and CJ refuses the subscription. Connect CJ,
	// after the import, subscribes the products either way. A key just
	// traded may be another CJ account's than the one Connect pointed.
	const subscribe = !options.noSubscribe && !cj.traded && env("CJ_WEBHOOK_URL") !== null;
	const result = await runHeadlessImport(
		{
			link: options.link,
			replace: options.replace,
			dryRun: options.dryRun,
			partnerOk: options.partnerOk,
			subscribe,
			connectAfter,
			photos: options.photos,
		},
		{
			transport: async (body) => importStep(body),
			log: (line) => console.log(line),
		},
	);
	// Another shop's link: its CJ matches are printed; nothing to connect after.
	if (result.otherShop) return 1;
	if (options.dryRun) return result.ok ? 0 : 1;
	if (!connectAfter) {
		if (connect === "on") skipped();
		if (result.heroLive && cj.from === "stdin") {
			console.log(
				`The CJ key from stdin was used for this run only and isn't saved anywhere. To connect the live store with it: ${PIPE_KEY}`,
			);
		} else if (result.heroLive) {
			console.log(
				(!cj.saved
					? `The live store isn't connected to CJ yet, so its home page keeps showing the demo. Run \`bun run import -- --connect-only\` (or open /admin/connect once): it saves CJ's token, deletes the CJ_API_KEY secret and registers CJ's ${storeSendsOrders() ? "tracking and stock" : "stock"} messages. The product shows within a minute after that.`
					: cj.traded
						? "The store's home page shows it within a minute, once the store has its signing key (signingKey in /api/setup-status; signing in at /admin/connect makes it). A new CJ key is waiting: run `bun run import -- --connect-only` to save it."
						: "The store's home page shows it within a minute, once the store has its signing key (signingKey in /api/setup-status; signing in at /admin/connect makes it).") +
					(storeSendsOrders()
						? " It also waits for Whop's order notifications (orderWebhook in /api/setup-status), which Run the checks on /admin/connect sets up."
						: ""),
			);
		}
		if (result.ok) {
			finalBlock((line) => console.log(line), {
				product: result.summary ?? null,
				connect: null,
				next: "Connect CJ on the live store: bun run import -- --connect-only (with the owner's yes).",
			});
		}
		return result.ok ? 0 : 1;
	}
	if (!result.ok) {
		console.log("");
		console.log("Connect CJ didn't run: the import didn't finish. To run it on its own: bun run import -- --connect-only");
		return 1;
	}
	const connected = await connectStore(cj.traded);
	finalBlock((line) => console.log(line), { product: result.summary ?? null, connect: connected });
	return connected.outcome === "connected" ? 0 : 3;
}

process.exit(await main());
