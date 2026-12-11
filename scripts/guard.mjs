// The build guard. `bun run build` runs it before `vite build`, and every
// deploy path runs `build`, so a store missing its fulfillment, or about to
// publish a key, never deploys.
//
// It fails the build when:
// 1. a file core.json protects is missing, a core file no longer holds the
//    code core.json marks in it (a rewrite into a stub), or a marked edit in
//    one of the storefront kit's files is gone (a storefront upgrade can
//    overwrite them);
// 2. versions that must agree don't: core.json's and src/dropship/version.ts,
//    or the Whop API version in src/api-version.ts and the one the installed
//    @whop/sdk (pinned exactly in package.json) is generated for; or the
//    supplier src/custom/store.config.ts names has no code behind it (its id
//    in SUPPLIER_IDS in src/dropship/suppliers/supplier.ts, its
//    suppliers/<id>/supplier.server.ts and its line in the registry,
//    suppliers/index.server.ts; SUPPLIERS.md says how to add one); or it
//    doesn't set `orderSender` exactly once to "store" or
//    "whop-fulfillment", and `orderSenderSince` exactly once to a YYYY-MM-DD date;
//    or an agent file would be cut short: AGENTS.md's "## Never" section
//    must end within its first 30,000 bytes (Codex reads only the first
//    32 KiB of AGENTS.md, its own wrapper included), and each SKILL.md
//    description must be 1,024 characters or fewer (the Agent Skills
//    limit; longer ones are cut or refused);
// 3. a file that would ship looks like it holds a key or token, is a `.jsonl`
//    login file, or holds an id shaped like a Whop business, app, user,
//    product, plan or payment id. One public app listing is let through:
//    Whop Fulfillment's install link, in whop-fulfillment.json only.
//
// "Would ship" follows the Whop CLI's source archive: every file
// `git ls-files --cached --others --exclude-standard` lists, or, without git,
// every file outside the folders the CLI always leaves out. The source
// archive is public, so treat everything it holds as published.
//
// It reads files only, needs no network, and never prints a match in full.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const problems = [];

function problem(text) {
	problems.push(text);
}

// --- 1. Protected files and marked edits -------------------------------------

let core;
try {
	core = JSON.parse(readFileSync(join(root, "core.json"), "utf8"));
} catch {
	problem("core.json is missing or isn't valid JSON. Restore it from the blueprint.");
	core = { protected: [], markers: [] };
}
for (const path of core.protected ?? []) {
	if (!existsSync(join(root, path))) {
		problem(`${path} is missing. It is part of the store's core (core.json); restore it.`);
	}
}
for (const marker of core.markers ?? []) {
	const file = join(root, marker.path);
	if (!existsSync(file)) {
		if (!(core.protected ?? []).includes(marker.path)) {
			problem(`${marker.path} is missing. It is part of the store's core (core.json).`);
		}
		continue;
	}
	if (!readFileSync(file, "utf8").includes(marker.text)) {
		problem(
			`${marker.path} lost code the store needs: it should contain "${marker.text}". Restore it from the blueprint. If a storefront upgrade replaced a kit file, carry the edits marked "dropship:" over again.`,
		);
	}
}

// --- 1b. Versions that must agree ---------------------------------------------

// The core's version: core.json's and the one every charge carries as the
// store's marker (src/dropship/version.ts).
const versionPath = "src/dropship/version.ts";
if (typeof core.version === "string" && existsSync(join(root, versionPath))) {
	if (!readFileSync(join(root, versionPath), "utf8").includes(`CORE_VERSION = "${core.version}"`)) {
		problem(`${versionPath} must say CORE_VERSION = "${core.version}", the version in core.json.`);
	}
}

