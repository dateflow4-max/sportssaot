# Make it yours: Rare Vintage (one-of-one vintage clothing)

This is a vintage clothing store: every piece hangs on a rack, one of one, with its measurements on a hang tag. Your copy already sells. It reads your own business's Whop products at runtime, so buyers see the pieces copied into your business at your prices, and pay through Whop's checkout.
Do these three things first: get owner sign-in working at `/admin`, set your support email, and replace the pieces and photos with your own.

## Before you can sell

Work through these in order. `bun run status` prints your live address and a yes/no checklist with the next step.

1. **Owner sign-in.** Open `https://<your-address>/admin` and sign in with the Whop account that owns the business (the owner, or a team member with the owner role). If it says "Sign in with Whop isn't set up for this store yet", open your app's settings on whop.com, set sign-in to Public, and add `https://<your-address>/api/auth/callback` to its redirect URIs. Or run `bun run import -- --connect-only` on your computer. The page builds the callback from the address you opened it on, so use your live whop.site address.
2. **Support email.** Set `supportEmail` in `src/blueprint/brand.ts` (line 26). It ships as `support@example.com`, which the store treats as unset. Until you change it, the contact page leaves out the Email line, and the About page asks buyers to "Contact us" (a link to the contact page) instead of giving an address.
3. **Supplier.** Nothing ships orders for you yet. Each paid order lands on Whop with the buyer's address. For one-of-one pieces you will most likely ship each order yourself and add the real tracking number to the payment on Whop. If you do use a sender, pick one, never two:
   - Whop Fulfillment: its install link is `installUrl` in `whop-fulfillment.json`. After installing it, set `orderSender: "whop-fulfillment"` (line 88) and `orderSenderSince` to today's date (line 94) in `src/custom/store.config.ts`.
   - CJ Dropshipping: off by default (`cjOption: false`, `src/custom/store.config.ts` line 78). Set it to `true`, deploy, then paste your CJ API key at `/admin/connect` and link your products at `/admin/import`. Details are in `SUPPLIERS.md`.
4. **Shipping countries.** `shipCountries` in `src/lib/checkout/settings.ts` (line 7) is `["US"]`, so checkout takes US addresses only. If you add countries, also change the FAQ answer "To addresses in the United States." in `src/custom/store.config.ts` (lines 133 to 134). The checkout never charges shipping. It shows "Shipping: Included" (`src/components/checkout/OrderSummary.tsx` lines 207 to 208), so build shipping into your prices.
5. **Payouts.** On whop.com, verify your identity for the business so Whop can pay out your sales.
6. **Real product photos.** The rack hangs each product's own Whop gallery photos. Upload your own two photos for every piece on Whop. See Images below.
7. **Reviews and promises.** The store ships with no reviews: `reviews.items` in `src/custom/shop.config.ts` (line 66) is an empty list, which hides the reviews section on the rack and on each piece's page. To show reviews, add your real customers' words there as `{ quote, who, fit }` items (`fit` is a line like "Bought L · Pit to pit 25 in"). Never invent them. "New rack every Friday" is a promise in `shop.config.ts` (line 28), in the link preview (`src/custom/link-preview.ts` line 7) and on the About page ("A new rack goes up every Friday.", `src/custom/policies/PolicyView.tsx` line 198). Keep it only if you really restock every Friday.
8. **Delivery and returns.** Check `DELIVERY_ESTIMATE` (line 21), `shipWithinDays` (line 56) and `guarantee` (lines 64 to 67, "Returns within 14 days if it isn't as described.") in `src/custom/store.config.ts`.

Stale hints to ignore:
- `bun run status` says "Set `supportEmail` in src/custom/store.config.ts" (`src/dropship/status-report.ts` line 112). That is out of date: the email is set in `src/blueprint/brand.ts`.
- The owner hub's checklist line "Set supportEmail in src/custom/store.config.ts" (`src/dropship/admin/hub-shared.ts` line 576) is out of date the same way. You only see it once CJ is on.
- `AGENTS.md` line 18 also points to `store.config.ts` for the support email. `SETUP.md` and `README.md` point to `brand.ts`, which is right.

