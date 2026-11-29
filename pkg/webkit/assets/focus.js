// relux-ui-webkit/focus.js — Unified Focus & Active-Selection Mechanism across HTML cards,
// table rows, tree items, Cytoscape graph nodes, and SVG graph nodes (SPEC-034 / BUG-001).

export const FOCUS_TOKENS = Object.freeze({
  focus: Object.freeze({
    color: '#fbbf24',
    border: '#fbbf24',
    ring: 'rgba(251, 191, 36, 0.75)',
    glow: 'rgba(251, 191, 36, 0.38)',
    bg: 'rgba(251, 191, 36, 0.18)',
    surface: '#302612',
    badgeBg: '#fbbf24',
    badgeText: '#111827',
    badgeBorder: '#fde68a',
    badgeLabel: '⦿ FOCUS',
    borderWidth: 3.5,
    underlayPadding: 7,
    underlayOpacity: 0.32,
  }),
  up: Object.freeze({
    color: '#38bdf8',
    border: '#38bdf8',
    ring: 'rgba(56, 189, 248, 0.55)',
    glow: 'rgba(56, 189, 248, 0.24)',
    bg: 'rgba(56, 189, 248, 0.12)',
    surface: '#102840',
    edgeText: '#bae6fd',
    badgeLabel: '↑ UP',
    borderWidth: 2.8,
    underlayPadding: 4,
    underlayOpacity: 0.22,
  }),
  down: Object.freeze({
    color: '#34d399',
    border: '#34d399',
    ring: 'rgba(52, 211, 153, 0.55)',
    glow: 'rgba(52, 211, 153, 0.24)',
    bg: 'rgba(52, 211, 153, 0.12)',
    surface: '#0e2d25',
    edgeText: '#a7f3d0',
    badgeLabel: '↓ DOWN',
    borderWidth: 2.8,
    underlayPadding: 4,
    underlayOpacity: 0.22,
  }),
  hover: Object.freeze({
    color: '#fbbf24',
    border: 'rgba(251, 191, 36, 0.72)',
    glow: 'rgba(251, 191, 36, 0.22)',
    bg: 'rgba(251, 191, 36, 0.08)',
    borderWidth: 2.6,
    underlayPadding: 4,
    underlayOpacity: 0.18,
  }),
  dim: Object.freeze({
    nodeOpacity: 0.22,
    textOpacity: 0.35,
    edgeOpacity: 0.10,
    hoverOpacity: 0.65,
  }),
  edgeWidth: Object.freeze({
    default: 1.6,
    highlighted: 2.8,
  }),
  radius: 7,
});

export const FOCUS_CLASSES = Object.freeze(['selected', 'hl-focus', 'hl-up', 'hl-down', 'dimmed']);
export const FOCUS_EDGE_CLASSES = Object.freeze(['dimmed', 'hl-edge-up', 'hl-edge-down']);
export const FOCUS_HOVER_CLASS = 'hl-hover';

const EMPTY_CHAIN = Object.freeze({
  upNodes: new Set(),
  downNodes: new Set(),
  upEdges: new Set(),
  downEdges: new Set(),
});

function emptyChain() {
  return { upNodes: new Set(), downNodes: new Set(), upEdges: new Set(), downEdges: new Set() };
}

/**
 * computeSelectionFocusChain runs upstream & downstream BFS over graph edges:
 * - Upstream (upNodes): incoming contains/supports/blocked_by/etc., outgoing pins (src -> dst), same_entity.
 * - Downstream (downNodes): outgoing contains/supports/blocked_by/evidences/transitive, incoming pins (dst -> src), same_entity.
 */