// The Whop API version every call sends (src/api-version.ts) is the one the
// installed @whop/sdk is generated for, and package.json pins that SDK
// exactly, so neither moves without the other.
const apiVersionPath = "src/api-version.ts";
let sdkPin = null;
try {
	const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
	sdkPin = pkg.dependencies?.["@whop/sdk"] ?? null;
} catch {
	problem("package.json is missing or isn't valid JSON.");
}
if (typeof sdkPin !== "string" || !/^\d+\.\d+\.\d+$/.test(sdkPin)) {
	problem(`package.json must pin @whop/sdk to an exact version (it says ${JSON.stringify(sdkPin)}), so the API version in ${apiVersionPath} stays the SDK's.`);
}
const pinnedDate = existsSync(join(root, apiVersionPath))
	? /API_VERSION_DATE\s*=\s*"([^"]+)"/.exec(readFileSync(join(root, apiVersionPath), "utf8"))?.[1]
	: undefined;
if (!pinnedDate) {
	problem(`${apiVersionPath} must export API_VERSION_DATE: every Whop call sends it.`);
} else {
	const sdkDir = join(root, "node_modules", "@whop", "sdk");
	const sdkBase = join(sdkDir, "dist", "esm", "BaseClient.mjs");
	if (existsSync(sdkBase)) {
		let installed = null;
		try {
			installed = JSON.parse(readFileSync(join(sdkDir, "package.json"), "utf8")).version ?? null;
		} catch {
			installed = null;
		}
		if (typeof sdkPin === "string" && installed && installed !== sdkPin) {
			problem(`The installed @whop/sdk is ${installed}, but package.json pins ${sdkPin}. Run bun install.`);
		}
		const sdkDate = /"Api-Version-Date":[^\n]*?"(\d{4}-\d{2}-\d{2}(?:-\d+)?)"/.exec(
			readFileSync(sdkBase, "utf8"),
		)?.[1];
		if (sdkDate && sdkDate !== pinnedDate) {
			problem(`${apiVersionPath} pins Whop's API to ${pinnedDate}, but @whop/sdk ${installed ?? ""} is generated for ${sdkDate}. Move them together: change both, or neither.`);
		}
	}
}

// --- 1c. The store's supplier -----------------------------------------------

