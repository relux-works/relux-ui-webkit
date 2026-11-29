// relux-ui-webkit/focus.js — Upstream/downstream selection focus chain & DOM dimming (SPEC-034 AXL-WK-002).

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

  // Upstream BFS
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

  // Downstream BFS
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

/**
 * applyDOMSelectionFocus applies selected/hl-focus, hl-up, hl-down, and dimmed classes
 * across DOM containers whose items carry data-<attr> (default data-nid), and optionally
 * updates statsEl with focus counts (`focus ↑N ↓M (Esc)`).
 */
export function applyDOMSelectionFocus({
  containers = [],
  edges = [],
  selectedId = null,
  oneHop = false,
  visibleNodeIds = null,
  statsEl = null,
  attr = 'nid',
} = {}) {
  const selector = `[data-${attr}]`;
  const allEls = [];
  for (const box of containers) {
    if (!box || typeof box.querySelectorAll !== 'function') continue;
    box.querySelectorAll(selector).forEach((el) => {
      el.classList.remove('selected', 'hl-focus', 'hl-up', 'hl-down', 'dimmed');
      allEls.push(el);
    });
  }
  if (!selectedId) {
    if (statsEl && statsEl.dataset && statsEl.dataset.baseStats) {
      statsEl.textContent = statsEl.dataset.baseStats;
    }
    return { upNodes: new Set(), downNodes: new Set(), upEdges: new Set(), downEdges: new Set() };
  }
  const hasVisibleSelected = visibleNodeIds
    ? visibleNodeIds.has(selectedId)
    : allEls.some((el) => el.dataset && el.dataset[attr] === selectedId);
  if (!hasVisibleSelected) {
    if (statsEl && statsEl.dataset && statsEl.dataset.baseStats) {
      statsEl.textContent = statsEl.dataset.baseStats;
    }
    return { upNodes: new Set(), downNodes: new Set(), upEdges: new Set(), downEdges: new Set() };
  }
  const chain = computeSelectionFocusChain(edges || [], selectedId, oneHop);
  for (const el of allEls) {
    const id = el.dataset ? el.dataset[attr] : el.getAttribute(`data-${attr}`);
    if (id === selectedId) el.classList.add('selected', 'hl-focus');
    else if (chain.upNodes.has(id)) el.classList.add('hl-up');
    else if (chain.downNodes.has(id)) el.classList.add('hl-down');
    else el.classList.add('dimmed');
  }
  if (statsEl) {
    if (statsEl.dataset && !statsEl.dataset.baseStats) {
      statsEl.dataset.baseStats = statsEl.textContent;
    }
    const base = (statsEl.dataset && statsEl.dataset.baseStats) || statsEl.textContent || '';
    statsEl.textContent = `${base} · focus ↑${chain.upNodes.size} ↓${chain.downNodes.size} (Esc)`;
  }
  return chain;
}
