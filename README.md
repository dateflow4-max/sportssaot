# Your vintage rack store

A store for your own vintage stock, running on Whop. The home page is a rack: your pieces hang side-on on a chrome rail, the one under the cursor turns to face the shopper, and a click flies it into its product view with a swinging hang tag. Every piece is one of one, with its one size, its measurements (pit to pit and length, or waist and inseam), an era and a condition. When a piece sells, it stays on the rack greyed out and its tag flips to SOLD. It comes with ten pieces so you can see it working, and it takes payments from the first deploy. Hang your own rack and start selling.

## What your buyers see

- **The rack:** every piece you have up, at most 12, with the ones that sold greyed out, and "New rack every Friday" underneath.
- **A piece on the rack:** its photo, its hang tag, era and condition, its size and measurements, Buy it now (straight to checkout), Add to bag, and Details (your description).
- **Products:** the header's link to every piece as a grid, sold ones last.
- **A piece's own page** (`/piece/<slug>`): the page to send ads to. Its whole gallery, the same facts and buttons, your shipping and returns lines, and up to four other pieces still for sale, with no motion so it loads fast on a phone.
- **The bag and checkout:** Whop's own checkout, with Apple Pay and Google Pay. Payments land in your Whop balance.
- **Reviews, a 10% welcome code for email signups, and Track your order, policies, About and Contact** in the footer.

## What you do

1. **Hang your first rack.** Each piece is a product on your Whop business with two photos (front and side, on a hanger, background removed) and one option at a stock of 1. Your coding agent does it with you: ask it to "hang my rack". SETUP.md has every step.
2. **Make the words yours.** Your name and logo, your reviews, your promises.
3. **Ship your orders.** Each paid order is on Whop with the buyer's address. Ship it, then add the tracking number to the payment so the buyer can follow it at Track your order.
4. **Every Friday:** add the new pieces, hide the sold ones from last week.

Nothing to switch on: checkout takes payments as soon as the store is deployed. Your owner page is `https://<your-store>.whop.site/admin` (sign in with the Whop account that owns the business): every order with its address and tracking.

## Making it yours

- **Colors:** `src/blueprint/theme.css`. Every color the store draws with is a `--color-*` variable in its palette block (paper, ink, the cobalt accent, then the rack's chrome rail, hang tag and shadows); the pages only use `var(--color-*)`.
- **Name and contact:** `src/blueprint/brand.ts`. The store's name (empty shows your Whop business's name), the support email buyers write to, and the few colors code needs as plain values (the checkout's accent and the checkout header's logo).
- **Prices and plans come from Whop:** each piece's price is its plan on your Whop business, read at runtime, so change a price on Whop, never in this folder.

The rack's own styles and its words are in `src/shop/ui/Rack.tsx` and `src/custom/shop.config.ts`. The motion lives in `src/shop/ui/rack-engine.ts`.

## Photos

The store ships with ten starter sample catalog items photographed on one walnut hanger so you can preview the rack layout. Replace these sample items with your own inventory before taking live orders.
