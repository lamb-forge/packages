import { html, TemplateResult } from '@rxdi/lit-html';

/**
 * The agent's answer (markdown) as lit templates. Never HTML: every piece
 * of text is a lit text binding (escaped), links only for http(s) /
 * mailto, so an answer cannot inject markup or script.
 */

const SAFE_LINK = /^(https?:|mailto:)/i;
const BULLET = /^\s*[-*+]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const FENCE = /^```\s*([\w+-]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*)$/;

export function renderMarkdown(text: string): TemplateResult[] {
  const out: TemplateResult[] = [];
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(FENCE);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) code.push(lines[i++]);
      i++; // the closing fence (or the end)
      out.push(html`<pre><code data-lang=${fence[1] || ''}>${code.join('\n')}</code></pre>`);
      continue;
    }
    const heading = line.match(HEADING);
    if (heading) {
      out.push(html`<p><strong class="h">${inline(heading[2])}</strong></p>`);
      i++;
      continue;
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      const ordered = NUMBERED.test(line);
      const marker = ordered ? NUMBERED : BULLET;
      const items: TemplateResult[] = [];
      while (i < lines.length && marker.test(lines[i])) {
        items.push(html`<li>${inline(lines[i++].replace(marker, ''))}</li>`);
      }
      out.push(ordered ? html`<ol>${items}</ol>` : html`<ul>${items}</ul>`);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !HEADING.test(lines[i]) &&
      !BULLET.test(lines[i]) &&
      !NUMBERED.test(lines[i])
    ) {
      para.push(lines[i++]);
    }
    out.push(html`<p>${para.map((l, k) => (k ? html`<br />${inline(l)}` : inline(l)))}</p>`);
  }
  return out;
}

const TOKEN =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)\s]+\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/;

export function inline(text: string): (TemplateResult | string)[] {
  const out: (TemplateResult | string)[] = [];
  let rest = text;
  while (rest) {
    const m = rest.match(TOKEN);
    if (!m || m.index === undefined) {
      out.push(rest);
      break;
    }
    if (m.index) out.push(rest.slice(0, m.index));
    const t = m[0];
    if (m[1]) out.push(html`<code>${t.slice(1, -1)}</code>`);
    else if (m[2] || m[3]) out.push(html`<strong>${inline(t.slice(2, -2))}</strong>`);
    else if (m[4]) out.push(html`<em>${inline(t.slice(1, -1))}</em>`);
    else if (m[5]) {
      const [, label, href] = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) ?? [];
      out.push(link(label, href));
    } else out.push(link(t, t));
    rest = rest.slice(m.index + t.length);
  }
  return out;
}

function link(label: string, href: string): TemplateResult | string {
  if (!SAFE_LINK.test(href)) return label;
  return html`<a href=${href} target="_blank" rel="noopener noreferrer nofollow">${label}</a>`;
}
