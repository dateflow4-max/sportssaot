// `bun run status`: where the store stands, for an agent or the owner. It
// prints the Whop login it uses, the store's Whop business (its name and
// id), the app id, the store's live https://<route>.whop.site address (the
// app record's ready whop.site domain, as Connect CJ reads it), and the
// LIVE store's own /api/setup-status as plain yes/no lines with the one
// thing to do next (src/dropship/status-report.ts).
//
// Read-only: it writes nothing anywhere, and prints no key, token or
// secret. It runs itself under `whop apps dev` like `bun run import`
// (scripts/whop-dev.ts), with the same checks before anything is read:
// Whop's own address, the app whop.app.json names, `.import-deny.local`,
// and a Whop login that can open the app's business. scripts/dev.mjs sees
// STATUS_RUN=1 and runs this instead of the dev server. The live store's
// status is a plain GET with no credentials.
//
// /api/setup-status from a local `whop apps dev` server is not the live
// store's: that server runs this folder on this computer with the owner's
// CLI login, so several answers differ there. This reads the live one.
//
// Exit codes: 0 the live store answered; 1 a check before it failed; 3 the
// live store's status couldn't be read (not deployed yet, or no answer).

import { STORE_CONFIG } from "../src/custom/store.config";
import { oauthClientId } from "../src/dropship/admin/oauth.server";
import { runStatusReport } from "../src/dropship/status-report";
import { storeSiteOrigin } from "../src/dropship/store-app.server";
import {
	checkAccount,
	checkTarget,
	type DevRun,
	devRun,
	env,
	loginText,
	on,
	publicGet,
	relaunchUnderWhopDev,
	type RunWords,
} from "./whop-dev";

const WORDS: RunWords = { command: "bun run status", nothing: "" };

if (process.argv.slice(2).some((arg) => arg !== "--")) {
	console.error("`bun run status` takes no arguments: it reads the store this folder is linked to (whop.app.json).");
	process.exit(2);
}

// Started by the owner or an agent: run again under `whop apps dev`, so the
// CLI provides the credentials and the app in whop.app.json names the store.
if (!(on("STATUS_RUN") && env("WHOP_APP_ID"))) relaunchUnderWhopDev({ STATUS_RUN: "1" });

// Under `whop apps dev` from here on.
console.log(loginText());
const found = devRun(WORDS);
if (found === null) process.exit(1);
const run: DevRun = found;

async function main(): Promise<number> {
	if (!(await checkTarget(run, WORDS))) return 1;
	const business = await checkAccount(run, WORDS);
	if (business === null) return 1;
	console.log(`Whop business: ${business} (${run.accountId}), app ${run.appId}.`);
	// The app record read for the address is the store's own (APP_ID, else WHOP_APP_ID).
	if (oauthClientId() !== run.appId) {
		console.error(
			`This run's APP_ID isn't ${run.appId}, the app in whop.app.json, so the store's address wasn't read. Remove APP_ID from the app's secrets.`,
		);
		return 1;
	}
	const site = await storeSiteOrigin();
	const outcome = await runStatusReport({
		log: (line) => console.log(line),
		origin: site.origin,
		originRead: site.read,
		appName: site.appName,
		shownName: STORE_CONFIG.name.trim() || (business === "this business" ? null : business),
		get: publicGet,
	});
	return outcome === "read" ? 0 : 3;
}

process.exit(await main());
