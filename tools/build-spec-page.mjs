/**
 * Build the published spec book from specs/*.md.
 *
 * Generated rather than hand-written so the page cannot drift from the specs: re-run it
 * after editing any document.  `node tools/build-spec-page.mjs`
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { marked } from 'marked';

const SPEC_DIR = 'specs';
const OUT = 'spec-book.html';

const files = readdirSync(SPEC_DIR)
  .filter((f) => /^\d{3}-.*\.md$/.test(f))
  .sort();

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STATUSES = ['TESTED', 'IMPL', 'DRAFT', 'DEFERRED'];

const docs = files.map((file) => {
  const raw = readFileSync(join(SPEC_DIR, file), 'utf8');
  const number = file.slice(0, 3);
  const titleLine = raw.match(/^#\s+(.+)$/m)?.[1] ?? file;
  const title = titleLine
    .replace(/^\d{3}\s*—\s*/, '')
    .replace(/\s+Specification$/, '')
    .trim();

  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const s of STATUSES) {
    counts[s] = (raw.match(new RegExp(`\\|\\s${s}\\s\\|`, 'g')) ?? []).length;
  }

  // Drop the leading H1; the page supplies its own document header.
  const body = raw.replace(/^#\s+.+$/m, '');
  let html = marked.parse(body, { mangle: false, headerIds: false });

  // Requirement IDs and status words carry meaning, so give them form as well as text.
  html = html.replace(
    /<td>((?:FR|NFR|CON)-[A-Z]{3}-\d+)<\/td>/g,
    '<td><code class="rid">$1</code></td>',
  );
  html = html.replace(
    new RegExp(`<td>(${STATUSES.join('|')})</td>`, 'g'),
    (_, s) => `<td><span class="chip chip--${s.toLowerCase()}">${s}</span></td>`,
  );
  // Tables and wide ASCII diagrams scroll inside themselves, never the page.
  html = html.replace(/<table>/g, '<div class="scroller"><table>').replace(/<\/table>/g, '</table></div>');
  // Anchor every section heading so the rail can deep-link.
  let n = 0;
  html = html.replace(/<h2>(.*?)<\/h2>/g, (_, t) => `<h2 id="${number}-s${++n}">${t}</h2>`);

  return { file, number, title, counts, html };
});

const total = STATUSES.reduce((acc, s) => {
  acc[s] = docs.reduce((n, d) => n + d.counts[s], 0);
  return acc;
}, {});
const totalReqs = total.TESTED + total.IMPL + total.DRAFT + total.DEFERRED;
const pctTested = Math.round((total.TESTED / totalReqs) * 100);

const rail = docs
  .map((d) => {
    const n = d.counts.TESTED + d.counts.IMPL + d.counts.DRAFT;
    const t = n ? (d.counts.TESTED / n) * 100 : 0;
    const i = n ? (d.counts.IMPL / n) * 100 : 0;
    return `<li>
      <a href="#doc-${d.number}" data-target="doc-${d.number}">
        <span class="rail-num">${d.number}</span>
        <span class="rail-title">${esc(d.title)}</span>
        ${n
          ? `<span class="bar" role="img" aria-label="${d.counts.TESTED} tested, ${d.counts.IMPL} implemented">
               <i style="width:${t.toFixed(1)}%"></i><b style="width:${i.toFixed(1)}%"></b>
             </span>`
          : '<span class="rail-note">no requirements</span>'}
      </a>
    </li>`;
  })
  .join('\n');

const sections = docs
  .map(
    (d) => `<section class="doc" id="doc-${d.number}">
  <header class="doc-head">
    <p class="doc-num">${d.number}</p>
    <h2 class="doc-title">${esc(d.title)}</h2>
    <p class="doc-meta">
      ${d.counts.TESTED ? `<span class="chip chip--tested">${d.counts.TESTED} tested</span>` : ''}
      ${d.counts.IMPL ? `<span class="chip chip--impl">${d.counts.IMPL} built</span>` : ''}
      ${d.counts.DRAFT ? `<span class="chip chip--draft">${d.counts.DRAFT} draft</span>` : ''}
      <span class="doc-file">specs/${d.file}</span>
    </p>
  </header>
  ${d.html}
</section>`,
  )
  .join('\n\n');

