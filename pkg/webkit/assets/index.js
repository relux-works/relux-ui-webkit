// relux-ui-webkit/index.js — Public entrypoint re-exporting all shared WebKit primitives (SPEC-034).
export {
  esc,
  escapeHtml,
  highlightJSON,
  formatInlineMd,
  renderMarkdown,
} from './markdown.js';

export {
  GITHUB_ICON_SVG,
  normalizeRepoSlug,
  parseRepoMeta,
  renderRepoChip,
  renderStatusBadge,
  renderDimDot,
  renderProjectionCard,
  projectionCard,
} from './cards.js';

export {
  computeSelectionFocusChain,
  applyDOMSelectionFocus,
} from './focus.js';

export {
  clampPanelWidth,
  openReaderModal,
  closeReaderModal,
  isReaderModalOpen,
  initPanelSplitters,
} from './inspector.js';
