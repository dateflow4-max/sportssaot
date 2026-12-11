// What `bun run import` (scripts/import.ts) and `bun run status`
// (scripts/status.ts) share: running under `whop apps dev` for the owner's
// own Whop login, and the checks before anything is read or written.
//
// - `relaunchUnderWhopDev`: started by the owner or an agent, the script
//   runs itself again under `whop apps dev` in the store's folder, which
//   gives it WHOP_API_KEY (a short-lived token minted from the CLI login),
//   WHOP_ACCOUNT_ID (the business of the app in whop.app.json, read from
//   the app record), WHOP_APP_ID and the app's secrets. Whop and CJ values
//   exported in this shell are left out of that run, so the business, the
//   app and Whop's address always come from the app itself. The Whop CLI's
//   own settings stay: WHOP_CONFIG_DIR (which login folder it uses) and
//   WHOP_CLI_* (where it keeps the login, and the like), so the run uses
//   the login this shell picked.
// - `devRun`: under `whop apps dev`, Whop's address (only Whop's own) and
//   the business and app it gave.
// - `checkTarget`: the app is the one whop.app.json names, neither it nor
//   its business is listed in `.import-deny.local` (an optional,
//   git-ignored list of ids this folder must never act on, one per line),
//   and, when the run was started by hand, the business is the app's own.
// - `checkAccount`: the login can act on the business; its name.
// - `loginText`: which Whop CLI login folder and profile the run uses.
//
// Nothing here prints, logs or writes a key or token.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { API_VERSION_DATE } from "../src/api-version";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WHOP_ORIGIN = "https://api.whop.com";
const DENY_FILE = ".import-deny.local";

export function env(name: string): string | null {
	const value = process.env[name]?.trim();
	return value ? value : null;
}

export function on(name: string): boolean {
	return /^(1|true|yes)$/i.test(env(name) ?? "");
}

export function off(name: string): boolean {
	return /^(0|false|no)$/i.test(env(name) ?? "");
}

/**
 * The owner's installed Whop CLI, else the project's own. `bun run` puts
 * node_modules/.bin first on PATH, and the project pins an older CLI (for
 * its vite plugin) that refuses a pulled store's whop.app.json (it wants a
 * `route` key Whop's pull doesn't write; seen Oct 19), so PATH entries
 * inside node_modules are skipped here.
 */
function whopBinary(): string | null {
	const names = process.platform === "win32" ? ["whop.cmd", "whop.exe", "whop"] : ["whop"];
	for (const dir of (process.env.PATH ?? "").split(delimiter)) {
		if (!dir || dir.split(/[\\/]/).includes("node_modules")) continue;
		for (const name of names) {
			const path = join(dir, name);
			if (existsSync(path)) return path;
		}
	}
	const local = join(root, "node_modules", ".bin", process.platform === "win32" ? "whop.cmd" : "whop");
	return existsSync(local) ? local : null;
}

/**
 * Names this shell may export that `whop apps dev` would otherwise pass on
 * as they are, ahead of the app's own: the Whop token, business, app and
 * address, the store's secrets and these scripts' own settings. The Whop
 * CLI's own settings are kept: WHOP_CONFIG_DIR picks the login folder (a
 * separate login per project, say), and WHOP_CLI_* where the CLI keeps it.
 */
export function shellOverride(name: string): boolean {
	if (name === "WHOP_CONFIG_DIR" || name.startsWith("WHOP_CLI_")) return false;
	return (
		/^(WHOP_|CJ_|IMPORT_|STATUS_)/.test(name) ||
		name === "APP_ID" ||
		name === "STORE_CONFIG_JSON" ||
		name === "STORE_SIGNING_KEY"
	);
}

/**
 * Runs the script again under `whop apps dev` in the store's folder, with
 * `ride` (the run's own settings, which scripts/dev.mjs and the script
 * read) and without what `shellOverride` leaves out, then exits with its
 * code. IMPORT_ENV_CLEAN tells the run it was started this way.
 */
export function relaunchUnderWhopDev(ride: Record<string, string>): never {
	const whop = whopBinary();
	if (!whop) {
		console.error("The Whop CLI isn't installed: install it (npm i -g @whop/cli), run `whop login`, then try again.");
		process.exit(1);
	}
	const childEnv: Record<string, string> = {};
	for (const [name, value] of Object.entries(process.env)) {
		if (value !== undefined && !shellOverride(name)) childEnv[name] = value;
	}
	const relaunched = spawnSync(whop, ["apps", "dev"], {
		cwd: root,
		stdio: "inherit",
		shell: process.platform === "win32",
		env: { ...childEnv, IMPORT_ENV_CLEAN: "1", ...ride },
	});
	process.exit(relaunched.status ?? 1);
}

