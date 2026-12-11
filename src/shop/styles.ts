// The storefront's stylesheet: one minimal look in Geist on white, scoped
// to the `.dc` root. Colors are the tokens at the top, which read the
// palette in src/blueprint/theme.css; change them there.
// Every hover and slide respects a device's "reduce motion" setting.

// The store's two fonts, Archivo (variable width and weight) and Climate
// Crisis (the name in the logo), served from the store itself
// (public/fonts/, SIL Open Font License, OFL.txt there): no stylesheet from
// another site to wait for before the first paint. Latin and Latin
// Extended; the latin files are preloaded (src/routes/__root.tsx).
export const FONT_PRELOADS = ["/fonts/archivo-latin.woff2", "/fonts/climate-crisis-latin.woff2"];

const LATIN = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const LATIN_EXT = "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF";

const FONT_FACES = `
@font-face { font-family: 'Archivo'; font-style: normal; font-weight: 100 900; font-stretch: 62% 125%; font-display: swap; src: url(/fonts/archivo-latin-ext.woff2) format('woff2'); unicode-range: ${LATIN_EXT}; }
@font-face { font-family: 'Archivo'; font-style: normal; font-weight: 100 900; font-stretch: 62% 125%; font-display: swap; src: url(/fonts/archivo-latin.woff2) format('woff2'); unicode-range: ${LATIN}; }
@font-face { font-family: 'Climate Crisis'; font-style: normal; font-weight: 400; font-display: swap; src: url(/fonts/climate-crisis-latin-ext.woff2) format('woff2'); unicode-range: ${LATIN_EXT}; }
@font-face { font-family: 'Climate Crisis'; font-style: normal; font-weight: 400; font-display: swap; src: url(/fonts/climate-crisis-latin.woff2) format('woff2'); unicode-range: ${LATIN}; }
`;

