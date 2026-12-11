---
name: shop-setup
description: Sets up the Whop vintage rack store in this folder so it is the owner's own, as AGENTS.md says. Use when someone says "set up my store", "make it mine", "hang my rack", "add a piece", "add my pieces", "new rack", "it's Friday", "mark it sold", "put it back on the rack", "rebrand it", "change the name", "use my photos", "use my reviews", "make my promo code", "is my store ready", "what's left", "how do I ship", or when Whop's first prompt says "Ask me what I want changed" in this folder. Works through the welcome code, the brand, the owner's pieces as one-of-one Whop products with two photos each, the words in shop.config.ts, store settings and policies, then deploy, with bun run status as the checklist.
---

# Set up the vintage rack store

AGENTS.md is the source of truth; this is its fast path as a checklist. Talk to the owner in short, plain lines. Ask only for what needs them. The store already takes payments; this makes it theirs.

## 0. Where it stands

- `bun install` (once), then `bun run status`. Its lines say what's done; its "Next" line is the one thing to do next.
- If it says the signing key is missing: open the store's home page once (the store makes its key), then run `bun run status` again; if it stays missing, the owner signs in once at `https://<route>.whop.site/admin`.
- First question to the owner: "How many pieces are going on your first rack? Send me each one's two photos and its details." Their answer is step 3.

## 1. The welcome code (on Whop)

- The store makes WELCOME10 itself on its first visit. If `bun run status` says it's missing, make it with the owner's go-ahead (the command is in AGENTS.md, "The welcome code").

## 2. Brand (src/blueprint/brand.ts, src/custom/store.config.ts, src/custom/shop.config.ts, public/brand/)

- `name` in `src/blueprint/brand.ts`: empty shows the Whop business's name. Tell the owner to give the app the same name on whop.com (the browser tab shows it).
- `logo.mark` and `public/brand/` (favicon, icons, `og.jpg`), `footer.socials`.

## 3. The rack (on Whop)

- For each piece: its name, price, era, condition, size, pit to pit and length (pants: waist and inseam), an honest description with its flaws, and two photos (front, then side; background removed). AGENTS.md, "Photos of a piece", says how to shoot them.
- Upload the photos (front first), make the product with its metadata, then its one option with `--stock 1 --unlimited_stock=false` (AGENTS.md, "Hanging a rack"). Check each with `whop variants list`.
- Hide the ten blueprint pieces (`starter: "1"`) with `whop products update <id> --visibility hidden`. Never delete.
- Every Friday: the new pieces, then hide last week's sold ones.

## 4. Words (src/custom/shop.config.ts)

- `rack.drop` (the drop day must be true), reviews (the owner's real ones, or remove them), signup. Then `ownWords: true`.

## 5. Settings and policies

- `supportEmail` in `src/blueprint/brand.ts`; `store.config.ts`: `deliveryEstimate`, `shipWithinDays`, `guarantee`.
- The owner publishes refund, shipping, privacy and terms policies in the business's settings on whop.com.

## 6. Deploy and test

- On the owner's go: `bun run build`, then `whop apps deploy`.
- One test order on the owner's card ($10 to $70), shipped to them. The piece turns SOLD on the rack; set its stock back to 1 afterwards if it's still for sale.