Changes to code go live after `bun run build` and `whop apps deploy`.

## Where to change things

Prices and plans come from Whop: change a price on the plan in Whop, never in code.

- **Name and email:** `src/blueprint/brand.ts`, `name` (line 22) and `supportEmail` (line 26). `name` ships empty, so the store already shows your own Whop business's name in the header, hang tag, checkout and tab. Fill it in only to show a different name.
- **Palette:** `src/blueprint/theme.css`, the block between `/* palette:start */` (line 10) and `/* palette:end */` (line 89). The seven tokens are `--color-bg`, `--color-surface`, `--color-fg`, `--color-muted`, `--color-accent`, `--color-accent-fg` and `--color-border` (lines 12 to 18). The rest of the block is extra shades.
- **Runtime colors in `src/blueprint/brand.ts`:** `BRAND.colors` (lines 27 to 36: `accent` for the checkout and order pages, `wordmark` for the checkout's logo image, `onDark` and `onLight` for text on color). Keep `accent` the same as `--color-accent`. `BRAND.themes` (lines 39 to 86) are the checkout looks, and `BRAND.swatches` (lines 89 to 95) are color swatches. This store has no WebGL or canvas.
- **Logo and wordmark:** `logo` in `src/custom/store.config.ts` (lines 35 to 38). `mark` (line 36) is the hanger in a circle. `lowercase: true` (line 37) sets the name in lower case.
- **Fonts:** Archivo and Climate Crisis, self-hosted in `public/fonts/` (four `.woff2` files and their license, `OFL.txt`). They are declared in `src/shop/styles.ts` (`FONT_PRELOADS` line 11, `@font-face` lines 17 to 20). Replace the files and those lines together.
- **Home page and section copy:** `src/custom/shop.config.ts`. The rack's line is line 28, the header links line 34, the all-pieces page title line 42, the piece page line 46, the reviews lines 60 to 67 and the signup lines 74 to 76 (welcome code `WELCOME10`, line 76).
- **Link preview:** `src/custom/link-preview.ts` (image line 6, description line 7) and `public/brand/og.jpg`.
- **Favicon and icons:** `public/brand/favicon.svg`, `favicon-32.png` and `apple-touch-icon.png`, linked in `src/routes/__root.tsx` (lines 116 to 118).
- **Social links:** `footer.socials` in `src/custom/shop.config.ts` (lines 88 to 89). They are bare `https://www.instagram.com/` and `https://www.tiktok.com/` roots. Put your own profile links in, or set one to `""` to hide it.
- **Promises and claims:** any reviews you add, "New rack every Friday" above, the guarantee and the delivery lines. Each piece's era, condition and measurements are its Whop metadata, so they must be true of the real piece.

## Images

Visitors see these files. Sizes are in pixels.

- `public/brand/favicon.svg` (64 by 64 frame): browser tab icon, a white hanger on blue. Replace with your own mark.
- `public/brand/favicon-32.png` (32 by 32): tab icon fallback. Replace with your own mark.
- `public/brand/apple-touch-icon.png` (180 by 180): home screen icon. Replace with your own mark.
- `public/brand/icon-1024.png` (1024 by 1024): not shown by the site. Upload it on whop.com as your app icon and business logo. Mark only, no name. Replace with your own logo.
- `public/brand/logo-mark.svg` (64 by 64 frame): not shown by the site. The same mark as a file. Replace or delete.
- `public/brand/og.jpg` (1200 by 630): link preview in chats and ads. **It shows the rack with the "rare vintage" wordmark drawn in.** Replace with a picture of your own rack.
- `public/catalog/<piece>-front.webp` and `<piece>-side.webp` (20 files; fronts 592 to 784 wide, sides 149 to 353 wide, all 954 to 1065 tall; for brown-leather-bomber, camo-double-knee-pants, faded-duck-work-jacket, forest-track-jacket, glass-coyote-tour-tee, no-signal-faded-hoodie, pit-crew-racing-jacket, racing-stripe-leather, ravenhawks-satin-jacket and striped-mohair-cardigan): the live store's code does not show these. `bun run dev` shows them when you are not logged in to Whop (`src/shop/dev-catalog.ts` line 71). No name is drawn in.

The rack itself hangs each product's Whop gallery photos: the first faces out, the second hangs side-on (`src/shop/rack.ts` lines 18 to 20 and 39). Upload a front photo and a narrow side photo of each real piece, cut out on a plain background, to its gallery on Whop. Checkout shows the first photo in the order summary.

## How products are matched

- The store lists every product in your business that is visible and has a paid option, sorted by `sort` (lowest first, then by name). Products are read every visit and kept about 30 seconds. After that the last list is still served for up to 10 minutes while a fresh read runs (`src/shop/catalog.server.ts` lines 45 to 46), so a change can take a page view or two to show.
- Hidden and archived products never show. Their pages answer 404. A copy of the store only gets products that were not archived, so sold pieces the source archived are not in your business.
- The free product named after your store (Whop's app product, with a $0 plan) never shows. Any other $0 product is left out too.
- Metadata keys the site reads (set on whop.com, or `whop products update <id> --metadata '{...}'`, which replaces all metadata at once). The full list is in `src/shop/meta.ts` (lines 9 to 24):
  - `source_slug`: the piece's address (`/piece/<slug>`, else its id).
  - `sort`: its place on the rack, lowest first. Without it a piece goes last.
  - `starter`: `"1"` marks a piece that came with the blueprint. `bun run status` counts these. Remove it once the piece is yours.
  - `options`: option names kept for copies, which drop Whop's own option names (`src/lib/storefront-account.ts` lines 215 to 252).
  - `era`, `condition`, `size`, `pit_to_pit`, `length`, `waist`, `inseam`, `tag_size`: the hang tag and the piece's details.
  - `line`, `tag`, `kind`: optional display hints.
- **The rack on the home page.** Every listed piece with at least one photo hangs on the rack, in `sort` order, up to 12 (`src/shop/rack.ts` lines 33 and 61 to 67). A piece is one option with a stock of 1 on Whop. When it sells, stock reaches 0 and it stays on the rack marked sold. Over 12 pieces, sold ones come off first.
- There are no slugs to keep in sync in code: add a piece on Whop with a price, a stock of 1, its metadata and two photos, and it hangs. A piece with no photo on Whop does not hang. If nothing is for sale, the rack says "New rack every Friday. Check back soon." (`src/shop/ui/Rack.tsx` line 336), built from the rack line in `shop.config.ts`.

## Make it yours also updates (Whop side)

- Business name (the store shows it, since `name` in `brand.ts` is empty), logo (upload `public/brand/icon-1024.png` or your own) and banner.
- App name: Whop shows it in the browser tab of your live store, so name it like your store.
- Product titles, descriptions, metadata and gallery images for every piece. Remove `starter` from each product's metadata when it is yours.
- Plan prices, one option per piece, with a stock of 1.
- Copied pieces you will not sell: archive or hide them. Do not delete what you are unsure about.
- App subdomain: your live address (`<route>.whop.site`). The sign-in callback must match it.
- Policies: publish refund, shipping, privacy and terms in your business settings on whop.com. Until you do, `/policies/*` shows text built from `src/custom/store.config.ts` (`src/custom/policies/policy-text.ts`).
- The welcome code `WELCOME10`: a copy gets no promo codes, so the store makes it on its first home page visit. Check it is in your promo codes.
- Your Whop Fulfillment install or your CJ connection, if you use one, and only one of them.
