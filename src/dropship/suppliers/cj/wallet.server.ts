import { activeSupplierId } from "../supplier";
import { CjAuthError, CjClient, describeCjError } from "./client";
import { cjConnection } from "./connection.server";

// CJ's wallet for the hub's Money tab (/api/admin/orders, owner only). A
// CJ-only read: Auto-pay pays orders from it.

/** CJ's wallet, for the Money tab. */
export async function cjWallet(): Promise<
	| { state: "ok"; amount: number | null; frozen: number | null }
	| { state: "not_connected" | "expired" | "refused" | "unreachable" }
> {
	if (activeSupplierId() !== "cj") return { state: "not_connected" };
	const connection = cjConnection();
	if (connection.state === "missing") return { state: "not_connected" };
	if (connection.state === "expired") return { state: "expired" };
	try {
		const balance = await new CjClient({
			token: connection.token,
			timeoutMs: 8_000,
		}).getBalance();
		return { state: "ok", amount: balance.amount, frozen: balance.frozen };
	} catch (failure) {
		console.error(`[dropship] CJ wallet not read. ${describeCjError(failure)}`);
		return { state: failure instanceof CjAuthError ? "refused" : "unreachable" };
	}
}
