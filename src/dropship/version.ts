// The store core's version: the same text as "version" in core.json, which
// the build guard (scripts/guard.mjs) checks. Every charge the store makes
// carries it on the payment's metadata (store-order.ts), so an order says
// which version of the store took it.
export const CORE_VERSION = "0.2.0";
