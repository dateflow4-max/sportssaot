// Pinned for this server's calls, so upgrading the SDK can't change what a
// page reads, or how Whop reads a stored charge attempt sent again. The version
// @whop/sdk 2.4 is generated for.
//
// dropship: every Whop call the store makes sends it as Api-Version-Date: the
// SDK client (src/whop.server.ts) and the raw REST calls
// (src/dropship/whop-rest.server.ts) alike. The store's own key has no API
// version of its own (its api_version_date is null), so a call without the
// header would get whatever Whop's default is that day.
//
// It moves only together with the SDK: @whop/sdk is pinned exactly in
// package.json, and the build guard (scripts/guard.mjs) fails when this date
// isn't the one the installed SDK is generated for. Keep the storefront kit's
// pair (2.4.0 with 2026-10-09-2) until the kit itself moves to a newer one.
// The order webhook that Deploy mirrors into each copy should be created
// with this same Api-Version-Date header (AGENTS.md).
export const API_VERSION_DATE = "2026-10-09-2";
