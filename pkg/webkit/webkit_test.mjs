import test from 'node:test';
import assert from 'node:assert/strict';
import {
  esc,
  escapeHtml,
  formatInlineMd,
  renderMarkdown,
  highlightJSON,
  normalizeRepoSlug,
  parseRepoMeta,
  renderRepoChip,
  renderStatusBadge,
  isNodeNeedsReview,
  renderNeedsReviewBadge,
  renderReviewBanner,
  renderProjectionCard,
  FOCUS_TOKENS,
  computeSelectionFocusChain,
  classifyNodeFocus,
  classifyEdgeFocus,
  getCytoscapeFocusStyles,
  bindCytoscapeFocusInteractions,
  applyDOMSelectionFocus,
  applyCytoscapeSelectionFocus,
  applySVGSelectionFocus,
  renderFocusLegendHtml,
  createFocusManager,
  clampPanelWidth,
  initPanelSplitters,
} from './assets/index.js';
import { readFileSync } from 'node:fs';

test('markdown: XSS escaping and protocol allowlist', () => {
  assert.equal(esc(`<img src=x onerror="alert('xss')">`), '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;');
  assert.equal(esc, escapeHtml);

  const xssMd = 'Hello <script>alert(1)</script> [bad](javascript:alert(1)) [bad2](data:text/html,hi) [ok](https://example.com) [local](file:///tmp/a) [toc](#sec-1)';
  const html = formatInlineMd(xssMd);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(!html.includes('href="data:'));
  assert.ok(html.includes('href="https://example.com"'));
  assert.ok(html.includes('href="file:///tmp/a"'));
  assert.ok(html.includes('href="#sec-1"'));
});

test('markdown: headings, tables, lists, RFC keywords, and JSON fenced blocks', () => {
  const md = [
    '# Title',
    '',
    'This spec MUST validate **bold** and `<code>` safely.',
    '',
    '| Col A | Col B |',
    '| --- | --- |',
    '| `k1` | val <1> |',
    '',
    '```json',
    '{"name": "axiloom", "ok": true, "n": 42, "esc": "a\\"b\\\\"}',
    '```',
  ].join('\n');
  const html = renderMarkdown(md);
  assert.ok(html.includes('<h1 class="md-h md-h1">Title</h1>'));
  assert.ok(html.includes('<span class="md-rfc">MUST</span>'));
  assert.ok(html.includes('<strong>bold</strong>'));
  assert.ok(html.includes('<code class="md-code md-inline">&lt;code&gt;</code>'));
  assert.ok(html.includes('<table class="md-table">'));
  assert.ok(html.includes('val &lt;1&gt;'));
  assert.ok(html.includes('<span class="jk">&quot;name&quot;:</span>'));
  assert.ok(html.includes('<span class="js">&quot;axiloom&quot;</span>'));
  assert.ok(html.includes('<span class="jb">true</span>'));
  assert.ok(html.includes('<span class="jn">42</span>'));
  assert.ok(highlightJSON({ a: '<b>' }).includes('&lt;b&gt;'));
});