// `supplier` in store.config.ts picks who ships the store's orders. A name
// with no supplier code behind it would stop every order, so it never builds.
const storeConfigPath = "src/custom/store.config.ts";
const supplierIdsPath = "src/dropship/suppliers/supplier.ts";
const supplierRegistryPath = "src/dropship/suppliers/index.server.ts";
if (existsSync(join(root, storeConfigPath))) {
	const config = readFileSync(join(root, storeConfigPath), "utf8");
	const named = /^\s*supplier\s*:\s*"([^"]*)"/m.exec(config);
	if (/^\s*supplier\s*:/m.test(config) && !named) {
		problem(`${storeConfigPath} must name its supplier as a plain string, like supplier: "cj" (SUPPLIERS.md).`);
	} else {
		// No line at all: the store ships with CJ, its default.
		const id = named ? named[1].trim() : "cj";
		const idsText = existsSync(join(root, supplierIdsPath))
			? readFileSync(join(root, supplierIdsPath), "utf8")
			: "";
		const ids = (/SUPPLIER_IDS\s*=\s*\[([^\]]*)\]/.exec(idsText)?.[1] ?? "")
			.split(",")
			.map((entry) => entry.trim().replace(/^["']|["']$/g, ""))
			.filter(Boolean);
		const registry = existsSync(join(root, supplierRegistryPath))
			? readFileSync(join(root, supplierRegistryPath), "utf8")
			: "";
		if (!/^[a-z][a-z0-9_-]{0,31}$/.test(id)) {
			problem(`${storeConfigPath} names the supplier "${id}": a supplier id is lower-case letters, digits, "-" or "_" (SUPPLIERS.md).`);
		} else if (!ids.includes(id)) {
			problem(`${storeConfigPath} names the supplier "${id}", but ${supplierIdsPath} doesn't list it in SUPPLIER_IDS. Add the supplier first (SUPPLIERS.md), or set supplier back to "cj".`);
		} else if (!existsSync(join(root, "src/dropship/suppliers", id, "supplier.server.ts"))) {
			problem(`${storeConfigPath} names the supplier "${id}", but src/dropship/suppliers/${id}/supplier.server.ts is missing (SUPPLIERS.md).`);
		} else if (!new RegExp(`^\\s*["']?${id}["']?\\s*:`, "m").test(registry)) {
			problem(`${storeConfigPath} names the supplier "${id}", but ${supplierRegistryPath} doesn't register it (SUPPLIERS.md).`);
		}
	}
	// `orderSender` picks who sends paid orders to the supplier: Whop
	// Fulfillment or the store's own sender, exactly one. `orderSenderSince`
	// is the day it took over. Each must be written once, on its own line,
	// as a plain string: a missing line, a second one (quoted key, inline
	// object or assignment included) or any other value never builds, so
	// a store never falls back to a sender nobody chose. Comment lines are
	// left out of the count.
	const code = config
		.split("\n")
		.filter((text) => !/^\s*(?:\/\/|\/\*|\*)/.test(text));
	const SENDER_LINE = /^\s*orderSender\s*:\s*"(whop-fulfillment|store)"(?:\s+as\s+OrderSender)?\s*,?\s*$/;
	const senderLines = code.filter((text) => /\borderSender\b/.test(text));
	if (senderLines.length !== 1 || !SENDER_LINE.test(senderLines[0])) {
		problem(
			`${storeConfigPath} must set orderSender exactly once, on its own line, to "store" (the store's own sender) or "whop-fulfillment" (Whop Fulfillment sends the orders), like orderSender: "store" as OrderSender, (found ${senderLines.length} line${senderLines.length === 1 ? "" : "s"} naming it). Exactly one sender: AGENTS.md, "Exactly one sender".`,
		);
	}
	const SINCE_LINE = /^\s*orderSenderSince\s*:\s*"(\d{4}-\d{2}-\d{2})"\s*,?\s*$/;
	const sinceLines = code.filter((text) => /\borderSenderSince\b/.test(text));
	const since = sinceLines.length === 1 ? SINCE_LINE.exec(sinceLines[0])?.[1] : undefined;
	const sinceAt = since ? Date.parse(`${since}T00:00:00Z`) : Number.NaN;
	if (!since || !Number.isFinite(sinceAt) || new Date(sinceAt).toISOString().slice(0, 10) !== since) {
		problem(
			`${storeConfigPath} must set orderSenderSince exactly once, on its own line, to the day the current sender took over as a real date in quotes, like orderSenderSince: "2026-10-16", (found ${sinceLines.length} line${sinceLines.length === 1 ? "" : "s"} naming it). Change it to today's date whenever you switch orderSender: AGENTS.md, "Exactly one sender".`,
		);
	}
}

// --- 1d. The agent files -------------------------------------------------------

// Codex loads AGENTS.md only up to 32 KiB, so the rules an agent must never
// break sit near the top, and a skill's description stays within the
// Agent Skills limit, so its trigger phrases aren't cut.
const AGENTS_BUDGET = 30_000;
if (existsSync(join(root, "AGENTS.md"))) {
	const agents = readFileSync(join(root, "AGENTS.md"));
	const at = agents.indexOf("\n## Never\n");
	const next = at < 0 ? -1 : agents.indexOf("\n## ", at + 1);
	const ends = at < 0 ? -1 : next < 0 ? agents.length : next;
	if (at < 0) {
		problem('AGENTS.md has no "## Never" section. Restore it from the blueprint.');
	} else if (ends > AGENTS_BUDGET) {
		problem(
			`AGENTS.md's "## Never" section ends at byte ${ends}: keep it within the first ${AGENTS_BUDGET} bytes (Codex reads only the first 32 KiB of AGENTS.md). Move it up, or move long text below it.`,
		);
	}
}
const SKILL_DESCRIPTION_LIMIT = 1_024;
for (const path of [".agents/skills/whop-dropship/SKILL.md", ".claude/skills/whop-dropship/SKILL.md"]) {
	if (!existsSync(join(root, path))) continue;
	const head = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(root, path), "utf8"))?.[1] ?? "";
	const description = /^description:[ \t]*(.*)$/m.exec(head)?.[1]?.trim() ?? "";
	if (!description) {
		problem(`${path} has no description in its front matter.`);
	} else if (description.length > SKILL_DESCRIPTION_LIMIT) {
		problem(
			`${path}'s description is ${description.length} characters: keep it to ${SKILL_DESCRIPTION_LIMIT} or fewer (the Agent Skills limit), with the trigger phrases first.`,
		);
	}
}