export function computeSelectionFocusChain(edges, selectedId, oneHop = false) {
  const upNodes = new Set();
  const upEdges = new Set();
  const downNodes = new Set();
  const downEdges = new Set();
  if (!selectedId || !Array.isArray(edges) || !edges.length) {
    return { upNodes, downNodes, upEdges, downEdges };
  }

  const incident = new Map();
  const addInc = (nid, edge) => {
    let list = incident.get(nid);
    if (!list) {
      list = [];
      incident.set(nid, list);
    }
    list.push(edge);
  };
  for (const edge of edges) {
    if (!edge || !edge.source || !edge.target) continue;
    addInc(edge.source, edge);
    if (edge.target !== edge.source) addInc(edge.target, edge);
  }

  const upQ = [[selectedId, 0]];
  const upSeen = new Set([selectedId]);
  while (upQ.length) {
    const [id, depth] = upQ.shift();
    if (oneHop && depth >= 1) continue;
    for (const edge of incident.get(id) || []) {
      const k = edge.kind;
      const src = edge.source;
      const dst = edge.target;
      let next = null;
      if (k === 'pins') {
        if (src === id) next = dst;
      } else if (k === 'same_entity') {
        next = src === id ? dst : src;
      } else if (dst === id) {
        next = src;
      }
      if (next) {
        if (edge.id) upEdges.add(edge.id);
        if (!upSeen.has(next)) {
          upSeen.add(next);
          upNodes.add(next);
          upQ.push([next, depth + 1]);
        }
      }
    }
  }

  const downQ = [[selectedId, 0]];
  const downSeen = new Set([selectedId]);
  while (downQ.length) {
    const [id, depth] = downQ.shift();
    if (oneHop && depth >= 1) continue;
    for (const edge of incident.get(id) || []) {
      const k = edge.kind;
      const src = edge.source;
      const dst = edge.target;
      let next = null;
      if (k === 'pins') {
        if (dst === id) next = src;
      } else if (k === 'same_entity') {
        next = src === id ? dst : src;
      } else if (src === id) {
        next = dst;
      }
      if (next) {
        if (edge.id) downEdges.add(edge.id);
        if (!downSeen.has(next)) {
          downSeen.add(next);
          downNodes.add(next);
          downQ.push([next, depth + 1]);
        }
      }
    }
  }

  return { upNodes, downNodes, upEdges, downEdges };
}

export function classifyNodeFocus(nodeId, selectedId, chain) {
  if (!selectedId) return 'none';
  if (nodeId === selectedId) return 'focus';
  if (chain && chain.upNodes && chain.upNodes.has(nodeId)) return 'up';
  if (chain && chain.downNodes && chain.downNodes.has(nodeId)) return 'down';
  return 'dimmed';
}

export function classifyEdgeFocus(edge, selectedId, chain) {
  if (!selectedId || !edge) return 'none';
  const id = typeof edge === 'string' ? edge : edge.id;
  if (id && chain && chain.upEdges && chain.upEdges.has(id)) return 'up';
  if (id && chain && chain.downEdges && chain.downEdges.has(id)) return 'down';
  return 'dimmed';
}

function updateFocusStats(statsEl, chain, active) {
  if (!statsEl) return;
  if (!active) {
    if (statsEl.dataset && statsEl.dataset.baseStats) {
      statsEl.textContent = statsEl.dataset.baseStats;
    }
    return;
  }
  if (statsEl.dataset && !statsEl.dataset.baseStats) {
    statsEl.dataset.baseStats = statsEl.textContent;
  }
  const base = (statsEl.dataset && statsEl.dataset.baseStats) || statsEl.textContent || '';
  statsEl.textContent = `${base} · focus ↑${chain.upNodes.size} ↓${chain.downNodes.size} (Esc)`;
}

function setFocusRoleAttr(el, role) {
  if (typeof el.setAttribute !== 'function') return;
  if (role && role !== 'none') el.setAttribute('data-focus-role', role);
  else if (typeof el.removeAttribute === 'function') el.removeAttribute('data-focus-role');
}

function setAriaSelected(el, isSelected) {
  if (typeof el.setAttribute !== 'function') return;
  if (isSelected) el.setAttribute('aria-selected', 'true');
  else if (typeof el.removeAttribute === 'function') el.removeAttribute('aria-selected');
}

/**
 * getCytoscapeFocusStyles returns canonical Cytoscape node/edge focus, hover, upstream,
 * downstream, and dim styles derived strictly from FOCUS_TOKENS so Graph Explorer nodes
 * match HTML Cards, Table rows, and Tree items 1-to-1.
 */