test('cards: normalizeRepoSlug, renderRepoChip, renderStatusBadge, renderProjectionCard', () => {
  assert.equal(normalizeRepoSlug('https://github.com/relux-works/axiloom-backend.git'), 'axiloom-backend');
  assert.equal(normalizeRepoSlug('git@github.com:relux-works/relux-ui-webkit.git'), 'relux-ui-webkit');
  assert.equal(normalizeRepoSlug('other-org/custom-repo'), 'other-org/custom-repo');
  assert.equal(normalizeRepoSlug('  '), '');

  const meta = parseRepoMeta('axiloom-configurator-client');
  assert.equal(meta.full, 'relux-works/axiloom-configurator-client');
  assert.equal(meta.short, 'configurator-client');

  const chip = renderRepoChip('https://github.com/relux-works/axiloom-landing');
  assert.ok(chip.includes('class="repo-chip mono"'));
  assert.ok(chip.includes('href="https://github.com/relux-works/axiloom-landing"'));
  assert.ok(chip.includes('axiloom-landing'));

  const badge = renderStatusBadge('done', 'done');
  assert.equal(badge, '<span class="badge done">done</span>');

  const card = renderProjectionCard(
    { id: 'd:e1', key: 'STORY-001', title: 'Extract <WebKit>', type: 'story', state: 'in_progress', props: { repo: 'relux-ui-webkit' } },
    { className: 'board-card', selected: true, dimLabel: 'taskboard', dimColor: '#3b82f6' }
  );
  assert.ok(card.includes('class="board-card selected"'));
  assert.ok(card.includes('data-nid="d:e1"'));
  assert.ok(card.includes('Extract &lt;WebKit&gt;'));
  assert.ok(card.includes('relux-ui-webkit'));

  const invNode = {
    id: 'dim_k:ent_b',
    key: 'SPEC-002',
    title: 'Downstream Spec',
    type: 'spec',
    state: 'accepted',
    needs_review: true,
    review_badge: '[NEEDS REVIEW: SPEC-001]',
    invalidated_by: [
      {
        root_key: 'SPEC-001<xss>',
        root_entity_id: 'ent_a',
        root_dim_id: 'dim_k',
        expected_rev_id: 'rev_old12345678',
        current_rev_id: 'rev_new87654321',
        reason: 'premise_superseded',
        path: ['SPEC-001<xss>', 'SPEC-002'],
      },
    ],
  };
  assert.equal(isNodeNeedsReview(invNode), true);
  assert.equal(isNodeNeedsReview({ id: 'ok', needs_review: false }), false);
  const nrBadge = renderNeedsReviewBadge(invNode);
  assert.ok(nrBadge.includes('class="badge needs-review"'));
  assert.ok(nrBadge.includes('NEEDS REVIEW: SPEC-001'));
  assert.ok(!nrBadge.includes('<xss>'));
  const banner = renderReviewBanner(invNode);
  assert.ok(banner.includes('class="needs-review-banner"'));
  assert.ok(banner.includes('data-jump="dim_k:ent_a"'));
  assert.ok(banner.includes('SPEC-001&lt;xss&gt;'));
  assert.ok(!banner.includes('<xss>'));
  const nrCard = renderProjectionCard(invNode, { className: 'board-card' });
  assert.ok(nrCard.includes('needs-review-card'));
});

test('focus: computeSelectionFocusChain and applyDOMSelectionFocus', () => {
  const edges = [
    { id: 'e1', source: 'ax1', target: 'sp1', kind: 'supports' },
    { id: 'e2', source: 'sp1', target: 'sp2', kind: 'supports' },
    { id: 'e3', source: 'st1', target: 'sp2', kind: 'pins' },
    { id: 'e4', source: 'st1', target: 't1', kind: 'contains' },
  ];
  const full = computeSelectionFocusChain(edges, 'sp2', false);
  assert.deepEqual([...full.upNodes].sort(), ['ax1', 'sp1']);
  assert.deepEqual([...full.downNodes].sort(), ['st1', 't1']);

  const hop1 = computeSelectionFocusChain(edges, 'sp2', true);
  assert.deepEqual([...hop1.upNodes].sort(), ['sp1']);
  assert.deepEqual([...hop1.downNodes].sort(), ['st1']);

  const makeEl = (nid) => {
    const set = new Set();
    return {
      dataset: { nid },
      classList: {
        add: (...c) => c.forEach((x) => set.add(x)),
        remove: (...c) => c.forEach((x) => set.delete(x)),
        has: (x) => set.has(x),
      },
    };
  };
  const els = ['ax1', 'sp1', 'sp2', 'st1', 'other'].map(makeEl);
  const statsEl = { dataset: { baseStats: '5 nodes · 4 edges' }, textContent: '5 nodes · 4 edges' };
  const container = { querySelectorAll: () => els };
  applyDOMSelectionFocus({ containers: [container], edges, selectedId: 'sp2', statsEl });
  assert.ok(els[2].classList.has('hl-focus'));
  assert.ok(els[0].classList.has('hl-up'));
  assert.ok(els[3].classList.has('hl-down'));
  assert.ok(els[4].classList.has('dimmed'));
  assert.ok(statsEl.textContent.includes('focus ↑2 ↓2 (Esc)'));
});

