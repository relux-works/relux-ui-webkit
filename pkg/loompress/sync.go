package loompress

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"sort"
	"strings"
	"time"
)

const (
	HeaderSignature       = "X-Axiloom-Signature"
	HeaderPluginID        = "X-Axiloom-Plugin-ID"
	LegacyHeaderSignature = "X-Swarma-Signature"
)

type Manifest struct {
	ID      string `json:"id"`
	Version string `json:"version"`
	Kind    string `json:"kind"`
}

type HookEnvelope struct {
	DeliveryKey string         `json:"delivery_key"`
	HookID      string         `json:"hook_id"`
	ProjectID   string         `json:"project_id"`
	EventSeq    uint64         `json:"event_seq"`
	EntityID    string         `json:"entity_id"`
	DimensionID string         `json:"dimension_id,omitempty"`
	TriggerKind string         `json:"trigger_kind"`
	Diff        map[string]any `json:"diff,omitempty"`
	Target      map[string]any `json:"target,omitempty"`
	Payload     map[string]any `json:"payload,omitempty"`
}

type EmitResponse struct {
	OK          bool   `json:"ok"`
	DeliveryKey string `json:"delivery_key"`
	ExternalRef string `json:"external_ref,omitempty"`
	Retryable   bool   `json:"retryable,omitempty"`
	Error       string `json:"error,omitempty"`
}

type snapshotResponse struct {
	Result graphSnapshot `json:"result"`
	Error  *struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error,omitempty"`
}

type graphSnapshot struct {
	Project struct {
		ProjectID   string `json:"project_id"`
		ProductSlug string `json:"product_slug"`
		Name        string `json:"name"`
	} `json:"project"`
	Dimensions []struct {
		DimensionID string `json:"dimension_id"`
		Name        string `json:"name"`
		SchemaID    string `json:"schema_id"`
	} `json:"dimensions"`
	Nodes   []snapshotNode `json:"nodes"`
	Edges   []snapshotEdge `json:"edges"`
	AsOfSeq uint64         `json:"as_of_seq"`
}

type snapshotNode struct {
	ID             string         `json:"id"`
	EntityID       string         `json:"entity_id"`
	DimensionID    string         `json:"dimension_id"`
	DimensionName  string         `json:"dimension_name"`
	Key            string         `json:"key,omitempty"`
	Type           string         `json:"type"`
	Title          string         `json:"title"`
	Body           string         `json:"body,omitempty"`
	State          string         `json:"state"`
	SupportState   string         `json:"support_state"`
	PremiseStale   bool           `json:"premise_stale"`
	HeadRevisionID string         `json:"head_revision_id,omitempty"`
	Props          map[string]any `json:"props,omitempty"`
	PinnedRefs     []struct {
		DimensionID string `json:"dimension_id"`
		EntityID    string `json:"entity_id"`
		RevisionID  string `json:"revision_id"`
	} `json:"pinned_refs,omitempty"`
}

type snapshotEdge struct {
	ID      string `json:"id"`
	Source  string `json:"source"`
	Target  string `json:"target"`
	Kind    string `json:"kind"`
	Algebra string `json:"algebra"`
	Label   string `json:"label,omitempty"`
}

type SpecGraph struct {
	Schema           string           `json:"schema"`
	GeneratedAt      string           `json:"generated_at"`
	ProjectID        string           `json:"project_id"`
	ProjectName      string           `json:"project_name"`
	AsOfSeq          uint64           `json:"as_of_seq"`
	Trigger          *TriggerMetadata `json:"trigger,omitempty"`
	Stats            SpecGraphStats   `json:"stats"`
	Nodes            []SpecNode       `json:"nodes"`
	Edges            []SpecEdge       `json:"edges"`
	CompiledMarkdown string           `json:"compiled_markdown,omitempty"`
}

type TriggerMetadata struct {
	DeliveryKey string `json:"delivery_key"`
	EventSeq    uint64 `json:"event_seq"`
	EntityID    string `json:"entity_id"`
	TriggerKind string `json:"trigger_kind"`
}

type SpecGraphStats struct {
	TotalNodes      int            `json:"total_nodes"`
	Axioms          int            `json:"axioms"`
	Specs           int            `json:"specs"`
	Profiles        int            `json:"profiles,omitempty"`
	Registries      int            `json:"registries,omitempty"`
	Conformance     int            `json:"conformance,omitempty"`
	ADRs            int            `json:"adrs"`
	SupportEdges    int            `json:"support_edges"`
	LinkedWorkItems int            `json:"linked_work_items"`
	Repos           map[string]int `json:"repos,omitempty"`
}

