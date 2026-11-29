// relux-ui-webkit/inspector.js — Expandable Reader Modal & dynamically resizable panel splitters (SPEC-034 AXL-WK-002).
import { esc, renderMarkdown } from './markdown.js';

const DEFAULT_BACKDROP_ID = 'webkitReaderModalBackdrop';
const modalCallbacks = new Map();
let escBound = false;

function ensureEscHandler() {
  if (escBound || typeof window === 'undefined') return;
  escBound = true;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    for (const [id] of modalCallbacks) {
      if (isReaderModalOpen(id)) {
        closeReaderModal(id);
        e.stopImmediatePropagation();
        return;
      }
    }
  }, true);
}

export function isReaderModalOpen(backdropId = DEFAULT_BACKDROP_ID) {
  if (typeof document === 'undefined') return false;
  const bd = document.getElementById(backdropId);
  return !!(bd && bd.style.display === 'flex');
}

export function closeReaderModal(backdropId = DEFAULT_BACKDROP_ID) {
  if (typeof document === 'undefined') return false;
  const bd = document.getElementById(backdropId);
  if (!bd || bd.style.display !== 'flex') return false;
  bd.style.display = 'none';
  const cb = modalCallbacks.get(backdropId);
  if (cb && typeof cb.onClose === 'function') cb.onClose();
  return true;
}

export function openReaderModal(opts = {}) {
  if (typeof document === 'undefined') return null;
  const {
    backdropId = DEFAULT_BACKDROP_ID,
    key = '',
    title = '',
    badgesHtml = '',
    metaHtml = '',
    bodyHtml = '',
    bodyMarkdown = '',
    extraHtml = '',
    onJump = null,
    onClose = null,
  } = opts;

  ensureEscHandler();
  modalCallbacks.set(backdropId, { onClose });

  let bd = document.getElementById(backdropId);
  if (!bd) {
    bd = document.createElement('div');
    bd.id = backdropId;
    bd.className = 'modal-backdrop';
    bd.style.display = 'none';
    bd.addEventListener('click', (e) => {
      if (e.target === bd) closeReaderModal(backdropId);
    });
    document.body.appendChild(bd);
  }

  const renderedBody = bodyHtml
    ? bodyHtml
    : (bodyMarkdown ? `<div class="md-body md-modal">${renderMarkdown(bodyMarkdown)}</div>` : '');
  const closeBtnId = `${backdropId}CloseBtn`;

  bd.innerHTML =
    `<div class="modal-card webkit-reader-modal">` +
      `<div class="modal-head">` +
        `<div class="webkit-reader-head-title">` +
          (key ? `<span class="projection-key webkit-reader-key">${esc(key)}</span>` : '') +
          `<span class="webkit-reader-title">${esc(title)}</span>` +
        `</div>` +
        `<button type="button" id="${esc(closeBtnId)}" class="btn-like webkit-reader-close">✕ Close (Esc)</button>` +
      `</div>` +
      `<div class="webkit-reader-body">` +
        (badgesHtml ? `<div class="webkit-reader-badges">${badgesHtml}</div>` : '') +
        (metaHtml || '') +
        renderedBody +
        (extraHtml || '') +
      `</div>` +
    `</div>`;

  bd.style.display = 'flex';
  const closeBtn = document.getElementById(closeBtnId);
  if (closeBtn) closeBtn.onclick = () => closeReaderModal(backdropId);
  if (typeof onJump === 'function') {
    bd.querySelectorAll('[data-jump]').forEach((el) => {
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      el.addEventListener('click', () => onJump(el.getAttribute('data-jump')));
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onJump(el.getAttribute('data-jump'));
        }
      });
    });
  }
  return bd;
}

export function clampPanelWidth(w, fallback = 310, maxW = 1400, minW = 200) {
  const n = Number(w);
  if (!Number.isFinite(n)) return fallback;
  const hi = Math.max(minW, Number.isFinite(maxW) ? maxW : 1400);
  return Math.round(Math.max(minW, Math.min(hi, n)));
}

