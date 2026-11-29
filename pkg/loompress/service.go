package loompress

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/relux-works/relux-ui-webkit/pkg/webkit"
)

//go:embed assets/app.js
var EmbeddedAppJS string

//go:embed assets/styles.css
var EmbeddedStylesCSS string

// SyncAssets writes the shared relux-ui-webkit ES modules/CSS into siteDir/webkit/
// and the LoomPress landing runtime (app.js and styles.css) into siteDir.
func SyncAssets(siteDir string) error {
	if siteDir == "" {
		return nil
	}
	if err := webkit.SyncAssets(filepath.Join(siteDir, "webkit")); err != nil {
		return err
	}
	if err := writeTextAtomic(filepath.Join(siteDir, "app.js"), EmbeddedAppJS); err != nil {
		return err
	}
	return writeTextAtomic(filepath.Join(siteDir, "styles.css"), EmbeddedStylesCSS)
}

type SyncConfig struct {
	AxiloomURL      string
	ProjectID       string
	Token           string
	KeychainService string
	KeychainAccount string
	OutPath         string
	ConfigOutPath   string
	PluginID        string
	Secret          string
	HTTPClient      *http.Client
}

type Syncer struct {
	Cfg SyncConfig
	mu  sync.Mutex
}

func (s *Syncer) resolveToken() string {
	if s.Cfg.Token != "" {
		return s.Cfg.Token
	}
	if v := strings.TrimSpace(os.Getenv("AXILOOM_TOKEN")); v != "" {
		return v
	}
	if s.Cfg.KeychainService != "" {
		args := []string{"find-generic-password", "-s", s.Cfg.KeychainService, "-w"}
		if s.Cfg.KeychainAccount != "" {
			args = []string{"find-generic-password", "-s", s.Cfg.KeychainService, "-a", s.Cfg.KeychainAccount, "-w"}
		}
		if out, err := exec.Command("security", args...).Output(); err == nil {
			if tok := strings.TrimSpace(string(out)); tok != "" {
				return tok
			}
		}
	}
	return ""
}

func (s *Syncer) queryOperation(ctx context.Context, projectID, op string) (json.RawMessage, error) {
	if projectID == "" {
		projectID = s.Cfg.ProjectID
	}
	body, _ := json.Marshal(map[string]any{
		"version":    1,
		"operation":  op,
		"project_id": projectID,
	})
	url := strings.TrimRight(s.Cfg.AxiloomURL, "/") + "/v1/query"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if tok := s.resolveToken(); tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	client := s.Cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("axiloom %s status %d: %s", op, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var env struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error,omitempty"`
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		return nil, fmt.Errorf("decode %s: %w", op, err)
	}
	if env.Error != nil {
		return nil, fmt.Errorf("axiloom %s error %s: %s", op, env.Error.Code, env.Error.Message)
	}
	return env.Result, nil
}

func (s *Syncer) FetchSnapshot(ctx context.Context, projectID string) (graphSnapshot, error) {
	raw, err := s.queryOperation(ctx, projectID, "graph.snapshot")
	if err != nil {
		return graphSnapshot{}, err
	}
	var snap graphSnapshot
	if err := json.Unmarshal(raw, &snap); err != nil {
		return graphSnapshot{}, fmt.Errorf("decode graph.snapshot: %w", err)
	}
	return snap, nil
}

func (s *Syncer) FetchProjectConfig(ctx context.Context, projectID string) (map[string]any, error) {
	raw, err := s.queryOperation(ctx, projectID, "projects.export_config")
	if err != nil {
		return nil, err
	}
	var cfg map[string]any
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, fmt.Errorf("decode projects.export_config: %w", err)
	}
	return cfg, nil
}

func (s *Syncer) Sync(ctx context.Context, projectID string, trig *TriggerMetadata) (SpecGraph, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	snap, err := s.FetchSnapshot(ctx, projectID)
	if err != nil {
		return SpecGraph{}, err
	}
	sg := BuildSpecGraph(snap, time.Now().UTC(), trig)
	if err := writeJSONAtomic(s.Cfg.OutPath, sg); err != nil {
		return SpecGraph{}, err
	}
	if sg.CompiledMarkdown != "" {
		_ = writeTextAtomic(s.compiledSpecOutPath(), sg.CompiledMarkdown)
	}
	return sg, nil
}