/**
 * Which Whop CLI login this run uses, in words: the folder the CLI reads it
 * from (WHOP_CONFIG_DIR, else its default) and the active profile's name.
 * Never a token: only the profile's name is read from the CLI's config.
 */
export function loginText(): string {
	const home = homedir();
	const chosen = env("WHOP_CONFIG_DIR");
	const dir = chosen ?? join(env("XDG_CONFIG_HOME") ?? join(home, ".config"), "whop");
	let profile: string | null = null;
	try {
		const config = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")) as { activeProfile?: unknown };
		profile = typeof config.activeProfile === "string" && config.activeProfile.trim() ? config.activeProfile.trim() : null;
	} catch {
		profile = null;
	}
	const shown = home && dir.startsWith(home) ? `~${dir.slice(home.length)}` : dir;
	return `Whop login: ${profile ? `profile "${profile}"` : "the CLI's active login"} in ${shown} (${chosen ? "WHOP_CONFIG_DIR" : "the CLI's default folder: export WHOP_CONFIG_DIR to use another login"}).`;
}

export type DevRun = { origin: string; accountId: string; appId: string };

/** What a run is called in its messages, and what it says it didn't do (" Nothing was created."). */
export type RunWords = { command: string; nothing: string };

/**
 * Whop's API address. Only Whop's own, so the owner's token (which acts on
 * every business they manage) is never sent anywhere else, even if an app
 * secret named WHOP_API_ORIGIN were set. A local address is allowed only
 * for offline checks, with IMPORT_OFFLINE=1.
 */
function whopOrigin(): string | null {
	const origin = env("WHOP_API_ORIGIN");
	if (origin === null || origin === WHOP_ORIGIN) return WHOP_ORIGIN;
	if (on("IMPORT_OFFLINE") && /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/.test(origin)) return origin;
	return null;
}

/** Under `whop apps dev`: Whop's address, the business and the app. Null, having said why, otherwise. */
export function devRun(words: RunWords): DevRun | null {
	const origin = whopOrigin();
	if (origin === null) {
		console.error(
			`WHOP_API_ORIGIN is set to an address that isn't Whop's API, so \`${words.command}\` won't send your Whop login there. Remove it (from the shell or the app's secrets), then try again.${words.nothing}`,
		);
		return null;
	}
	const accountId = env("WHOP_ACCOUNT_ID");
	const appId = env("WHOP_APP_ID");
	if (!env("WHOP_API_KEY") || !accountId || !appId) {
		console.error(
			"`whop apps dev` didn't provide WHOP_API_KEY, WHOP_ACCOUNT_ID and WHOP_APP_ID. Run `whop auth status` (log in with `whop login` if needed), then try again.",
		);
		return null;
	}
	return { origin, accountId, appId };
}

/** A GET of Whop's API with the CLI's token: its status and JSON, or null when nothing answered. */
export async function whopGet(
	run: DevRun,
	path: string,
): Promise<{ status: number; body: Record<string, unknown> | null } | null> {
	try {
		const response = await fetch(`${run.origin}/api/v1${path}`, {
			headers: {
				Authorization: `Bearer ${env("WHOP_API_KEY")}`,
				"Api-Version-Date": API_VERSION_DATE,
				Accept: "application/json",
			},
			signal: AbortSignal.timeout(10_000),
		});
		const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
		return { status: response.status, body };
	} catch {
		return null;
	}
}

function idIn(value: unknown): string | null {
	return typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string"
		? (value as { id: string }).id
		: null;
}

/** The app this folder is linked to (whop.app.json), or null. */
function linkedApp(): string | null {
	try {
		const json = JSON.parse(readFileSync(join(root, "whop.app.json"), "utf8")) as { app_id?: unknown };
		return typeof json.app_id === "string" && json.app_id.trim() ? json.app_id.trim() : null;
	} catch {
		return null;
	}
}