export function initPanelSplitters(opts = {}) {
  const {
    workspace = typeof document !== 'undefined' ? document.querySelector('.workspace') : null,
    leftSplitter = null,
    rightSplitter = null,
    root = typeof document !== 'undefined' ? document.documentElement : null,
    leftWidth,
    rightWidth,
    defaultLeftWidth = 310,
    defaultRightWidth = 360,
    minPanelWidth = 200,
    maxPanelWidth = 1400,
    minCenterWidth = 320,
    leftCssVar = '--left-panel-w',
    rightCssVar = '--right-panel-w',
    onResize = null,
    onPersist = null,
  } = opts;

  const ws = typeof workspace === 'string' && typeof document !== 'undefined'
    ? document.querySelector(workspace)
    : workspace;
  if (!ws || !root || (!leftSplitter && !rightSplitter)) return null;

  const hasLeft = !!leftSplitter;
  const hasRight = !!rightSplitter;
  const splittersW = (hasLeft ? 6 : 0) + (hasRight ? 6 : 0);
  let leftW = hasLeft ? clampPanelWidth(leftWidth, defaultLeftWidth, maxPanelWidth, minPanelWidth) : 0;
  let rightW = hasRight ? clampPanelWidth(rightWidth, defaultRightWidth, maxPanelWidth, minPanelWidth) : 0;

  const applyWidths = (persistNow = false) => {
    const wsW = ws.getBoundingClientRect().width;
    const minTotal = minCenterWidth + splittersW + (hasLeft ? minPanelWidth : 0) + (hasRight ? minPanelWidth : 0);
    if (wsW > minTotal) {
      if (hasLeft) {
        leftW = clampPanelWidth(leftW, defaultLeftWidth, wsW - rightW - minCenterWidth - splittersW, minPanelWidth);
      }
      if (hasRight) {
        rightW = clampPanelWidth(rightW, defaultRightWidth, wsW - leftW - minCenterWidth - splittersW, minPanelWidth);
      }
    } else {
      if (hasLeft) leftW = clampPanelWidth(leftW, defaultLeftWidth, maxPanelWidth, minPanelWidth);
      if (hasRight) rightW = clampPanelWidth(rightW, defaultRightWidth, maxPanelWidth, minPanelWidth);
    }
    if (hasLeft) root.style.setProperty(leftCssVar, `${leftW}px`);
    if (hasRight) root.style.setProperty(rightCssVar, `${rightW}px`);
    if (persistNow && typeof onPersist === 'function') onPersist({ leftW, rightW });
    if (typeof onResize === 'function') onResize({ leftW, rightW });
  };

  applyWidths(false);

  const cleanups = [];
  const bindSplitter = (sp, side) => {
    let dragging = false;
    let startX = 0;
    let startW = 0;

    const onMove = (e) => {
      if (!dragging) return;
      const wsW = ws.getBoundingClientRect().width;
      const dx = e.clientX - startX;
      if (side === 'left') {
        const maxLeft = Math.min(
          Math.max(560, Math.round(wsW * 0.35)),
          Math.max(minPanelWidth, wsW - rightW - minCenterWidth - splittersW)
        );
        leftW = clampPanelWidth(startW + dx, defaultLeftWidth, maxLeft, minPanelWidth);
      } else {
        const maxRight = Math.min(
          Math.max(maxPanelWidth, Math.round(wsW * 0.55)),
          Math.max(minPanelWidth, wsW - leftW - minCenterWidth - splittersW)
        );
        rightW = clampPanelWidth(startW - dx, defaultRightWidth, maxRight, minPanelWidth);
      }
      applyWidths(false);
    };

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      sp.classList.remove('dragging');
      if (typeof document !== 'undefined') document.body.classList.remove('resizing');
      applyWidths(true);
    };

    const onDown = (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startW = side === 'left' ? leftW : rightW;
      sp.classList.add('dragging');
      if (typeof document !== 'undefined') document.body.classList.add('resizing');
      try { sp.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    };

    const onDblClick = () => {
      if (side === 'left') leftW = defaultLeftWidth;
      else rightW = defaultRightWidth;
      applyWidths(true);
    };

    const onKeyDown = (e) => {
      const step = e.shiftKey ? 40 : 16;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (side === 'left') leftW -= step;
        else rightW += step;
        applyWidths(true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (side === 'left') leftW += step;
        else rightW -= step;
        applyWidths(true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        if (side === 'left') leftW = defaultLeftWidth;
        else rightW = defaultRightWidth;
        applyWidths(true);
      }
    };

    sp.addEventListener('pointerdown', onDown);
    sp.addEventListener('pointermove', onMove);
    sp.addEventListener('pointerup', endDrag);
    sp.addEventListener('pointercancel', endDrag);
    sp.addEventListener('dblclick', onDblClick);
    sp.addEventListener('keydown', onKeyDown);
    cleanups.push(() => {
      sp.removeEventListener('pointerdown', onDown);
      sp.removeEventListener('pointermove', onMove);
      sp.removeEventListener('pointerup', endDrag);
      sp.removeEventListener('pointercancel', endDrag);
      sp.removeEventListener('dblclick', onDblClick);
      sp.removeEventListener('keydown', onKeyDown);
    });
  };

  if (hasLeft) bindSplitter(leftSplitter, 'left');
  if (hasRight) bindSplitter(rightSplitter, 'right');

  const onWindowResize = () => applyWidths(false);
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onWindowResize);
    cleanups.push(() => window.removeEventListener('resize', onWindowResize));
  }

  return {
    applyWidths,
    getWidths: () => ({ leftW, rightW }),
    destroy: () => cleanups.forEach((fn) => fn()),
  };
}
