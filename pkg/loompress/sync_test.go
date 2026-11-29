package loompress

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSpecSyncBridgeEndToEndHMAC(t *testing.T) {
	const secret = "bridge-test-secret"
	const token = "test-bearer-tok"

	// Mock Axiloom /v1/query server supporting graph.snapshot & projects.export_config.
	axSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+token {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		var q struct {
			Operation string `json:"operation"`
		}
		_ = json.NewDecoder(r.Body).Decode(&q)
		if q.Operation == "projects.export_config" {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"result": map[string]any{
					"project_guide": map[string]any{"overview": "Axiloom dogfood config"},
					"dimensions":    []any{map[string]any{"name": "knowledge", "schema_id": "knowledge-v1"}},
					"schemas": []any{map[string]any{
						"id":               "taskboard-v1",
						"validation_rules": []any{map[string]any{"id": "rule-1"}},
						"reactions":        []any{map[string]any{"id": "rx-1"}},
					}},
					"hooks": []any{
						map[string]any{
							"plugin_id": "bridge-axiloom-spec-sync",
							"secret":    "never-publish-hmac",
							"auth_value": "Bearer super-secret-key",
							"headers":   map[string]any{"X-API-Key": "leaked-key"},
							"target": map[string]any{
								"action":    "sync_spec_graph",
								"api_token": "tok_secret_123",
								"endpoint":  "http://127.0.0.1:9199/emit",
							},
							"payload": map[string]any{
								"note": "slat_deadbeef1234",
							},
						},
						map[string]any{"plugin_id": "bridge-axiloom-spec-sync", "target": map[string]any{"action": "sync_config_example"}},
					},
				},
			})
			return
		}
		resp := map[string]any{
			"result": map[string]any{
				"project":   map[string]any{"project_id": "proj_1", "product_slug": "axiloom", "name": "Axiloom"},
				"as_of_seq": 42,
				"nodes": []map[string]any{
					{
						"id": "dim_k:ent_ax", "entity_id": "ent_ax", "dimension_id": "dim_k", "dimension_name": "knowledge",
						"key": "AXIOM-1", "type": "axiom", "title": "RFC-0001 Root", "body": "Foundational axiom.",
						"state": "accepted", "support_state": "supported", "head_revision_id": "rev_ax",
					},
					{
						"id": "dim_k:ent_sp", "entity_id": "ent_sp", "dimension_id": "dim_k", "dimension_name": "knowledge",
						"key": "SPEC-12", "type": "spec", "title": "Knowledge Hooks & Scoped Reactions", "body": "SLAT-058..060.",
						"state": "accepted", "support_state": "supported", "head_revision_id": "rev_sp",
					},
					{
						"id": "dim_t:ent_ep", "entity_id": "ent_ep", "dimension_id": "dim_t", "dimension_name": "taskboard",
						"key": "EPIC-21", "type": "epic", "title": "Axiloom Landing", "state": "active",
						"props":       map[string]any{"repo": "axiloom-landing"},
						"pinned_refs": []map[string]any{{"dimension_id": "dim_k", "entity_id": "ent_sp", "revision_id": "rev_sp"}},
					},
				},
				"edges": []map[string]any{
					{"id": "sg1:rev_ax", "source": "dim_k:ent_ax", "target": "dim_k:ent_sp", "kind": "supports", "algebra": "A", "label": "supports"},
				},
			},
		}
		_ = json.NewEncoder(w).Encode(resp)
	}))
	defer axSrv.Close()

	outPath := filepath.Join(t.TempDir(), "site", "data", "spec-graph.json")
	syncer := &Syncer{Cfg: SyncConfig{
		AxiloomURL: axSrv.URL, ProjectID: "proj_1", Token: token,
		OutPath: outPath, PluginID: "bridge-axiloom-spec-sync", Secret: secret,
	}}
	bridgeSrv := httptest.NewServer(syncer.Handler())
	defer bridgeSrv.Close()

	// 1. Reject unsigned / invalid HMAC requests.
	badReq, _ := http.NewRequest(http.MethodPost, bridgeSrv.URL+"/emit", bytes.NewBufferString(`{"delivery_key":"dk_1"}`))
	badReq.Header.Set(HeaderSignature, "sha256=deadbeef")
	badResp, err := http.DefaultClient.Do(badReq)
	if err != nil {
		t.Fatal(err)
	}
	badResp.Body.Close()
	if badResp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("expected 401 on bad hmac, got %d", badResp.StatusCode)
	}

	// 2. Signed POST /emit regenerates spec-graph.json cleanly.
	envRaw, _ := json.Marshal(HookEnvelope{
		DeliveryKey: "dk_live_1", HookID: "hk_1", ProjectID: "proj_1",
		EventSeq: 42, EntityID: "ent_sp", TriggerKind: "transition",
	})
	req, _ := http.NewRequest(http.MethodPost, bridgeSrv.URL+"/emit", bytes.NewReader(envRaw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(HeaderSignature, Sign(secret, envRaw))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var er EmitResponse
	if err := json.NewDecoder(resp.Body).Decode(&er); err != nil || !er.OK {
		t.Fatalf("expected ok emit response, got %+v err=%v", er, err)
	}

	raw, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatalf("read generated spec-graph.json: %v", err)
	}
	var sg SpecGraph
	if err := json.Unmarshal(raw, &sg); err != nil {
		t.Fatalf("unmarshal spec-graph.json: %v", err)
	}
	if sg.AsOfSeq != 42 || sg.Stats.Axioms != 1 || sg.Stats.Specs != 1 || sg.Stats.SupportEdges != 1 || sg.Stats.LinkedWorkItems != 1 {
		t.Fatalf("unexpected spec graph stats: %+v", sg.Stats)
	}
	if sg.Trigger == nil || sg.Trigger.DeliveryKey != "dk_live_1" {
		t.Fatalf("missing trigger metadata: %+v", sg.Trigger)
	}
	if len(sg.Nodes) != 2 || sg.Nodes[0].Depth != 0 || sg.Nodes[1].Depth != 1 || len(sg.Nodes[1].LinkedWork) != 1 {
		t.Fatalf("unexpected nodes/depths: %+v", sg.Nodes)
	}

	// 3. Second hook action (sync_config_example) regenerates config-example.json & serves GET /config-example.json.
	cfgEnvRaw, _ := json.Marshal(HookEnvelope{
		DeliveryKey: "dk_cfg_1", HookID: "hk_2", ProjectID: "proj_1",
		EventSeq: 42, EntityID: "ent_sp", TriggerKind: "transition",
		Target: map[string]any{"action": "sync_config_example"},
	})
	cfgReq, _ := http.NewRequest(http.MethodPost, bridgeSrv.URL+"/emit", bytes.NewReader(cfgEnvRaw))
	cfgReq.Header.Set("Content-Type", "application/json")
	cfgReq.Header.Set(HeaderSignature, Sign(secret, cfgEnvRaw))
	cfgResp, err := http.DefaultClient.Do(cfgReq)
	if err != nil {
		t.Fatal(err)
	}
	defer cfgResp.Body.Close()
	var cer EmitResponse
	if err := json.NewDecoder(cfgResp.Body).Decode(&cer); err != nil || !cer.OK {
		t.Fatalf("expected ok config emit response, got %+v err=%v", cer, err)
	}
	getResp, err := http.Get(bridgeSrv.URL + "/config-example.json")
	if err != nil || getResp.StatusCode != http.StatusOK {
		t.Fatalf("GET /config-example.json failed: err=%v status=%v", err, getResp)
	}
	defer getResp.Body.Close()
	var ce ConfigExample
	if err := json.NewDecoder(getResp.Body).Decode(&ce); err != nil {
		t.Fatalf("decode config-example.json: %v", err)
	}
	if ce.AsOfSeq != 42 || ce.Stats.Schemas != 1 || ce.Stats.Rules != 1 || ce.Stats.Reactions != 1 || ce.Stats.Hooks != 2 {
		t.Fatalf("unexpected config example stats: %+v", ce.Stats)
	}
	if ce.Trigger == nil || ce.Trigger.DeliveryKey != "dk_cfg_1" {
		t.Fatalf("missing config trigger metadata: %+v", ce.Trigger)
	}
	ceRaw, _ := json.Marshal(ce)
	for _, forbidden := range []string{"never-publish-hmac", "super-secret-key", "leaked-key", "tok_secret_123", "slat_deadbeef1234", "127.0.0.1:9199"} {
		if bytes.Contains(ceRaw, []byte(forbidden)) {
			t.Fatalf("sanitized config-example.json leaked secret/internal value %q: %s", forbidden, string(ceRaw))
		}
	}
}

