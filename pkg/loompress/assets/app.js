(() => {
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

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatInlineMd(text) {
    const codeSlots = [];
    let s = String(text ?? '').replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = codeSlots.length;
      codeSlots.push(`<code class="md-code">${escapeHtml(code)}</code>`);
      return `\x00CODE${idx}\x00`;
    });
    s = escapeHtml(s);
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|#[a-zA-Z0-9_-]+)\)/g, (_, label, url) => {
      const ext = url.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a class="md-link" href="${url}"${ext}>${label}</a>`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
    s = s.replace(/\b(MUST NOT|SHALL NOT|SHOULD NOT|MUST|REQUIRED|SHALL|SHOULD|RECOMMENDED|MAY|OPTIONAL)\b/g,
      '<span class="md-rfc">$1</span>');
    s = s.replace(/\x00CODE(\d+)\x00/g, (_, idx) => codeSlots[Number(idx)] || '');
    return s;
  }

  function renderMarkdown(md) {
    if (!md) return '<p class="ins-meta">No specification content recorded.</p>';
    const lines = String(md).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      const fenceMatch = line.match(/^```([a-zA-Z0-9_-]*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || '';
        i++;
        const codeLines = [];
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        const rawCode = codeLines.join('\n');
        let renderedCode = escapeHtml(rawCode);
        if (lang.toLowerCase() === 'json') {
          try {
            renderedCode = highlightJSON(JSON.parse(rawCode));
          } catch (_) {}
        }
        const langBadge = lang ? `<div class="md-code-header mono">${escapeHtml(lang)}</div>` : '';
        out.push(`<div class="md-code-block">${langBadge}<pre class="md-pre"><code>${renderedCode}</code></pre></div>`);
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(?:---|\*\*\*|___)\s*$/.test(line.trim())) {
        out.push('<hr class="md-hr" />');
        i++;
        continue;
      }

      // Heading
      const hMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (hMatch) {
        const lvl = Math.min(6, hMatch[1].length);
        out.push(`<h${lvl} class="md-h md-h${lvl}">${formatInlineMd(hMatch[2].trim())}</h${lvl}>`);
        i++;
        continue;
      }

      // Markdown table
      if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) {
        const parseRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const headers = parseRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
          rows.push(parseRow(lines[i]));
          i++;
        }
        const thead = `<thead><tr>${headers.map((h) => `<th>${formatInlineMd(h)}</th>`).join('')}</tr></thead>`;
        const tbody = `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${formatInlineMd(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
        out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
        continue;
      }

      // Blockquote
      if (/^\s*>\s?/.test(line)) {
        const qLines = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
          qLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push(`<blockquote class="md-quote">${qLines.map(formatInlineMd).join('<br />')}</blockquote>`);
        continue;
      }

      // Unordered or ordered list
      if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
        const isOrdered = /^\s*\d+\.\s+/.test(line);
        const tag = isOrdered ? 'ol' : 'ul';
        const items = [];
        while (i < lines.length && /^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
          const itemText = lines[i].replace(/^\s*(?:[-*+]|\d+\.)\s+/, '');
          items.push(`<li>${formatInlineMd(itemText)}</li>`);
          i++;
        }
        out.push(`<${tag} class="md-list">${items.join('')}</${tag}>`);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^```/.test(lines[i]) &&
        !/^(#{1,6})\s+/.test(lines[i]) &&
        !/^(?:---|\*\*\*|___)\s*$/.test(lines[i].trim()) &&
        !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i])
      ) {
        pLines.push(lines[i].trim());
        i++;
      }
      if (pLines.length) {
        out.push(`<p class="md-p">${formatInlineMd(pLines.join(' '))}</p>`);
      } else {
        i++;
      }
    }
    return out.join('\n');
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

  function lineageSet(nodeId) {
    if (!nodeId || !state.graph) return null;
    const set = new Set([nodeId]);
    const edges = state.graph.edges || [];
    let changed = true;
    while (changed) {
      changed = false;
      for (const e of edges) {
        if (set.has(e.target) && !set.has(e.source)) { set.add(e.source); changed = true; }
      }
    }
    const down = new Set([nodeId]);
    changed = true;
    while (changed) {
      changed = false;
      for (const e of edges) {
        if (down.has(e.source) && !down.has(e.target)) { down.add(e.target); changed = true; }
      }
    }
    for (const id of down) set.add(id);
    return set;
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
    const lin = lineageSet(state.selectedId);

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

      g.appendChild(el('rect', {
        width: p.w, height: p.h, rx: 12,
        fill: st.fill,
        stroke: isSel ? '#38bdf8' : st.stroke,
        'stroke-width': isSel ? 2.4 : 1.3,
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

    const byId = new Map(state.graph.nodes.map((n) => [n.id, n]));
    const premises = (state.graph.edges || [])
      .filter((e) => e.target === node.id && e.kind === 'supports')
      .map((e) => byId.get(e.source)).filter(Boolean);
    const dependents = (state.graph.edges || [])
      .filter((e) => e.source === node.id && e.kind === 'supports')
      .map((e) => byId.get(e.target)).filter(Boolean);

    const st = TYPE_STYLE[node.type] || TYPE_STYLE.spec;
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

    const GITHUB_ICON_SVG = '<svg class="gh-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';
    const formatRepoMeta = (raw) => {
      let s = String(raw || '').trim()
        .replace(/^https?:\/\/github\.com\//i, '')
        .replace(/^github\.com\//i, '')
        .replace(/^git@github\.com:/i, '')
        .replace(/\.git$/i, '')
        .replace(/^\/+|\/+$/g, '');
      const full = s.includes('/') ? s : `relux-works/${s}`;
      const short = (s.includes('/') ? s.split('/').pop() : s).replace(/^axiloom-configurator-client$/, 'configurator-client');
      return { full, short, url: `https://github.com/${full}` };
    };
    const renderRepoChip = (raw) => {
      const m = formatRepoMeta(raw);
      return `<a class="repo-chip mono" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(m.full)}">${GITHUB_ICON_SVG}<span class="repo-slug">${escapeHtml(m.short)}</span></a>`;
    };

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

    body.innerHTML = `
      <div class="ins-head">
        <span class="badge ${st.badge}">${escapeHtml(st.label)}</span>
        <span class="badge badge-emerald">${escapeHtml(node.support_state || 'supported')}</span>
        <span class="ins-key">${escapeHtml(node.key)}</span>
      </div>
      <h3 class="ins-title">${escapeHtml(node.title)}</h3>
      <p class="ins-summary">${escapeHtml(node.summary || 'No summary body recorded.')}</p>
      <div class="ins-meta">rev: ${escapeHtml(node.head_revision_id || '—')} · depth: ${node.depth} · ${(node.body || node.summary || '').length.toLocaleString()} chars</div>
      ${node.body && node.body.length > 260 ? `
      <details class="ins-full-spec">
        <summary class="ins-full-spec-summary mono">Read Full Node Specification (${node.body.split('\n').length} lines) ▾</summary>
        <div class="compiled-node-md ins-full-spec-body">${renderMarkdown(node.body)}</div>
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

    body.querySelectorAll('[data-jump]').forEach((card) => {
      card.addEventListener('click', () => selectNode(card.getAttribute('data-jump')));
    });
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
                ${premHtml}
              </div>
              <h5 class="compiled-node-title">${escapeHtml(n.title)}</h5>
              <div class="compiled-node-md">${renderMarkdown(n.body || n.summary || '')}</div>
            </article>`;
        }).join('')}
      </div>
    `).join('');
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

  function highlightJSON(obj) {
    const raw = JSON.stringify(obj, null, 2);
    cfgState.rawText = raw;
    return escapeHtml(raw).replace(
      /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
      (m) => {
        if (/^"/.test(m)) return /:$/.test(m) ? `<span class="jk">${m}</span>` : `<span class="js">${m}</span>`;
        if (/true|false|null/.test(m)) return `<span class="jb">${m}</span>`;
        return `<span class="jn">${m}</span>`;
      }
    );
  }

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
})();