type SpecNode struct {
	ID             string       `json:"id"`
	EntityID       string       `json:"entity_id"`
	Key            string       `json:"key"`
	Type           string       `json:"type"`
	Title          string       `json:"title"`
	Summary        string       `json:"summary"`
	Body           string       `json:"body,omitempty"`
	State          string       `json:"state"`
	SupportState   string       `json:"support_state"`
	HeadRevisionID string       `json:"head_revision_id,omitempty"`
	Depth          int          `json:"depth"`
	LinkedWork     []LinkedWork `json:"linked_work,omitempty"`
}

type LinkedWork struct {
	Key       string `json:"key"`
	Type      string `json:"type"`
	Title     string `json:"title"`
	State     string `json:"state"`
	Dimension string `json:"dimension"`
	Repo      string `json:"repo,omitempty"`
	Stale     bool   `json:"stale,omitempty"`
}

type SpecEdge struct {
	ID     string `json:"id"`
	Source string `json:"source"`
	Target string `json:"target"`
	Kind   string `json:"kind"`
	Label  string `json:"label,omitempty"`
}

func Sign(secret string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func VerifySignature(secret string, body []byte, sig string) bool {
	if secret == "" {
		return true
	}
	return hmac.Equal([]byte(Sign(secret, body)), []byte(sig))
}

// NormalizeRepo canonicalizes repository identifiers (full GitHub URLs, .git suffixes,
// relux-works/<slug> vs bare <slug>) so repo stats and UI chips never split into duplicate buckets.
func NormalizeRepo(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	lower := strings.ToLower(s)
	for _, pref := range []string{"https://github.com/", "http://github.com/", "github.com/", "git@github.com:"} {
		if strings.HasPrefix(lower, pref) {
			s = s[len(pref):]
			lower = strings.ToLower(s)
			break
		}
	}
	s = strings.Trim(s, "/")
	s = strings.TrimSuffix(s, ".git")
	if strings.HasPrefix(strings.ToLower(s), "relux-works/") {
		s = s[len("relux-works/"):]
	}
	return strings.Trim(s, "/")
}

// BuildSpecGraph transforms a full Axiloom GraphSnapshot into the focused public
// specification graph (knowledge axioms/specs/ADRs, support edges, and linked operational work).
func BuildSpecGraph(snap graphSnapshot, now time.Time, trig *TriggerMetadata) SpecGraph {
	knByNodeID := map[string]snapshotNode{}
	knByEntity := map[string]snapshotNode{}
	for _, n := range snap.Nodes {
		if n.DimensionName != "knowledge" || n.State != "accepted" {
			continue
		}
		knByNodeID[n.ID] = n
		knByEntity[n.EntityID] = n
	}

	// Count operational work pinned to each knowledge entity + normalized repo breakdown.
	linkedByEnt := map[string][]LinkedWork{}
	repoCounts := map[string]int{}
	seenWork := map[string]bool{}
	for _, n := range snap.Nodes {
		if n.DimensionName == "knowledge" {
			continue
		}
		rawRepo, _ := n.Props["repo"].(string)
		repo := NormalizeRepo(rawRepo)
		if repo != "" {
			repoCounts[repo]++
		}
		for _, pin := range n.PinnedRefs {
			if _, ok := knByEntity[pin.EntityID]; !ok {
				continue
			}
			linkedByEnt[pin.EntityID] = append(linkedByEnt[pin.EntityID], LinkedWork{
				Key: n.Key, Type: n.Type, Title: n.Title, State: n.State,
				Dimension: n.DimensionName, Repo: repo, Stale: n.PremiseStale,
			})
			seenWork[n.ID] = true
		}
	}

	// Collect epistemic support edges (premise -> supported spec, or spec -> premise).
	var edges []SpecEdge
	parentsOf := map[string][]string{}
	for _, e := range snap.Edges {
		if _, okS := knByNodeID[e.Source]; !okS {
			continue
		}
		if _, okT := knByNodeID[e.Target]; !okT {
			continue
		}
		if e.Kind != "supports" && e.Kind != "regrows_from" {
			continue
		}
		edges = append(edges, SpecEdge{
			ID: e.ID, Source: knByNodeID[e.Source].EntityID, Target: knByNodeID[e.Target].EntityID,
			Kind: e.Kind, Label: e.Label,
		})
		if e.Kind == "supports" {
			// In Axiloom graph.snapshot: premise (source) supports conclusion (target).
			parentsOf[knByNodeID[e.Target].EntityID] = append(parentsOf[knByNodeID[e.Target].EntityID], knByNodeID[e.Source].EntityID)
		}
	}
	sort.Slice(edges, func(i, j int) bool {
		if edges[i].Source != edges[j].Source {
			return edges[i].Source < edges[j].Source
		}
		if edges[i].Target != edges[j].Target {
			return edges[i].Target < edges[j].Target
		}
		return edges[i].Kind < edges[j].Kind
	})

	// Compute topological depth (axioms / roots at depth 0, supported specs at max(parent)+1).
	depthMemo := map[string]int{}
	var calcDepth func(eid string, stack map[string]bool) int
	calcDepth = func(eid string, stack map[string]bool) int {
		if d, ok := depthMemo[eid]; ok {
			return d
		}
		if stack[eid] {
			return 0
		}
		stack[eid] = true
		ps := parentsOf[eid]
		if len(ps) == 0 {
			depthMemo[eid] = 0
			return 0
		}
		best := 0
		for _, p := range ps {
			if cand := calcDepth(p, stack) + 1; cand > best {
				best = cand
			}
		}
		depthMemo[eid] = best
		return best
	}

	stats := SpecGraphStats{SupportEdges: len(edges), LinkedWorkItems: len(seenWork), Repos: repoCounts}
	nodes := make([]SpecNode, 0, len(knByEntity))
	for eid, n := range knByEntity {
		lw := linkedByEnt[eid]
		sort.Slice(lw, func(i, j int) bool { return lw[i].Key < lw[j].Key })
		fullBody := strings.TrimSpace(n.Body)
		sum := fullBody
		if len(sum) > 260 {
			sum = sum[:257] + "..."
		}
		nodes = append(nodes, SpecNode{
			ID:             eid,
			EntityID:       eid,
			Key:            n.Key,
			Type:           n.Type,
			Title:          n.Title,
			Summary:        sum,
			Body:           fullBody,
			State:          n.State,
			SupportState:   n.SupportState,
			HeadRevisionID: n.HeadRevisionID,
			Depth:          calcDepth(eid, map[string]bool{}),
			LinkedWork:     lw,
		})
		stats.TotalNodes++
		switch n.Type {
		case "axiom":
			stats.Axioms++
		case "spec":
			stats.Specs++
		case "profile":
			stats.Profiles++
		case "registry":
			stats.Registries++
		case "conformance":
			stats.Conformance++
		case "adr", "rfc":
			stats.ADRs++
		}
	}
	sort.Slice(nodes, func(i, j int) bool {
		if nodes[i].Depth != nodes[j].Depth {
			return nodes[i].Depth < nodes[j].Depth
		}
		return nodes[i].Key < nodes[j].Key
	})

	compiled := CompileSpecMarkdown(snap, nodes, edges, now)

	return SpecGraph{
		Schema:           "axiloom-spec-graph/v1",
		GeneratedAt:      now.UTC().Format(time.RFC3339),
		ProjectID:        snap.Project.ProjectID,
		ProjectName:      snap.Project.Name,
		AsOfSeq:          snap.AsOfSeq,
		Trigger:          trig,
		Stats:            stats,
		Nodes:            nodes,
		Edges:            edges,
		CompiledMarkdown: compiled,
	}
}

func typeSectionTitle(t string) string {
	switch t {
	case "axiom":
		return "1. Root Axioms (Foundational Invariants)"
	case "spec":
		return "2. Normative Specifications (RFC 2119 / RFC 8174)"
	case "profile":
		return "3. Domain & Composition Profiles"
	case "registry":
		return "4. SSOT Machine-Readable Registries & Schemas"
	case "conformance":
		return "5. Executable Conformance Suites & Vector Matrices"
	case "adr", "rfc":
		return "6. Architectural Decision Records & RFCs"
	default:
		return "7. Additional Knowledge Projections"
	}
}

func typeOrder(t string) int {
	switch t {
	case "axiom":
		return 1
	case "spec":
		return 2
	case "profile":
		return 3
	case "registry":
		return 4
	case "conformance":
		return 5
	case "adr", "rfc":
		return 6
	default:
		return 7
	}
}

// CompileSpecMarkdown assembles all accepted knowledge nodes into a single unified,
// self-contained Markdown specification document ordered by epistemic layer and key.
func CompileSpecMarkdown(snap graphSnapshot, nodes []SpecNode, edges []SpecEdge, now time.Time) string {
	byID := make(map[string]SpecNode, len(nodes))
	for _, n := range nodes {
		byID[n.ID] = n
	}
	premisesOf := map[string][]SpecNode{}
	dependentsOf := map[string][]SpecNode{}
	for _, e := range edges {
		if e.Kind != "supports" {
			continue
		}
		if s, ok := byID[e.Source]; ok {
			premisesOf[e.Target] = append(premisesOf[e.Target], s)
		}
		if t, ok := byID[e.Target]; ok {
			dependentsOf[e.Source] = append(dependentsOf[e.Source], t)
		}
	}

	ordered := make([]SpecNode, len(nodes))
	copy(ordered, nodes)
	sort.Slice(ordered, func(i, j int) bool {
		oi, oj := typeOrder(ordered[i].Type), typeOrder(ordered[j].Type)
		if oi != oj {
			return oi < oj
		}
		if ordered[i].Depth != ordered[j].Depth {
			return ordered[i].Depth < ordered[j].Depth
		}
		return ordered[i].Key < ordered[j].Key
	})

	var sb strings.Builder
	projName := snap.Project.Name
	if projName == "" {
		projName = snap.Project.ProductSlug
	}
	if projName == "" {
		projName = snap.Project.ProjectID
	}
	fmt.Fprintf(&sb, "# %s — Unified Compiled Specification\n\n", projName)
	fmt.Fprintf(&sb, "- **Project ID:** `%s`\n", snap.Project.ProjectID)
	fmt.Fprintf(&sb, "- **Journal Sequence (`as_of_seq`):** `#%d`\n", snap.AsOfSeq)
	fmt.Fprintf(&sb, "- **Generated At:** `%s`\n", now.UTC().Format(time.RFC3339))
	fmt.Fprintf(&sb, "- **Total Epistemic Nodes:** `%d` (`%d` support edges)\n\n", len(ordered), len(edges))

	sb.WriteString("## Table of Contents\n\n")
	curSec := ""
	for _, n := range ordered {
		sec := typeSectionTitle(n.Type)
		if sec != curSec {
			curSec = sec
			fmt.Fprintf(&sb, "- **%s**\n", sec)
		}
		fmt.Fprintf(&sb, "  - [`%s` — %s](#%s)\n", n.Key, n.Title, strings.ToLower(strings.ReplaceAll(n.Key, "_", "-")))
	}
	sb.WriteString("\n---\n\n")

	curSec = ""
	for _, n := range ordered {
		sec := typeSectionTitle(n.Type)
		if sec != curSec {
			curSec = sec
			fmt.Fprintf(&sb, "## %s\n\n", sec)
		}
		fmt.Fprintf(&sb, "### `%s` — %s\n\n", n.Key, n.Title)
		fmt.Fprintf(&sb, "- **Type:** `%s` · **State:** `%s` · **Support:** `%s` · **Depth:** `%d` · **Revision:** `%s`\n",
			n.Type, n.State, n.SupportState, n.Depth, n.HeadRevisionID)
		if ps := premisesOf[n.ID]; len(ps) > 0 {
			keys := make([]string, 0, len(ps))
			for _, p := range ps {
				keys = append(keys, "`"+p.Key+"`")
			}
			fmt.Fprintf(&sb, "- **Grounded On Premises:** %s\n", strings.Join(keys, ", "))
		}
		if ds := dependentsOf[n.ID]; len(ds) > 0 {
			keys := make([]string, 0, len(ds))
			for _, d := range ds {
				keys = append(keys, "`"+d.Key+"`")
			}
			fmt.Fprintf(&sb, "- **Supports Downstream:** %s\n", strings.Join(keys, ", "))
		}
		if len(n.LinkedWork) > 0 {
			wks := make([]string, 0, len(n.LinkedWork))
			for _, w := range n.LinkedWork {
				wks = append(wks, fmt.Sprintf("`%s` (%s/%s)", w.Key, w.Dimension, w.State))
			}
			fmt.Fprintf(&sb, "- **Pinned Operational Work:** %s\n", strings.Join(wks, ", "))
		}
		sb.WriteString("\n")
		body := strings.TrimSpace(n.Body)
		if body == "" {
			body = strings.TrimSpace(n.Summary)
		}
		if body != "" {
			sb.WriteString(body)
			sb.WriteString("\n\n")
		}
		sb.WriteString("---\n\n")
	}
	return sb.String()
}

// ConfigExample is the public sanitized live ProjectConfig bundle rendered on the landing page.
type ConfigExample struct {
	Schema      string             `json:"schema"`
	GeneratedAt string             `json:"generated_at"`
	ProjectID   string             `json:"project_id"`
	AsOfSeq     uint64             `json:"as_of_seq"`
	Trigger     *TriggerMetadata   `json:"trigger,omitempty"`
	Stats       ConfigExampleStats `json:"stats"`
	Config      map[string]any     `json:"config"`
}

type ConfigExampleStats struct {
	Dimensions int `json:"dimensions"`
	Schemas    int `json:"schemas"`
	Rules      int `json:"rules"`
	Reactions  int `json:"reactions"`
	Hooks      int `json:"hooks"`
}

var sensitiveKeySubstrings = []string{
	"secret", "token", "password", "passwd", "api_key", "apikey",
	"auth_value", "authorization", "private_key", "credential",
	"cookie", "dsn", "signature", "x-api-key", "bearer",
}

func isSensitiveKey(k string) bool {
	lk := strings.ToLower(strings.TrimSpace(k))
	for _, sub := range sensitiveKeySubstrings {
		if strings.Contains(lk, sub) {
			return true
		}
	}
	return false
}

func sanitizeStringValue(v string) string {
	t := strings.TrimSpace(v)
	lt := strings.ToLower(t)
	for _, pref := range []string{"slat_", "ghp_", "gho_", "ghs_", "sk-", "bearer ", "basic ", "sha256="} {
		if strings.HasPrefix(lt, pref) {
			return "[REDACTED]"
		}
	}
	for _, priv := range []string{"http://127.0.0.1", "http://localhost", "http://10.", "http://192.168.", "http://172.", "http://host.docker.internal"} {
		if strings.HasPrefix(lt, priv) {
			return "[INTERNAL_URL]"
		}
	}
	return v
}

// SanitizePublicConfig deeply strips secrets, hook auth keys, headers, and internal URLs
// before publishing ProjectConfig to the public landing page.
func SanitizePublicConfig(cfg map[string]any) map[string]any {
	if cfg == nil {
		return nil
	}
	out, _ := sanitizeAny(cfg, false).(map[string]any)
	return out
}

func sanitizeAny(v any, inHooks bool) any {
	switch tv := v.(type) {
	case map[string]any:
		res := make(map[string]any, len(tv))
		for k, val := range tv {
			lk := strings.ToLower(strings.TrimSpace(k))
			if isSensitiveKey(lk) || (inHooks && (lk == "headers" || lk == "auth_header" || lk == "url" || lk == "webhook_url")) {
				continue
			}
			childInHooks := inHooks || lk == "hooks"
			res[k] = sanitizeAny(val, childInHooks)
		}
		return res
	case []any:
		res := make([]any, 0, len(tv))
		for _, item := range tv {
			res = append(res, sanitizeAny(item, inHooks))
		}
		return res
	case string:
		return sanitizeStringValue(tv)
	default:
		return v
	}
}

func BuildConfigExample(projectID string, asOfSeq uint64, cfg map[string]any, now time.Time, trig *TriggerMetadata) ConfigExample {
	cleanCfg := SanitizePublicConfig(cfg)
	stats := ConfigExampleStats{}
	if dims, ok := cleanCfg["dimensions"].([]any); ok {
		stats.Dimensions = len(dims)
	}
	if hooks, ok := cleanCfg["hooks"].([]any); ok {
		stats.Hooks = len(hooks)
	}
	if schemas, ok := cleanCfg["schemas"].([]any); ok {
		stats.Schemas = len(schemas)
		for _, item := range schemas {
			sm, ok := item.(map[string]any)
			if !ok {
				continue
			}
			if rules, ok := sm["validation_rules"].([]any); ok {
				stats.Rules += len(rules)
			}
			if rx, ok := sm["reactions"].([]any); ok {
				stats.Reactions += len(rx)
			}
		}
	}
	return ConfigExample{
		Schema:      "axiloom-config-example/v1",
		GeneratedAt: now.UTC().Format(time.RFC3339),
		ProjectID:   projectID,
		AsOfSeq:     asOfSeq,
		Trigger:     trig,
		Stats:       stats,
		Config:      cleanCfg,
	}
}
