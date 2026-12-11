// The owner hub's styles, scoped under `.ad` so they can't reach the store's
// pages. Light only, like the rest of the store.
export const ADMIN_STYLES = `
.ad { --ad-ink: var(--color-admin-ink); --ad-muted: var(--color-admin-muted); --ad-line: var(--color-admin-line); --ad-soft: var(--color-admin-soft); --ad-accent: var(--color-admin-ink); --ad-alert: var(--color-alert); --ad-good: var(--color-good); background: var(--color-page); color: var(--ad-ink); font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height: 1.5; }
.ad a { color: inherit; }
.ad-wrap { max-width: 960px; margin: 0 auto; padding: 24px 16px 64px; }
.ad-top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 16px; margin-bottom: 20px; }
.ad-top h1 { margin: 0; font-size: clamp(22px, 4vw, 28px); line-height: 1.2; }
.ad-nav { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0; padding: 0; list-style: none; font-size: 14px; }
.ad-nav a[aria-current="page"] { font-weight: 700; text-decoration: none; }
.ad-preview { margin: 0 0 20px; padding: 10px 12px; border-radius: 10px; background: var(--color-caution-bg); color: var(--color-caution-fg); font-size: 13px; }
.ad-card { padding: 20px; border: 1px solid var(--ad-line); border-radius: 14px; background: var(--color-page); }
.ad-card + .ad-card { margin-top: 16px; }
.ad-card h2 { margin: 0 0 8px; font-size: 18px; line-height: 1.3; }
.ad-card p { margin: 0 0 12px; color: var(--color-text-soft); }
.ad-tabs { display: flex; gap: 4px; margin: 0 0 16px; padding: 4px; overflow-x: auto; border-radius: 12px; background: var(--ad-soft); }
.ad-tab { flex: 1 0 auto; min-height: 40px; padding: 0 14px; border: 0; border-radius: 9px; background: transparent; color: var(--ad-muted); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
.ad-tab[aria-selected="true"] { background: var(--color-page); color: var(--ad-ink); box-shadow: 0 1px 2px var(--color-admin-shadow); }
.ad-empty { padding: 28px 16px; border: 1px dashed var(--color-admin-dash); border-radius: 12px; color: var(--ad-muted); text-align: center; font-size: 14px; }
.ad-list { margin: 0; padding-left: 20px; color: var(--color-text-soft); font-size: 14px; }
.ad-field { display: grid; gap: 6px; margin: 0 0 14px; }
.ad-field label { font-size: 14px; font-weight: 600; }
.ad-input { width: 100%; min-height: 44px; padding: 0 12px; border: 1px solid var(--ad-line); border-radius: 10px; background: var(--color-page); color: var(--ad-ink); font: inherit; font-size: 16px; box-sizing: border-box; }
.ad-input:focus { outline: 2px solid var(--ad-accent); outline-offset: 1px; }
.ad-hint { color: var(--ad-muted); font-size: 13px; }
.ad-button { min-height: 44px; padding: 0 18px; border: 1px solid var(--ad-accent); border-radius: 10px; background: var(--ad-accent); color: var(--color-page); font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; }
.ad-button:disabled { cursor: not-allowed; opacity: 0.5; }
.ad-status { margin: 12px 0 0; font-size: 14px; }
.ad-status[data-tone="bad"] { color: var(--ad-alert); }
.ad-status[data-tone="good"] { color: var(--ad-good); }
.ad-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; overflow-wrap: anywhere; }
.ad-who { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 0 0 16px; color: var(--ad-muted); font-size: 13px; }
.ad-link-button { padding: 0; border: 0; background: none; color: var(--ad-ink); font: inherit; text-decoration: underline; cursor: pointer; }
.ad a.ad-button { display: inline-flex; align-items: center; color: var(--color-page); text-decoration: none; }
.ad a.ad-button[data-kind="quiet"] { color: var(--ad-ink); }
.ad-button[data-kind="quiet"] { background: var(--color-page); color: var(--ad-ink); border-color: var(--ad-line); }
.ad-steps { display: grid; gap: 12px; margin: 16px 0 0; padding: 0; list-style: none; }
.ad-step { display: grid; grid-template-columns: 28px 1fr; gap: 10px; align-items: start; }
.ad-step-mark { display: inline-flex; width: 24px; height: 24px; align-items: center; justify-content: center; border-radius: 50%; background: var(--ad-soft); color: var(--ad-muted); font-size: 13px; font-weight: 700; }
.ad-step[data-state="ok"] .ad-step-mark { background: var(--color-good-bg); color: var(--ad-good); }
.ad-step[data-state="failed"] .ad-step-mark { background: var(--color-bad-bg); color: var(--ad-alert); }
.ad-step-title { display: block; font-size: 15px; font-weight: 600; }
.ad-step-text { display: block; color: var(--color-admin-text); font-size: 14px; overflow-wrap: anywhere; }
.ad-row { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
.ad-badges { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; }
.ad-badge { display: inline-flex; align-items: center; min-height: 24px; padding: 0 10px; border-radius: 999px; background: var(--ad-soft); color: var(--color-text-soft); font-size: 12px; font-weight: 600; }
.ad-badge[data-tone="good"] { background: var(--color-good-bg); color: var(--ad-good); }
.ad-badge[data-tone="caution"] { background: var(--color-caution-bg); color: var(--color-caution-fg); }
.ad-badge[data-tone="bad"] { background: var(--color-bad-bg); color: var(--ad-alert); }
.ad-warn { margin: 0 0 8px; padding: 10px 12px; border-radius: 10px; font-size: 14px; }
.ad-warn[data-tone="bad"] { background: var(--color-bad-bg); color: var(--color-bad-fg); }
.ad-warn[data-tone="caution"] { background: var(--color-caution-bg); color: var(--color-caution-fg); }
.ad-section { margin: 20px 0 0; padding: 16px 0 0; border-top: 1px solid var(--ad-line); }
.ad-section h3 { margin: 0 0 10px; font-size: 15px; }
.ad-photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
.ad-photo { position: relative; aspect-ratio: 1; padding: 0; overflow: hidden; border: 2px solid var(--ad-line); border-radius: 10px; background: var(--ad-soft); cursor: pointer; }
.ad-photo img { display: block; width: 100%; height: 100%; object-fit: cover; }
.ad-photo[aria-pressed="true"] { border-color: var(--ad-accent); }
.ad-photo[aria-pressed="false"] img { opacity: 0.35; }
.ad-photo-mark { position: absolute; top: 4px; right: 4px; display: inline-flex; width: 22px; height: 22px; align-items: center; justify-content: center; border-radius: 50%; background: var(--color-page); color: var(--ad-ink); font-size: 12px; font-weight: 700; }
.ad-photo:disabled { cursor: not-allowed; }
.ad-table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
.ad-table { width: 100%; border-collapse: collapse; font-size: 14px; }
.ad-table th, .ad-table td { padding: 8px 6px; border-bottom: 1px solid var(--ad-line); text-align: left; vertical-align: middle; white-space: nowrap; }
.ad-table th { color: var(--ad-muted); font-size: 12px; font-weight: 600; }
.ad-table .ad-num { text-align: right; font-variant-numeric: tabular-nums; }
.ad-table td.ad-wrap { white-space: normal; min-width: 140px; }
.ad-input-sm { width: 92px; min-height: 36px; padding: 0 8px; font-size: 15px; }
.ad-input-mid { width: 140px; min-height: 36px; padding: 0 8px; font-size: 15px; }
.ad-textarea { min-height: 160px; padding: 10px 12px; line-height: 1.45; resize: vertical; }
.ad-thumb { display: block; width: 40px; height: 40px; border-radius: 6px; background: var(--ad-soft); object-fit: cover; }
.ad-check { display: flex; gap: 8px; align-items: flex-start; margin: 0 0 10px; font-size: 14px; }
.ad-check input { flex: none; width: 18px; height: 18px; margin: 2px 0 0; }
.ad-negative { color: var(--ad-alert); font-weight: 600; }
.ad-select { width: 100%; min-height: 44px; padding: 0 10px; border: 1px solid var(--ad-line); border-radius: 10px; background: var(--color-page); color: var(--ad-ink); font: inherit; font-size: 16px; }
.ad-progress { display: grid; gap: 4px; margin: 12px 0 0; padding: 0; list-style: none; font-size: 14px; }
.ad-progress li { display: grid; grid-template-columns: 22px 1fr; gap: 6px; }
.ad-progress li[data-state="done"] { color: var(--ad-good); }
.ad-progress li[data-state="failed"] { color: var(--ad-alert); font-weight: 600; }
.ad-progress li[data-state="waiting"] { color: var(--ad-muted); }
.ad-checks { display: grid; gap: 2px; margin: 6px 0 14px; padding: 0; list-style: none; font-size: 13px; }
.ad-checks li { display: grid; grid-template-columns: 20px 1fr; gap: 6px; }
.ad-checks li[data-ok="true"] { color: var(--ad-good); }
.ad-checks li[data-ok="false"] { color: var(--ad-alert); font-weight: 600; }
.ad-checks li[data-ok="null"] { color: var(--ad-muted); }
.ad-hits { display: grid; gap: 10px; margin: 12px 0 0; padding: 0; list-style: none; }
.ad-hit { display: grid; grid-template-columns: 64px 1fr; gap: 12px; align-items: start; padding: 10px; border: 1px solid var(--ad-line); border-radius: 12px; }
.ad-hit img, .ad-hit .ad-hit-blank { width: 64px; height: 64px; border-radius: 8px; background: var(--ad-soft); object-fit: cover; }
.ad-hit-name { margin: 0 0 4px; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.ad-small { color: var(--ad-muted); font-size: 12px; }
.ad-variants { display: grid; gap: 8px; margin: 8px 0 0; padding: 0; list-style: none; }
.ad-variant { padding: 10px; border: 1px solid var(--ad-line); border-radius: 10px; font-size: 14px; }
.ad-panel { display: grid; gap: 16px; }
.ad-panel > .ad-card + .ad-card { margin-top: 0; }
.ad-between { justify-content: space-between; }
.ad-row.ad-between h2 { margin: 0; }
.ad-link-button:disabled { color: var(--ad-muted); cursor: not-allowed; }
a.ad-button[data-kind="quiet"], .ad-button[data-kind="quiet"] { background: var(--color-page); color: var(--ad-ink); border-color: var(--ad-line); }
.ad-button-sm { min-height: 36px; padding: 0 12px; font-size: 14px; }
.ad-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; margin: 12px 0; }
.ad-stat { display: grid; gap: 2px; padding: 12px; border-radius: 12px; background: var(--ad-soft); }
.ad-stat-label { color: var(--ad-muted); font-size: 12px; font-weight: 600; }
.ad-stat-value { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
.ad-stat-value[data-tone="good"] { color: var(--ad-good); }
.ad-stat-value[data-tone="caution"] { color: var(--color-caution-strong); }
.ad-orders { display: grid; gap: 8px; margin: 8px 0 0; padding: 0; list-style: none; }
.ad-order { display: flex; flex-wrap: wrap; gap: 8px 16px; justify-content: space-between; padding: 12px; border: 1px solid var(--ad-line); border-radius: 12px; }
.ad-order-main { flex: 1 1 260px; min-width: 0; display: grid; gap: 4px; justify-items: start; }
.ad-order-main p { margin: 0; }
.ad-order-title { font-size: 15px; overflow-wrap: anywhere; }
.ad-order-text { color: var(--color-text-soft); font-size: 14px; }
.ad-order-actions { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
.ad-order .ad-status { margin: 4px 0 0; }
.ad-detail { margin: 0 0 16px; padding: 0 0 16px; border-bottom: 1px solid var(--ad-line); }
.ad-detail h3 { margin: 0; font-size: 15px; }
.ad-pre { margin: 0 0 12px; padding: 12px; overflow-x: auto; border-radius: 10px; background: var(--ad-soft); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.ad-count { display: inline-flex; min-width: 20px; height: 20px; margin-left: 6px; padding: 0 6px; align-items: center; justify-content: center; border-radius: 999px; background: var(--color-caution-bg); color: var(--color-caution-fg); font-size: 12px; font-weight: 700; vertical-align: 1px; box-sizing: border-box; }
.ad-count[data-tone="bad"] { background: var(--color-bad-bg); color: var(--ad-alert); }
.ad-visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.ad-lead { display: flex; gap: 8px; align-items: baseline; margin: 0 0 8px; font-size: 16px; font-weight: 600; }
.ad-card p.ad-lead[data-tone="good"] { color: var(--ad-good); }
.ad-card p.ad-lead[data-tone="caution"] { color: var(--color-caution-strong); }
.ad-card p.ad-lead[data-tone="bad"] { color: var(--ad-alert); }
.ad-next { font-size: 15px; }
.ad-next a { font-weight: 600; }
.ad-keybox { margin: 0 0 16px; padding: 14px 16px; border-radius: 12px; background: var(--ad-soft); }
.ad-card a:not(.ad-button) { text-decoration: underline; text-underline-offset: 2px; }
ul.ad-list { list-style: disc; }
ol.ad-list { list-style: decimal; }
.ad-keybox ol { display: grid; gap: 6px; margin: 0 0 8px; padding-left: 20px; list-style: decimal; font-size: 14px; }
.ad-keybox a { font-weight: 600; }
.ad-keybox .ad-hint { display: block; margin: 0; }
.ad-more > summary { cursor: pointer; font-size: 15px; font-weight: 600; }
.ad-more[open] > summary { margin-bottom: 12px; }
.ad-more + .ad-hint { display: block; margin-top: 8px; }
.ad-guide { display: grid; gap: 6px; margin: 12px 0 0; padding: 0; list-style: none; }
.ad-guide-step { display: grid; grid-template-columns: 28px 1fr; gap: 10px; align-items: start; padding: 10px 12px; border: 1px solid transparent; border-radius: 12px; }
.ad-guide-step[data-next="true"] { border-color: var(--ad-ink); background: var(--color-admin-next); }
.ad-guide-step[data-done="true"] .ad-step-mark { background: var(--color-good-bg); color: var(--ad-good); }
.ad-guide-step[data-done="true"] .ad-step-title { color: var(--ad-muted); font-weight: 500; }
.ad-guide-step[data-next="true"] .ad-step-mark { background: var(--ad-ink); color: var(--color-page); }
.ad-guide-step .ad-button { margin-top: 8px; }
@media (max-width: 420px) { .ad-tab { padding: 0 8px; font-size: 13px; } .ad-card { padding: 16px; } }
`;