test('inspector: clampPanelWidth and initPanelSplitters keyboard/dblclick/resize', () => {
  assert.equal(clampPanelWidth(100, 310, 800, 200), 200);
  assert.equal(clampPanelWidth(900, 310, 800, 200), 800);
  assert.equal(clampPanelWidth('invalid', 310), 310);

  const vars = {};
  const root = { style: { setProperty: (k, v) => { vars[k] = v; } } };
  const ws = { getBoundingClientRect: () => ({ width: 1400 }) };
  const makeSplitter = () => {
    const handlers = {};
    return {
      classList: { add() {}, remove() {} },
      addEventListener: (ev, fn) => { handlers[ev] = fn; },
      removeEventListener: (ev) => { delete handlers[ev]; },
      trigger: (ev, payload) => handlers[ev]?.(payload),
    };
  };
  const leftSp = makeSplitter();
  const rightSp = makeSplitter();
  let persisted = null;
  const ctrl = initPanelSplitters({
    workspace: ws,
    leftSplitter: leftSp,
    rightSplitter: rightSp,
    root,
    leftWidth: 300,
    rightWidth: 360,
    onPersist: (w) => { persisted = w; },
  });
  assert.equal(vars['--left-panel-w'], '300px');
  assert.equal(vars['--right-panel-w'], '360px');
  leftSp.trigger('keydown', { key: 'ArrowRight', shiftKey: false, preventDefault() {} });
  assert.equal(vars['--left-panel-w'], '316px');
  assert.equal(persisted.leftW, 316);
  rightSp.trigger('dblclick');
  assert.equal(vars['--right-panel-w'], '360px');
  ctrl.destroy();
});

// Claim: emphasis, RFC-keyword, and inline-code markers inside a link URL never rewrite
// the href; the anchor keeps its exact URL plus target/rel, while the same markers in the
// label are still formatted (positive control). Regression witness for href mangling.
test('markdown: link URLs are protected from inline formatting passes', () => {
  const cases = [
    ['[spec](https://github.com/x/y/blob/main/REQUIRED.md)', 'https://github.com/x/y/blob/main/REQUIRED.md'],
    ['[spec](https://example.com/a**b**c)', 'https://example.com/a**b**c'],
    ['[spec](https://example.com/MUST_NOT/x)', 'https://example.com/MUST_NOT/x'],
    ['see *[spec](https://example.com/*x*)* now', 'https://example.com/*x*'],
  ];
  for (const [md, url] of cases) {
    const html = formatInlineMd(md);
    assert.ok(html.includes(`href="${url}" target="_blank" rel="noopener noreferrer"`), `${md} -> ${html}`);
    assert.ok(!/href="[^"]*<(span|strong|em|code)/.test(html), `${md} leaked markup into href: ${html}`);
  }
  const labelled = formatInlineMd('[**REQUIRED** step](https://example.com/MUST)');
  assert.ok(labelled.includes('<strong><span class="md-rfc">REQUIRED</span></strong> step</a>'), labelled);
  assert.ok(labelled.includes('href="https://example.com/MUST"'), labelled);
});