export function getCytoscapeFocusStyles(tokens = FOCUS_TOKENS) {
  const { focus, up, down, hover, dim, edgeWidth } = tokens;
  return [
    {
      selector: 'node:selected',
      style: {
        'background-color': focus.surface,
        'border-color': focus.border,
        'border-width': focus.borderWidth,
        'underlay-color': focus.color,
        'underlay-padding': focus.underlayPadding,
        'underlay-opacity': focus.underlayOpacity,
        'underlay-shape': 'round-rectangle',
        'overlay-opacity': 0,
        'z-index': 30,
      },
    },
    {
      selector: `node.${FOCUS_HOVER_CLASS}`,
      style: {
        'border-color': hover.color,
        'border-width': hover.borderWidth,
        'underlay-color': hover.color,
        'underlay-padding': hover.underlayPadding,
        'underlay-opacity': hover.underlayOpacity,
        'underlay-shape': 'round-rectangle',
        'z-index': 25,
      },
    },
    {
      selector: 'node.dimmed',
      style: {
        opacity: dim.nodeOpacity,
        'text-opacity': dim.textOpacity,
        'underlay-opacity': 0,
        'z-index': 1,
      },
    },
    {
      selector: `node.dimmed.${FOCUS_HOVER_CLASS}`,
      style: {
        opacity: dim.hoverOpacity,
        'text-opacity': 0.85,
        'border-color': hover.color,
        'border-width': hover.borderWidth,
        'underlay-color': hover.color,
        'underlay-padding': hover.underlayPadding,
        'underlay-opacity': hover.underlayOpacity,
        'underlay-shape': 'round-rectangle',
        'z-index': 18,
      },
    },
    {
      selector: 'edge.dimmed',
      style: {
        opacity: dim.edgeOpacity,
        'text-opacity': 0,
        'z-index': 1,
      },
    },
    {
      selector: 'node.hl-up',
      style: {
        opacity: 1,
        'text-opacity': 1,
        'background-color': up.surface,
        'border-color': up.border,
        'border-width': up.borderWidth,
        'underlay-color': up.color,
        'underlay-padding': up.underlayPadding,
        'underlay-opacity': up.underlayOpacity,
        'underlay-shape': 'round-rectangle',
        'z-index': 20,
      },
    },
    {
      selector: 'node.hl-down',
      style: {
        opacity: 1,
        'text-opacity': 1,
        'background-color': down.surface,
        'border-color': down.border,
        'border-width': down.borderWidth,
        'underlay-color': down.color,
        'underlay-padding': down.underlayPadding,
        'underlay-opacity': down.underlayOpacity,
        'underlay-shape': 'round-rectangle',
        'z-index': 20,
      },
    },
    {
      selector: 'node.hl-focus',
      style: {
        opacity: 1,
        'text-opacity': 1,
        'background-color': focus.surface,
        'border-color': focus.border,
        'border-width': focus.borderWidth,
        'underlay-color': focus.color,
        'underlay-padding': focus.underlayPadding,
        'underlay-opacity': focus.underlayOpacity,
        'underlay-shape': 'round-rectangle',
        'overlay-opacity': 0,
        'z-index': 30,
      },
    },
    {
      selector: 'edge.hl-edge-up',
      style: {
        opacity: 1,
        width: edgeWidth.highlighted,
        'line-color': up.color,
        'target-arrow-color': up.color,
        'text-opacity': 1,
        color: up.edgeText,
        'z-index': 15,
      },
    },
    {
      selector: 'edge.hl-edge-down',
      style: {
        opacity: 1,
        width: edgeWidth.highlighted,
        'line-color': down.color,
        'target-arrow-color': down.color,
        'text-opacity': 1,
        color: down.edgeText,
        'z-index': 15,
      },
    },
  ];
}

const boundCyInstances = new WeakSet();

export function bindCytoscapeFocusInteractions(cy) {
  if (!cy || typeof cy.on !== 'function' || boundCyInstances.has(cy)) return;
  boundCyInstances.add(cy);
  cy.on('mouseover', 'node', (evt) => {
    if (evt && evt.target && typeof evt.target.addClass === 'function') {
      evt.target.addClass(FOCUS_HOVER_CLASS);
    }
  });
  cy.on('mouseout', 'node', (evt) => {
    if (evt && evt.target && typeof evt.target.removeClass === 'function') {
      evt.target.removeClass(FOCUS_HOVER_CLASS);
    }
  });
}

/**
 * applyDOMSelectionFocus applies selected/hl-focus, hl-up, hl-down, and dimmed classes
 * across DOM containers whose items carry data-<attr> (default data-nid).
 */
