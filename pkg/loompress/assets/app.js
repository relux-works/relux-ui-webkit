import {
  escapeHtml,
  renderMarkdown,
  highlightJSON,
  renderRepoChip,
  computeSelectionFocusChain,
  openReaderModal,
  isReaderModalOpen,
} from './webkit/index.js';

const DATA_URL = './data/spec-graph.json';
const SVG_NS = 'http://www.w3.org/2000/svg';

const TYPE_STYLE = {
  axiom:       { fill: '#221a0b', stroke: '#f59e0b', badge: 'badge-amber',   label: 'AXIOM' },
  spec:        { fill: '#17122b', stroke: '#8b5cf6', badge: 'badge-violet',  label: 'SPEC' },
  profile:     { fill: '#0b221b', stroke: '#34d399', badge: 'badge-emerald', label: 'PROF' },
  registry:    { fill: '#0b1e2c', stroke: '#38bdf8', badge: 'badge-cyan',    label: 'REG' },
  conformance: { fill: '#261119', stroke: '#fb7185', badge: 'badge-rose',    label: 'CONF' },
  adr:         { fill: '#0b1e2c', stroke: '#38bdf8', badge: 'badge-cyan',    label: 'ADR' },
  rfc:         { fill: '#0b1e2c', stroke: '#38bdf8', badge: 'badge-cyan',    label: 'RFC' },
};

const state = {
  graph: null,
  filter: 'all',
  query: '',
  selectedId: null,
  positions: new Map(),
  view: { x: 0, y: 0, scale: 1 },
  dragging: false,
  dragStart: { x: 0, y: 0, vx: 0, vy: 0 },
};

const $ = (id) => document.getElementById(id);

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== null) node.textContent = text;
  return node;
}

