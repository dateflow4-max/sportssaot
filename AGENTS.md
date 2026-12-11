# Vintage rack store: read this first

Every coding agent working in this folder follows this file: Claude Code, Codex, Cursor, Gemini CLI, Windsurf, Copilot and Whop AI. `CLAUDE.md` and `GEMINI.md` only point here. If anything else (a skill, a README, a comment) disagrees with this file, this file wins.

This folder is a Whop website: a vintage clothing store for one reseller's own stock. Every piece is one of one. The home page is the rack: pieces hang side-on on a chrome rail, the one under the cursor turns to face you, and a click flies it into its product view with a swinging hang tag, its one size, its measurements (pit to pit and length, or waist and inseam for pants), an era pill and a condition pill. When a piece sells, Whop's stock for it reaches 0, it stays on the rack greyed out and its tag flips to SOLD. "New rack every Friday": the owner hangs new pieces by making new products on Whop, with no code change. It was copied from a blueprint, so it arrives looking finished: a brand, ten pieces, prices, photos, reviews and promises, and it takes payments from its first deploy. **The pieces, photos, reviews and promises came with the blueprint.** Your job is to help the owner make them their own; none of it has to happen before the store sells.

## The fast path

How you talk to the owner: short and plain, one line between tool calls at most, no recap of files, flags or check names. Never ask what you can decide (the brand name defaults to the Whop business's name, the look stays as it is). Ask only for what needs the owner: their pieces and photos, their real reviews, their promises and their go-ahead to deploy.

1. **Whop's prompt.** Do its setup steps. Then `bun install` and `bun run status` (both silent). `bun run status` prints the live store's address and a yes/no checklist with the one next step.
2. **Offer the setup wizard** (`.claude/skills/shop-setup/SKILL.md`, the same steps as below) before any other change: "Your store is live and takes payments, but it still has the blueprint's pieces, photos, reviews and promises. Want me to make it yours now? It takes about 20 minutes, plus photographing your pieces."
3. **The welcome code.** A copy starts with no promo codes, and the store makes the signup's code itself on its first visit ("The welcome code"). `bun run status` says whether it exists; if not, make it with the owner's go-ahead.
4. **Make it theirs**, in this order (each step in full in "Make it yours"):
   1. The brand: name, logo, social links.
   2. Their first rack: their own pieces as Whop products ("Hanging a rack"), with two photos each ("Photos of a piece"). Hide the blueprint's pieces.
   3. The words in `src/custom/shop.config.ts`: the rack's lines, reviews and signup. Then set `ownWords: true`.
   4. `src/custom/store.config.ts`: support email, delivery estimate, ship-within days, guarantee.
   5. The store's policies, published on Whop.
5. **Deploy** when the owner says: `bun run build`, then `whop apps deploy`.
6. **One test order** on the owner's own card ("The first test order"), then traffic.

Nothing has to happen before the store takes payments. Checkout signs each order with the store's signing key (`STORE_SIGNING_KEY`), which the store makes and saves as its own app secret the first time a page or the checkout needs it; the owner's sign-in at `https://<route>.whop.site/admin` and `bun run import -- --connect-only` make it too, should the store's own try fail. `bun run status` says when it's missing. Every piece sells once: its one option has a stock of 1, so checkout never sells more than one, and Whop refuses a second buyer once it's gone.

## Never

- **Never run these commands. They print secret values:** `whop apps get`, `whop apps create`, `whop apps update`, `whop apps permissions`, `whop apps secrets list`, `whop apps secrets set`, `whop apps secrets unset`. Not through any launcher (`npx`, `bunx`, `bun x`, `pnpm`, `yarn`, `node_modules/.bin/whop`). Claude Code is blocked from them in `.claude/settings.json`.
- Never print, log or store a key or token, never write one into this folder or a command, and never ask the owner to paste one in chat. Everything git doesn't ignore ships publicly in the store's source archive on every deploy.
- Never write a Whop business, app, user, product or plan id into the store's files. The store reads its pieces at runtime.
- Never move money: no payouts, transfers, refunds or paying supplier orders. The owner does those on Whop.
- Never delete products, variants, files, promo codes or anything else. Hide a product instead (`whop products update <id> --visibility hidden`), and let the owner delete it on whop.com.
- Never give a piece unlimited stock or a stock above 1. A one of one sold twice is a refund and an angry buyer.
- Never write reviews, ratings, review counts, claims or promises the owner hasn't given you. When you make the store theirs, replace the blueprint's with theirs ("Make it yours"): invented reviews and claims are deceptive under US rules and turn into disputes.
- Never describe a piece as better than it is. The era, condition, size and measurements must be what the owner measured; a wrong measurement is the most common reason vintage comes back.
- Never share a variant's purchase link or make a Whop checkout link for the store's pieces: the store's own checkout is the way to buy.
- Never add a tracking number that isn't the parcel's real one.
- Never run two senders to one supplier (the CJ option and Whop Fulfillment, or a supplier's own Whop app). "Connect a supplier" says why.

## Make it yours

Everything below came with the blueprint. Visitors can't tell, which is the point of the blueprint. The store already takes payments, so suggest doing this first: until then buyers can order the blueprint's pieces at the blueprint's prices. Nothing here blocks selling. `bun run status` checks what it can.

**The brand**
- The name: `name` in `src/blueprint/brand.ts`. Empty (as it ships): the Whop business's name, so a copy shows its own business's name everywhere. It is the header and footer wordmark (lower case, two words on two lines), the hang tag, the checkout header and the browser tab. On the live store Whop shows the app's name in the tab, so the owner names the app the same on whop.com.
- The logo: `logo.mark` in `store.config.ts` (SVG shapes in a 100 by 100 box, drawn in the accent color beside the name), and the same mark in `public/brand/` (favicon, home-screen icon, and `icon-1024.png`, which the owner uploads on whop.com as the app's icon and the business's logo so Whop's checkout and the blueprint card show it).
- The look: grey paper, ink and one cobalt accent, a chunky display face for the wordmark and Archivo for everything else, both served from the store itself (`public/fonts/`, declared at the top of `src/shop/styles.ts`). Every color is a `--color-*` variable in the palette block of `src/blueprint/theme.css` (the pages use only `var(--color-*)`); the colors code needs as plain values (the checkout's accent and its theme, `maren`, the checkout header's logo) are in `src/blueprint/brand.ts`. The rack's own styles are in `src/shop/ui/Rack.tsx`. Prices and plans come from Whop, never from these files. Keep it unless the owner asks.
- The footer: one row of links, the © line and `footer.socials` in `shop.config.ts`. The social links point at Instagram's and TikTok's home pages until set to the owner's profiles; an empty one is left out. The © line uses the store's name and the current year.

**The pieces** (on the Whop business, not in this folder)
- Ten pieces came with the blueprint, each with `starter: "1"` in its metadata: a pit-crew racing jacket, a satin team jacket, a tour tee (sold), a faded duck work jacket, a nylon track jacket, a leather bomber, a mohair cardigan, a faded hoodie, camo double-knee pants and a racing-stripe leather jacket. They are AI photos of pieces the owner doesn't have. Hide them (`whop products update <id> --visibility hidden`) once the owner's own first rack is up; never sell them.
- The owner's pieces: "Hanging a rack" below.

**The words** (`src/custom/shop.config.ts`)
- `rack.drop`: the one line under the rack ("New rack every Friday"; change the day or the whole line to what the owner really does).
- Header links (`nav`): Products (every piece as a grid), About, Contact (the logo goes home).
- A piece's own page (`piece`): the shipping line, the condition scale in Details, and the Still on the rack strip's words. Keep the shipping line and the condition scale true.
- Reviews: the title, every quote, name and fit line ("Bought L · Pit to pit 25 in"). Use the owner's real reviews, or remove the items (an empty list hides the section). `rating` and `count` stay empty: the store shows no star counter.
- The signup (`signup`): title ("10% off your first piece"), the code and its two short lines.
- Then set `ownWords: true`. Only `bun run status` reads it.

**The store's settings** (`src/custom/store.config.ts`)
- `supportEmail`, in `src/blueprint/brand.ts` (the blueprint's is a placeholder at example.com, never shown to buyers).
- `deliveryEstimate`, `shipWithinDays` and `guarantee` ("Returns within 14 days if it isn't as described"): the About page, `/track` and the policy pages show them.

**The About page** (`src/custom/policies/PolicyView.tsx`, `AboutView`): "Every piece is found, washed, measured flat and graded by hand." Keep it only if it's true.

**The policies**: refund, privacy, terms and shipping. Until the business publishes its own on Whop, `/policies/*` shows text built from the settings above (`src/custom/policies/policy-text.ts`). The owner publishes theirs in the business's settings on whop.com.

## Hanging a rack

Each piece is one Whop product with one option. The rack shows every visible product with a price, in `sort` order, up to 12; past 12, sold pieces leave the rail first. "New rack every Friday" is the owner's routine, not code: on the day, make the new pieces, then hide last week's sold ones.

For each piece (the owner gives you its name, era, condition, size, measurements (pit to pit and length; waist and inseam for pants), price, a short honest description and two photos):

1. Upload its two photos, the front first: `whop files create --filepath <front.png> --visibility public`, then the side (`--filepath <side.png>`). Each answers with a `file_...` id. A file attaches to the first product it's used on, so upload a photo once per piece.
2. Make the product:
   `whop products create --account_id <biz> --title "Pit Crew Racing Jacket" --headline "Y2K, size L, condition 8/10" --description "<what it is, its flaws, measured flat>" --gallery_images '[{"id":"file_front"},{"id":"file_side"}]' --metadata '{"era":"Y2K","condition":"8/10","size":"L","pit_to_pit":"25","length":"27","sort":"90","source_slug":"pit-crew-racing-jacket","options":"size"}' --collect_shipping_address --visibility visible`
3. Give it its one option, **stock 1, unlimited stock off** (Whop defaults to unlimited, which would sell it forever):
   `whop variants create --account_id <biz> --product_id <prod_id> --plan_type one_time --release_method buy_now --visibility visible --currency usd --initial_price 240 --stock 1 --unlimited_stock=false --attributes '{"size":"L"}' --title "Size L" --metadata '{"options":"L"}'`
4. Check it: `whop variants list --account_id <biz> --product_ids <prod_id>` shows `stock: 1`, `unlimited_stock: false`. The rack shows it within a minute.

Prices include US shipping (checkout never adds a shipping charge), so price each piece above what it cost plus Whop's fees and the postage.

**Metadata** (public, kept when the store is copied; `src/shop/meta.ts`). Writes replace the whole object: read it (`whop products get <id>`), change it, write all of it back (`whop products update <id> --metadata '{...}'`).

| Key | What it does |
|---|---|
| `era` | The era pill: "’70s", "’80s", "’90s", "’00s", "Y2K" (type the apostrophe as ’ so it stays lower case) |
| `condition` | The condition pill, out of 10: "8/10" |
| `size` | The piece's one size: "L" |
| `pit_to_pit` | Pit to pit in inches, measured flat: "25" |
| `length` | Length in inches, collar to hem: "27" |
| `waist`, `inseam` | Pants instead of the two above: waist (measured flat, doubled) and inseam in inches: "34", "30". Their `size` is the waist ("W34") |
| `tag_size` | The size on its label, when it differs from `size` ("XL"): the piece's page says "Tag says XL." in Details |
| `sort` | Its place on the rack, lowest first. New racks take the next numbers |
| `source_slug` | Its addresses: `/piece/<slug>` (its own page) and `/products/<slug>` (the rack with it open), else its id |
| `options` | "size", for copies (each variant keeps its own value: "L") |
| `starter` | `"1"`: came with the blueprint (`bun run status` counts these). Never set it on the owner's pieces |

**Selling and sold.** A piece sells while its option has stock 1. When it's bought, Whop sets its stock to 0: the rack greys it, its tag flips to SOLD and checkout refuses it. To put a returned piece back, set its stock to 1 again (`whop variants update <plan_id> --stock 1 --unlimited_stock=false`). To take a piece down, hide its product.

## Photos of a piece

Two photos per piece, both on the same hanger, both with the background removed (a transparent PNG or WebP), the whole garment and the hanger's hook in frame, the hook at the top centre:

1. **Front:** the piece hanging straight on, facing the camera, against a plain wall. This is the photo the rack turns to and the product view shows.
2. **Side:** the same piece turned 90 degrees, so it reads as a narrow profile with one sleeve hanging along its side. This is how it hangs on the rack.

Remove the background with any tool (on an iPhone or a Mac, touch and hold the subject to lift it, or use Preview's "Remove Background"; remove.bg and Canva work too), then save as PNG. No time for a side shot: an image AI (ChatGPT, Gemini, Figma AI) can make it from the front photo ("the same garment on the same hanger, seen exactly side-on, plain white background, no rail or stand"). Then remove its background the same way. Upload the front first and the side second (step 1 above). The rack's photos are the gallery's first two, in that order. Back, label and flaw photos go after the first two: the piece's own page shows the whole gallery, filling its panel with each one (Whop's checkout uses the first).

The blueprint's own photos (in `public/catalog/`, used only by `bun run dev` without a Whop login) were made with AI for the blueprint.

## The welcome code

- **The welcome code** (`signup.code`, "WELCOME10", 10% off, new customers only, once each): the email signup shows it with a Copy button and keeps it for the visit's checkouts. **Whop's copy doesn't copy promo codes**, so the store makes it itself, with its own key, right after it answers its first page (`src/shop/codes.server.ts`; it never touches a code the business already has, archived or not). `bun run status` says whether it exists ("The signup's welcome code exists on Whop"). If it doesn't, create it with the owner's go-ahead:
  `whop promo-codes create --account_id <biz> --code WELCOME10 --amount_off 10 --promo_type percentage --base_currency usd --promo_duration_months 1 --unlimited_stock --new_users_only --one_per_customer`
- Check with `whop promo-codes list --account_id <biz>` (read-only). A code Whop refuses leaves checkout at full price, never broken. To change the offer, change `signup.code` (its number is the percent) and make the matching code.

## Email signups

The home page's signup (`src/shop/signup.functions.ts`) saves each email as a `lead` event on the business through Whop's Events API (with the page it came from) and shows the welcome code. The owner finds them on whop.com in the business's people and events (search by email), and can build an ad audience from them. Nothing is emailed: the store sends no newsletters, so never promise "early access" or drop alerts. When the owner wants one, connect their email tool (Klaviyo, Mailchimp, Beehiiv) in `signup.functions.ts` with that tool's API key saved as an app secret by the owner on whop.com (never in chat or in a file), or export the leads by hand.

## What this store is

- **Pages:** home (`/`, the rack; `?piece=<slug>` opens a piece, so the back button closes it), a piece's own page (`/piece/<slug>`, where ads, link previews and the grid land: no rack motion, fast on a phone), `/products/<slug>` (the rack with that piece open), Products (`/collections/all`, every piece as a grid, sold ones last; the header links there), About and Contact (`/pages/about-us`, `/pages/contact`), policies (`/policies/<slug>`), Track your order (`/track`), the bag, checkout (`/checkout/<plan>`) and the order page. `/admin` is the owner's hub: Orders (every payment with its address and tracking) and Money (Whop's balance), plus the CJ pages only with `cjOption` on; nothing on the storefront links there.
- **Pieces:** every visible product on the business with a price is a piece, in `sort` order, at most 12 on the rail. The $0 product Whop gives every website app (and any other free product) never shows. Hidden and archived products never show. Labels aren't used, because a copy doesn't keep them; metadata is.
- **Back** (`src/shop/ui/Back.tsx`), on the product view and a piece's own page: to the page before when the shopper came from this site, otherwise to Products, so someone landing from an ad always has somewhere to go.
- **The product view:** the piece's front photo, its hang tag (the store's name, its price, "1 of 1"; flipped to SOLD once sold), its name, era and condition, its price, size and measurements, "Buy it now" (straight to checkout with that piece), "Add to bag", and Details (its Whop description).
- **A piece's own page** (`src/shop/ui/PiecePage.tsx`): its whole gallery (thumbnails, swipe on a phone, tap for full screen), its name, era and condition, its price with "1 of 1", size and measurements, "Buy it now" and "Add to bag", the shipping and returns lines, one Details (its description, its label's size, the measurements in cm and how they were taken, the condition scale), up to four pieces still for sale (same size first) that swap in place, and the reviews. A sold piece shows Sold with the pieces still for sale right under it. Send ads here or to Products, never to the rack.
- **The bag:** any mix of pieces, one of each (one Whop quote, up to 50 pieces).
- **Checkout:** Whop's own (the storefront kit's quote checkout, Apple Pay and Google Pay included), on from the first deploy, on the source and every copy (the store makes its signing key itself on the first visit). It sells visible options of visible products and never more than their stock. It never adds a shipping charge (prices include it, and the checkout says "Shipping: Included"), so keep every shipping promise in line with that.
- **Orders:** the owner ships each paid order themselves: it's their own stock ("Connect a supplier" for the rare owner who uses a warehouse).
- **Fast on a phone's first visit:** the rack draws no hanger until it has placed them on the rail, and loads the front photos only once it starts (a piece turns once its photo is in); the checkout's payment scripts are fetched 2 seconds after a page has loaded (`src/shop/warm-checkout.ts`), never in its head; Products and the pieces under a buy box show 450 px photos on phones through Whop's image service (`ui/PhonePhoto.tsx`). The catalog is kept 30 seconds, then served up to 10 minutes old while one fresh read runs after the answer (`catalog.server.ts`), so a piece sold in that time can show for sale for one more page view; checkout still refuses it. Keep new pages to the same rules.
- **No database:** pieces live on Whop; the store's words, looks and its own blueprint photos live in this folder; keys are the app's secrets.

## Connect a supplier

A vintage store ships its own stock, so it needs no supplier: every paid order lands on Whop (the business's dashboard, Payments, and the Orders tab at `/admin`) with the buyer's address and phone. Nothing here is set up by default, no supplier key comes with the store, and nothing about CJ shows on the site or in the owner hub while `cjOption` in `store.config.ts` is `false` (as it ships). When the owner asks "how do I do fulfillment?", "connect my supplier" or the like, offer these, in this order:

1. **Ship it themselves** (the usual way). Pack each paid order (the Orders tab at `/admin` lists them with addresses), ship it within `shipWithinDays`, and add the parcel's real tracking number to the payment on Whop. Buyers follow it at `/track`.
2. **Whop Fulfillment**, Whop's order app, installed on the business (its install link is `WHOP_FULFILLMENT_INSTALL_URL` in `src/dropship/order-sender.ts`), for an owner whose stock sits at a warehouse: ShipBob, Order Desk and ShipGoods by API key, others by spreadsheet. Check its picker before promising one. Then set `orderSender: "whop-fulfillment"` in `store.config.ts` and `orderSenderSince` to today's date.
3. **The built-in CJ option** (`cjOption: true`), for an owner who also sells new, sourced items next to the vintage. `SUPPLIERS.md` has the details.

Exactly one sender: never Whop Fulfillment and the CJ option for the same products, and never a supplier's own Whop app alongside either. Returns are the owner's, on Whop: keep the guarantee in `store.config.ts` true of what they do.

## Where you may change things

- `src/custom/shop.config.ts`: the storefront's words: the rack's lines, header links, reviews, signup and socials. Keep it sparse: one headline and at most one short line per section, no eyebrow labels or decorative badges.
- `src/blueprint/brand.ts` and `src/blueprint/theme.css`: the name, the support email and every color.
- `src/custom/store.config.ts`: logo, delivery, guarantee, theme, the CJ option (`cjOption`) and its sender.
- `src/shop/`: the rack (`ui/Rack.tsx` draws it, `ui/rack-engine.ts` moves it, `rack.ts` turns products into pieces), the stylesheet (`styles.ts`), the signup (`signup.functions.ts`) and catalog rules (`catalog.server.ts`, `meta.ts`). Keep the rules in "What this store is", and keep the motion as it is unless the owner asks.
- `public/brand/`: the logo, favicon and link preview picture.
- Kit files (`src/components`, `src/lib`, other `src/routes`): only when you must.
- Protected (`core.json`, checked by the build guard): `src/dropship/**` (sign-in, the selling gate and the CJ add-on), the checkout's edits marked `dropship:` or `shop:`, the agent files and the scripts.

## Commands

- `bun install`: once, in a fresh folder.
- `bun run status` (or `bun run setup:check`): reads only. The live store's address and its setup checklist as yes/no lines, with the one next step. Prints no secret.
- `bun run dev`: the store at localhost:3000. Run under `whop apps dev` it reads the business's pieces; without a Whop login it shows the ten pieces the blueprint ships with (`src/shop/dev-catalog.ts`), with nothing for sale.
- `bun run build`: the build guard, then the production build.
- `whop apps deploy`: only when the owner says. Every deploy is versioned; `whop apps builds promote <build_id>` rolls back.
- `bun run typecheck`, `bun run generate-routes` (after adding a file in `src/routes`).

## Secrets and settings the store reads

Names only; the values live in the app's secrets, never here.

| Name | Set by |
|---|---|
| `WHOP_ACCOUNT_ID`, `APP_ID`, `BUILD_ID`, `WHOP_API_ORIGIN` | Whop hosting. Hosting gives the store no Whop key: Whop's proxy attaches the app's key to the store's calls to Whop |
| `STORE_SIGNING_KEY` | The store itself, the first time a page or the checkout needs it (or at the owner's sign-in to `/admin`, or `bun run import -- --connect-only`). Checkout signs every order's marker with it. Never set by hand |
| `CJ_ACCESS_TOKEN`, `CJ_TOKEN_EXPIRES_AT`, `CJ_OPEN_ID`, `CJ_WEBHOOK_URL`, `CJ_WEBHOOK_TOPICS`, `WHOP_WEBHOOK_SECRET`, `WHOP_WEBHOOK_ID`, `STORE_CONFIG_JSON` | The CJ add-on's Connect CJ only |

## Where things are

| Path | What |
|---|---|
| `src/custom/shop.config.ts`, `store.config.ts` | The store's words and settings |
| `src/shop/rack.ts`, `rack.functions.ts` | Products to pieces (photos, size, measurements, sold), and the rack's loader |
| `src/shop/ui/Rack.tsx`, `ui/rack-engine.ts` | The rack and product view, and its motion |
| `src/shop/catalog.server.ts`, `meta.ts` | Which products show, in what order, and their metadata |
| `src/shop/ui/` | Header and footer (`Chrome.tsx`), reviews and signup (`Home.tsx`), a piece's own page (`PiecePage.tsx`) and its Back (`Back.tsx`), the grid of every piece (`AllPieces.tsx`), the bag (`Bag.tsx`) |
| `src/shop/piece.functions.ts`, `pieces-now.ts` | A piece's page loader (every piece with its whole gallery), kept 30 seconds in the browser so a swap is instant |
| `src/shop/styles.ts`, `public/fonts/` | The stylesheet and its two fonts |
| `src/blueprint/theme.css`, `src/blueprint/brand.ts` | Every color (the palette block), and the name, support email and the colors code needs as values |
| `src/shop/warm-checkout.ts`, `ui/PhonePhoto.tsx` | The checkout's scripts fetched after a page loads; phone-sized photos |
| `src/shop/dev-catalog.ts` | The blueprint's ten pieces, for `bun run dev` without a Whop login |
| `src/dropship/selling.server.ts` | The selling gate |
| `src/dropship/admin/` | The owner hub at `/admin` (Orders, Money) |
| `src/lib/checkout/`, `src/routes/checkout.$planId.tsx` | Whop's checkout (the storefront kit) |
| `scripts/status.ts`, `src/dropship/status-report.ts`, `src/dropship/setup-status.server.ts` | `bun run status` and `/api/setup-status` |

## The first test order

Once the first rack is the owner's: one piece, $10 to $70, on the owner's own card, to a real US address with a phone. Watch it turn SOLD on the rack. Don't refund it and withdraw at once; keep the first payments small and ordinary, since a big first payment on a new business can be held for review. Then set its stock back to 1 if the piece is still for sale.

## Facts that bite

- Whop's hosting shows the app's name in the live store's browser tab, whatever the page sets: name the app after the store on whop.com. Never rename it with `whop apps update` (it prints secrets).
- The link preview (what iMessage, Slack, X, Facebook and ads show for the store's address) is `public/brand/og.jpg` (1200x630) and the line in `src/custom/link-preview.ts`, set in `src/routes/__root.tsx`; a piece's own page shows its name, its front photo and a line with its era, size and condition. Replace both with the owner's when the store becomes theirs.
- Sign in with Whop needs the app's OAuth client to be public and `https://<route>.whop.site/api/auth/callback` among its redirect URIs. If the owner can't sign in, `bun run import -- --connect-only` fixes both from the terminal, or the owner sets them in the app's settings on whop.com.
- `/admin` treats only the business's owner (or a team member with the owner role) as the owner. Signed in with another Whop account, it says so.
- A copy of this store gets the products on the source business when it's copied, with their metadata, photos, prices and stock (the sold tee stays sold), but no variant attributes (the `size` metadata stands in), no promo codes and no secrets: the store makes its signing key on its first visit.
- Whop's product list can take a few minutes to show a product just made; the rack follows it.
- The store's own Whop key can charge payments and change products. Every write sits behind the owner gate (`/api/admin`), and no route passes requests through to Whop.
