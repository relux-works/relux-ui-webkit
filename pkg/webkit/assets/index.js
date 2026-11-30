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
  isNodeNeedsReview,
  renderNeedsReviewBadge,
  renderReviewBanner,
  renderProjectionCard,
  projectionCard,
} from './cards.js';

export {
  FOCUS_TOKENS,
  FOCUS_CLASSES,
  FOCUS_EDGE_CLASSES,
  FOCUS_HOVER_CLASS,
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
} from './focus.js';

export {
  clampPanelWidth,
  openReaderModal,
  closeReaderModal,
  isReaderModalOpen,
  initPanelSplitters,
} from './inspector.js';