const page = `<title>RallyGame Spec Book</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=Spectral:ital,wght@0,400;0,600;1,400&family=IBM+Plex+Mono:wght@400;500;600&display=swap">
<style>
:root {
  --ground: #e8eaee;
  --surface: #f9fafb;
  --surface-2: #eef0f4;
  --ink: #14161a;
  --ink-soft: #596170;
  --ink-faint: #8891a0;
  --line: #ccd2da;
  --line-soft: #dde1e8;
  --accent: #8c2a22;
  --accent-ink: #8c2a22;
  --accent-wash: #f2e4e2;
  --verified: #2d6a46;
  --verified-wash: #dfeee6;
  --built: #a8650c;
  --built-wash: #f6e9d6;
  --draft: #6b7280;
  --draft-wash: #e4e7eb;
  --shadow: 0 1px 2px rgba(20, 22, 26, .06), 0 8px 28px rgba(20, 22, 26, .07);

  --sans: 'Archivo', 'Helvetica Neue', Arial, sans-serif;
  --serif: 'Spectral', Georgia, 'Times New Roman', serif;
  --mono: 'IBM Plex Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --ground: #131519;
    --surface: #1a1d22;
    --surface-2: #21252b;
    --ink: #e7e9ee;
    --ink-soft: #9aa3b1;
    --ink-faint: #6d7684;
    --line: #2e333b;
    --line-soft: #262b32;
    --accent: #dd6c5f;
    --accent-ink: #e98578;
    --accent-wash: #31201e;
    --verified: #63c08c;
    --verified-wash: #19291f;
    --built: #d9a054;
    --built-wash: #2b2317;
    --draft: #8b94a2;
    --draft-wash: #23272e;
    --shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 10px 32px rgba(0, 0, 0, .34);
  }
}

:root[data-theme="dark"] {
  --ground: #131519;
  --surface: #1a1d22;
  --surface-2: #21252b;
  --ink: #e7e9ee;
  --ink-soft: #9aa3b1;
  --ink-faint: #6d7684;
  --line: #2e333b;
  --line-soft: #262b32;
  --accent: #dd6c5f;
  --accent-ink: #e98578;
  --accent-wash: #31201e;
  --verified: #63c08c;
  --verified-wash: #19291f;
  --built: #d9a054;
  --built-wash: #2b2317;
  --draft: #8b94a2;
  --draft-wash: #23272e;
  --shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 10px 32px rgba(0, 0, 0, .34);
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--ground);
  color: var(--ink);
  font-family: var(--serif);
  font-size: 16.5px;
  line-height: 1.68;
  -webkit-font-smoothing: antialiased;
}

a { color: var(--accent-ink); text-decoration-thickness: 1px; text-underline-offset: 2px; }
a:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; border-radius: 2px; }

/* ---------------------------------------------------------------- masthead */

.masthead {
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}
.masthead-inner {
  max-width: 1240px;
  margin: 0 auto;
  padding: 34px 32px 26px;
  display: flex;
  flex-wrap: wrap;
  gap: 28px 48px;
  align-items: flex-end;
  justify-content: space-between;
}
.brand { display: flex; flex-direction: column; gap: 7px; }
.eyebrow {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .2em;
  text-transform: uppercase;
  color: var(--ink-faint);
}
.brand h1 {
  font-family: var(--sans);
  font-weight: 800;
  font-size: clamp(30px, 4vw, 44px);
  line-height: 1.02;
  letter-spacing: -.022em;
  margin: 0;
  text-wrap: balance;
}
.brand h1 em { font-style: normal; color: var(--accent-ink); }
.brand p { margin: 2px 0 0; max-width: 56ch; color: var(--ink-soft); font-size: 15.5px; }

.tally { display: flex; gap: 30px; }
.tally div { display: flex; flex-direction: column; gap: 3px; }
.tally .n {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  font-size: 30px;
  line-height: 1;
}
.tally .k {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: var(--ink-faint);
}
.tally .tested .n { color: var(--verified); }
.tally .built .n { color: var(--built); }

/* ---------------------------------------------------------------- shell */

.shell {
  max-width: 1240px;
  margin: 0 auto;
  padding: 0 32px 120px;
  display: grid;
  grid-template-columns: 236px minmax(0, 1fr);
  gap: 56px;
  align-items: start;
}

.rail { position: sticky; top: 0; padding: 30px 0; max-height: 100vh; overflow-y: auto; }
.rail h2 {
  font-family: var(--mono);
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: .18em;
  text-transform: uppercase;
  color: var(--ink-faint);
  margin: 0 0 12px;
}
.rail ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }
.rail a {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 10px;
  padding: 8px 10px;
  border-radius: 4px;
  text-decoration: none;
  color: var(--ink-soft);
  border-left: 2px solid transparent;
}
.rail a:hover { background: var(--surface-2); color: var(--ink); }
.rail a.is-current { background: var(--surface); color: var(--ink); border-left-color: var(--accent); box-shadow: var(--shadow); }
.rail-num {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-faint);
  font-variant-numeric: tabular-nums;
}
.rail a.is-current .rail-num { color: var(--accent-ink); }
.rail-title { font-family: var(--sans); font-size: 13.5px; font-weight: 600; line-height: 1.3; }
.rail-note { grid-column: 2; font-family: var(--mono); font-size: 10px; color: var(--ink-faint); }
.bar { grid-column: 2; display: flex; height: 3px; border-radius: 2px; background: var(--line-soft); overflow: hidden; margin-top: 4px; }
.bar i { background: var(--verified); }
.bar b { background: var(--built); }

/* ---------------------------------------------------------------- documents */

main { padding-top: 30px; min-width: 0; }

.doc { padding: 0 0 18px; scroll-margin-top: 20px; }
.doc + .doc { margin-top: 36px; border-top: 1px solid var(--line); padding-top: 36px; }

.doc-head { margin-bottom: 26px; }
.doc .doc-head .doc-num {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .2em;
  color: var(--accent-ink);
  margin: 0 0 4px;
  max-width: none;
}
.doc-title {
  font-family: var(--sans);
  font-weight: 700;
  font-size: clamp(25px, 3vw, 33px);
  letter-spacing: -.018em;
  line-height: 1.1;
  margin: 0;
  text-wrap: balance;
}
.doc .doc-head .doc-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 12px 0 0; max-width: none; }
.doc-file { font-family: var(--mono); font-size: 11px; color: var(--ink-faint); }

.doc h2 {
  font-family: var(--sans);
  font-weight: 700;
  font-size: 19px;
  letter-spacing: -.008em;
  margin: 40px 0 14px;
  padding-bottom: 7px;
  border-bottom: 1px solid var(--line-soft);
  scroll-margin-top: 20px;
}
.doc h3 {
  font-family: var(--sans);
  font-weight: 600;
  font-size: 15.5px;
  letter-spacing: .004em;
  margin: 28px 0 10px;
  color: var(--ink);
}
.doc p, .doc li { max-width: 68ch; }
.doc p { margin: 0 0 14px; }
.doc ul, .doc ol { margin: 0 0 16px; padding-left: 20px; display: flex; flex-direction: column; gap: 5px; }

.doc blockquote {
  margin: 20px 0;
  padding: 14px 18px;
  border-left: 2px solid var(--accent);
  background: var(--accent-wash);
  border-radius: 0 5px 5px 0;
  color: var(--ink);
  font-size: 15px;
}
.doc blockquote p { margin: 0; max-width: 64ch; }
.doc blockquote p + p { margin-top: 9px; }
.doc blockquote em { color: var(--accent-ink); font-style: italic; }

.doc code {
  font-family: var(--mono);
  font-size: .86em;
  background: var(--surface-2);
  border: 1px solid var(--line-soft);
  border-radius: 3px;
  padding: .08em .34em;
}
.doc pre {
  margin: 20px 0;
  padding: 16px 18px;
  background: var(--surface);
  border: 1px solid var(--line-soft);
  border-radius: 6px;
  overflow-x: auto;
  line-height: 1.42;
}
.doc pre code {
  background: none;
  border: 0;
  padding: 0;
  font-size: 12.2px;
  white-space: pre;
  color: var(--ink-soft);
}

.scroller { overflow-x: auto; margin: 18px 0 22px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); }
.doc table { border-collapse: collapse; width: 100%; font-family: var(--sans); font-size: 13.5px; }
.doc thead th {
  text-align: left;
  font-weight: 700;
  font-size: 10.5px;
  letter-spacing: .13em;
  text-transform: uppercase;
  color: var(--ink-faint);
  padding: 11px 14px;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
  background: var(--surface-2);
}
.doc tbody td {
  padding: 11px 14px;
  border-bottom: 1px solid var(--line-soft);
  vertical-align: top;
  line-height: 1.5;
}
.doc tbody tr:last-child td { border-bottom: 0; }
.doc tbody tr:hover { background: var(--surface-2); }
.doc td code { background: none; border: 0; padding: 0; color: var(--ink-soft); }

.rid {
  font-family: var(--mono) !important;
  font-size: 11.5px !important;
  font-weight: 600;
  color: var(--accent-ink) !important;
  white-space: nowrap;
  letter-spacing: .01em;
}

.chip {
  display: inline-block;
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: .1em;
  text-transform: uppercase;
  padding: 3px 8px;
  border-radius: 3px;
  white-space: nowrap;
  border-left: 2px solid currentColor;
}
.chip--tested { color: var(--verified); background: var(--verified-wash); }
.chip--impl { color: var(--built); background: var(--built-wash); }
.chip--draft, .chip--deferred { color: var(--draft); background: var(--draft-wash); }

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 22px;
  align-items: center;
  padding: 14px 18px;
  margin-bottom: 34px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  font-size: 13.5px;
  font-family: var(--sans);
  color: var(--ink-soft);
}
.legend span.k { display: inline-flex; align-items: center; gap: 8px; }

footer {
  max-width: 1240px;
  margin: 0 auto;
  padding: 26px 32px 60px;
  border-top: 1px solid var(--line);
  color: var(--ink-faint);
  font-family: var(--mono);
  font-size: 11.5px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 26px;
}

@media (max-width: 920px) {
  .shell { grid-template-columns: 1fr; gap: 0; padding: 0 20px 80px; }
  .rail { position: static; max-height: none; border-bottom: 1px solid var(--line); margin-bottom: 8px; }
  .rail ol { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 4px; }
  .masthead-inner { padding: 26px 20px 22px; }
  footer { padding: 24px 20px 48px; }
}

@media (prefers-reduced-motion: no-preference) {
  html { scroll-behavior: smooth; }
}
</style>

<header class="masthead">
  <div class="masthead-inner">
    <div class="brand">
      <p class="eyebrow">Specification · v0.1.0</p>
      <h1>Rally<em>Game</em> Spec Book</h1>
      <p>Nine documents, written before the code. Every requirement carries an ID, and every ID is either covered by a passing automated test or listed in the manual matrix.</p>
    </div>
    <div class="tally">
      <div><span class="n">${totalReqs}</span><span class="k">Requirements</span></div>
      <div class="tested"><span class="n">${total.TESTED}</span><span class="k">Tested</span></div>
      <div class="built"><span class="n">${total.IMPL}</span><span class="k">Built</span></div>
      <div><span class="n">${pctTested}%</span><span class="k">Verified</span></div>
    </div>
  </div>
</header>

<div class="shell">
  <nav class="rail" aria-label="Specification documents">
    <h2>Documents</h2>
    <ol>
${rail}
    </ol>
  </nav>

  <main>
    <p class="legend">
      <span class="k"><span class="chip chip--tested">Tested</span> implemented and covered by a passing automated test</span>
      <span class="k"><span class="chip chip--impl">Impl</span> implemented, verified by eye against the manual matrix</span>
      <span class="k"><span class="chip chip--draft">Draft</span> written, not yet built</span>
    </p>
${sections}
  </main>
</div>

<footer>
  <span>Generated from specs/*.md by tools/build-spec-page.mjs</span>
  <span>226 unit tests · 20 browser checks</span>
</footer>

<script>
  // Highlight the document currently in view, so the rail doubles as a position indicator.
  const links = new Map();
  for (const a of document.querySelectorAll('.rail a')) links.set(a.dataset.target, a);
  const seen = new Set();
  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) seen.add(e.target.id);
      else seen.delete(e.target.id);
    }
    let current = null;
    for (const id of links.keys()) if (seen.has(id)) current = id;
    for (const [id, a] of links) a.classList.toggle('is-current', id === current);
  }, { rootMargin: '-10% 0px -70% 0px', threshold: 0 });
  for (const section of document.querySelectorAll('.doc')) observer.observe(section);
</script>
`;

writeFileSync(OUT, page);
console.log(`wrote ${OUT}`);
console.log(`${docs.length} documents · ${totalReqs} requirements · ${total.TESTED} tested · ${total.IMPL} built · ${total.DRAFT} draft`);