export function applyDOMSelectionFocus({
  containers = [],
  edges = [],
  selectedId = null,
  oneHop = false,
  visibleNodeIds = null,
  statsEl = null,
  attr = 'nid',
  chain = null,
} = {}) {
  const selector = `[data-${attr}]`;
  const allEls = [];
  for (const box of containers) {
    if (!box || typeof box.querySelectorAll !== 'function') continue;
    box.querySelectorAll(selector).forEach((el) => {
      el.classList.remove(...FOCUS_CLASSES);
      setFocusRoleAttr(el, 'none');
      setAriaSelected(el, false);
      allEls.push(el);
    });
  }
  if (!selectedId) {
    updateFocusStats(statsEl, EMPTY_CHAIN, false);
    return emptyChain();
  }
  const hasVisibleSelected = visibleNodeIds
    ? visibleNodeIds.has(selectedId)
    : allEls.some((el) => (el.dataset ? el.dataset[attr] : el.getAttribute?.(`data-${attr}`)) === selectedId);
  if (!hasVisibleSelected) {
    updateFocusStats(statsEl, EMPTY_CHAIN, false);
    return emptyChain();
  }
  const resolved = chain || computeSelectionFocusChain(edges || [], selectedId, oneHop);
  for (const el of allEls) {
    const id = el.dataset ? el.dataset[attr] : el.getAttribute?.(`data-${attr}`);
    const role = classifyNodeFocus(id, selectedId, resolved);
    if (role === 'focus') {
      el.classList.add('selected', 'hl-focus');
      setAriaSelected(el, true);
    } else if (role === 'up') {
      el.classList.add('hl-up');
    } else if (role === 'down') {
      el.classList.add('hl-down');
    } else if (role === 'dimmed') {
      el.classList.add('dimmed');
    }
    setFocusRoleAttr(el, role);
  }
  updateFocusStats(statsEl, resolved, true);
  return resolved;
}

/**
 * applyCytoscapeSelectionFocus applies the identical focus/upstream/downstream/dimmed classes
 * to a Cytoscape graph instance inside a single cy.batch() call.
 */
export function applyCytoscapeSelectionFocus({
  cy = null,
  edges = [],
  selectedId = null,
  oneHop = false,
  statsEl = null,
  chain = null,
  syncSelection = false,
} = {}) {
  if (!cy) return emptyChain();
  let resolved = emptyChain();
  const clearClasses = [...FOCUS_CLASSES, ...FOCUS_EDGE_CLASSES].join(' ');
  cy.batch(() => {
    cy.elements().removeClass(clearClasses);
    if (syncSelection && typeof cy.elements().unselect === 'function') {
      cy.elements().unselect();
    }
    if (!selectedId) {
      updateFocusStats(statsEl, EMPTY_CHAIN, false);
      return;
    }
    const focusEle = cy.getElementById(selectedId);
    if (!focusEle || !focusEle.length) {
      updateFocusStats(statsEl, EMPTY_CHAIN, false);
      return;
    }
    if (syncSelection && typeof focusEle.select === 'function') {
      focusEle.select();
    }
    if (chain) {
      resolved = chain;
    } else {
      const cyEdges = cy.edges().map((e) => ({
        id: e.id(),
        source: e.source().id(),
        target: e.target().id(),
        kind: e.data('kind'),
      }));
      const allEdges = Array.isArray(edges) && edges.length ? [...cyEdges, ...edges] : cyEdges;
      resolved = computeSelectionFocusChain(allEdges, selectedId, oneHop);
    }
    cy.nodes().forEach((n) => {
      const role = classifyNodeFocus(n.id(), selectedId, resolved);
      if (role === 'focus') n.addClass('hl-focus');
      else if (role === 'up') n.addClass('hl-up');
      else if (role === 'down') n.addClass('hl-down');
      else if (role === 'dimmed') n.addClass('dimmed');
    });
    cy.edges().forEach((e) => {
      const role = classifyEdgeFocus(e.id(), selectedId, resolved);
      if (role === 'up') e.addClass('hl-edge-up');
      else if (role === 'down') e.addClass('hl-edge-down');
      else if (role === 'dimmed') e.addClass('dimmed');
    });
    updateFocusStats(statsEl, resolved, true);
  });
  return resolved;
}

/**
 * applySVGSelectionFocus applies the identical focus/upstream/downstream/dimmed classes
 * to inline SVG graph nodes ([data-nid]) and edges ([data-eid]).
 */
export function applySVGSelectionFocus({
  svg = null,
  edges = [],
  selectedId = null,
  oneHop = false,
  visibleNodeIds = null,
  statsEl = null,
  attr = 'nid',
  edgeAttr = 'eid',
  chain = null,
} = {}) {
  if (!svg || typeof svg.querySelectorAll !== 'function') return emptyChain();
  const resolved = applyDOMSelectionFocus({
    containers: [svg],
    edges,
    selectedId,
    oneHop,
    visibleNodeIds,
    statsEl,
    attr,
    chain,
  });
  const edgeEls = svg.querySelectorAll(`[data-${edgeAttr}]`);
  const active = Boolean(selectedId && (!visibleNodeIds || visibleNodeIds.has(selectedId)));
  edgeEls.forEach((el) => {
    el.classList.remove(...FOCUS_EDGE_CLASSES);
    setFocusRoleAttr(el, 'none');
    if (!active) return;
    const eid = el.dataset ? el.dataset[edgeAttr] : el.getAttribute?.(`data-${edgeAttr}`);
    const role = classifyEdgeFocus(eid, selectedId, resolved);
    if (role === 'up') el.classList.add('hl-edge-up');
    else if (role === 'down') el.classList.add('hl-edge-down');
    else if (role === 'dimmed') el.classList.add('dimmed');
    setFocusRoleAttr(el, role);
  });
  return resolved;
}

