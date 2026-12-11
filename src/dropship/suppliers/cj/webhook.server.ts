import { handleSupplierWebhook } from "../../supplier-webhook.server";
import { cjSupplier } from "./supplier.server";

// /api/webhooks/cj: CJ's pushes (tracking and stock), read by CJ's own
// rules (push.server.ts) and applied by the store's (supplier-webhook.server.ts:
// tracking only while the store sends the orders itself). Always a 200
// within CJ's 3 seconds; only signed pushes are acted on.

export async function handleCjWebhook(request: Request): Promise<Response> {
	return handleSupplierWebhook(cjSupplier, request);
}
