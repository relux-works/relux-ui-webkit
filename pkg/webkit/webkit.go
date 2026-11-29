package webkit

import (
	"embed"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

//go:embed assets/*
var embeddedAssets embed.FS

// AssetsFS returns the read-only embedded filesystem rooted at the WebKit ES modules and CSS assets.
func AssetsFS() fs.FS {
	sub, err := fs.Sub(embeddedAssets, "assets")
	if err != nil {
		panic(fmt.Sprintf("webkit: embedded assets missing: %v", err))
	}
	return sub
}

// Handler returns an http.Handler serving the embedded WebKit ES modules and stylesheet
// with Cache-Control: no-cache, must-revalidate so browsers always revalidate after upgrades.
// If prefix is non-empty (e.g. "/ui/webkit/" or "/webkit/"), it is stripped from request paths.
func Handler(prefix string) http.Handler {
	fileSrv := http.FileServer(http.FS(AssetsFS()))
	var h http.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache, must-revalidate")
		fileSrv.ServeHTTP(w, r)
	})
	trimmed := strings.Trim(prefix, "/")
	if trimmed != "" {
		h = http.StripPrefix("/"+trimmed+"/", h)
	}
	return h
}

// SyncAssets writes all embedded WebKit assets atomically into destDir (e.g. "<siteDir>/webkit").
func SyncAssets(destDir string) error {
	if destDir == "" {
		return nil
	}
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return err
	}
	sub := AssetsFS()
	return fs.WalkDir(sub, ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if path == "." {
				return nil
			}
			return os.MkdirAll(filepath.Join(destDir, filepath.FromSlash(path)), 0o755)
		}
		raw, err := fs.ReadFile(sub, path)
		if err != nil {
			return err
		}
		target := filepath.Join(destDir, filepath.FromSlash(path))
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		tmp := target + ".tmp"
		if err := os.WriteFile(tmp, raw, 0o644); err != nil {
			return err
		}
		return os.Rename(tmp, target)
	})
}
