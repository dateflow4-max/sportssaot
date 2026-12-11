# Set up your store

Your store is already live at `https://<your-store>.whop.site`, and it takes payments. It still has the ten pieces, photos, reviews and promises it came with. These steps make it yours, in order. Your coding agent can do most of it with you: open this folder and ask it to "set up my store".

## 1. Your owner page

Your store takes payments from the moment it's deployed. Your owner page is `https://<your-store>.whop.site/admin`: sign in with the Whop account that owns the business to see every order with its address and tracking.

## 2. Your brand

- **Name.** The store shows your Whop business's name. To show another, set `name` in `src/blueprint/brand.ts`.
- **Browser tab.** On whop.com, open your business's dashboard, then your website's settings, and give the app the same name as your store. Whop shows the app's name in the browser tab.
- **Logo.** Your mark goes in `logo.mark` in `src/custom/store.config.ts` and in `public/brand/`. Upload `public/brand/icon-1024.png` as your app's icon and your business's logo on whop.com.
- **Social links.** Put your own profiles in `footer.socials` in `src/custom/shop.config.ts`. Leave one empty to hide it.

## 3. Photograph your pieces

Two photos per piece, on a hanger against a plain wall, the whole piece and the hook in frame:

1. **Front:** hanging straight on, facing the camera.
2. **Side:** turned 90 degrees, so it's a narrow profile with one sleeve along its side. This is how it hangs on the rack. No side shot? Ask an image AI for "the same garment on the same hanger, seen exactly side-on".

Then remove the background from both (on an iPhone or a Mac, touch and hold the piece to lift it out, or use remove.bg or Canva) and save them as PNG.

## 4. Hang your first rack

For each piece your agent makes a product on your Whop business (AGENTS.md, "Hanging a rack"). It needs from you:

- its name ("Pit Crew Racing Jacket") and price (your price includes US shipping);
- its era ("’90s", "Y2K"), its condition out of 10, its size;
- its measurements, laid flat, in inches: pit to pit and length (pants: waist and inseam);
- a short, honest description with any flaws;
- its two photos, front first.

Each piece gets one option with a stock of 1, so it sells once. Then hide the ten pieces the store came with (hide, don't delete).

## 5. Your welcome code

The email signup gives new customers a Whop promo code, WELCOME10 (10% off, new customers only, once each). Your store makes it itself the first time someone visits; check it's in your business's promo codes on whop.com (or ask your agent). Change the code in `src/custom/shop.config.ts` (`signup.code`; its number is the percent) to match yours.

## 6. Your words and promises

In `src/custom/shop.config.ts` (your agent edits it with you):

- **The rack's line:** "New rack every Friday" (your day, or your own line). It must be true.
- **Reviews:** use your real customers' reviews, rating and count, or remove them. Don't keep the ones the store came with.

Your support email goes in `src/blueprint/brand.ts`. In `src/custom/store.config.ts`: your delivery estimate, how many days you take to ship, and your guarantee ("Returns within 14 days if it isn't as described").

## 7. Publish

When you're happy, your agent runs `bun run build` and then `whop apps deploy`. The live site switches to the new version within a minute or two. New pieces you add on Whop later show up on the rack without a deploy.

## 8. Your policies

On whop.com, in your business's settings, publish your refund, shipping, privacy and terms policies. Your store's footer links to them. Until you publish yours, the store shows policies written from your settings in step 6.

## 9. Payouts

On whop.com, verify your identity for your business so Whop can pay out your sales.

## 10. Your first order

Buy one piece ($10 to $70 is plenty) on your own card, shipped to you, and watch it turn SOLD on the rack. Then ship your orders the same way: each paid order is on Whop with the address; ship it and add the tracking number to the payment.

## Every Friday

Add the week's new pieces (step 4), then hide last week's sold ones. The rack holds 12; past that, sold pieces leave the rail first.