func (s *Syncer) compiledSpecOutPath() string {
	return filepath.Join(filepath.Dir(s.Cfg.OutPath), "compiled-spec.md")
}

func writeTextAtomic(outPath string, content string) error {
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	tmp := outPath + ".tmp"
	if err := os.WriteFile(tmp, []byte(content), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, outPath)
}

func (s *Syncer) SyncConfigExample(ctx context.Context, projectID string, trig *TriggerMetadata) (ConfigExample, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if projectID == "" {
		projectID = s.Cfg.ProjectID
	}
	cfg, err := s.FetchProjectConfig(ctx, projectID)
	if err != nil {
		return ConfigExample{}, err
	}
	var seq uint64
	if trig != nil {
		seq = trig.EventSeq
	}
	if snap, serr := s.FetchSnapshot(ctx, projectID); serr == nil && snap.AsOfSeq > seq {
		seq = snap.AsOfSeq
	}
	ce := BuildConfigExample(projectID, seq, cfg, time.Now().UTC(), trig)
	outPath := s.configOutPath()
	if err := writeJSONAtomic(outPath, ce); err != nil {
		return ConfigExample{}, err
	}
	return ce, nil
}

func (s *Syncer) configOutPath() string {
	if s.Cfg.ConfigOutPath != "" {
		return s.Cfg.ConfigOutPath
	}
	return filepath.Join(filepath.Dir(s.Cfg.OutPath), "config-example.json")
}

func writeJSONAtomic(outPath string, v any) error {
	if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	raw = append(raw, '\n')
	tmp := outPath + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, outPath)
}

func (s *Syncer) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "plugin_id": s.Cfg.PluginID})
	})
	mux.HandleFunc("/manifest", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(Manifest{ID: s.Cfg.PluginID, Version: "1.0.0", Kind: "bridge"})
	})
	mux.HandleFunc("/spec-graph.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
		http.ServeFile(w, r, s.Cfg.OutPath)
	})
	mux.HandleFunc("/config-example.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
		http.ServeFile(w, r, s.configOutPath())
	})
	mux.HandleFunc("/compiled-spec.md", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
		http.ServeFile(w, r, s.compiledSpecOutPath())
	})
	mux.HandleFunc("/emit", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		sig := r.Header.Get(HeaderSignature)
		if sig == "" {
			sig = r.Header.Get(LegacyHeaderSignature)
		}
		if !VerifySignature(s.Cfg.Secret, raw, sig) {
			http.Error(w, "invalid hmac signature", http.StatusUnauthorized)
			return
		}
		var env HookEnvelope
		if err := json.Unmarshal(raw, &env); err != nil {
			http.Error(w, "invalid json: "+err.Error(), http.StatusBadRequest)
			return
		}
		projID := env.ProjectID
		if projID == "" {
			projID = s.Cfg.ProjectID
		}
		trig := &TriggerMetadata{
			DeliveryKey: env.DeliveryKey,
			EventSeq:    env.EventSeq,
			EntityID:    env.EntityID,
			TriggerKind: env.TriggerKind,
		}
		action, _ := env.Target["action"].(string)
		w.Header().Set("Content-Type", "application/json")

		switch action {
		case "sync_config_example":
			ce, err := s.SyncConfigExample(r.Context(), projID, trig)
			if err != nil {
				log.Printf("config-sync emit error delivery=%s: %v", env.DeliveryKey, err)
				_ = json.NewEncoder(w).Encode(EmitResponse{
					OK: false, DeliveryKey: env.DeliveryKey, Retryable: true, Error: err.Error(),
				})
				return
			}
			ref := fmt.Sprintf("config-example@seq=%d(schemas=%d,rules=%d,hooks=%d)", ce.AsOfSeq, ce.Stats.Schemas, ce.Stats.Rules, ce.Stats.Hooks)
			log.Printf("config-sync delivered=%s seq=%d schemas=%d rules=%d hooks=%d -> %s", env.DeliveryKey, ce.AsOfSeq, ce.Stats.Schemas, ce.Stats.Rules, ce.Stats.Hooks, s.configOutPath())
			_ = json.NewEncoder(w).Encode(EmitResponse{
				OK: true, DeliveryKey: env.DeliveryKey, ExternalRef: ref,
			})
		default:
			sg, err := s.Sync(r.Context(), projID, trig)
			if err != nil {
				log.Printf("spec-sync emit error delivery=%s: %v", env.DeliveryKey, err)
				_ = json.NewEncoder(w).Encode(EmitResponse{
					OK: false, DeliveryKey: env.DeliveryKey, Retryable: true, Error: err.Error(),
				})
				return
			}
			ref := fmt.Sprintf("spec-graph@seq=%d(nodes=%d,edges=%d)", sg.AsOfSeq, sg.Stats.TotalNodes, sg.Stats.SupportEdges)
			log.Printf("spec-sync delivered=%s seq=%d nodes=%d edges=%d -> %s", env.DeliveryKey, sg.AsOfSeq, sg.Stats.TotalNodes, sg.Stats.SupportEdges, s.Cfg.OutPath)
			_ = json.NewEncoder(w).Encode(EmitResponse{
				OK: true, DeliveryKey: env.DeliveryKey, ExternalRef: ref,
			})
		}
	})
	return mux
}

