# `relux-ui-webkit` (`github.com/relux-works/relux-ui-webkit`)

Shared zero-build ES-module & embedded Go (`embed.FS`) UI toolkit powering the **Axiloom Web UI** (`axiloom-backend`) and all **Relux product landing pages** (`axiloom-landing`, `archon-landing`, `seallink-landing`).

## Packages

1. **`pkg/webkit` — Shared WebKit ES Modules & CSS (`embed.FS`)**
   - `webkit.AssetsFS() fs.FS` & `webkit.Handler(prefix string) http.Handler` (`Cache-Control: no-cache, must-revalidate`) & `webkit.SyncAssets(destDir string) error`.
   - Modular zero-build ES modules:
     - `markdown.js`: XSS-safe `esc`, `escapeHtml`, `formatInlineMd`, `renderMarkdown`, `highlightJSON`.
     - `cards.js`: `normalizeRepoSlug`, `parseRepoMeta`, `renderRepoChip`, `renderStatusBadge`, `renderDimDot`, `renderProjectionCard` / `projectionCard`.
     - `focus.js`: `computeSelectionFocusChain`, `applyDOMSelectionFocus`.
     - `inspector.js`: `openReaderModal`, `closeReaderModal`, `isReaderModalOpen`, `clampPanelWidth`, `initPanelSplitters`.
     - `index.js`: Re-exports all public WebKit primitives.
     - `webkit.css`: Shared rules for `.md-body`, `.md-modal`, `.repo-chip`, `.board-card`, `.main-tree-card`, `.hl-focus`, `.hl-up`, `.hl-down`, `.dimmed`, `.panel-splitter`, `.modal-backdrop`, `.modal-card`.

2. **`pkg/loompress` — Backwards-Compatible Spec-Sync Bridge & Landing Runtime**
   - HMAC-signed Axiloom hook bridge (`Syncer`, `BuildSpecGraph`, `BuildConfigExample`, `SanitizePublicConfig`, `RunMain`).
   - `SyncAssets(siteDir)` syncs both `siteDir/webkit/*` (via `pkg/webkit`) and the landing runtime (`app.js`, `styles.css`).