export function renderFocusLegendHtml({
  showRoot = true,
  rootColor = '#c084fc',
  hint = 'Click node to focus · Esc resets',
} = {}) {
  const parts = [];
  if (showRoot) parts.push(`<span><b style="color:${rootColor}">★</b> Root</span>`);
  parts.push(`<span><b style="color:${FOCUS_TOKENS.focus.color}">⦿</b> Focus</span>`);
  parts.push(`<span><b style="color:${FOCUS_TOKENS.up.color}">↑</b> Upstream</span>`);
  parts.push(`<span><b style="color:${FOCUS_TOKENS.down.color}">↓</b> Downstream</span>`);
  if (hint) parts.push(`<span style="color:var(--muted,var(--text-muted,#94a3b8))">${hint}</span>`);
  return parts.join('');
}

/**
 * createFocusManager coordinates ONE single focus & active-selection pass simultaneously
 * across DOM Cards/Trees/Tables, Cytoscape Graph Explorer, and SVG Graph views.
 */
export function createFocusManager({
  getContainers = () => [],
  getCy = () => null,
  getSvg = () => null,
  getEdges = () => [],
  getVisibleNodeIds = () => null,
  getStatsEl = () => null,
  getOneHop = () => false,
  attr = 'nid',
  edgeAttr = 'eid',
} = {}) {
  let currentSelectedId = null;

  function apply(overrides = {}) {
    const selectedId = 'selectedId' in overrides ? overrides.selectedId : currentSelectedId;
    currentSelectedId = selectedId || null;
    const containers = (overrides.containers ?? getContainers() ?? []).filter(Boolean);
    const cy = 'cy' in overrides ? overrides.cy : getCy();
    const svg = 'svg' in overrides ? overrides.svg : getSvg();
    const statsEl = 'statsEl' in overrides ? overrides.statsEl : getStatsEl();
    const oneHop = 'oneHop' in overrides ? Boolean(overrides.oneHop) : Boolean(getOneHop());
    const visibleNodeIds = 'visibleNodeIds' in overrides ? overrides.visibleNodeIds : getVisibleNodeIds();
    const baseEdges = overrides.edges ?? getEdges() ?? [];
    const syncSelection = Boolean(overrides.syncSelection);

    let allEdges = baseEdges;
    if (cy && typeof cy.edges === 'function') {
      const cyEdges = cy.edges().map((e) => ({
        id: e.id(),
        source: e.source().id(),
        target: e.target().id(),
        kind: e.data('kind'),
      }));
      if (cyEdges.length) allEdges = [...cyEdges, ...baseEdges];
    }

    const active = Boolean(
      currentSelectedId &&
      (!visibleNodeIds || visibleNodeIds.has(currentSelectedId))
    );
    const chain = active ? computeSelectionFocusChain(allEdges, currentSelectedId, oneHop) : emptyChain();

    applyDOMSelectionFocus({
      containers,
      edges: allEdges,
      selectedId: active ? currentSelectedId : null,
      oneHop,
      visibleNodeIds,
      statsEl: null,
      attr,
      chain,
    });
    if (svg) {
      applySVGSelectionFocus({
        svg,
        edges: allEdges,
        selectedId: active ? currentSelectedId : null,
        oneHop,
        visibleNodeIds,
        statsEl: null,
        attr,
        edgeAttr,
        chain,
      });
    }
    if (cy) {
      applyCytoscapeSelectionFocus({
        cy,
        edges: allEdges,
        selectedId: active ? currentSelectedId : null,
        oneHop,
        statsEl: null,
        chain,
        syncSelection,
      });
    }
    updateFocusStats(statsEl, chain, active);
    return chain;
  }

  return {
    apply,
    clear: (overrides = {}) => apply({ ...overrides, selectedId: null }),
    getSelectedId: () => currentSelectedId,
  };
}