/** The ids `.import-deny.local` lists: one per line, # starts a comment. */
function deniedIds(): Set<string> {
	try {
		return new Set(
			readFileSync(join(root, DENY_FILE), "utf8")
				.split(/\r?\n/)
				.map((line) => line.replace(/#.*/, "").trim())
				.filter(Boolean),
		);
	} catch {
		return new Set();
	}
}

/**
 * The run acts on the business of the app this folder is linked to, and
 * only there. Answers false (having said why) otherwise.
 */
export async function checkTarget(run: DevRun, words: RunWords): Promise<boolean> {
	const { appId, accountId } = run;
	const linked = linkedApp();
	if (!linked) {
		console.error(
			`This folder isn't linked to the store's app (no app_id in whop.app.json). Pull the store with \`whop apps pull --app <app id>\` into a new folder and run \`${words.command}\` there.${words.nothing}`,
		);
		return false;
	}
	if (linked !== appId) {
		console.error(
			`whop.app.json names ${linked}, but the run was given ${appId}. Run \`${words.command}\` from the store's own folder, with no WHOP_APP_ID exported.${words.nothing}`,
		);
		return false;
	}
	const denied = deniedIds();
	if (denied.has(appId) || denied.has(accountId)) {
		console.error(
			`${DENY_FILE} in this folder lists ${denied.has(appId) ? appId : accountId}: runs from this folder never act on it. Link this folder to the store's own app, or run \`${words.command}\` in that store's folder.${words.nothing}`,
		);
		return false;
	}
	// Started by the npm script, the business came from the app record. Any
	// other way, it may be one this shell exported: check it against the app.
	if (!on("IMPORT_ENV_CLEAN")) {
		const app = await whopGet(run, `/apps/${encodeURIComponent(appId)}`);
		const owner = app?.status === 200 ? idIn(app.body?.account) : null;
		if (owner !== accountId) {
			console.error(
				owner
					? `WHOP_ACCOUNT_ID (${accountId}) isn't the business of this folder's app (${owner}). Run \`${words.command}\` instead, which takes the business from the app itself.${words.nothing}`
					: `Couldn't confirm the business of this folder's app with Whop. Run \`${words.command}\` instead, which takes it from the app itself.${words.nothing}`,
			);
			return false;
		}
	}
	return true;
}

/**
 * The Whop token must be able to act on the store's business before
 * anything is read or written. Every call names that business
 * (WHOP_ACCOUNT_ID, the app's own), so nothing can land in another one.
 * With an OAuth login, `whop apps dev` mints a user token: it has no
 * business of its own (/accounts/me answers 403) and acts on any business
 * its user manages, so the store's business must open with it. With an API
 * key login, the token is that business's, and it must be the store's.
 * Answers the business's name, or null (having said why).
 */
export async function checkAccount(run: DevRun, words: RunWords): Promise<string | null> {
	const { accountId } = run;
	const me = await whopGet(run, "/accounts/me");
	if (!me) {
		console.error(`Whop didn't answer. Try again in a minute.${words.nothing}`);
		return null;
	}
	if (me.status === 401) {
		console.error(`Whop refused the CLI's token. Run \`whop login\`, then try again.${words.nothing}`);
		return null;
	}
	const titleOf = (body: Record<string, unknown> | null) =>
		typeof body?.title === "string" && body.title.trim() ? body.title.trim() : "this business";
	if (me.status === 200) {
		if (me.body?.id === accountId) return titleOf(me.body);
		const title = typeof me.body?.title === "string" ? me.body.title : "another business";
		const id = typeof me.body?.id === "string" ? ` (${me.body.id})` : "";
		console.error(
			`The Whop CLI is logged in with a key for ${title}${id}, but this store belongs to ${accountId}. Run \`whop login\` as the store's owner (or with the store business's key), then run \`${words.command}\` again.${words.nothing}`,
		);
		return null;
	}
	// A user token: it must open the store's business.
	const store = await whopGet(run, `/accounts/${encodeURIComponent(accountId)}`);
	if (store?.status === 200 && store.body?.id === accountId) return titleOf(store.body);
	console.error(
		store
			? `Your Whop login can't open this store's business (${accountId}, HTTP ${store.status}). Log in as its owner with \`whop login\`, then run \`${words.command}\` again.${words.nothing}`
			: `Whop didn't answer. Try again in a minute.${words.nothing}`,
	);
	return null;
}

/** A GET of a public address with no credentials: its status and JSON, or null when nothing answered. */
export async function publicGet(url: string): Promise<{ status: number; body: unknown } | null> {
	try {
		const response = await fetch(url, {
			headers: { Accept: "application/json" },
			redirect: "manual",
			signal: AbortSignal.timeout(10_000),
		});
		return { status: response.status, body: await response.json().catch(() => null) };
	} catch {
		return null;
	}
}
