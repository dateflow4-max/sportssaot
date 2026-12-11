// The store's dev script (`bun run dev`, and what `whop apps dev` starts).
//
// Normally: the dev server, `vite dev --port 3000` plus whatever flags were
// passed (whop apps dev passes --port and --host when given them).
//
// With both IMPORT_RUN=1 and IMPORT_LINK set: the headless importer instead
// (scripts/import.ts, under bun: the import, then, when `bun run import`
// started it, Connect CJ on the live store), then exit. `bun run import`
// sets both when it starts `whop apps dev`, which provides WHOP_API_KEY
// (minted from the CLI login), WHOP_ACCOUNT_ID, WHOP_APP_ID and the app's
// secrets. IMPORT_LINK alone (left over in a shell, say) never imports:
// `bun run dev` stays the dev server.
//
// With STATUS_RUN=1 (and no import): the live store's status instead
// (scripts/status.ts, reads only), then exit. `bun run status` sets it when
// it starts `whop apps dev`.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const linked = Boolean(process.env.IMPORT_LINK?.trim());
const importing = linked && process.env.IMPORT_RUN?.trim() === "1";
if (linked && !importing) {
	console.log("IMPORT_LINK is set, but this is the dev server, not an import. To import a product, run `bun run import`.");
}
const statusRun = !importing && process.env.STATUS_RUN?.trim() === "1";
if (importing) console.log("Running the store's importer (scripts/import.ts), not the dev server.");
if (statusRun) {
	console.log("Reading the live store's status (scripts/status.ts), not the dev server. Unset STATUS_RUN to start the dev server.");
}
// The project's own vite, also when this runs outside a package script.
const localVite = join(root, "node_modules", ".bin", process.platform === "win32" ? "vite.cmd" : "vite");
const vite = existsSync(localVite) ? localVite : "vite";
const [command, args] = importing
	? ["bun", ["scripts/import.ts"]]
	: statusRun
		? ["bun", ["scripts/status.ts"]]
		: [vite, ["dev", "--port", "3000", ...process.argv.slice(2)]];

const child = spawn(command, args, {
	cwd: root,
	stdio: "inherit",
	shell: process.platform === "win32",
});
child.on("error", (error) => {
	console.error(
		(importing || statusRun) && error.code === "ENOENT"
			? `The ${importing ? "importer" : "status check"} runs under bun: install it (https://bun.sh), then try again.`
			: `Couldn't start ${command}: ${error.message}`,
	);
	process.exit(1);
});
for (const signal of ["SIGINT", "SIGTERM"]) {
	process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
	process.exit(code ?? (signal ? 1 : 0));
});
