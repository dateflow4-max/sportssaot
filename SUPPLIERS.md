# Suppliers: who ships the store's orders, and how to add one

Every paid order from the store's checkout goes to one supplier, the company that packs and ships it. The blueprint comes with **CJ Dropshipping** (`cj`). Every supplier sits behind one small interface, `Supplier` in `src/dropship/suppliers/supplier.ts`, so the rest of the store (the checkout and its signed order marker, the order webhook, the selling gate, the owner hub, `/track`) stays the same whichever supplier ships. Who sends the orders there is a separate switch, `orderSender` (below).

This file is for a coding agent adding a supplier. `AGENTS.md` wins wherever the two disagree, and its "Never" list applies here in full. The blueprint ships no supplier but CJ: everything below about others is a plan to follow, not code that exists.

## Which supplier the store uses

- `supplier` in `src/custom/store.config.ts`: `"cj"` unless changed. The build guard (`scripts/guard.mjs`) refuses a name with no supplier code behind it, and the store stops with an error rather than send an order to the wrong one.
- One supplier per store at a time. Each option's private mapping is keyed by the supplier's id, so after a change every option mapped for the old supplier reads as unmapped: the store still shows and sells every product, but with the store's own sender a paid order of an unmapped option waits in Needs attention for the owner to ship until the products are linked again for the new supplier.
- Change it only after the new supplier passes every step in "Test it" below.

## Who sends the orders: `orderSender`

`supplier` says who ships; `orderSender` in `store.config.ts` says who sends each paid order to them (`src/dropship/order-sender.ts`). Exactly one sender, so a supplier never gets an order twice (AGENTS.md, "Exactly one sender"):