export const SHOP_STYLES = `${FONT_FACES}
.dc {
	--ink: var(--color-fg); --body: var(--color-body); --muted: var(--color-muted); --faint: var(--color-faint);
	--soft: var(--color-surface); --line: var(--color-border); --chip: var(--color-chip); --paper: var(--color-bg); --warm: var(--color-surface);
	--accent: var(--color-accent); --accent-ink: var(--color-accent-fg);
	--display: 'Climate Crisis', 'Arial Black', 'Helvetica Neue', sans-serif;
	--pad: max(16px, env(safe-area-inset-left, 0px)); --ease: cubic-bezier(.2, .7, .2, 1);
	font-family: 'Archivo', 'Helvetica Neue', Arial, sans-serif; font-weight: 400;
	color: var(--ink); background: var(--paper); -webkit-font-smoothing: antialiased;
}
.dc *, .dc *::before, .dc *::after { box-sizing: border-box; }
.dc a { color: inherit; text-decoration: none; }
.dc button, .dc input { font: inherit; color: inherit; }
.dc button { cursor: pointer; }
.dc img { display: block; max-width: 100%; }
.dc :focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.dc h1, .dc h2, .dc h3, .dc p { margin: 0; }
.m-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.m-muted { color: var(--muted); }
.m-wrap { padding-inline: var(--pad); }
.m-cap { font-size: 12px; letter-spacing: .14em; text-transform: uppercase; color: var(--muted); }
.m-h2 { font-size: clamp(30px, 3vw, 44px); font-weight: 400; letter-spacing: -.03em; line-height: 1.05; }
.m-h2-lg { font-size: clamp(36px, 3.6vw, 56px); font-weight: 500; letter-spacing: -.035em; line-height: 1; }
.m-under { font-size: 14px; border-bottom: 1px solid var(--ink); padding-bottom: 2px; }
.m-under:hover { color: var(--muted); border-color: var(--muted); }

/* Buttons */
.m-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 52px; padding: 0 26px; border: 1px solid var(--ink); background: var(--ink); color: var(--paper) !important; font-size: 14px; transition: background-color .3s ease, color .3s ease, border-color .3s ease; }
.m-btn:hover { background: var(--color-ink-soft); border-color: var(--color-ink-soft); }
.m-btn-line { background: transparent; color: var(--ink) !important; }
.m-btn-line:hover { background: var(--ink); color: var(--paper) !important; }
.m-btn-light { background: var(--paper); border-color: var(--paper); color: var(--ink) !important; }
.m-btn-light:hover { background: var(--soft); border-color: var(--soft); }
.m-btn-block { width: 100%; }
.m-btn:disabled { cursor: default; background: var(--soft); border-color: var(--soft); color: var(--muted) !important; }
.m-go { display: inline-block; transition: transform .35s ease; }
.m-btn:hover .m-go, .m-cat:hover .m-go { transform: translateX(4px); }

/* Announcement bar and header */
.m-bar { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px 40px; padding: 10px 16px; background: var(--ink); color: var(--paper); font-size: 12px; letter-spacing: .06em; }
.m-head { position: sticky; top: 0; z-index: 30; background: var(--paper); border-bottom: 1px solid var(--line); }
.m-head-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: center; gap: 16px; padding: 12px var(--pad); }
.m-nav { display: flex; flex-wrap: wrap; gap: 6px 26px; font-size: 13px; }
.m-nav a:hover { color: var(--muted); }
.m-brand { justify-self: center; font-size: 23px; font-weight: 400; letter-spacing: .04em; white-space: nowrap; }
.m-lockup { display: inline-flex; align-items: center; gap: .45em; }
.m-mark { width: 1.3em; height: 1.3em; flex: none; }
.m-actions { justify-self: end; display: flex; align-items: center; gap: 2px; }
.m-icon { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; }
.m-icon:hover { color: var(--muted); }
.m-bag-btn { display: inline-flex; align-items: center; height: 44px; padding: 0 8px; border: 0; background: transparent; font-size: 13px; white-space: nowrap; }
.m-menu-btn { display: none; }
.m-search { display: flex; gap: 8px; padding: 0 var(--pad) 14px; }
.m-search input { flex: 1; height: 48px; padding: 0 16px; border: 1px solid var(--chip); background: transparent; font-size: 15px; }
.m-mobile-nav { display: none; }
@media (max-width: 1080px) {
	.m-head-row { grid-template-columns: auto minmax(0, 1fr) auto; gap: 8px; }
	.m-nav { display: none; }
	.m-menu-btn { display: inline-flex; }
	.m-brand { font-size: 20px; }
	.m-mobile-nav { display: flex; flex-direction: column; padding: 4px var(--pad) 16px; border-top: 1px solid var(--line); }
	.m-mobile-nav a { padding: 12px 0; font-size: 16px; border-bottom: 1px solid var(--soft); }
	.m-hide-sm { display: none; }
}
@media (max-width: 480px) {
	.m-brand { font-size: 18px; }
	.m-actions .m-icon { width: 40px; }
}

/* Hero: the words sit on a solid panel, never on the photo itself */
.m-hero { position: relative; min-height: clamp(560px, 82vh, 820px); background: var(--warm); overflow: hidden; }
.m-hero > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 60% 50%; }
.m-hero-panel { position: absolute; left: var(--pad); bottom: var(--pad); max-width: calc(100% - 2 * var(--pad)); background: var(--paper); padding: clamp(24px, 3vw, 40px); display: flex; flex-direction: column; gap: 18px; }
.m-hero h1 { font-size: clamp(40px, 4.4vw, 64px); line-height: 1; font-weight: 500; letter-spacing: -.035em; white-space: nowrap; }
.m-hero p { font-size: 16px; line-height: 1.55; color: var(--body); }
.m-row { display: flex; flex-wrap: wrap; gap: 10px; }
@media (max-width: 640px) {
	.m-hero { min-height: 0; display: flex; flex-direction: column; background: var(--paper); }
	.m-hero > img { position: static; height: auto; aspect-ratio: 4 / 5; }
	.m-hero-panel { position: static; max-width: none; padding: 28px var(--pad) 8px; }
	.m-hero h1 { white-space: normal; }
}

/* Sections */
.m-sec { padding: 72px var(--pad) 24px; display: flex; flex-direction: column; gap: 24px; }
.m-sec-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 12px; }
.m-tabs { display: flex; gap: 20px; font-size: 14px; }
.m-tab { padding: 8px 0 2px; border: 0; border-bottom: 1px solid transparent; background: transparent; color: var(--muted); }
.m-tab[aria-pressed="true"] { color: var(--ink); border-color: var(--ink); }

/* Category tiles */
.m-cats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr)); gap: 12px; }
.m-cat { position: relative; display: block; aspect-ratio: 4 / 5; overflow: hidden; background: var(--soft); }
.m-cat img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .7s var(--ease); }
.m-cat:hover img { transform: scale(1.06); }
.m-cat-dim { position: absolute; inset: 0; background: var(--color-dim); opacity: 0; transition: opacity .6s ease; }
.m-cat:hover .m-cat-dim { opacity: 1; }
.m-cat-label { position: absolute; left: 14px; right: 14px; bottom: 14px; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 14px 16px; background: var(--paper); font-size: 15px; transform: translateY(10px); transition: transform .6s var(--ease); }
.m-cat:hover .m-cat-label, .m-cat:focus-visible .m-cat-label { transform: none; }
.m-cat-label small { display: flex; gap: 10px; align-items: center; color: var(--muted); font-size: 14px; }
@media (max-width: 640px) { .m-cats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; } .m-cat-label { left: 8px; right: 8px; bottom: 8px; padding: 10px 12px; font-size: 14px; transform: none; } .m-cat-label small { display: none; } }

/* Product cards */
.m-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 32px 12px; }
@media (max-width: 1100px) { .m-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 800px) { .m-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 8px; } }
.m-card { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.m-card-photo { position: relative; display: block; aspect-ratio: 3 / 4; overflow: hidden; background: var(--soft); }
.m-card-photo img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.m-card-photo .m-a { transition: transform .7s var(--ease); }
.m-card:hover .m-a { transform: scale(1.04); }
.m-card-photo .m-b { opacity: 0; transition: opacity .35s ease; }
.m-card:hover .m-b { opacity: 1; }
.m-badge { position: absolute; left: 10px; top: 10px; padding: 5px 9px; background: var(--paper); font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
.m-qa { position: absolute; left: 10px; right: 10px; bottom: 10px; display: flex; flex-direction: column; gap: 10px; padding: 12px; background: var(--color-veil-96); opacity: 0; transform: translateY(6px); transition: opacity .25s ease, transform .25s ease; }
.m-card:hover .m-qa, .m-qa:focus-within { opacity: 1; transform: none; }
.m-qa-title { display: flex; justify-content: space-between; font-size: 12px; letter-spacing: .06em; }
.m-qa-sizes { display: grid; grid-template-columns: repeat(auto-fit, minmax(36px, 1fr)); gap: 4px; }
.m-qa-sizes button { height: 36px; padding: 0; border: 1px solid var(--chip); background: transparent; font-size: 13px; transition: background-color .2s ease, color .2s ease, border-color .2s ease; }
.m-qa-sizes button:hover:not(:disabled) { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.m-qa-sizes button:disabled { color: var(--faint); text-decoration: line-through; cursor: default; }
@media (hover: none) { .m-qa { display: none; } }
.m-card-row { display: flex; justify-content: space-between; gap: 10px; font-size: 15px; }
.m-card-row a:hover { color: var(--muted); }
.m-card-line { font-size: 13px; color: var(--muted); }
.m-dots { display: flex; align-items: center; gap: 2px; font-size: 13px; color: var(--muted); }
.m-dot { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%; background: transparent; }
.m-dot span { width: 13px; height: 13px; border-radius: 50%; box-shadow: inset 0 0 0 1px var(--color-ring); }
.m-dot[aria-pressed="true"] span { box-shadow: 0 0 0 2px var(--paper), 0 0 0 3px var(--ink); }
@media (max-width: 640px) { .m-card-row { flex-direction: column; gap: 2px; font-size: 14px; } }

/* Make it a set */
.m-set { display: flex; flex-wrap: wrap; margin-top: 72px; background: var(--soft); }
.m-set-photo { flex: 1 1 560px; position: relative; min-height: 560px; }
.m-set-photo img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.m-set-copy { flex: 1 1 460px; min-width: 0; padding: clamp(32px, 4vw, 64px); display: flex; flex-direction: column; justify-content: center; gap: 24px; }
.m-set-copy p { font-size: 16px; line-height: 1.55; color: var(--body); max-width: 440px; }
.m-set-box { display: flex; flex-direction: column; gap: 12px; padding: 18px; background: var(--paper); }
.m-set-line { display: flex; align-items: center; gap: 14px; font-size: 15px; }
.m-set-line > span:nth-child(2) { flex: 1; }
.m-thumb { position: relative; flex: none; width: 56px; height: 70px; overflow: hidden; background: var(--soft); }
.m-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 30%; }
.m-set-total { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 15px; }
.m-was { color: var(--muted); text-decoration: line-through; margin-right: 8px; }
@media (max-width: 640px) { .m-set-photo { min-height: 0; aspect-ratio: 4 / 3; flex-basis: 100%; } }

/* Fabrics, reviews, on you */
.m-fabrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr)); gap: 32px 40px; padding: 80px var(--pad); border-bottom: 1px solid var(--line); }
.m-fabric { display: flex; flex-direction: column; gap: 10px; padding-top: 18px; border-top: 1px solid var(--ink); }
.m-fabric b { font-size: 26px; font-weight: 400; letter-spacing: -.02em; }
.m-fabric p { font-size: 15px; line-height: 1.55; color: var(--body); }
.m-stars { display: inline-flex; gap: 2px; }
.m-rating { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 15px; }
.m-reviews { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); gap: 16px; }
.m-review { display: flex; flex-direction: column; gap: 14px; padding: 26px; background: var(--soft); }
.m-review h3 { font-size: 18px; font-weight: 400; letter-spacing: -.01em; }
.m-review p { font-size: 15px; line-height: 1.55; color: var(--color-ink-soft); }
.m-review footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-top: auto; padding-top: 12px; border-top: 1px solid var(--color-rule); font-size: 13px; color: var(--muted); }
.m-ugc { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(160px, 100%), 1fr)); gap: 8px; }
.m-ugc a { position: relative; display: block; aspect-ratio: 1; overflow: hidden; background: var(--soft); }
.m-ugc img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 50% 30%; transition: transform .7s var(--ease); }
.m-ugc a:hover img { transform: scale(1.05); }
.m-ugc span { position: absolute; left: 10px; bottom: 10px; padding: 5px 9px; background: var(--color-veil-94); font-size: 12px; }

/* Email signup */
.m-signup { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 28px 48px; padding: 72px var(--pad); background: var(--ink); color: var(--paper); }
.m-signup-copy { display: flex; flex-direction: column; gap: 10px; max-width: 520px; }
.m-signup-copy span, .m-signup-note { font-size: 15px; line-height: 1.5; color: var(--color-signup-muted); }
.m-signup form, .m-signup-done { flex: 0 1 480px; display: flex; flex-wrap: wrap; gap: 8px; }
.m-signup-done { flex-direction: column; gap: 10px; }
.m-signup input { flex: 1 1 240px; height: 52px; padding: 0 16px; border: 1px solid var(--color-signup-field); background: transparent; color: var(--paper); font-size: 15px; }
.m-signup input::placeholder { color: var(--color-signup-hint); }
.m-code { flex: 1; display: flex; align-items: center; height: 52px; padding: 0 20px; border: 1px solid var(--color-on-accent-60); border-radius: 999px; font-size: 16px; font-weight: 600; }
.m-signup-note { font-size: 12px; }

/* Footer */
.m-foot { display: flex; flex-direction: column; gap: 48px; padding: 56px var(--pad) 32px; }
.m-foot-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr)); gap: 32px; }
.m-foot-col { display: flex; flex-direction: column; gap: 10px; font-size: 14px; }
.m-foot-col a:hover { color: var(--muted); }
.m-foot-brand { display: flex; flex-direction: column; gap: 14px; }
.m-foot-brand b { font-size: 20px; font-weight: 400; letter-spacing: .04em; }
.m-foot-brand p { font-size: 14px; line-height: 1.55; color: var(--muted); max-width: 260px; }
.m-foot-base { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 16px; padding-top: 20px; border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); }
.m-foot-base nav { display: flex; flex-wrap: wrap; gap: 6px 18px; }
.m-foot-base a:hover { color: var(--ink); }
.m-pays { display: flex; flex-wrap: wrap; gap: 6px; }
.m-pays span { padding: 4px 9px; border: 1px solid var(--color-rule); font-size: 12px; color: var(--body); }

/* Shop page */
.m-crumbs { max-width: calc(1208px + 2 * var(--pad)); margin-inline: auto; padding: 16px var(--pad); font-size: 13px; color: var(--muted); }
.m-crumbs a:hover { color: var(--ink); }
.m-shop-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px; padding: 24px var(--pad) 20px; }
.m-shop-head h1 { font-size: clamp(36px, 4vw, 56px); font-weight: 400; letter-spacing: -.035em; line-height: 1; }
.m-filters { position: sticky; top: 69px; z-index: 5; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px 24px; padding: 12px var(--pad); background: var(--paper); border-block: 1px solid var(--line); }
.m-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.m-chip { min-height: 40px; padding: 0 16px; border: 1px solid var(--chip); background: transparent; font-size: 13px; transition: background-color .2s ease, color .2s ease, border-color .2s ease; }
.m-chip:hover { border-color: var(--ink); }
.m-chip[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.m-set-note { margin: 20px var(--pad) 0; padding: 16px 18px; background: var(--soft); font-size: 14px; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
.m-empty { padding: 48px var(--pad); font-size: 15px; color: var(--muted); }

/* Product page */
.m-pdp { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 32px 48px; max-width: calc(1208px + 2 * var(--pad)); margin-inline: auto; padding: 0 var(--pad) 80px; }
.m-pdp-home { padding-top: 40px; }
@media (max-width: 760px) { .m-pdp-home { padding-top: 0; } }
.m-gallery { flex: 1 1 560px; max-width: 640px; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.m-gallery-main { position: relative; aspect-ratio: 4 / 5; overflow: hidden; background: var(--soft); }
.m-gallery-main img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.m-gallery-thumbs { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.m-gallery-thumbs button { position: relative; aspect-ratio: 3 / 4; padding: 0; border: 0; background: var(--soft); overflow: hidden; outline: 1px solid transparent; outline-offset: 2px; transition: outline-color .2s ease; }
.m-gallery-thumbs button[aria-pressed="true"] { outline-color: var(--ink); }
.m-gallery-thumbs button:hover img { transform: scale(1.04); }
.m-gallery-thumbs img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; transition: transform .5s var(--ease); }
@media (max-width: 760px) {
	.m-gallery { max-width: none; margin-inline: calc(var(--pad) * -1); }
	.m-gallery-thumbs { display: flex; overflow-x: auto; padding: 2px var(--pad); scrollbar-width: none; }
	.m-gallery-thumbs button { flex: 0 0 64px; }
}
.m-buy { flex: 1 1 380px; max-width: 520px; min-width: 0; display: flex; flex-direction: column; gap: 24px; position: sticky; top: 88px; }
@media (max-width: 1000px) { .m-buy { position: static; } }
.m-buy h1 { font-size: 40px; font-weight: 400; letter-spacing: -.03em; line-height: 1; }
.m-line { font-size: 15px; line-height: 1.55; color: var(--body); max-width: 460px; }
.m-buy-top { display: flex; flex-direction: column; gap: 10px; }
.m-price-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; }
.m-price { font-size: 20px; }
.m-pick { display: flex; flex-direction: column; gap: 10px; }
.m-pick-head { display: flex; justify-content: space-between; align-items: center; font-size: 13px; }
.m-pick-head button { padding: 10px 0; border: 0; border-bottom: 1px solid var(--ink); background: transparent; font-size: 13px; }
.m-swatches { display: flex; flex-wrap: wrap; gap: 8px; }
.m-swatch { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; box-shadow: 0 0 0 1px transparent; transition: box-shadow .2s ease; }
.m-swatch span { width: 32px; height: 32px; border-radius: 50%; box-shadow: inset 0 0 0 1px var(--color-ring); }
.m-swatch[aria-pressed="true"] { box-shadow: 0 0 0 1px var(--ink); }
.m-swatch[data-gone="true"] span { opacity: .35; }
.m-boxes { display: grid; grid-template-columns: repeat(auto-fit, minmax(56px, 1fr)); gap: 6px; }
.m-box { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 52px; padding: 6px; border: 1px solid var(--chip); background: transparent; transition: background-color .2s ease, color .2s ease, border-color .2s ease; }
.m-box:hover { border-color: var(--ink); }
.m-box small { font-size: 11px; opacity: .72; }
.m-box[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.m-box[data-gone="true"] { color: var(--faint); text-decoration: line-through; }
.m-box[data-gone="true"][aria-pressed="true"] { background: var(--soft); border-color: var(--ink); color: var(--muted); }
.m-lengths { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.m-lengths .m-box { min-height: 56px; }
.m-note { font-size: 13px; color: var(--muted); }
.m-guide { display: flex; flex-direction: column; gap: 12px; padding: 18px; background: var(--soft); font-size: 14px; font-variant-numeric: tabular-nums; }
.m-guide-row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; padding-top: 6px; border-top: 1px solid var(--color-rule); }
.m-guide-row.m-guide-labels { border: 0; padding: 0; color: var(--muted); font-size: 12px; }
.m-units { display: flex; gap: 4px; }
.m-units button { height: 32px; padding: 0 12px; border: 1px solid var(--ink); background: transparent; font-size: 12px; }
.m-units button[aria-pressed="true"] { background: var(--ink); color: var(--paper); }
.m-add { min-height: 58px; font-size: 15px; }
.m-pair { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--line); }
.m-pair-head b { display: block; font-size: 16px; font-weight: 500; }
.m-pair-head span { font-size: 13px; color: var(--muted); }
.m-pair-row { display: flex; gap: 12px; align-items: stretch; }
.m-pair-row .m-thumb { width: 64px; height: 80px; }
.m-pair-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.m-pair-name { display: flex; justify-content: space-between; gap: 8px; font-size: 14px; }
.m-pair-sizes { display: flex; gap: 4px; }
.m-pair-sizes button { flex: 1; min-width: 0; height: 34px; padding: 0; border: 1px solid var(--chip); background: transparent; font-size: 12px; }
.m-pair-sizes button[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.m-pair-sizes button:disabled { color: var(--faint); text-decoration: line-through; cursor: default; }
.m-pair-add { flex: none; min-height: 80px; padding: 0 14px; border: 1px solid var(--ink); background: transparent; font-size: 13px; transition: background-color .3s ease, color .3s ease; }
.m-pair-add:hover:not(:disabled) { background: var(--ink); color: var(--paper); }
.m-pair-add:disabled { border-color: var(--chip); color: var(--faint); cursor: default; }
.m-packs { display: flex; flex-direction: column; gap: 8px; }
.m-pack { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 52px; padding: 0 16px; border: 1px solid var(--chip); background: transparent; font-size: 14px; text-align: left; transition: border-color .2s ease; }
.m-pack:hover { border-color: var(--ink); }
.m-pack[aria-checked="true"] { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
.m-pack[data-gone="true"] { color: var(--faint); }
.m-pack-name { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.m-radio { width: 16px; height: 16px; border-radius: 50%; border: 1px solid var(--ink); flex: none; }
.m-pack[aria-checked="true"] .m-radio { box-shadow: inset 0 0 0 4px var(--paper); background: var(--ink); }
.m-points { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; font-size: 13px; color: var(--muted); }
.m-promises { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; font-size: 13px; color: var(--body); }
.m-promises li { display: flex; gap: 10px; align-items: center; }
.m-promises li::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--ink); }
.m-details { display: flex; flex-direction: column; font-size: 14px; border-top: 1px solid var(--line); }
.m-details details { border-bottom: 1px solid var(--line); }
.m-details summary { display: flex; justify-content: space-between; padding: 16px 0; cursor: pointer; list-style: none; }
.m-details summary::-webkit-details-marker { display: none; }
.m-details summary::after { content: "+"; font-size: 18px; line-height: 1; transition: transform .3s ease; }
.m-details details[open] summary::after { transform: rotate(45deg); }
.m-details p { padding: 0 0 16px; color: var(--color-details); line-height: 1.55; }

/* The bag */
.m-scrim { position: fixed; inset: 0; z-index: 60; display: flex; justify-content: flex-end; background: var(--color-scrim); animation: m-fade .25s ease; }
.m-bag { display: flex; flex-direction: column; width: min(440px, 100%); height: 100%; background: var(--paper); box-shadow: -24px 0 48px var(--color-bag-shadow); animation: m-slide .35s var(--ease); }
@keyframes m-fade { from { opacity: 0; } }
@keyframes m-slide { from { transform: translateX(32px); opacity: .4; } }
.m-bag-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px 14px 24px; border-bottom: 1px solid var(--line); font-size: 18px; }
.m-bag-strip { display: flex; flex-direction: column; gap: 8px; padding: 14px 24px; border-bottom: 1px solid var(--line); font-size: 14px; }
.m-meter { height: 3px; background: var(--line); }
.m-meter span { display: block; height: 3px; background: var(--ink); transition: width .5s var(--ease); }
.m-bag-lines { flex: 1; overflow-y: auto; padding: 8px 24px; }
.m-bag-line { display: flex; gap: 14px; padding: 16px 0; border-bottom: 1px solid var(--color-bag-rule); }
.m-bag-line .m-thumb { width: 84px; height: 108px; }
.m-bag-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.m-bag-name { display: flex; justify-content: space-between; gap: 8px; font-size: 15px; }
.m-bag-meta { font-size: 13px; color: var(--muted); }
.m-bag-row { display: flex; justify-content: space-between; align-items: center; margin-top: auto; }
.m-qty { display: inline-flex; align-items: center; border: 1px solid var(--chip); }
.m-qty button { width: 36px; height: 36px; padding: 0; border: 0; background: transparent; font-size: 16px; }
.m-qty button:disabled { opacity: .35; cursor: default; }
.m-qty span { min-width: 24px; text-align: center; font-size: 14px; }
.m-remove { padding: 8px 0; border: 0; background: transparent; font-size: 13px; color: var(--muted); text-decoration: underline; text-underline-offset: 3px; }
.m-suggest { display: flex; gap: 12px; align-items: center; margin: 16px 0; padding: 14px; background: var(--soft); }
.m-suggest .m-thumb { background: var(--color-thumb); }
.m-suggest-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
.m-suggest-copy span:last-child { font-size: 13px; color: var(--muted); }
.m-suggest button, .m-suggest a { flex: none; display: inline-flex; align-items: center; height: 40px; padding: 0 14px; border: 1px solid var(--ink); background: var(--paper); font-size: 13px; }
.m-bag-foot { display: flex; flex-direction: column; gap: 10px; padding: 18px 24px calc(24px + env(safe-area-inset-bottom)); border-top: 1px solid var(--line); }
.m-sum { display: flex; justify-content: space-between; font-size: 14px; }
.m-sum-total { font-size: 16px; }
.m-bag-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; padding: 40px 0; font-size: 16px; }

/* The rack's look on every page: small wide caps, pill buttons, cobalt */
.dc { font-stretch: 100%; }
.m-head { background: var(--paper); border-bottom: 0; }
.m-head-row { padding: 18px var(--pad) 10px; }
/* The header's first line sits as far from the left edge as from the top,
   measured to its ink: 32px for the links, 35px for the menu icon. */
.m-nav { padding-left: 15px; }
/* The phone menu's links start under the menu's X, 37px in. */
.m-mobile-nav { padding-left: calc(var(--pad) + 20px); }
.m-nav, .m-mobile-nav { font-size: 11px; letter-spacing: .14em; text-transform: uppercase; font-weight: 500; font-stretch: 112%; gap: 6px 22px; }
.m-nav a:hover { color: var(--accent); }
.dc .m-brand { color: var(--accent); font-size: 15px; letter-spacing: 0; }
.m-lockup { gap: 9px; }
.m-lockup > span { font-family: var(--display); font-weight: 400; line-height: .86; letter-spacing: -.01em; white-space: pre-line; text-align: left; }
.m-mark { width: 30px; height: 30px; }
.dc .m-bag-btn { height: 34px; padding: 0 16px; border: 1px solid var(--ink); border-radius: 999px; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; font-weight: 500; font-stretch: 112%; transition: background .25s, color .25s; }
.dc .m-bag-btn:hover { background: var(--ink); color: var(--paper); }
.m-btn { border-radius: 999px; min-height: 48px; font-size: 15px; font-weight: 600; background: var(--accent); border-color: var(--accent); color: var(--accent-ink) !important; }
.m-btn:hover { background: var(--ink); border-color: var(--ink); }
.m-btn-line { background: transparent; border-color: var(--ink); color: var(--ink) !important; }
.m-btn-light { background: var(--ink); border-color: var(--ink); color: var(--paper) !important; }
.m-h2 { font-weight: 800; font-stretch: 125%; text-transform: uppercase; letter-spacing: -.02em; font-size: clamp(26px, 3vw, 44px); line-height: .95; }
.m-cap { font-size: 11px; font-stretch: 112%; }
.m-bag { background: var(--paper); }
.m-bag-head { font-size: 16px; font-weight: 600; }
.m-bag-line { border-bottom-color: var(--line); }
.m-bag-line .m-thumb { background: var(--soft); border-radius: 4px; }
.m-bag-line .m-thumb img { object-fit: contain; padding: 6px; }
.m-bag-name { font-size: 15px; font-weight: 600; }
.m-one { font-size: 13px; color: var(--muted); }
.m-foot { border-top: 1px solid var(--line); gap: 28px; padding-block: 40px 28px; }
.m-foot-links { display: flex; flex-wrap: wrap; gap: 10px 24px; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; font-stretch: 112%; }
.m-foot-links a:hover { color: var(--accent); }
.m-signup { background: var(--accent); color: var(--accent-ink); }
.m-signup .m-btn-light { background: var(--ink); border-color: var(--ink); color: var(--color-accent-fg) !important; }
.m-signup .m-btn-light:hover { background: var(--color-accent-fg); border-color: var(--color-accent-fg); color: var(--ink) !important; }
.m-signup-copy span, .m-signup-note { color: var(--color-on-accent-82); }
.m-signup input { border: 1px solid var(--color-on-accent-70); border-radius: 999px; background: transparent; color: var(--color-accent-fg); padding: 0 20px; font-family: inherit; }
.m-signup input::placeholder { color: var(--color-on-accent-75); }
.m-review { border-radius: 4px; }
.m-review footer { border-top-color: var(--line); }
@media (max-width: 1080px) { .dc .m-brand { font-size: 12px; } .m-mark { width: 24px; height: 24px; } .m-menu-btn { margin-left: 5px; } }

/* A piece's Back (ui/Back.tsx): plain, in the body face. Its arrow and gap
   take 16px, so on the rack the arrow keeps the page's edge and the word
   lines up with the links above, 32px in. */
.m-back { display: inline-flex; align-items: center; gap: 4px; height: 34px; border-radius: 4px; font-size: 14px; color: var(--ink); transition: color .2s; }
.m-back svg { flex: none; width: 12px; height: 12px; }
.m-back:hover { color: var(--accent); }
.dc .m-back:focus-visible { outline: none; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 5px; }

@media (prefers-reduced-motion: reduce) {
	.dc *, .dc *::before, .dc *::after { transition: none !important; animation: none !important; }
}
`;