func TestNormalizeRepoAndDedupBuckets(t *testing.T) {
	cases := map[string]string{
		"axiloom-landing":                                    "axiloom-landing",
		"relux-works/axiloom-landing":                        "axiloom-landing",
		"https://github.com/relux-works/axiloom-landing":     "axiloom-landing",
		"https://github.com/relux-works/axiloom-landing.git": "axiloom-landing",
		"git@github.com:relux-works/axiloom-backend.git":     "axiloom-backend",
		"other-org/custom-repo":                              "other-org/custom-repo",
		"  ":                                                 "",
	}
	for in, want := range cases {
		if got := NormalizeRepo(in); got != want {
			t.Errorf("NormalizeRepo(%q) = %q, want %q", in, got, want)
		}
	}
	var snap graphSnapshot
	snap.Nodes = []snapshotNode{
		{ID: "t:1", EntityID: "e1", DimensionName: "taskboard", Key: "T-1", Props: map[string]any{"repo": "axiloom-landing"}},
		{ID: "t:2", EntityID: "e2", DimensionName: "taskboard", Key: "T-2", Props: map[string]any{"repo": "relux-works/axiloom-landing"}},
		{ID: "t:3", EntityID: "e3", DimensionName: "taskboard", Key: "T-3", Props: map[string]any{"repo": "https://github.com/relux-works/axiloom-landing.git"}},
	}
	sg := BuildSpecGraph(snap, time.Unix(0, 0).UTC(), nil)
	if len(sg.Stats.Repos) != 1 || sg.Stats.Repos["axiloom-landing"] != 3 {
		t.Fatalf("expected single deduped repo bucket axiloom-landing=3, got %+v", sg.Stats.Repos)
	}
}