function truncate(str, max) {
  if (!str) return '';
  return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

  function computeLayout(nodes) {
    const byDepth = new Map();
    for (const n of nodes) {
      const d = n.depth || 0;
      if (!byDepth.has(d)) byDepth.set(d, []);
      byDepth.get(d).push(n);
    }
    const depths = [...byDepth.keys()].sort((a, b) => a - b);
    const colW = 280;
    const rowH = 112;
    const nodeW = 224;
    const nodeH = 78;
    const pos = new Map();

    // Lay out columns left-to-right; wrap tall columns (> 6 nodes) into compact 2-subcolumn bands.
    let cursorX = 56;
    for (const d of depths) {
      const list = byDepth.get(d);
      const maxPerCol = 6;
      const subCols = Math.ceil(list.length / maxPerCol);
      for (let i = 0; i < list.length; i++) {
        const sc = Math.floor(i / maxPerCol);
        const row = i % maxPerCol;
        const rowsInCol = Math.min(maxPerCol, list.length - sc * maxPerCol);
        const totalH = rowsInCol * rowH;
        const startY = Math.max(44, (540 - totalH) / 2);
        pos.set(list[i].id, {
          x: cursorX + sc * (nodeW + 34),
          y: startY + row * rowH,
          w: nodeW,
          h: nodeH,
        });
      }
      cursorX += subCols * (nodeW + 34) + (colW - nodeW);
    }
    return pos;
  }

  function filteredNodes() {
    if (!state.graph) return [];
    const q = state.query.trim().toLowerCase();
    return state.graph.nodes.filter((n) => {
      if (state.filter !== 'all' && n.type !== state.filter) return false;
      if (!q) return true;
      const workHit = (n.linked_work || []).some((w) =>
        `${w.key} ${w.title} ${w.repo || ''}`.toLowerCase().includes(q)
      );
      return `${n.key} ${n.title} ${n.summary}`.toLowerCase().includes(q) || workHit;
    });
  }

  function focusChain(nodeId) {
    if (!nodeId || !state.graph) return null;
    const { upNodes, downNodes } = computeSelectionFocusChain(state.graph.edges || [], nodeId, false);
    const set = new Set([nodeId, ...upNodes, ...downNodes]);
    return { set, upNodes, downNodes };
  }

  function renderGraph() {
    const svg = $('spec-svg');
    svg.innerHTML = '';
    if (!state.graph) return;

    const defs = el('defs');
    const marker = el('marker', {
      id: 'arrow', viewBox: '0 0 10 10', refX: 8, refY: 5,
      markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse',
    });
    marker.appendChild(el('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: '#64748b' }));
    const markerActive = el('marker', {
      id: 'arrow-active', viewBox: '0 0 10 10', refX: 8, refY: 5,
      markerWidth: 6.5, markerHeight: 6.5, orient: 'auto-start-reverse',
    });
    markerActive.appendChild(el('path', { d: 'M 0 1 L 10 5 L 0 9 z', fill: '#38bdf8' }));
    defs.appendChild(marker);
    defs.appendChild(markerActive);
    svg.appendChild(defs);

    const visible = filteredNodes();
    const visibleIds = new Set(visible.map((n) => n.id));
    const fc = focusChain(state.selectedId);
    const lin = fc ? fc.set : null;

    const viewport = el('g', {
      id: 'graph-viewport',
      transform: `translate(${state.view.x}, ${state.view.y}) scale(${state.view.scale})`,
    });

    const edgeLayer = el('g');
    for (const e of state.graph.edges || []) {
      if (!visibleIds.has(e.source) || !visibleIds.has(e.target)) continue;
      const s = state.positions.get(e.source);
      const t = state.positions.get(e.target);
      if (!s || !t) continue;

      const x1 = s.x + s.w;
      const y1 = s.y + s.h / 2;
      const x2 = t.x;
      const y2 = t.y + t.h / 2;
      const dx = Math.max(46, Math.abs(x2 - x1) * 0.45);
      const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

      const highlighted = !lin || (lin.has(e.source) && lin.has(e.target));
      const isDirect = state.selectedId && (e.source === state.selectedId || e.target === state.selectedId);
      edgeLayer.appendChild(el('path', {
        d,
        fill: 'none',
        stroke: isDirect ? '#38bdf8' : highlighted ? '#64748b' : '#334155',
        'stroke-width': isDirect ? 2.2 : 1.35,
        'stroke-opacity': highlighted ? (isDirect ? 0.95 : 0.6) : 0.16,
        'marker-end': isDirect ? 'url(#arrow-active)' : 'url(#arrow)',
      }));
    }
    viewport.appendChild(edgeLayer);

    const nodeLayer = el('g');
    for (const n of visible) {
      const p = state.positions.get(n.id);
      if (!p) continue;
      const st = TYPE_STYLE[n.type] || TYPE_STYLE.spec;
      const isSel = n.id === state.selectedId;
      const isUp = !!(fc && fc.upNodes.has(n.id));
      const isDown = !!(fc && fc.downNodes.has(n.id));
      const dim = lin && !lin.has(n.id);

      const g = el('g', {
        transform: `translate(${p.x}, ${p.y})`,
        opacity: dim ? 0.24 : 1,
        style: 'cursor:pointer',
      });
      g.addEventListener('click', (ev) => {
        ev.stopPropagation();
        selectNode(n.id);
      });
      g.addEventListener('dblclick', (ev) => {
        ev.stopPropagation();
        selectNode(n.id);
        openNodeReader(n);
      });

      g.appendChild(el('rect', {
        width: p.w, height: p.h, rx: 12,
        fill: st.fill,
        stroke: isSel ? '#fbbf24' : (isUp ? '#38bdf8' : (isDown ? '#34d399' : st.stroke)),
        'stroke-width': isSel ? 2.6 : (isUp || isDown ? 2.0 : 1.3),
      }));
      g.appendChild(el('rect', {
        x: 10, y: 10, width: 46, height: 17, rx: 5,
        fill: st.stroke, 'fill-opacity': 0.18,
      }));
      g.appendChild(el('text', {
        x: 33, y: 22, 'text-anchor': 'middle',
        fill: st.stroke, 'font-size': 9.5, 'font-weight': 700, 'font-family': 'var(--mono)',
      }, st.label));

      g.appendChild(el('text', {
        x: 64, y: 22, fill: '#94a3b8', 'font-size': 10, 'font-family': 'var(--mono)',
      }, truncate(n.key, 20)));

      g.appendChild(el('text', {
        x: 12, y: 45, fill: '#f1f5f9', 'font-size': 12, 'font-weight': 600,
      }, truncate(n.title, 28)));

      const workCount = (n.linked_work || []).length;
      const foot = `${n.support_state || 'supported'} · ${workCount} linked`;
      g.appendChild(el('text', {
        x: 12, y: 65, fill: '#64748b', 'font-size': 10, 'font-family': 'var(--mono)',
      }, foot));

      nodeLayer.appendChild(g);
    }
    viewport.appendChild(nodeLayer);
    svg.appendChild(viewport);
  }

  function selectNode(id) {
    state.selectedId = id;
    renderGraph();
    renderInspector();
  }

  function buildNodeSections(node) {
    const byId = new Map((state.graph?.nodes || []).map((n) => [n.id, n]));
    const premises = (state.graph?.edges || [])
      .filter((e) => e.target === node.id && e.kind === 'supports')
      .map((e) => byId.get(e.source)).filter(Boolean);
    const dependents = (state.graph?.edges || [])
      .filter((e) => e.source === node.id && e.kind === 'supports')
      .map((e) => byId.get(e.target)).filter(Boolean);

    const renderNodeList = (items, emptyText) => items.length === 0
      ? `<div class="ins-meta">${emptyText}</div>`
      : `<div class="ins-list">${items.map((it) => `
          <div class="ins-item" data-jump="${escapeHtml(it.id)}">
            <div class="ins-item-row">
              <span class="ins-key">${escapeHtml(it.key)}</span>
              <span class="ins-meta">${escapeHtml(it.type)}</span>
            </div>
            <div>${escapeHtml(truncate(it.title, 58))}</div>
          </div>`).join('')}</div>`;

    const work = node.linked_work || [];
    const workHtml = work.length === 0
      ? '<div class="ins-meta">No operational nodes pinned directly.</div>'
      : `<div class="ins-list">${work.map((w) => `
          <div class="ins-item">
            <div class="ins-item-row">
              <span class="ins-key">${escapeHtml(w.key)}</span>
              ${w.repo ? renderRepoChip(w.repo) : `<span class="badge badge-cyan">${escapeHtml(w.dimension)}</span>`}
            </div>
            <div>${escapeHtml(truncate(w.title, 56))}</div>
            <div class="ins-meta">${escapeHtml(w.type)} · ${escapeHtml(w.state)}${w.stale ? ' · STALE' : ''}</div>
          </div>`).join('')}</div>`;

    return { premises, dependents, work, renderNodeList, workHtml };
  }

  function openNodeReader(node) {
    if (!node) return;
    const st = TYPE_STYLE[node.type] || TYPE_STYLE.spec;
    const { premises, dependents, work, renderNodeList, workHtml } = buildNodeSections(node);
    const badgesHtml = `
      <span class="badge ${st.badge}">${escapeHtml(st.label)}</span>
      <span class="badge badge-emerald">${escapeHtml(node.support_state || 'supported')}</span>
      <span class="ins-meta">rev: ${escapeHtml(node.head_revision_id || '—')} · depth: ${node.depth}</span>`;
    const mdText = node.body || node.summary || '';
    const extraHtml = `
      <div class="ins-section">
        <div class="ins-label">Grounded On (${premises.length})</div>
        ${renderNodeList(premises, 'Root assertion (no upstream premises).')}
      </div>
      <div class="ins-section">
        <div class="ins-label">Supports (${dependents.length})</div>
        ${renderNodeList(dependents, 'Leaf specification.')}
      </div>
      <div class="ins-section">
        <div class="ins-label">Linked Delivery &amp; Release Work (${work.length})</div>
        ${workHtml}
      </div>`;
    openReaderModal({
      key: node.key,
      title: node.title,
      badgesHtml,
      bodyMarkdown: mdText,
      extraHtml,
      onJump: (jumpId) => {
        selectNode(jumpId);
        const next = state.graph?.nodes.find((n) => n.id === jumpId);
        if (next) openNodeReader(next);
      },
    });
  }

  function renderInspector() {
    const empty = $('inspector-empty');
    const body = $('inspector-body');
    const node = state.graph?.nodes.find((n) => n.id === state.selectedId);
    if (!node) {
      empty.classList.remove('hidden');
      body.classList.add('hidden');
      return;
    }
    empty.classList.add('hidden');
    body.classList.remove('hidden');

    const st = TYPE_STYLE[node.type] || TYPE_STYLE.spec;
    const { premises, dependents, work, renderNodeList, workHtml } = buildNodeSections(node);

    body.innerHTML = `
      <div class="ins-head">
        <span class="badge ${st.badge}">${escapeHtml(st.label)}</span>
        <span class="badge badge-emerald">${escapeHtml(node.support_state || 'supported')}</span>
        <span class="ins-key">${escapeHtml(node.key)}</span>
      </div>
      <div class="ins-title-row">
        <h3 class="ins-title ins-expand-trigger" title="Open in Reader Modal">${escapeHtml(node.title)}</h3>
        <button type="button" class="btn-like ins-expand-btn" title="Expand in full Reader Modal">⤢ Expand</button>
      </div>
      <p class="ins-summary ins-expand-trigger" title="Open in Reader Modal">${escapeHtml(node.summary || 'No summary body recorded.')}</p>
      <div class="ins-meta">rev: ${escapeHtml(node.head_revision_id || '—')} · depth: ${node.depth} · ${(node.body || node.summary || '').length.toLocaleString()} chars</div>
      ${node.body && node.body.length > 260 ? `
      <details class="ins-full-spec">
        <summary class="ins-full-spec-summary mono">Read Full Node Specification (${node.body.split('\n').length} lines) ▾</summary>
        <div class="compiled-node-md ins-full-spec-body">${renderMarkdown(node.body, { emptyHtml: '<p class="ins-meta">No specification content recorded.</p>' })}</div>
      </details>` : ''}
      <div class="ins-section">
        <div class="ins-label">Grounded On (${premises.length})</div>
        ${renderNodeList(premises, 'Root assertion (no upstream premises).')}
      </div>
      <div class="ins-section">
        <div class="ins-label">Supports (${dependents.length})</div>
        ${renderNodeList(dependents, 'Leaf specification.')}
      </div>
      <div class="ins-section">
        <div class="ins-label">Linked Delivery &amp; Release Work (${work.length})</div>
        ${workHtml}
      </div>`;

    body.querySelectorAll('.ins-expand-btn, .ins-expand-trigger').forEach((btn) => {
      btn.addEventListener('click', () => openNodeReader(node));
    });
    body.querySelectorAll('[data-jump]').forEach((card) => {
      card.addEventListener('click', () => selectNode(card.getAttribute('data-jump')));
    });
    if (isReaderModalOpen()) {
      openNodeReader(node);
    }
  }

  function fitView() {
    const svg = $('spec-svg');
    const visible = filteredNodes();
    if (!visible.length) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of visible) {
      const p = state.positions.get(n.id);
      if (!p) continue;
      minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + p.w); maxY = Math.max(maxY, p.y + p.h);
    }
    const rect = svg.getBoundingClientRect();
    const bw = Math.max(1, maxX - minX + 72);
    const bh = Math.max(1, maxY - minY + 72);
    const scale = Math.min(1.08, Math.max(0.32, Math.min(rect.width / bw, rect.height / bh)));
    state.view.scale = scale;
    state.view.x = (rect.width - (maxX - minX) * scale) / 2 - minX * scale;
    state.view.y = (rect.height - (maxY - minY) * scale) / 2 - minY * scale;
    renderGraph();
  }

  function zoomBy(factor) {
    const svg = $('spec-svg');
    const rect = svg.getBoundingClientRect();
    const cx = rect.width / 2, cy = rect.height / 2;
    const next = Math.min(2.2, Math.max(0.28, state.view.scale * factor));
    const ratio = next / state.view.scale;
    state.view.x = cx - (cx - state.view.x) * ratio;
    state.view.y = cy - (cy - state.view.y) * ratio;
    state.view.scale = next;
    renderGraph();
  }

  function wireInteractions() {
    const svg = $('spec-svg');
    svg.addEventListener('mousedown', (e) => {
      state.dragging = true;
      svg.classList.add('dragging');
      state.dragStart = { x: e.clientX, y: e.clientY, vx: state.view.x, vy: state.view.y };
    });
    window.addEventListener('mousemove', (e) => {
      if (!state.dragging) return;
      state.view.x = state.dragStart.vx + (e.clientX - state.dragStart.x);
      state.view.y = state.dragStart.vy + (e.clientY - state.dragStart.y);
      const vp = $('graph-viewport');
      if (vp) vp.setAttribute('transform', `translate(${state.view.x}, ${state.view.y}) scale(${state.view.scale})`);
    });
    window.addEventListener('mouseup', () => {
      state.dragging = false;
      svg.classList.remove('dragging');
    });
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomBy(e.deltaY < 0 ? 1.12 : 0.89);
    }, { passive: false });
    svg.addEventListener('click', () => {
      if (state.selectedId) { state.selectedId = null; renderGraph(); renderInspector(); }
    });

    document.querySelectorAll('.chip[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.chip[data-filter]').forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        state.filter = btn.getAttribute('data-filter');
        renderGraph();
        fitView();
      });
    });
    $('graph-search').addEventListener('input', (e) => {
      state.query = e.target.value;
      renderGraph();
    });
    $('btn-zoom-in').addEventListener('click', () => zoomBy(1.2));
    $('btn-zoom-out').addEventListener('click', () => zoomBy(0.82));
    $('btn-zoom-fit').addEventListener('click', fitView);
    $('btn-reload').addEventListener('click', loadGraph);
  }

  async function loadGraph() {
    try {
      const res = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.graph = data;
      state.positions = computeLayout(data.nodes || []);

      $('stat-axioms').textContent = data.stats?.axioms ?? 0;
      $('stat-specs').textContent = data.stats?.specs ?? 0;
      $('stat-edges').textContent = data.stats?.support_edges ?? 0;
      const extraCount = (data.stats?.profiles ?? 0) + (data.stats?.registries ?? 0) + (data.stats?.conformance ?? 0);
      $('stat-work').textContent = (data.stats?.linked_work_items || extraCount) ?? 0;
      $('stat-seq').textContent = `#${data.as_of_seq ?? 0}`;
      $('header-seq-text').textContent = `seq #${data.as_of_seq ?? 0}`;

      const trig = data.trigger
        ? ` · hook ${data.trigger.delivery_key.slice(0, 12)}`
        : ' · snapshot sync';
      $('sync-timestamp').textContent = `as_of_seq=${data.as_of_seq}${trig} · ${new Date(data.generated_at).toLocaleTimeString()}`;
      const provEl = $('hero-provenance');
      if (provEl) {
        provEl.textContent = data.trigger
          ? `HMAC hook ${data.trigger.delivery_key.slice(0, 12)} · seq #${data.as_of_seq}`
          : `snapshot · seq #${data.as_of_seq}`;
      }

      if (!state.selectedId && data.nodes?.length) {
        const latestSpec = [...data.nodes].reverse().find((n) => n.type === 'spec') || data.nodes[0];
        state.selectedId = latestSpec.id;
      }
      const typesPresent = new Set((data.nodes || []).map((n) => n.type));
      $('chip-filter-profile')?.classList.toggle('hidden', !typesPresent.has('profile'));
      $('chip-filter-registry')?.classList.toggle('hidden', !typesPresent.has('registry'));
      $('chip-filter-conformance')?.classList.toggle('hidden', !typesPresent.has('conformance'));
      $('chip-filter-adr')?.classList.toggle('hidden', !typesPresent.has('adr') && !typesPresent.has('rfc'));

      renderCompiledSpec(data);
      fitView();
      renderInspector();
    } catch (err) {
      $('sync-timestamp').textContent = `Unable to load spec-graph.json (${err.message})`;
    }
  }

  let compiledMarkdownText = '';

  function renderCompiledSpec(data) {
    const renderedEl = $('compiled-spec-rendered');
    const codeEl = $('compiled-spec-code');
    const statsEl = $('compiled-spec-stats');
    if (!renderedEl || !codeEl) return;

    const nodes = [...(data.nodes || [])];
    const orderMap = { axiom: 1, spec: 2, profile: 3, registry: 4, conformance: 5, adr: 6, rfc: 6 };
    const titleMap = {
      1: '1. Root Axioms (Foundational Invariants)',
      2: '2. Normative Specifications (RFC 2119 / RFC 8174)',
      3: '3. Domain & Composition Profiles',
      4: '4. SSOT Machine-Readable Registries & Schemas',
      5: '5. Executable Conformance Suites & Vector Matrices',
      6: '6. Architectural Decision Records & RFCs',
    };
    nodes.sort((a, b) => {
      const oa = orderMap[a.type] || 7;
      const ob = orderMap[b.type] || 7;
      if (oa !== ob) return oa - ob;
      if ((a.depth || 0) !== (b.depth || 0)) return (a.depth || 0) - (b.depth || 0);
      return String(a.key).localeCompare(String(b.key));
    });

    compiledMarkdownText = data.compiled_markdown || '';
    if (!compiledMarkdownText) {
      compiledMarkdownText = nodes.map((n) =>
        `### ${n.key} — ${n.title}\n\n- Type: ${n.type} · Support: ${n.support_state || 'supported'} · Depth: ${n.depth}\n\n${n.body || n.summary || ''}`
      ).join('\n\n---\n\n');
    }
    codeEl.textContent = compiledMarkdownText;
    const lineCount = compiledMarkdownText.split('\n').length;
    if (statsEl) {
      statsEl.textContent = `${nodes.length} nodes · ${lineCount} lines · seq #${data.as_of_seq ?? 0}`;
    }

    const byId = new Map(nodes.map((n) => [n.id, n]));
    const premisesOf = new Map();
    for (const e of data.edges || []) {
      if (e.kind !== 'supports') continue;
      if (!premisesOf.has(e.target)) premisesOf.set(e.target, []);
      const p = byId.get(e.source);
      if (p) premisesOf.get(e.target).push(p);
    }

    const groups = new Map();
    for (const n of nodes) {
      const ord = orderMap[n.type] || 6;
      if (!groups.has(ord)) groups.set(ord, []);
      groups.get(ord).push(n);
    }

    renderedEl.innerHTML = [...groups.entries()].map(([ord, list]) => `
      <div class="compiled-sec-group">
        <h4 class="compiled-sec-heading">${escapeHtml(titleMap[ord] || 'Specifications')} (${list.length})</h4>
        ${list.map((n) => {
          const st = TYPE_STYLE[n.type] || TYPE_STYLE.spec;
          const prems = premisesOf.get(n.id) || [];
          const premHtml = prems.length
            ? `<span class="ins-meta">Grounded on: ${prems.map((p) => `<code>${escapeHtml(p.key)}</code>`).join(', ')}</span>`
            : `<span class="ins-meta">Root assertion (depth 0)</span>`;
          return `
            <article class="compiled-node-card" id="compiled-node-${escapeHtml(n.key)}">
              <div class="compiled-node-head">
                <div class="compiled-node-head-left">
                  <span class="badge ${st.badge}">${escapeHtml(st.label)}</span>
                  <span class="ins-key">${escapeHtml(n.key)}</span>
                  <span class="badge badge-emerald">${escapeHtml(n.support_state || 'supported')}</span>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                  ${premHtml}
                  <button type="button" class="btn-like ins-expand-btn" data-reader-id="${escapeHtml(n.id)}" title="Open in Reader Modal">⤢ Reader</button>
                </div>
              </div>
              <h5 class="compiled-node-title" data-reader-id="${escapeHtml(n.id)}" style="cursor:pointer">${escapeHtml(n.title)}</h5>
              <div class="compiled-node-md">${renderMarkdown(n.body || n.summary || '', { emptyHtml: '<p class="ins-meta">No specification content recorded.</p>' })}</div>
            </article>`;
        }).join('')}
      </div>
    `).join('');
    renderedEl.querySelectorAll('[data-reader-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = byId.get(btn.getAttribute('data-reader-id'));
        if (target) openNodeReader(target);
      });
    });
  }

  function wireCompiledSpecUI() {
    document.querySelectorAll('[data-spec-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-spec-view]').forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        const mode = btn.getAttribute('data-spec-view');
        $('compiled-spec-rendered')?.classList.toggle('hidden', mode !== 'rendered');
        $('compiled-spec-raw')?.classList.toggle('hidden', mode !== 'markdown');
      });
    });
    $('btn-copy-compiled-spec')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(compiledMarkdownText || '');
        const b = $('btn-copy-compiled-spec');
        b.textContent = 'Copied ✓';
        setTimeout(() => { b.textContent = 'Copy Full Spec'; }, 1400);
      } catch (_) {}
    });
  }

  const CONFIG_URL = './data/config-example.json';
  const cfgState = { data: null, tab: 'hooks', schemaIdx: 0, rawText: '' };

  function renderConfig() {
    const codeEl = $('config-code-el');
    const pillsEl = $('config-schema-pills');
    const cfg = cfgState.data?.config;
    if (!cfg || !codeEl) return;

    pillsEl.classList.toggle('hidden', cfgState.tab !== 'schemas');
    let payload = cfg;
    if (cfgState.tab === 'hooks') {
      payload = { hooks: cfg.hooks || [] };
    } else if (cfgState.tab === 'reactions') {
      const rx = (cfg.schemas || [])
        .filter((s) => Array.isArray(s.reactions) && s.reactions.length > 0)
        .map((s) => ({ schema_id: s.id, reactions: s.reactions }));
      payload = { reactions_by_schema: rx };
    } else if (cfgState.tab === 'guide') {
      payload = { project_guide: cfg.project_guide || {}, dimensions: cfg.dimensions || [] };
    } else if (cfgState.tab === 'schemas') {
      const list = cfg.schemas || [];
      if (cfgState.schemaIdx >= list.length) cfgState.schemaIdx = 0;
      pillsEl.innerHTML = list.map((s, i) =>
        `<button class="chip ${i === cfgState.schemaIdx ? 'active' : ''}" data-schema-idx="${i}" type="button">${escapeHtml(s.id)} v${s.version || 1}</button>`
      ).join('');
      pillsEl.querySelectorAll('[data-schema-idx]').forEach((b) => {
        b.addEventListener('click', () => {
          cfgState.schemaIdx = Number(b.getAttribute('data-schema-idx'));
          renderConfig();
        });
      });
      payload = list[cfgState.schemaIdx] || {};
    }
    cfgState.rawText = JSON.stringify(payload, null, 2);
    codeEl.innerHTML = highlightJSON(payload);
  }

  async function loadConfig() {
    const metaEl = $('config-sync-meta');
    const badgesEl = $('config-badges');
    try {
      const res = await fetch(`${CONFIG_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      cfgState.data = data;

      const trig = data.trigger
        ? ` · hook ${data.trigger.delivery_key.slice(0, 12)}`
        : ' · snapshot sync';
      metaEl.textContent = `as_of_seq=${data.as_of_seq}${trig} · ${new Date(data.generated_at).toLocaleTimeString()}`;

      const st = data.stats || {};
      badgesEl.innerHTML = [
        `${st.dimensions ?? 0} dims`,
        `${st.schemas ?? 0} schemas`,
        `${st.rules ?? 0} rules`,
        `${st.reactions ?? 0} reactions`,
        `${st.hooks ?? 0} hooks`,
      ].map((t) => `<span class="badge badge-cyan">${escapeHtml(t)}</span>`).join('');
      renderConfig();
    } catch (err) {
      metaEl.textContent = `Unable to load config-example.json (${err.message})`;
    }
  }

  function wireConfigUI() {
    document.querySelectorAll('[data-cfg-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-cfg-tab]').forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        cfgState.tab = btn.getAttribute('data-cfg-tab');
        renderConfig();
      });
    });
    $('btn-reload-config')?.addEventListener('click', loadConfig);
    $('btn-copy-config')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(cfgState.rawText || '');
        const b = $('btn-copy-config');
        b.textContent = 'Copied ✓';
        setTimeout(() => { b.textContent = 'Copy JSON'; }, 1400);
      } catch (_) {}
    });
  }

document.addEventListener('DOMContentLoaded', () => {
  wireInteractions();
  wireConfigUI();
  wireCompiledSpecUI();
  loadGraph();
  loadConfig();
});