func RunMain() {
	var (
		axURL      = flag.String("axiloom-url", "http://127.0.0.1:8080", "Axiloom HTTP API base URL")
		projID     = flag.String("project", os.Getenv("AXILOOM_PROJECT_ID"), "Axiloom project_id")
		token      = flag.String("token", "", "Bearer token (falls back to AXILOOM_TOKEN or macOS Keychain)")
		kcSvc      = flag.String("keychain-service", "axiloom", "macOS Keychain service name fallback")
		kcAcct     = flag.String("keychain-account", "alexis", "macOS Keychain account fallback")
		outPath    = flag.String("out", "site/data/spec-graph.json", "Output JSON path for spec graph")
		cfgOut     = flag.String("config-out", "", "Output JSON path for config example (defaults to sibling config-example.json)")
		syncAssets = flag.Bool("sync-assets", true, "Sync shared LoomPress app.js and styles.css into site directory")
		plugin     = flag.String("plugin-id", "bridge-axiloom-spec-sync", "Axiloom hook plugin ID")
		secret     = flag.String("secret", os.Getenv("AXILOOM_PLUGIN_SECRET"), "HMAC-SHA256 shared secret")
		serve      = flag.String("serve", "", "Listen address for live Axiloom hook bridge (e.g. :9102)")
		once       = flag.Bool("once", false, "Run a single sync immediately and exit")
	)
	flag.Parse()

	if *syncAssets {
		siteDir := filepath.Dir(filepath.Dir(*outPath))
		if err := SyncAssets(siteDir); err != nil {
			log.Fatalf("sync-assets failed: %v", err)
		}
	}

	syncer := &Syncer{Cfg: SyncConfig{
		AxiloomURL: *axURL, ProjectID: *projID, Token: *token,
		KeychainService: *kcSvc, KeychainAccount: *kcAcct,
		OutPath: *outPath, ConfigOutPath: *cfgOut, PluginID: *plugin, Secret: *secret,
	}}

	if *once || *serve == "" {
		sg, err := syncer.Sync(context.Background(), *projID, nil)
		if err != nil {
			log.Fatalf("spec-sync failed: %v", err)
		}
		log.Printf("synced %d knowledge nodes, %d edges (seq=%d) -> %s", sg.Stats.TotalNodes, sg.Stats.SupportEdges, sg.AsOfSeq, *outPath)
		ce, err := syncer.SyncConfigExample(context.Background(), *projID, nil)
		if err != nil {
			log.Fatalf("config-sync failed: %v", err)
		}
		log.Printf("synced config example (schemas=%d rules=%d hooks=%d seq=%d) -> %s", ce.Stats.Schemas, ce.Stats.Rules, ce.Stats.Hooks, ce.AsOfSeq, syncer.configOutPath())
		if *serve == "" {
			return
		}
	}
	srv := &http.Server{Addr: *serve, Handler: syncer.Handler(), ReadHeaderTimeout: 10 * time.Second}
	log.Printf("axiloom-spec-sync bridge listening on %s (plugin_id=%s spec_out=%s config_out=%s)", *serve, *plugin, *outPath, syncer.configOutPath())
	log.Fatal(srv.ListenAndServe())
}