- `"store"` (the blueprint's setting): the store's own sender (`fulfill.ts`) sends through the interface: `buildOrder`, `createOrder`, the routing (`checkOrder`), the cart or wallet payment, `readOrders`, `cancelOrder`, tracking pushes.
- `"whop-fulfillment"`: an option for owners who already use Whop Fulfillment, Whop's own order app. It sends the orders, from its own mapping of each Whop option to the supplier's item (it never reads the store's `internal_notes`), and must support the supplier: today the store's CJ. The store's own sender stands down: the order webhook is answered and nothing else, tracking pushes are ignored (Whop Fulfillment posts tracking), refunds touch nothing at the supplier. The store still uses the whole Supplier interface for everything else: the importer's reads, quotes and mapping, stock pushes, the selling gate, and `addToCatalog` so the owner's supplier list holds the item.

A new supplier works with whichever sender supports it: the store's own sender, which needs the supplier's full order calls below, or Whop Fulfillment when its supplier picker has that supplier (the owner maps the options there). With Whop Fulfillment, keep the supplier's tracking topics off at the store (Connect's `cjTopicsWanted` is CJ's version).

## More suppliers are coming

The importer reads CJ only today, and more paste-a-link suppliers are planned for the store. A supplier added here by the steps below uses the store's own sender (`orderSender: "store"`) once its order calls are written, or Whop Fulfillment where it supports that supplier (it already ships through more than CJ: "Other suppliers on Whop", below).

## Other suppliers on Whop

For an agent answering an owner who asks about a supplier other than CJ. Tell the owner only when they ask, and never put it on the store's website.

**Whop Fulfillment**, Whop's order app (installed on the business), can send paid orders to these suppliers, from its supplier picker as of Oct 2026. The list is Whop Fulfillment's and can change: check its picker before promising one.

- **By API key** (the owner pastes the supplier's key into Whop Fulfillment): CJ, ShipBob, Order Desk (with its Store ID) and ShipGoods.
- **The supplier pulls your orders** (the owner links the supplier's own account): WinWin and NicheBay.
- **By spreadsheet export and import** (the owner moves the orders by hand): any other supplier.
- **Listed as coming soon:** BestFulfill, KungfuBuy and USAdrop.

What that means for this store:

- **The paste-a-link import reads only CJ.** `bun run import` and `/admin/import` make a product only from a CJ link. With another supplier, the product is made on the Whop business (the owner's dashboard, or the CLI as AGENTS.md "Products" shows), and each option is mapped to the supplier's item in Whop Fulfillment.
- **Whop Fulfillment sends the orders.** Switch `orderSender` to `"whop-fulfillment"` by AGENTS.md's "Exactly one sender" (drain the store's own sender first, set `orderSenderSince` to the day of the switch): never two senders at once.
- **This store sells it like any other product.** The storefront shows and sells every visible product with a price (AGENTS.md, "What this store is"), whoever ships it. Only the store's own sender needs the supplier behind the Supplier interface (below, "Add a supplier, step by step").
- **What the store can't see:** Whop Fulfillment keeps its own mapping, and never pays a supplier for the owner (with CJ, orders wait unpaid until the owner pays in MyCJ). How each other supplier is paid is between the owner and that supplier.

## Where things are

| Path | What |
|---|---|
| `src/dropship/suppliers/supplier.ts` | The interface and its types; `SUPPLIER_IDS`; `orderItems`, the store-wide order rules every supplier runs |
| `src/dropship/suppliers/mapping.ts` | The mapping each option keeps in its private `internal_notes` |
| `src/dropship/suppliers/index.server.ts` | The registry: `supplierFor(id)`, `activeSupplier()` |
| `src/dropship/suppliers/cj/supplier.server.ts` | CJ behind the interface: its order body, order states, error codes, product reads with US stock, freight quotes |
| `src/dropship/suppliers/cj/client.ts` | CJ's API client: 1.1 s between calls, typed errors, webhook signatures, link parsing |
| `src/dropship/suppliers/cj/connection.server.ts` | CJ's saved token and webhook secrets, read from the app's secrets |
| `src/dropship/suppliers/cj/push.server.ts`, `webhook.server.ts` | CJ's pushes: signature check and reading; `/api/webhooks/cj` |
| `src/dropship/suppliers/cj/address.ts`, `images.ts` | CJ's country and state names; CJ's photo hosts |
| `src/dropship/suppliers/cj/connect.server.ts`, `send-waiting.ts`, `wallet.server.ts`, `search.server.ts` | CJ-only tools, outside the interface: Connect CJ, Send waiting orders from the owner's browser, CJ's wallet on the Money tab, Find a product on CJ and sourcing requests |
| `src/dropship/supplier-webhook.server.ts` | The store's side of every supplier push: answer in time, act only on verified pushes, add stock in Whop, and tracking with the store's own sender |
| `src/dropship/order-sender.ts` | `orderSender`: the store's own sender or Whop Fulfillment, exactly one |
| `src/dropship/fulfill.ts` | The store's own sender: one paid payment to the supplier, through the interface |
| `src/dropship/import/supplier-read.server.ts` | The importer's preview and shipping quotes, through the interface |
| `scripts/supplier-check.ts` | The offline contract check (`bun run supplier-check [id]`) |

## The interface

`Supplier` itself makes no network calls: it reads the saved connection, parses links, builds order bodies, reads errors and checks pushes. `Supplier.session()` gives the calls that use the owner's saved connection, or `null` when it isn't connected. Read the types in `supplier.ts`; this table says what each part must do.

| Part | Must | CJ |
|---|---|---|
| `id`, `name`, `dashboard` | The id in `SUPPLIER_IDS`; the name logs and messages use; the supplier's own site where the owner pays and manages orders | `"cj"`, `"CJ"`, `"MyCJ"` |
| `connection(now)` | `missing`, `expired` (with the date) or `connected`, from the app's secrets. Never return the key or token | `CJ_ACCESS_TOKEN`, `CJ_TOKEN_EXPIRES_AT` |
| `session({ timeoutMs, signal })` | Calls on the saved connection, each cut off at `timeoutMs`, all stopped by `signal`, spaced to the supplier's rate limit | A `CjClient` on the saved token |
| `productFromLink(text)` | The product a pasted link, id or SKU names; `null` for anything else, other shops' links included | `...-p-<pid>.html`, a raw pid or a CJ SKU |
| `isImageUrl(url)` | True only for an `https` photo on the supplier's own hosts, with no user or password in it: the only photos the importer copies | CJ's and its image CDN's hosts |
| `buildOrder(draft)` | The supplier's own order body for a checked store order, or the hold reason it can't be one. No calls. Its order number (external id) is `draft.orderNumber`, the Whop payment id. Run your own address and phone checks first, then `orderItems(draft, most)`. The body must survive JSON: the hub may hand it to the owner's browser | createOrderV2's body: CJ's country and state names, its field limits, the phone as digits, payType 3 (unpaid) in both modes, shopLogisticsType 2 (merchant logistics: the line picks CJ's warehouse; never 1 or 3). Never `isSandbox`: only the CJ client's internal sandbox option sends it |
| `failure(error)` | Any error from a session call, read as one of the kinds below, whether it says the order exists already (`duplicate`), and a log line that never holds a key or token | CJ's error classes and codes (code 1603003 is `duplicate`) |
| `webhook` | `path` (its route), `answer` (the 200 body), `bodyLimit`, `deadlineMs`, `verify(request, rawBody)`, `parse(message)` | `/api/webhooks/cj`, CJ's `{code: 200}` answer, 256 KB, 2 s, HMAC-SHA256 of the raw body keyed by the account's openId |

`SupplierSession`:

| Call | Must | CJ |
|---|---|---|
| `lookupProduct(ref, { country, stock })` | The product with its options, photos (main first, in the supplier's order), each option's price and SKU (what an order app like Whop Fulfillment maps it to; `null` when it has none), and, when `stock` is asked, each option's stock in `country`: only what the supplier holds itself (`stock`), by its warehouse there (`warehouses`, largest first; `null` when it doesn't say), and what it lists but doesn't hold (`notHeld`). Read stock only for a product on sale. `null` when the supplier has no such product | product/query, then getInventoryByPid (`cjInventory`, `stock[].stockId` and `inventory`; the factory's count left out) |
| `quoteShipping({ from, to, items, warehouse, zip })` | Each shipping method's name (`line`), price for these items and delivery days; priced at `warehouse` when given (only lines that ship from it), and to `zip` when given. Each item may name its product (`pid`) | freightCalculateTip with `storageIdList` [the warehouse], each line's `zonePrice` entry for it (seen Oct 17 to be what CJ charges); when that fails, freightCalculate without a warehouse (with one, CJ prices another warehouse), keeping lines the warehouse's `carriers` run |
| `warehouse(id)` (optional) | A warehouse's name, country and carriers, or `null` when there's no such warehouse. The importer shows the name and keeps the carriers | warehouse/detail |
| `listOptions(ref)` (optional) | Every option the supplier lists for the product, in its order, stocked anywhere or not: id, option text and the option's own photo; `null` when there's no such product. The importer's preview reads it (for a hero or an add-on) to tell an option's photo from the product's own: it never imports a photo that is only the photo of options the store doesn't sell, and the dry run lists every option and photo for a block. Leave it out when `lookupProduct` with a country already lists every option; a failed read only leaves the list to the stocked options | product/query with no `countryCode` (with one, CJ leaves out options it has no stock of there) |
| `warehouseStock(vid, country)` (optional) | One item's stock in `country` by warehouse, what the supplier holds itself, or `null` when it doesn't say by warehouse (an empty map when it holds none there at all). Read after a stock push for an option whose mapping names its warehouse; the push's own count is applied first as a cap, and stays when this read fails | product/stock/queryByVid |
| `checkOrder(orderId, { line, budget, move })` (optional) | The routing, after the create and before the cart, in both modes: `ok` when the order's line (`line`, the one it's on; `null` when it has none) ships it from a warehouse with the stock; else, with `move`, `switched` to the cheapest line that does with its postage at most `budget` (what the buyer paid less the supplier's product cost: `postageBudget`), read back. `no_stock` (with the line it would move to, when `move` is false or the move failed), `over_budget` (only lines costing more than `budget` have the stock) and `unknown` (the supplier answered without saying; the cart goes ahead). Throws when the supplier doesn't answer: the store then keeps the order out of the cart (a retry, or a hold for a refusal), since CJ moves a line only before the cart. A held order stays out of the cart; nothing stores the hold, so Needs attention asks again on each visit (a few orders, `move` false) and Retry routes it again | getOrderLogisticsInfo (`hasStock`, `postage` per line), updateLogistics (the line's Long id as bare digits; CREATED orders only), getOrderDetail to read it back (`suppliers/cj/order-route.ts`) |
| `createOrder(body)` | Creates the order built by `buildOrder`. A repeated order number must fail with an error that `failure` reads as `duplicate: true`. Gives the line it took the order on (`null` when it couldn't use the one asked for) and its own product cost | createOrderV2 (`logisticsMiss`, `productAmount`) |
| `addToCart(ids)` (optional) | Puts routed orders where they're paid (in both modes) | addCart |
| `submitOrder(id)` (optional) | Paid mode, for an order in the cart: submits it for payment, with the supplier's reasons when it refuses (the store then cancels it and holds the payment as "Cancelled at CJ", never pays it) | addCartConfirm (`interceptOrders`; a `result` other than 0 or a `successCount` of 0 is a refusal too) |
| `payOrder(id, payment)` (optional) | Paid mode: pays an order from the owner's wallet there, by what `submitOrder` gave, or by its own id for one submitted earlier. Throws, paying nothing, when the supplier leaves the order out of the payment | saveGenerateParentOrder (not paid when its `unMatchOrderCodes` or `interceptOrders` name the order, or its `result` isn't 0) then payBalanceV2; payBalance by the order's id |
| `readOrder(orderNumber)`, `readOrders(orderNumbers)` | The order the supplier holds under a store order number (the payment id), or `null`; up to 50 at once, leaving out ones it doesn't have. With its stage, its own status text, tracking number, tracking link and carrier, its postage, the warehouse it ships from, its line and its product cost | getOrderDetail, getOrderDetailBatch (`postageAmount`, `storageName`, `logisticName`, `productAmount`) |
| `cancelOrder(id)` | Deletes or cancels an order still in stage `new` or `in_cart` | deleteOrder |
| `subscribeStock(pids)` (optional) | Asks for stock pushes for these products; leave it out when pushes need no subscription | webhook/product/subscribe |
| `addToCatalog(pid)` (optional) | Adds the product to the owner's own product list at the supplier, where an order app (Whop Fulfillment) picks items from. True once added; false when not (already there, say). The importer calls it after the products are live, in both modes; a miss is a note, never a failed import. Leave it out when the supplier has no such list | product/addToMyProduct (My Products) |

Order stages, which the store acts on (`OrderStage`):

| Stage | Means | The store |
|---|---|---|
| `new` | Created unpaid, not yet where the owner pays (CJ `CREATED`) | Routes it (`checkOrder`), adds it to the cart, and in paid mode submits and pays it; a refund deletes it |
| `in_cart` | Waiting for the owner to pay (CJ `IN_CART`) | Paid mode submits and pays it (never routes it again); a refund deletes it |
| `awaiting_payment` | Submitted, still unpaid (CJ `UNPAID`) | Paid mode pays it; a refund can't delete it: the owner cancels on the supplier's site |
| `cancelled` | Deleted or cancelled there | Needs attention shows "Cancelled at CJ" |
| `other` | Paid, in progress, shipped, or a status the store doesn't know | Left alone; its tracking is added when it comes |

Failure kinds, and what the store does with each (`FailureKind`):

| Kind | The store |
|---|---|
| `throttled`, `unavailable` | Tries again: the order webhook answers 503 so Whop delivers again, for 40 minutes after the payment; after that the order waits in Needs attention |
| `auth` | Holds the order (`cj_auth`): the owner reconnects |
| `balance`, `product_unavailable`, `out_of_stock`, `shipping_line`, `quota` | Holds the order with that reason (`cj_balance` and so on) |
| `webhook_off` | The importer tells the owner the supplier switched its pushes off |
| `rejected`, `unknown` | Holds the order (`cj_rejected`) with the log line as its detail |

Apart from the kind, `duplicate: true` means the supplier already has an order with this order number: the store reads that order and finishes what's left (cart or payment), and never orders again.

The result and hold codes keep their `cj` names for every supplier (`cj_auth`, `already_at_cj`, `not_at_cj`): the hub reads them, so never rename them. Their words are in `src/dropship/holds.ts` and `src/dropship/admin/hub-shared.ts`; change the words, not the codes.

## The mapping every option must carry

Each store option (a Whop variant) says what ships it in its private `internal_notes`, as JSON under the supplier's id. CJ's:

```json
{"cj":{"pid":"1670605567049609216","vid":"1782672878530465792","units":2,"cost":4.1,"ship":6.44,"from":"US","line":"USPS+","wh":"201e67f6ba4644c0a36d63bf4989dd70"}}
```

A new supplier writes the same fields under its own id, `{"<id>":{...}}`:

| Field | What | Rule |
|---|---|---|
| `pid` | The supplier's product id | 1 to 64 letters, digits or `-` |
| `vid` | The supplier's variant id: the item it ships | 1 to 64 letters, digits or `-` |
| `units` | Supplier items in one of this option: 2 for a 2-pack | Whole number, 1 to 100 |
| `cost` | The supplier's price per item when imported, USD | 0 to 100,000 |
| `ship` | Its shipping quote for one of this option when imported, USD | 0 to 100,000 |
| `from` | The warehouse's country | ISO 3166-1 alpha-2, upper case |
| `line` | The shipping method the order goes by | 1 to 50 characters |
| `wh` | Optional: the supplier's warehouse that holds the item's stock (CJ: its sub-warehouse id, braces stripped). Mappings from before Oct 17, 2026 have none and ship from wherever the supplier picks in `from` | 1 to 64 letters, digits or `-` |

- Only the store's importer writes it (`mappingNotes` in `mapping.ts`, through `variants.server.ts`): never `whop variants` commands, never by hand.
- Whop refuses any `internal_notes` value with "null" in it, so `mappingNotes` leaves nulls out and refuses a mapping that would hold the word.
- It is private. Never put supplier ids in a variant's `sku` or `metadata`, which anyone can read.
- If the supplier's ids hold other characters (`_`, `.`, `/`), store them hex-encoded and decode them in its own code, rather than loosen the rule for every supplier.
- Every option of one store order must share one `line`, one `from` and, wherever two name one, one `wh`: an order goes to the supplier as one order, one parcel (`orderItems` holds a mixed order as `mixed_shipping`). The importer refuses an option on another line or in another warehouse (`line_mismatch`, `warehouse_mismatch`).
- Stock is real: the importer, and every stock push, set `floor(supplier stock / units)`, counting only what the supplier holds itself: in the option's warehouse (`wh`) when the mapping names one (a push that counts a whole country is read again by warehouse after its answer), else in `from`. A made-to-order supplier with no stock count still gets a real number (a generous one the store lowers when the supplier says an item is out), never Whop's unlimited stock: the selling gate refuses unlimited options.

## Add a supplier, step by step

1. **Read its API docs** and write down: how the owner gets a key or token, and when it expires; reading a product and its options, prices and stock; shipping rates; creating an order unpaid (a draft) and paid; its external order id field and what it answers when that id is used twice; reading an order by that id, with tracking; cancelling; webhooks (topics, retries, and how they're signed); rate limits; a sandbox. Anything it lacks, plan around (below).
2. **Pick its id**: lower case, like `printful`. Add it to `SUPPLIER_IDS` in `supplier.ts`.
3. **Make `src/dropship/suppliers/<id>/`**, copying CJ's layout:
   - `client.ts`: its API calls. One place that spaces calls to its rate limit (see `spaced` in `cj/client.ts`: on Workers a request can't wait on another request's timer, so share only a number). Send only headers built there: never forward an incoming request's headers. A time limit on every call. Typed errors that carry the supplier's code and message, never a key, token or header. No logging here.
   - `connection.server.ts`: its secrets from `process.env`, named `<ID>_...` (like `PRINTFUL_ACCESS_TOKEN`). Never in a file.
   - `push.server.ts`: its `SupplierWebhook`. `verify` checks the signature over the raw body with a constant-time compare (`sameSignature`), and returns false when its secret isn't saved. `parse` turns a verified push into `tracking` (a tracking number and the store order numbers it belongs to), `stock` (stock by variant id, then by country), `no_tracking` or `ignored`, and never throws.
   - `supplier.server.ts`: `export const <id>Supplier: Supplier = { ... }`.
   - `webhook.server.ts`: `export async function handle<Id>Webhook(request) { return handleSupplierWebhook(<id>Supplier, request); }`.
4. **Its webhook route**: copy `src/routes/api.webhooks.cj.ts` to `src/routes/api.webhooks.<id>.ts`, point it at `handle<Id>Webhook`, then `bun run generate-routes`. It answers 200 to everything, its own `GET` included, so the supplier keeps the URL.
5. **Register it** in `suppliers/index.server.ts`.
6. **Connecting it.** The owner's key never passes through an agent (AGENTS.md). The owner saves it as an app secret themselves: the one-time command in AGENTS.md ("Your CJ key", with the new secret's name), Whop's dashboard, or Whop AI's secret card. Copy `cj/connect.server.ts` for a Connect page behind the owner gate: check the key with one read, save what to keep with `saveSecrets`, delete a raw key once it is traded for a token, register the supplier's webhooks at `<store origin><webhook.path>` (only the topics the order sender needs: stock always, tracking only with the store's own sender), and check Whop's order webhook. Give it a terminal entry too, as CJ's `connectFromTerminal`, so `bun run import` connects it after an import. `/api/setup-status` and the hub's Setup tab report CJ's setup today (`cj*` answers): report the new supplier's there too.
7. **The importer.** Preview and quotes already go through `lookupProduct` and `quoteShipping`. `readLink` in `src/dropship/import/plan.ts` reads CJ links: add the new supplier's link format there (the page and the server both use it). Its photo hosts are `isImageUrl`. The price rule, packs, checks and read-back are the same for every supplier. CJ's search and sourcing (`cj/search.server.ts`) are CJ's own: leave the importer's "Find a product on CJ" tab hidden for another supplier.
8. **The hub.** Retry, Retry all, Post missing tracking, refunds, Delete at CJ and Needs attention go through the interface (with the store's own sender; with Whop Fulfillment the hub lists paid orders with no tracking, and refunds on Whop only). CJ-only tools refuse for any other supplier: Send waiting orders (CJ's browser path) and the CJ wallet on the Money tab. Change the words in `holds.ts` and `hub-shared.ts` that name CJ, never the codes.
9. **`core.json`**: add every new file to `protected`, and markers for the lines that must never go: the supplier's export, its `verify` signature check, and the line that puts `draft.orderNumber` in the body as the order number. The guard then keeps them.
10. **Switch** `supplier` in `store.config.ts`, after "Test it" passes. Then import the products again.

## Three kinds of supplier

### Printful (print on demand, with an API)

Check every name below against Printful's current API docs before writing code: this says what to look for, not its exact fields.

- `connection`: a private token the owner makes in Printful's dashboard, saved as an app secret.
- `productFromLink`: a Printful product link or id. `lookupProduct`: the product's variants with their prices. Made-to-order items have no stock count: give the importer a real, generous number and lower it when Printful says a variant is out (a stock push, or a check when the hub opens).
- `quoteShipping`: its shipping rates for the recipient's country and the items.
- `buildOrder`: the recipient, the items by variant id and the Whop payment id as the order's external id. The phone is collected for every order; send it if Printful takes one.
- `createOrder`: a draft order is the unpaid mode (the owner confirms and pays it in Printful); confirming at once is the paid mode. Find out what Printful answers when an external id is used twice, and read that as `duplicate: true`.
- `readOrder(s)`: by external id, with its status and shipments (tracking number, link, carrier). Map its statuses to stages: a draft is `new`, waiting for payment is `awaiting_payment`, canceled is `cancelled`, the rest `other`.
- `cancelOrder`: only while Printful still allows it; otherwise throw an error that `failure` reads as `rejected`, and the owner cancels in Printful.
- `webhook`: its shipped-package event is `tracking`; its stock event is `stock`. If its pushes carry no signature, verify a secret the store put in the webhook's own URL when it registered it (kept as an app secret), and never act on a push without it.
- `addToCart` and `payOrder`: leave them out unless Printful has those steps by API.

### ShipGoods, or any supplier with an order API

Fill in the same list from its docs. Where it lacks something:

- **No webhooks:** `verify` always returns false (its route still answers 200). Tracking then arrives when the owner opens the hub: Needs attention reads each waiting order with `readOrders` and "Post missing tracking" adds what it has. The store has no timer of its own, so say so in the hub.
- **No batch read:** `readOrders` calls `readOrder` one by one, spaced, for at most 50.
- **No cancel by API:** `cancelOrder` throws an error that `failure` reads as `rejected`; the refund still goes through, and the owner cancels on the supplier's site.
- **No unpaid orders:** `buildOrder` always builds a paid order, and the hub's settings should say Auto-pay is the only mode.
- **No duplicate check on its side:** read the order by the payment id first (`readOrder`) and, when it exists, throw an error from `createOrder` that `failure` reads as `duplicate: true`. Never let a retry make a second order.

### A CSV supplier (no API)

The store can't send anything by itself, so the order waits in Needs attention and the owner moves it by file. This needs new hub code; plan it like this:

- `connection`: `connected` once the owner turns it on (one app secret, for example `CSV_SUPPLIER_ON=1`).
- `buildOrder`: one CSV row, starting with the payment id as the order number, the same checks as every supplier.
- `createOrder`: throws an error that `failure` reads as a new kind, added to `FailureKind` and mapped in `supplierFailure` in `fulfill.ts` to a new hold reason in `holds.ts`, such as "Waiting for the CSV export". The order is never lost: the Whop payment, paid with no shipment, is the record.
- `readOrder(s)`: return nothing; `cancelOrder`: throws `rejected` (the owner removes the row before sending the file).
- The hub, behind the owner gate: **Export waiting orders** (a CSV of `buildOrder` rows for the payments in Needs attention) and **Import tracking** (a CSV of payment id and tracking number, each posted with `postTracking`, the same rules as a push).
- Stock: the importer's own number, changed through `updateStoreVariant` in `variants.server.ts` (an "Import stock" file), never with `whop variants` commands.
- `webhook`: `verify` always false.

## Test it

1. `bun run typecheck`.
2. `bun run supplier-check <id>`, with `--link "<a product link>"` and `--image "<one of its photo addresses>"`. It checks offline what every supplier must do: registered, its route, unsigned pushes refused, unknown pushes read without throwing, the payment id in the order body, the store-wide order rules, photo hosts, the mapping round trip. It makes no network calls.
3. Offline tests with `bun test` and a fake `fetch`, with fake secrets in `process.env` and `src/whop.server.ts` mocked (`mock.module`), never a real key: `fulfill` sends the body `buildOrder` made; a repeated order number is read, finished and never sent twice; each of the supplier's error codes reads as the right kind; `cancelAtCj` deletes only `new` and `in_cart`; Needs attention groups orders by stage; a push with a good signature adds tracking and stock, and one with a bad or missing signature changes nothing. Use push and order bodies copied from the supplier's docs.
4. `bun run build`: the guard runs first.
5. On a scratch business, never a live store, with the owner's say-so: connect; `bun run import -- "<link>" --dry-run`, then the import; check with `whop products list` and `whop variants list` (read-only) and `/api/setup-status`; send a signed test push from the supplier's dashboard if it has one; then one test order as in AGENTS.md ("The first test order"). With the store's own sender, check the supplier holds it under the Whop payment id, that Retry in the hub finds it and doesn't order again, that a refund from the hub deletes it while unpaid, and that its tracking reaches `/track`. With Whop Fulfillment, check it reaches the supplier once mapped there (with the buyer's phone), and that its tracking reaches `/track`.
6. Only then switch `supplier` in `store.config.ts`, and deploy when the owner says.

## What must never change

- **Exactly one sender.** `orderSender` names it: the store's own sender or Whop Fulfillment, never both, and no other app or sync may send the store's orders. With Whop Fulfillment, the store never creates, pays or cancels a supplier order and never posts a supplier's tracking. In either mode, an order paid before `orderSenderSince` was the other sender's, and the store never sends, cancels or tracks it (`paidBeforeSwitch`, checked in `paymentGate`, `cancelAtCj`, `postTracking` and the hub's actions).
- **The order marker.** The store's own sender sends only orders the store's own checkout took: the signed marker and phone on the payment (`store-order.ts`, `store-mark.server.ts`), checked in `paymentGate`. Anything else waits in Needs attention as "Ordered outside the store". A supplier's order calls are never made from anywhere else. The checkout keeps the phone on every payment whichever sender runs.
- **One order per payment.** The supplier's order number (external id) is the Whop payment id, exactly. A repeat is read as `duplicate: true` and finished, never sent again. The webhook re-reads the payment from Whop and never trusts the webhook body.
- **Idempotency keys.** Variants: `<supplier id>-<product id>-<pid>-<vid>-<units>` (`cj-...` for CJ); products: `<supplier id>-product-<pid>-<nonce>`. A retry must get the same option back, and a new product its own.
- **Webhook timing.** Whop's order webhook is answered within 4.5 seconds (`ANSWER_MS`), and at once with Whop Fulfillment: the supplier's create gets at most 3 seconds (`CJ_CREATE_MS`) and isn't started with less than 1.2 seconds left; cart, payment and finishing an existing order run after the answer; 503 only for a transient failure, and only within 40 minutes of the payment (`RETRY_WINDOW_MS`). A supplier's push always gets its 200 within its deadline, and only a verified push is acted on.
- **The owner gate.** Every write to products, variants, secrets or webhooks, and every supplier action from the hub, runs behind `ownerOnly` (Sign in with Whop, the business's owner only). Only two public routes reach the supplier: Whop's signed order webhook (to send or cancel an order) and `/track`'s one cached read of a tracking link. Keys and tokens live only in app secrets, never in a file, a log or a chat, and never pass through an agent.
- **The selling gate.** Nothing is priced or shown for sale until the supplier is connected and every visible option carries its mapping and real stock (`selling.server.ts`).
- **The mapping** lives only in `internal_notes`, written only by the importer, one line and one warehouse per order.