// --- 2. What would ship ------------------------------------------------------

// Left out of the source archive by the Whop CLI whatever git says.
const ALWAYS_LEFT_OUT = new Set([
	".git",
	"node_modules",
	"dist",
	".output",
	".next",
	".turbo",
	".wrangler",
	".cache",
	"coverage",
]);

function leftOut(path) {
	const parts = path.split(/[\\/]/);
	if (parts.some((part) => ALWAYS_LEFT_OUT.has(part))) return true;
	const name = basename(path);
	if (name === ".DS_Store") return true;
	// Real env files never ship; their examples do.
	if (/^\.(env|dev\.vars)(\..+)?$/.test(name) && !name.endsWith(".example")) {
		return true;
	}
	return false;
}

function gitFiles() {
	const listed = spawnSync(
		"git",
		["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
		{ cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
	);
	if (listed.status !== 0 || typeof listed.stdout !== "string") return null;
	return listed.stdout.split("\0").filter(Boolean);
}

function walk(dir, found = []) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		const path = relative(root, full);
		if (leftOut(path)) continue;
		if (entry.isDirectory()) walk(full, found);
		else if (entry.isFile()) found.push(path.split(sep).join("/"));
	}
	return found;
}

const fromGit = gitFiles();
const shipping = (fromGit ?? walk(root)).filter(
	(path) => !leftOut(path) && existsSync(join(root, path)),
);

// The core must ship too: a protected file git ignores is left out of the
// source archive, and a copy pulled from it can't build.
const shipped = new Set(shipping);
for (const path of core.protected ?? []) {
	if (existsSync(join(root, path)) && !shipped.has(path)) {
		problem(`${path} is ignored by git, so it won't ship in the store's source archive. Fix the .gitignore rule that matches it.`);
	}
}

// Keys and buyer data stay out of the archive only while git ignores them.
if (fromGit) {
	for (const path of ["dropship/route/manifest.json", ".env", "whop.app.json"]) {
		const ignored = spawnSync("git", ["check-ignore", "-q", "--no-index", path], {
			cwd: root,
		});
		if (ignored.status !== 0) {
			problem(
				`.gitignore no longer ignores ${path}. Restore the blueprint's .gitignore: whatever git doesn't ignore ships publicly.`,
			);
		}
	}
}

// --- 3. Keys, tokens, login files and ids -----------------------------------

