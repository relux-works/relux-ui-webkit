# LoomPress (`relux-works/loompress`)

Reusable **Live Specification Graph, Unified Compiled Specification & Config-as-Code Landing Toolkit** for the `relux-works` ecosystem (`axiloom-landing`, `archon-landing`, `seallink-landing`).

## Architecture

1. **`pkg/loompress` (Core Hook Receiver & Sync Engine):**
   - Out-of-process `swarma-plugin/v1` / `axiloom-hook-sdk` HTTP bridge (`GET /manifest`, `GET /healthz`, HMAC-SHA256 verified `POST /emit`) and CLI one-shot syncer (`--once`).
   - Queries Axiloom's `graph.snapshot` and `projects.export_config` APIs and generates:
     - `site/data/spec-graph.json` (topological epistemic DAG across `axiom`, `spec`, `profile`, `registry`, `conformance`, `adr`, `rfc`)
     - `site/data/compiled-spec.md` (unified full-text specification document with TOC and topological ordering)
     - `site/data/config-example.json` (deeply sanitized Config-as-Code bundle stripping secrets, tokens, and internal URLs)
   - Syncs the shared `site/app.js` (with full GitHub-Flavored Markdown HTML rendering: tables, fenced code blocks, lists, headings, rule badges) and `site/styles.css` from embedded toolkit assets (`--sync-assets=true`).
2. **Thin Product Landings (`axiloom-landing`, `archon-landing`, `seallink-landing`):**
   - Import `github.com/relux-works/loompress/pkg/loompress` in a 12-line `tools/spec-sync/main.go` and customize only their product `site/index.html`.