// Claim: NUL-delimited slot markers cannot be forged from untrusted input; a forged
// marker renders as inert text, never as another slot's code/href content.
test('markdown: forged slot markers in input are inert', () => {
  const html = formatInlineMd('a \x00HREF0\x00 b \x00CODE0\x00 c [x](https://ok.example/) `k`');
  assert.ok(!html.includes('\x00'), 'NUL must not survive');
  assert.equal((html.match(/https:\/\/ok\.example\//g) || []).length, 1, html);
  assert.equal((html.match(/<code /g) || []).length, 1, html);
  assert.ok(html.includes('a HREF0 b CODE0 c'), html);
});

// Claim: opts.breaks renders single newlines in a paragraph as <br>; the default keeps
// GFM document joining with a space and emits no <br>. rfcKeywords:false suppresses badges.
test('markdown: breaks and rfcKeywords options', () => {
  const md = 'Status: done\nNext: MUST deploy';
  const br = renderMarkdown(md, { breaks: true, rfcKeywords: false });
  assert.equal(br, '<p class="md-p">Status: done<br>Next: MUST deploy</p>');
  const gfm = renderMarkdown(md);
  assert.ok(!gfm.includes('<br>'), gfm);
  assert.ok(gfm.includes('Status: done Next: <span class="md-rfc">MUST</span> deploy'), gfm);
  const injected = renderMarkdown('a <b>x</b>\n<script>alert(1)</script>', { breaks: true });
  assert.ok(!injected.includes('<script>') && !injected.includes('<b>'), injected);
});

// Claim: inline code inside a link URL never lands in the href; the link is not formed and
// the code renders as an inline code element in text (no markup inside any attribute).
test('markdown: inline code inside a URL does not leak into href', () => {
  const html = formatInlineMd('[a](https://x.com/a`b`c)');
  assert.ok(!/href="[^"]*<code/.test(html), html);
  assert.ok(!html.includes('href="https://x.com/a'), html);
  assert.ok(html.includes('<code class="md-code md-inline">b</code>'), html);
  assert.ok(formatInlineMd('[a](https://x.com/abc) `b`').includes('href="https://x.com/abc"'), 'positive control');
});

test('focus: unified FOCUS_TOKENS, Cytoscape styles, CSS parity, SVG & createFocusManager', () => {
  // 1. Cytoscape focus styles MUST use exact same Amber/Cyan/Emerald palette as CSS tokens.
  const cyStyles = getCytoscapeFocusStyles();
  const bySel = Object.fromEntries(cyStyles.map((r) => [r.selector, r.style]));
  assert.equal(bySel['node.hl-focus']['border-color'], FOCUS_TOKENS.focus.border);
  assert.equal(bySel['node.hl-focus']['underlay-color'], FOCUS_TOKENS.focus.color);
  assert.equal(bySel['node:selected']['border-color'], FOCUS_TOKENS.focus.border);
  assert.equal(bySel['node.hl-up']['border-color'], FOCUS_TOKENS.up.border);
  assert.equal(bySel['node.hl-down']['border-color'], FOCUS_TOKENS.down.border);
  assert.equal(bySel['edge.hl-edge-up']['line-color'], FOCUS_TOKENS.up.color);
  assert.equal(bySel['edge.hl-edge-down']['line-color'], FOCUS_TOKENS.down.color);
  assert.equal(bySel['node.dimmed'].opacity, FOCUS_TOKENS.dim.nodeOpacity);

  // 2. Verify webkit.css tokens match FOCUS_TOKENS 1-to-1 (no drift between CSS and Graph JS).
  const css = readFileSync(new URL('./assets/webkit.css', import.meta.url), 'utf8');
  assert.ok(css.includes(`--wk-focus-color: ${FOCUS_TOKENS.focus.color};`));
  assert.ok(css.includes(`--wk-up-color: ${FOCUS_TOKENS.up.color};`));
  assert.ok(css.includes(`--wk-down-color: ${FOCUS_TOKENS.down.color};`));
  assert.ok(css.includes('.projection-table tbody tr.hl-focus'));
  assert.ok(css.includes('svg g.wk-svg-node.hl-focus .wk-node-box'));

  // 3. Verify legend HTML matches unified palette.
  const legend = renderFocusLegendHtml();
  assert.ok(legend.includes(FOCUS_TOKENS.focus.color) && legend.includes('Focus'));
  assert.ok(legend.includes(FOCUS_TOKENS.up.color) && legend.includes('Upstream'));
  assert.ok(legend.includes(FOCUS_TOKENS.down.color) && legend.includes('Downstream'));

  // 4. Unified createFocusManager coordinates DOM cards, Table rows, SVG graph, and Cytoscape identically.
  const makeMockEl = (attr, val) => {
    const classes = new Set();
    const attrs = { [`data-${attr}`]: val };
    return {
      dataset: { [attr]: val },
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        has: (x) => classes.has(x),
      },
      setAttribute: (k, v) => { attrs[k] = v; },
      removeAttribute: (k) => { delete attrs[k]; },
      getAttribute: (k) => attrs[k],
      attrs,
    };
  };
  const makeMockCyEle = (id, extra = {}) => {
    const classes = new Set();
    let selected = false;
    return {
      id: () => id,
      length: 1,
      addClass: (s) => s.split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)),
      removeClass: (s) => s.split(/\s+/).filter(Boolean).forEach((c) => classes.delete(c)),
      hasClass: (c) => classes.has(c),
      select: () => { selected = true; },
      unselect: () => { selected = false; },
      isSelected: () => selected,
      ...extra,
    };
  };

  const edges = [
    { id: 'e1', source: 'ax1', target: 'sp1', kind: 'supports' },
    { id: 'e2', source: 'st1', target: 'sp1', kind: 'pins' },
  ];
  const cardEls = ['ax1', 'sp1', 'st1', 'other'].map((id) => makeMockEl('nid', id));
  const rowEls = ['ax1', 'sp1', 'st1', 'other'].map((id) => makeMockEl('nid', id));
  const svgNodes = ['ax1', 'sp1', 'st1', 'other'].map((id) => makeMockEl('nid', id));
  const svgEdges = ['e1', 'e2'].map((id) => makeMockEl('eid', id));
  const svg = {
    querySelectorAll: (sel) => (sel === '[data-eid]' ? svgEdges : svgNodes),
  };

  const cyNodes = ['ax1', 'sp1', 'st1', 'other'].map((id) => makeMockCyEle(id));
  const cyEdges = [
    makeMockCyEle('e1', { source: () => ({ id: () => 'ax1' }), target: () => ({ id: () => 'sp1' }), data: () => 'supports' }),
    makeMockCyEle('e2', { source: () => ({ id: () => 'st1' }), target: () => ({ id: () => 'sp1' }), data: () => 'pins' }),
  ];
  const cyHandlers = {};
  const cy = {
    batch: (fn) => fn(),
    elements: () => ({
      removeClass: (s) => [...cyNodes, ...cyEdges].forEach((e) => e.removeClass(s)),
      unselect: () => cyNodes.forEach((n) => n.unselect()),
    }),
    getElementById: (id) => cyNodes.find((n) => n.id() === id) || { length: 0 },
    nodes: () => cyNodes,
    edges: () => cyEdges,
    on: (ev, _sel, fn) => { cyHandlers[ev] = fn; },
  };
  bindCytoscapeFocusInteractions(cy);
  bindCytoscapeFocusInteractions(cy); // idempotent
  cyHandlers.mouseover({ target: cyNodes[0] });
  assert.ok(cyNodes[0].hasClass('hl-hover'));
  cyHandlers.mouseout({ target: cyNodes[0] });
  assert.ok(!cyNodes[0].hasClass('hl-hover'));

  const statsEl = { dataset: { baseStats: '4 nodes · 2 edges' }, textContent: '4 nodes · 2 edges' };
  const fm = createFocusManager({
    getContainers: () => [{ querySelectorAll: () => cardEls }, { querySelectorAll: () => rowEls }],
    getCy: () => cy,
    getSvg: () => svg,
    getEdges: () => edges,
    getStatsEl: () => statsEl,
  });

  const chain = fm.apply({ selectedId: 'sp1', syncSelection: true });
  assert.equal(classifyNodeFocus('sp1', 'sp1', chain), 'focus');
  assert.equal(classifyNodeFocus('ax1', 'sp1', chain), 'up');
  assert.equal(classifyNodeFocus('st1', 'sp1', chain), 'down');
  assert.equal(classifyEdgeFocus('e1', 'sp1', chain), 'up');
  assert.equal(classifyEdgeFocus('e2', 'sp1', chain), 'down');

  // Identical focus classification across Cards, Table rows, SVG nodes, and Cytoscape nodes!
  for (const list of [cardEls, rowEls, svgNodes]) {
    assert.ok(list[0].classList.has('hl-up'));
    assert.ok(list[1].classList.has('hl-focus') && list[1].attrs['aria-selected'] === 'true');
    assert.ok(list[2].classList.has('hl-down'));
    assert.ok(list[3].classList.has('dimmed'));
  }
  assert.ok(svgEdges[0].classList.has('hl-edge-up'));
  assert.ok(svgEdges[1].classList.has('hl-edge-down'));
  assert.ok(cyNodes[0].hasClass('hl-up'));
  assert.ok(cyNodes[1].hasClass('hl-focus') && cyNodes[1].isSelected());
  assert.ok(cyNodes[2].hasClass('hl-down'));
  assert.ok(cyNodes[3].hasClass('dimmed'));
  assert.ok(cyEdges[0].hasClass('hl-edge-up'));
  assert.ok(cyEdges[1].hasClass('hl-edge-down'));
  assert.equal(statsEl.textContent, '4 nodes · 2 edges · focus ↑1 ↓1 (Esc)');

  // Clearing resets all views and restores base stats.
  fm.clear({ syncSelection: true });
  assert.equal(statsEl.textContent, '4 nodes · 2 edges');
  assert.ok(!cardEls[1].classList.has('hl-focus'));
  assert.ok(!cyNodes[1].hasClass('hl-focus'));
  assert.ok(!svgNodes[1].classList.has('hl-focus'));
});
