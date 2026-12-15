/** Shadow-DOM styles of <lambforge-agent-usage>. Theme with `--lf-usage-*` or `::part()`. */
export const USAGE_STYLES = `
:host {
  --_accent: var(--lf-usage-accent, #4f46e5);
  --_bg: var(--lf-usage-bg, #ffffff);
  --_fg: var(--lf-usage-fg, #111827);
  --_muted: var(--lf-usage-muted, #6b7280);
  --_border: var(--lf-usage-border, #e5e7eb);
  --_card: var(--lf-usage-card-bg, #f9fafb);
  --_error: var(--lf-usage-error, #b91c1c);
  --_radius: var(--lf-usage-radius, 12px);
  --_font: var(--lf-usage-font, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif);
  --_chart: var(--lf-usage-chart-height, 140px);
  display: block;
  font-family: var(--_font);
  color: var(--_fg);
  font-size: 14px;
  line-height: 1.45;
}
:host([theme='dark']) {
  --_bg: var(--lf-usage-bg, #111827);
  --_fg: var(--lf-usage-fg, #f9fafb);
  --_muted: var(--lf-usage-muted, #9ca3af);
  --_border: var(--lf-usage-border, #374151);
  --_card: var(--lf-usage-card-bg, #1f2937);
  --_error: var(--lf-usage-error, #f87171);
  --_accent: var(--lf-usage-accent, #818cf8);
}
* { box-sizing: border-box; }
.usage {
  background: var(--_bg);
  border: 1px solid var(--_border);
  border-radius: var(--_radius);
  padding: 16px;
  display: grid;
  gap: 16px;
}
header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; flex-wrap: wrap; }
h2 { font-size: 16px; margin: 0; }
h3 { font-size: 13px; margin: 0 0 8px; color: var(--_muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.03em; }
.window { color: var(--_muted); font-size: 12px; }
.status { color: var(--_muted); }
.status.error { color: var(--_error); }
.cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; }
.card { background: var(--_card); border-radius: calc(var(--_radius) - 4px); padding: 10px 12px; }
.card .label { color: var(--_muted); font-size: 12px; }
.card .value { font-size: 20px; font-weight: 600; font-variant-numeric: tabular-nums; }
.bars {
  display: flex; align-items: flex-end; gap: 2px; height: var(--_chart);
  border-bottom: 1px solid var(--_border);
}
.bar { flex: 1 1 0; min-width: 2px; background: var(--_accent); border-radius: 2px 2px 0 0; opacity: 0.85; }
.bar.zero { background: var(--_border); min-height: 1px; }
.bar:hover { opacity: 1; }
.axis { display: flex; justify-content: space-between; color: var(--_muted); font-size: 11px; margin-top: 4px; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { text-align: right; padding: 6px 8px; border-bottom: 1px solid var(--_border); white-space: nowrap; }
th:first-child, td:first-child { text-align: left; white-space: normal; word-break: break-word; }
th { color: var(--_muted); font-weight: 600; font-size: 12px; }
.sub { display: block; color: var(--_muted); font-size: 12px; }
.table-wrap { overflow-x: auto; }
`;
