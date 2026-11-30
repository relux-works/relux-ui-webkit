// relux-ui-webkit/cards.js — Projection cards, status badges, dimension dots & GitHub repo chips (SPEC-034 AXL-WK-002).
import { esc } from './markdown.js';

export const GITHUB_ICON_SVG =
  '<svg class="gh-ico" viewBox="0 0 16 16" aria-hidden="true">' +
  '<path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 ' +
  '0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53' +
  '.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 ' +
  '0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 ' +
  '1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 ' +
  '3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8' +
  'c0-4.42-3.58-8-8-8Z"/></svg>';

export function normalizeRepoSlug(raw, defaultOrg = 'relux-works') {
  let s = String(raw ?? '').trim();
  if (!s) return '';
  s = s
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/^git@github\.com:/i, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\.git$/i, '');
  if (defaultOrg) {
    const pref = `${defaultOrg.toLowerCase()}/`;
    if (s.toLowerCase().startsWith(pref)) {
      s = s.slice(pref.length);
    }
  }
  return s.replace(/^\/+|\/+$/g, '');
}

export function parseRepoMeta(raw, defaultOrg = 'relux-works') {
  const slug = normalizeRepoSlug(raw, defaultOrg);
  if (!slug) return null;
  const full = slug.includes('/') ? slug : `${defaultOrg}/${slug}`;
  const baseName = slug.includes('/') ? slug.split('/').pop() : slug;
  const short = baseName.replace(/^axiloom-configurator-client$/, 'configurator-client');
  return {
    slug,
    full,
    short,
    url: `https://github.com/${full}`,
  };
}

export function renderRepoChip(raw, opts = {}) {
  const meta = parseRepoMeta(raw, opts.defaultOrg ?? 'relux-works');
  if (!meta) return '';
  const extraClass = opts.className ? ` ${esc(opts.className)}` : '';
  const label = opts.compact === false ? meta.slug : meta.short;
  return (
    `<a class="repo-chip mono${extraClass}" href="${esc(meta.url)}" ` +
    `target="_blank" rel="noopener noreferrer" title="${esc(meta.full)}">` +
    `${GITHUB_ICON_SVG}<span class="repo-slug">${esc(label)}</span></a>`
  );
}

export function renderStatusBadge(label, variant = '') {
  if (label == null || label === '') return '';
  const cls = variant ? `badge ${esc(variant)}` : 'badge';
  return `<span class="${cls}">${esc(label)}</span>`;
}

export function renderDimDot(color) {
  return `<span class="dot" style="background:${esc(color || 'var(--accent)')}"></span>`;
}

export function isNodeNeedsReview(node) {
  return Boolean(node && (node.needs_review || node.premise_stale || node.support_state === 'unsupported'));
}

export function renderNeedsReviewBadge(node, opts = {}) {
  if (!isNodeNeedsReview(node)) return '';
  const causes = Array.isArray(node.invalidated_by) ? node.invalidated_by : [];
  let label = opts.compact ? '⚠ NEEDS REVIEW' : '⚠ NEEDS REVIEW';
  if (!opts.compact) {
    const rawBadge = typeof node.review_badge === 'string' ? node.review_badge.trim() : '';
    if (rawBadge) {
      label = '⚠ ' + rawBadge.replace(/^\[|\]$/g, '');
    } else if (causes.length > 0 && causes[0].root_key) {
      label = causes.length > 1
        ? `⚠ NEEDS REVIEW: ${causes[0].root_key} +${causes.length - 1}`
        : `⚠ NEEDS REVIEW: ${causes[0].root_key}`;
    }
  }
  const titleParts = causes.map(c => {
    const revDelta = c.expected_rev_id && c.current_rev_id && c.expected_rev_id !== c.current_rev_id
      ? ` (${c.expected_rev_id} -> ${c.current_rev_id})`
      : '';
    return `${c.root_key || c.root_entity_id || 'upstream'}: ${c.reason || 'invalidated'}${revDelta}`;
  });
  const title = titleParts.length ? titleParts.join(' · ') : 'Upstream epistemic premise invalidated; needs review';
  return `<span class="badge needs-review" title="${esc(title)}">${esc(label)}</span>`;
}

export function renderReviewBanner(node) {
  if (!isNodeNeedsReview(node)) return '';
  const causes = Array.isArray(node.invalidated_by) ? node.invalidated_by : [];
  const rowsHtml = causes.length
    ? causes.map(c => {
      const rootLabel = c.root_key || c.root_entity_id || 'upstream';
      const jumpId = c.root_dim_id && c.root_entity_id ? `${c.root_dim_id}:${c.root_entity_id}` : '';
      const rootHtml = jumpId
        ? `<button type="button" class="needs-review-link" data-jump="${esc(jumpId)}" title="Jump to upstream cause ${esc(rootLabel)}">${esc(rootLabel)}</button>`
        : `<strong>${esc(rootLabel)}</strong>`;
      const revHtml = c.expected_rev_id && c.current_rev_id && c.expected_rev_id !== c.current_rev_id
        ? ` <code class="needs-review-rev">${esc(c.expected_rev_id.slice(0, 12))} → ${esc(c.current_rev_id.slice(0, 12))}</code>`
        : '';
      const pathHtml = Array.isArray(c.path) && c.path.length > 1
        ? `<div class="needs-review-path">${esc(c.path.join(' → '))}</div>`
        : '';
      return `<div class="needs-review-cause">• ${rootHtml} <span class="needs-review-reason">${esc(c.reason || 'invalidated')}</span>${revHtml}${pathHtml}</div>`;
    }).join('')
    : '<div class="needs-review-cause">Upstream epistemic premise changed or became unsupported; review and re-ground or reanchor.</div>';
  return (
    `<div class="needs-review-banner" role="alert">` +
    `<div class="needs-review-head">⚠ NEEDS REVIEW — Invalidated Upstream Premise</div>` +
    `${rowsHtml}` +
    `</div>`
  );
}

export function renderProjectionCard(node, opts = {}) {
  if (!node) return '';
  const {
    className = 'board-card',
    selected = false,
    dimLabel = node.dimension_name || node.dimension_id || '',
    dimColor = 'var(--accent)',
    typeLabel = node.type || '',
    flagsHtml = '',
    showRepoChip = true,
  } = opts;
  const repoRaw = showRepoChip && node.props && node.props.repo ? node.props.repo : '';
  const repoHtml = repoRaw ? renderRepoChip(repoRaw) : '';
  const stateBadge = renderStatusBadge(node.state, node.is_terminal ? 'done' : '');
  const needsRevCls = isNodeNeedsReview(node) ? ' needs-review-card' : '';
  return (
    `<div class="${esc(className)}${needsRevCls}${selected ? ' selected' : ''}" data-nid="${esc(node.id)}" role="button" tabindex="0">` +
    `<div class="projection-meta">` +
    `<span class="card-dimension">${renderDimDot(dimColor)}${esc(dimLabel)}</span>` +
    `${renderStatusBadge(typeLabel)}` +
    `</div>` +
    `<div class="projection-key">${esc(node.key || node.entity_id || node.id)}</div>` +
    `<div class="projection-title">${esc(node.title || '')}</div>` +
    `<div class="projection-flags">${stateBadge}${flagsHtml}${repoHtml}</div>` +
    `</div>`
  );
}

export const projectionCard = renderProjectionCard;