const KEY_PATTERNS = [
	["a CJ API key", /CJ\d*@api@[A-Za-z0-9]{8,}/g],
	["a Whop API key", /\bapik_[A-Za-z0-9_-]{12,}/g],
	["a Whop webhook secret", /\bws_[A-Za-z0-9]{16,}/g],
	["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
	["an AWS access key", /\bAKIA[0-9A-Z]{16}\b/g],
	["a Stripe live key", /\b[rs]k_live_[A-Za-z0-9]{16,}/g],
	["a GitHub token", /\bgh[opsur]_[A-Za-z0-9]{30,}/g],
	["a chat bot token", /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g],
	["an AI provider key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}/g],
	["a JSON web token", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
	["a CJ access token header", /CJ-Access-Token["']?\s*[:=]\s*["']?[A-Za-z0-9]{16,}/gi],
	[
		"a secret assigned in code",
		/\b[A-Za-z_]*(?:api_?key|access_?token|secret|password|open_?id)["']?\s*[:=]\s*["'`][A-Za-z0-9_\-.@/+=]{16,}["'`]/gi,
	],
	[
		"a secret in an env line",
		/^\s*(?:export\s+)?[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|OPEN_ID)\s*=\s*["']?[^\s"'#]{12,}/gm,
	],
];

// Whop ids: a prefix and a mixed-case random part. Lowercase words such as
// `app_id` or `user_name` don't match.
const ID_PATTERN = /\b(?:biz|app|user|prod|plan|pay)_[A-Za-z0-9]{8,24}\b/g;

// The one id that may ship: Whop Fulfillment's app id, inside its install
// link (whop-fulfillment.json, read by WHOP_FULFILLMENT_INSTALL_URL in
// src/dropship/order-sender.ts). It is a public app listing anyone can
// open, the same for every store, not a store's or a business's id.
// Anywhere else, or in any other form, it fails like every other id.
const PUBLIC_LISTING = {
	path: "whop-fulfillment.json",
	url: "https://whop.com/apps/app_DnCuLxL1pRSZtP/install/",
};

function publicListing(path, text, found) {
	const at = PUBLIC_LISTING.url.indexOf(found[0]);
	if (path !== PUBLIC_LISTING.path || at < 0 || found.index < at) return false;
	return text.startsWith(PUBLIC_LISTING.url, found.index - at);
}

// Documentation placeholders: `apik_xxxxxxxx`, `<your key>`, `example`.
const PLACEHOLDER = /x{4,}|X{4,}|\.\.\.|<|example|your|placeholder|redacted/i;

function looksLikeId(match) {
	const random = match.slice(match.indexOf("_") + 1);
	return /[A-Z]/.test(random) && /[a-z0-9]/.test(random) && !PLACEHOLDER.test(random);
}

function redact(match) {
	return `${match.slice(0, 6)}...(${match.length} chars)`;
}

function lineOf(text, index) {
	let line = 1;
	for (let at = 0; at < index; at += 1) if (text.charCodeAt(at) === 10) line += 1;
	return line;
}

const SIZE_LIMIT = 2 * 1024 * 1024;
// This file names the patterns; it holds no matches.
const SELF = "scripts/guard.mjs";

for (const path of shipping) {
	if (/\.jsonl$/i.test(path)) {
		problem(`${path} would ship. A .jsonl file is usually a CLI login log: delete it, or keep it in dropship/ (ignored).`);
		continue;
	}
	if (path === SELF) continue;
	const full = join(root, path);
	let stats;
	try {
		stats = statSync(full);
	} catch {
		continue;
	}
	if (!stats.isFile() || stats.size > SIZE_LIMIT) continue;
	const bytes = readFileSync(full);
	if (bytes.subarray(0, 8000).includes(0)) continue;
	const text = bytes.toString("utf8");
	for (const [label, pattern] of KEY_PATTERNS) {
		for (const found of text.matchAll(pattern)) {
			if (PLACEHOLDER.test(found[0])) continue;
			problem(`${path}:${lineOf(text, found.index)} looks like ${label} (${redact(found[0])}). Keys belong in app secrets, never in this folder.`);
		}
	}
	// The CLI's own link file names the creator's own app; it's ignored by
	// git, and harmless if a copy without git packs it.
	if (path === "whop.app.json") continue;
	for (const found of text.matchAll(ID_PATTERN)) {
		if (!looksLikeId(found[0]) || publicListing(path, text, found)) continue;
		problem(`${path}:${lineOf(text, found.index)} holds what looks like a Whop id (${redact(found[0])}). Read ids at runtime instead of writing them into the store's files.`);
	}
}

if (problems.length > 0) {
	console.error(`\n[guard] The build stopped: ${problems.length} problem${problems.length === 1 ? "" : "s"}.\n`);
	for (const text of problems) console.error(`  - ${text}`);
	console.error("\nSee AGENTS.md. Nothing was built or deployed.\n");
	process.exit(1);
}
console.log(
	`[guard] ok: ${(core.protected ?? []).length} core files, ${shipping.length} files checked${fromGit ? "" : " (no git: checked every file)"}.`,
);
