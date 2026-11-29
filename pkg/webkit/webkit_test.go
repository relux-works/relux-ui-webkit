package webkit

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var expectedAssets = []string{
	"index.js",
	"markdown.js",
	"cards.js",
	"focus.js",
	"inspector.js",
	"webkit.css",
}

func TestAssetsFSContainsAllModules(t *testing.T) {
	sub := AssetsFS()
	for _, name := range expectedAssets {
		raw, err := fs.ReadFile(sub, name)
		if err != nil {
			t.Fatalf("AssetsFS missing %s: %v", name, err)
		}
		if len(raw) == 0 {
			t.Fatalf("AssetsFS %s is empty", name)
		}
	}
}

func TestHandlerServesAssetsWithNoCache(t *testing.T) {
	h := Handler("/ui/webkit/")
	for _, name := range expectedAssets {
		req := httptest.NewRequest(http.MethodGet, "/ui/webkit/"+name, nil)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /ui/webkit/%s = %d, want 200", name, rec.Code)
		}
		if cc := rec.Header().Get("Cache-Control"); cc != "no-cache, must-revalidate" {
			t.Fatalf("GET /ui/webkit/%s Cache-Control = %q, want no-cache, must-revalidate", name, cc)
		}
	}
	// Check key exported symbols in index.js and CSS rules in webkit.css
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ui/webkit/index.js", nil))
	body := rec.Body.String()
	for _, sym := range []string{"renderMarkdown", "highlightJSON", "renderRepoChip", "FOCUS_TOKENS", "computeSelectionFocusChain", "getCytoscapeFocusStyles", "applyDOMSelectionFocus", "applyCytoscapeSelectionFocus", "applySVGSelectionFocus", "createFocusManager", "openReaderModal", "initPanelSplitters"} {
		if !strings.Contains(body, sym) {
			t.Errorf("index.js missing export %q", sym)
		}
	}
	cssRec := httptest.NewRecorder()
	h.ServeHTTP(cssRec, httptest.NewRequest(http.MethodGet, "/ui/webkit/webkit.css", nil))
	css := cssRec.Body.String()
	for _, cls := range []string{"--wk-focus-color", "--wk-up-color", "--wk-down-color", ".md-body", ".md-modal", ".repo-chip", ".board-card", ".main-tree-card", ".projection-table tbody tr.hl-focus", "svg g.wk-svg-node.hl-focus", ".hl-focus", ".hl-up", ".hl-down", ".dimmed", ".panel-splitter", ".modal-backdrop", ".modal-card"} {
		if !strings.Contains(css, cls) {
			t.Errorf("webkit.css missing selector %q", cls)
		}
	}
}

func TestSyncAssetsWritesFilesAtomically(t *testing.T) {
	dest := filepath.Join(t.TempDir(), "webkit")
	if err := SyncAssets(dest); err != nil {
		t.Fatalf("SyncAssets failed: %v", err)
	}
	for _, name := range expectedAssets {
		raw, err := os.ReadFile(filepath.Join(dest, name))
		if err != nil {
			t.Fatalf("synced asset %s missing: %v", name, err)
		}
		if len(raw) == 0 {
			t.Fatalf("synced asset %s empty", name)
		}
	}
}
