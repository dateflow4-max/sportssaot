import { STORE_CONFIG } from "../store.config";
import { inkOn, themeFor } from "./theme";

// The home, policy and info pages' styles, scoped under `.sp` the way the
// kit scopes the checkout's under `.ck`. Colors, fonts and corners come from
// the theme store.config.ts names (theme.ts); `accent`, when a hex color,
// replaces the theme's own accent.

export function storeStyles(accent: string): string {
	const theme = themeFor(STORE_CONFIG.theme, accent);
	const fontSheet = theme.fontSheet ? `@import url("${theme.fontSheet}");\n` : "";
	return `${fontSheet}
.sp { --sp-accent: ${theme.accent}; --sp-accent-ink: ${inkOn(theme.accent)}; --sp-page: ${theme.page}; --sp-card: ${theme.card}; --sp-soft: ${theme.soft}; --sp-ink: ${theme.ink}; --sp-text: color-mix(in srgb, ${theme.ink} 86%, ${theme.page}); --sp-muted: ${theme.muted}; --sp-line: ${theme.line}; --sp-pill: ${theme.pill}; --sp-pill-ink: ${theme.pillInk}; --sp-bar: ${theme.bar}; --sp-bar-ink: ${theme.barInk}; --sp-star: ${theme.star}; --sp-alert: ${theme.alert}; --sp-display: ${theme.display}; --sp-display-weight: ${theme.displayWeight}; --sp-radius: ${theme.radius}px; background: var(--sp-page); color: var(--sp-ink); font-family: ${theme.body}; line-height: 1.5; overflow-x: clip; }
.sp a { color: inherit; }
.sp h1, .sp h2 { font-family: var(--sp-display); font-weight: var(--sp-display-weight); }
.sp-wrap { max-width: 1120px; margin: 0 auto; padding: 16px 16px 112px; }
@media (min-width: 900px) { .sp-wrap { padding-top: 32px; } }
.sp-narrow { max-width: 720px; }
.sp-eyebrow { margin: 0 0 6px; font-size: 12px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: var(--sp-accent); }

/* The announcement bar */
.sp-announce { position: relative; overflow: hidden; overflow: clip; background: var(--sp-bar); color: var(--sp-bar-ink); font-size: 13px; font-weight: 700; letter-spacing: 0.02em; }
.sp-announce ul { margin: 0; padding: 0; list-style: none; }
.sp-announce-still { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.sp-announce-move { display: flex; width: max-content; animation: sp-marquee 48s linear infinite; }
.sp-announce:hover .sp-announce-move, .sp-announce:focus-within .sp-announce-move, .sp-announce[data-paused] .sp-announce-move { animation-play-state: paused; }
.sp-announce-pause { position: absolute; top: 50%; right: 6px; display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: 1px solid currentColor; border-radius: 50%; background: var(--sp-bar); color: var(--sp-bar-ink); line-height: 0; cursor: pointer; transform: translateY(-50%); }
.sp-announce-pause:focus-visible { outline: 2px solid var(--sp-bar-ink); outline-offset: 2px; }
.sp-announce-run { display: flex; flex: none; padding: 9px 0 !important; }
.sp-announce-run li { display: flex; align-items: center; gap: 22px; padding-right: 22px; white-space: nowrap; }
.sp-announce-run li::after { content: ""; width: 5px; height: 5px; border-radius: 50%; background: currentColor; opacity: 0.55; }
@keyframes sp-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }
@media (prefers-reduced-motion: reduce) {
	.sp-announce-move, .sp-announce-pause { display: none; }
	.sp-announce-still { position: static; width: auto; height: auto; overflow: visible; clip-path: none; white-space: normal; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 22px; padding: 9px 16px !important; text-align: center; }
}
.sp-band { margin: 56px calc(50% - 50vw) 0; }
.sp-band .sp-announce { font-size: 15px; }
.sp-wave { display: block; width: 100%; height: 26px; fill: var(--sp-bar); }
.sp-wave-top { margin-bottom: -1px; }
.sp-wave-bottom { margin-top: -1px; transform: scaleY(-1); }
.sp-wave-line { display: block; width: 100%; height: 14px; margin: 48px 0 0; stroke: var(--sp-pill); opacity: 0.7; }
@media (min-width: 900px) { .sp-wave { height: 44px; } }

/* Gallery */
.sp-hero { display: grid; gap: 18px; }
@media (min-width: 900px) {
	.sp-hero { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 48px; align-items: start; }
	.sp-gallery { position: sticky; top: 24px; }
}
.sp-gallery { min-width: 0; }
.sp-stage { position: relative; }
.sp-track { display: flex; overflow-x: auto; overscroll-behavior-x: contain; scroll-snap-type: x mandatory; scrollbar-width: none; border-radius: var(--sp-radius); background: var(--sp-soft); }
.sp-track::-webkit-scrollbar { display: none; }
.sp-track:focus-visible { outline: 2px solid var(--sp-accent); outline-offset: 2px; }
.sp-slide { flex: 0 0 100%; aspect-ratio: 1 / 1; scroll-snap-align: start; scroll-snap-stop: always; }
.sp-slide img { display: block; width: 100%; height: 100%; object-fit: cover; user-select: none; -webkit-user-drag: none; }
.sp-gallery-empty { display: grid; place-items: center; color: var(--sp-muted); font-size: 14px; }
.sp-dots { display: flex; justify-content: center; gap: 2px; margin-top: 8px; }
.sp-dot { display: grid; place-items: center; width: 22px; height: 22px; padding: 0; border: 0; background: none; cursor: pointer; }
.sp-dot::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--sp-line); transition: width 0.2s ease; }
.sp-dot[aria-current="true"]::before { width: 18px; border-radius: 4px; background: var(--sp-ink); }
.sp-thumbs { display: none; }
@media (max-width: 899px) {
	.sp-gallery { margin: 0 -16px; }
	.sp-wrap > .sp-hero:first-child .sp-gallery { margin-top: -16px; }
	.sp-track { border-radius: 0; }
}
@media (min-width: 900px) {
	.sp-dots { display: none; }
	.sp-thumbs { display: flex; gap: 8px; margin-top: 10px; overflow-x: auto; padding-bottom: 4px; }
}
.sp-thumb { flex: 0 0 64px; height: 64px; padding: 0; overflow: hidden; border: 2px solid transparent; border-radius: calc(var(--sp-radius) - 2px); background: var(--sp-soft); cursor: pointer; }
.sp-thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.sp-thumb[aria-current="true"] { border-color: var(--sp-accent); }
@media (prefers-reduced-motion: reduce) { .sp-dot::before { transition: none; } }

/* Title, facts and price */
.sp-buy-col { min-width: 0; }
.sp-title { margin: 0; font-size: clamp(26px, 4vw, 34px); line-height: 1.12; letter-spacing: -0.01em; }
.sp-stars-row { display: inline-flex; align-items: center; gap: 8px; margin-top: 8px; color: var(--sp-muted); font-size: 14px; text-decoration: none; }
.sp-headline { margin: 8px 0 0; color: var(--sp-muted); font-size: 15px; }
.sp-highlights { display: grid; gap: 8px; margin: 24px 0 0; padding: 0; list-style: none; color: var(--sp-text); font-size: 15px; }
.sp-highlights li { position: relative; padding-left: 28px; }
.sp-highlights li::before { content: "\\2713"; position: absolute; top: 2px; left: 0; display: grid; place-items: center; width: 19px; height: 19px; border-radius: 50%; background: var(--sp-accent); color: var(--sp-accent-ink); font-size: 11px; font-weight: 900; line-height: 1; }
.sp-box { scroll-margin-top: 16px; }
.sp-price { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; margin: 14px 0 0; }
.sp-price-now { font-family: var(--sp-display); font-size: 28px; font-weight: 800; line-height: 1.1; }
.sp-price s { color: var(--sp-muted); font-size: 18px; }
.sp-save { align-self: center; padding: 3px 9px; border-radius: 999px; font-size: 13px; font-weight: 800; }
.sp-save { background: var(--sp-pill); color: var(--sp-pill-ink); }

/* Options and bundles */
.sp-option { margin: 18px 0 0; padding: 0; border: 0; min-width: 0; }
.sp-option legend { margin-bottom: 8px; padding: 0; font-size: 14px; font-weight: 700; }
.sp-option-value { color: var(--sp-muted); font-weight: 400; }
.sp-pills { display: flex; flex-wrap: wrap; gap: 8px; }
.sp-pill { min-height: 44px; padding: 0 16px; border: 1px solid var(--sp-line); border-radius: 999px; background: var(--sp-card); color: var(--sp-ink); font: inherit; font-size: 14px; cursor: pointer; }
.sp-pill[aria-pressed="true"] { border-color: var(--sp-accent); box-shadow: inset 0 0 0 1px var(--sp-accent); font-weight: 700; }
.sp-pill[data-out="true"] { color: var(--sp-muted); text-decoration: line-through; }
.sp-bundles { margin: 18px 0 0; padding: 0; border: 0; min-width: 0; }
.sp-bundles-title { float: left; display: flex; align-items: center; gap: 12px; width: 100%; margin: 0 0 10px; padding: 0; color: var(--sp-ink); font-size: 12px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; }
.sp-bundles-title::before, .sp-bundles-title::after { content: ""; flex: 1; height: 1px; background: var(--sp-line); }
.sp-bundles-title + * { clear: both; }
.sp-bundle-list { display: grid; gap: 10px; }
.sp-bundle { overflow: hidden; border: 1px solid var(--sp-line); border-radius: var(--sp-radius); background: var(--sp-soft); transition: border-color 0.15s ease, background-color 0.15s ease, box-shadow 0.15s ease; }
.sp-bundle[data-checked="true"] { border-color: var(--sp-accent); background: var(--sp-card); box-shadow: inset 0 0 0 1px var(--sp-accent); }
.sp-bundle[data-out="true"] .sp-bundle-pick { opacity: 0.55; }
.sp-bundle-pick { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 14px; width: 100%; min-height: 68px; padding: 12px 16px; border: 0; border-radius: var(--sp-radius); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.sp-bundle-pick:focus-visible { outline: 2px solid var(--sp-accent); outline-offset: -4px; }
.sp-radio { width: 20px; height: 20px; border: 2px solid var(--sp-muted); border-radius: 50%; background: var(--sp-card); }
.sp-bundle[data-checked="true"] .sp-radio { border: 6px solid var(--sp-accent); }
.sp-bundle-main { display: grid; gap: 2px; min-width: 0; }
.sp-bundle-name { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-family: var(--sp-display); font-size: 17px; font-weight: var(--sp-display-weight); line-height: 1.25; }
.sp-bundle-pill { padding: 2px 7px; border-radius: 6px; background: var(--sp-pill); color: var(--sp-pill-ink); font-family: inherit; font-size: 11px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
.sp-bundle-sub { color: var(--sp-muted); font-size: 13px; }
.sp-bundle[data-checked="true"] .sp-bundle-sub { color: var(--sp-text); }
.sp-bundle-price { display: grid; justify-items: end; font-size: 17px; font-weight: 800; line-height: 1.25; }
.sp-bundle-price s { color: var(--sp-muted); font-size: 13px; font-weight: 400; }
.sp-bundle-addon { border-top: 1px solid var(--sp-line); background: color-mix(in srgb, var(--sp-accent) 5%, var(--sp-card)); }
.sp-addon { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 8px 16px; font-size: 14px; cursor: pointer; }
.sp-addon[data-disabled="true"] { cursor: not-allowed; opacity: 0.6; }
.sp-addon input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--sp-accent); cursor: inherit; }
.sp-addon img { flex: none; width: 32px; height: 32px; border-radius: 6px; object-fit: cover; background: var(--sp-card); }
.sp-addon-text { display: grid; flex: 1; min-width: 0; }
.sp-addon-name { font-weight: 600; }
.sp-addon-note { color: var(--sp-muted); font-size: 13px; line-height: 1.35; }
.sp-addon-price { flex: none; font-weight: 800; }
.sp-addon-alone { overflow: hidden; margin-top: 16px; border: 1px solid var(--sp-line); border-radius: var(--sp-radius); }
.sp-total { margin: 12px 0 0; font-size: 15px; }
.sp-low { margin: 14px 0 0; color: var(--sp-alert); font-size: 14px; font-weight: 700; }
.sp-unavailable { margin: 14px 0 0; color: var(--sp-muted); }

/* Buy */
.sp-actions { margin-top: 16px; }
.sp-buy { display: block; width: 100%; min-height: 58px; padding: 0 20px; border: 0; border-radius: var(--sp-radius); background: var(--sp-accent); color: var(--sp-accent-ink); font-family: var(--sp-display); font-size: 18px; font-weight: 900; letter-spacing: 0.08em; text-transform: uppercase; cursor: pointer; box-shadow: 0 2px 0 var(--color-buy-shadow); }
.sp-buy:hover:not(:disabled) { filter: brightness(1.15); }
.sp-buy:focus-visible { outline: 3px solid var(--sp-accent); outline-offset: 3px; }
.sp-buy:disabled { cursor: not-allowed; opacity: 0.55; }
.sp-trust { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 6px 12px; margin-top: 12px; }
.sp-cards { display: flex; gap: 6px; margin: 0; padding: 0; list-style: none; }
.sp-cards svg { display: block; }
.sp-secure { margin: 0; color: var(--sp-muted); font-size: 12px; }
.sp-button { min-height: 52px; padding: 0 20px; border: 1px solid var(--sp-ink); border-radius: var(--sp-radius); background: var(--sp-card); color: var(--sp-ink); font: inherit; font-size: 16px; font-weight: 700; cursor: pointer; }
.sp-button-primary { border-color: var(--sp-accent); background: var(--sp-accent); color: var(--sp-accent-ink); font-family: var(--sp-display); letter-spacing: 0.04em; text-transform: uppercase; }
.sp-button:disabled { cursor: not-allowed; opacity: 0.5; }

/* Questions */
.sp-faq { margin-top: 28px; }
.sp-faq-title { margin: 0 0 4px; color: var(--sp-muted); font-family: inherit !important; font-size: 12px; font-weight: 800 !important; letter-spacing: 0.1em; text-transform: uppercase; }
.sp-faq details { border-bottom: 1px solid var(--sp-line); }
.sp-faq details:first-of-type { border-top: 1px solid var(--sp-line); }
.sp-faq summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 0; font-weight: 700; cursor: pointer; list-style: none; }
.sp-faq summary::-webkit-details-marker { display: none; }
.sp-faq summary:focus-visible { outline: 2px solid var(--sp-accent); outline-offset: 2px; }
.sp-faq-mark { position: relative; flex: none; width: 14px; height: 14px; }
.sp-faq-mark::before, .sp-faq-mark::after { content: ""; position: absolute; top: 6px; left: 0; width: 14px; height: 2px; border-radius: 1px; background: currentColor; transition: transform 0.2s ease; }
.sp-faq-mark::after { transform: rotate(90deg); }
.sp-faq details[open] .sp-faq-mark::after { transform: rotate(0deg); }
.sp-faq p { margin: 0 0 14px; color: var(--sp-text); }
@media (prefers-reduced-motion: reduce) { .sp-faq-mark::before, .sp-faq-mark::after, .sp-bundle { transition: none; } }

/* Sections below */
.sp-section { margin-top: 48px; }
.sp-section h2 { margin: 0 0 12px; font-size: 24px; line-height: 1.2; }
.sp-text { color: var(--sp-text); white-space: pre-line; }
.sp-media { display: grid; gap: 18px; align-items: center; margin-top: 48px; }
@media (min-width: 900px) { .sp-media { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 48px; } }
.sp-media-frame { overflow: hidden; aspect-ratio: 4 / 3; border-radius: var(--sp-radius); background: var(--sp-soft); }
.sp-media-frame img, .sp-media-frame video { display: block; width: 100%; height: 100%; object-fit: cover; }
.sp-media-text h2 { margin: 0; font-size: clamp(24px, 3.4vw, 34px); line-height: 1.15; }
.sp-media-text p { margin: 10px 0 0; color: var(--sp-muted); font-size: 16px; }
.sp-media-text .sp-button { margin-top: 18px; min-width: 220px; }
@media (max-width: 899px) {
	.sp-media-frame { margin: 0 -16px; border-radius: 0; }
	.sp-media-text { text-align: center; }
	.sp-media-text .sp-button { width: 100%; }
}
.sp-guarantee { padding: 20px; border-radius: var(--sp-radius); background: var(--sp-soft); }
.sp-guarantee h2 { font-size: 19px; }
.sp-guarantee p { margin: 0; color: var(--sp-text); }

/* Reviews */
.sp-reviews-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.sp-reviews-summary p { margin: 0; }
.sp-stars { position: relative; display: inline-block; color: var(--sp-line); font-size: 20px; line-height: 1; letter-spacing: 2px; white-space: nowrap; }
.sp-stars-small { font-size: 15px; letter-spacing: 1px; }
.sp-stars-full { position: absolute; top: 0; left: 0; overflow: hidden; color: var(--sp-star); }
.sp-review-list { margin: 16px 0 0; padding: 0; list-style: none; }
.sp-review { padding: 18px 0; border-top: 1px solid var(--sp-line); }
.sp-review-head { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
.sp-avatar { display: grid; flex: none; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: var(--sp-soft); color: var(--sp-ink); font-size: 13px; font-weight: 800; }
.sp-review-who { display: grid; font-size: 14px; }
.sp-review-who span { color: var(--sp-muted); font-size: 12px; }
.sp-review h3 { margin: 8px 0 0; font-size: 16px; }
.sp-review p { margin: 6px 0 0; color: var(--sp-text); white-space: pre-line; overflow-wrap: anywhere; }
.sp-load-more { display: block; min-width: 200px; margin: 16px auto 0; }

/* The mobile buy bar */
.sp-bar { position: fixed; right: 0; bottom: 0; left: 0; z-index: 40; display: none; align-items: center; gap: 12px; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); border-top: 1px solid var(--sp-line); background: var(--sp-card); transform: translateY(110%); transition: transform 0.2s ease; }
.sp-bar-on { transform: none; }
@media (max-width: 899px) { .sp-bar { display: flex; } body:has(.sp-bar) { padding-bottom: 72px; } }
@media (prefers-reduced-motion: reduce) { .sp-bar { transition: none; } }
.sp-bar-text { flex: 1; min-width: 0; }
.sp-bar-title { overflow: hidden; font-size: 13px; text-overflow: ellipsis; white-space: nowrap; }
.sp-bar-price { font-weight: 800; }
.sp-bar .sp-buy { flex: none; width: auto; min-height: 48px; padding: 0 22px; font-size: 15px; }

/* Policy and info pages */
.sp-doc h1 { margin: 0 0 16px; font-size: clamp(26px, 4vw, 34px); line-height: 1.2; }
.sp-doc h2 { margin: 28px 0 8px; font-size: 18px; }
.sp-doc p, .sp-doc li { color: var(--sp-text); }
.sp-doc dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px 16px; margin: 0; }
.sp-doc dt { color: var(--sp-muted); }
.sp-doc dd { margin: 0; overflow-wrap: anywhere; }
.sp-doc-text { padding: 20px; border: 1px solid var(--sp-line); border-radius: var(--sp-radius); white-space: pre-wrap; overflow-wrap: anywhere; color: var(--sp-text); }
.sp-note { color: var(--sp-muted); font-size: 14px; }
.sp-alert { color: var(--sp-alert); }
.sp-link-button { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
`;
}