func TestSyncAssetsBundlesWebKit(t *testing.T) {
	siteDir := t.TempDir()
	if err := SyncAssets(siteDir); err != nil {
		t.Fatalf("SyncAssets failed: %v", err)
	}
	wantFiles := []string{
		"app.js",
		"styles.css",
		filepath.Join("webkit", "index.js"),
		filepath.Join("webkit", "markdown.js"),
		filepath.Join("webkit", "cards.js"),
		filepath.Join("webkit", "focus.js"),
		filepath.Join("webkit", "inspector.js"),
		filepath.Join("webkit", "webkit.css"),
	}
	for _, rel := range wantFiles {
		raw, err := os.ReadFile(filepath.Join(siteDir, rel))
		if err != nil {
			t.Fatalf("expected synced asset %s: %v", rel, err)
		}
		if len(raw) == 0 {
			t.Fatalf("synced asset %s is empty", rel)
		}
	}
	appRaw, _ := os.ReadFile(filepath.Join(siteDir, "app.js"))
	appText := string(appRaw)
	if !strings.Contains(appText, "from './webkit/index.js'") {
		t.Fatalf("expected app.js to import from ./webkit/index.js")
	}
	for _, dup := range []string{"function renderMarkdown", "function escapeHtml", "function highlightJSON", "const renderRepoChip ="} {
		if strings.Contains(appText, dup) {
			t.Errorf("app.js still contains duplicated implementation %q", dup)
		}
	}
}
