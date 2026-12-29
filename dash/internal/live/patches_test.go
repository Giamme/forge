package live

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

// testdata/patches.json holds pairs of answers and the patch Diff makes from one to the other. The
// page's test (web/src/lib/patch.test.ts) applies each patch to the first answer and expects the
// second, so the two sides agree on the format. FORGE_DASH_UPDATE=1 writes the patches again.
type patchCase struct {
	Name string          `json:"name"`
	A    json.RawMessage `json:"a"`
	B    json.RawMessage `json:"b"`
	Ops  json.RawMessage `json:"ops"`
}

func TestThePageAndTheAppAgreeOnPatches(t *testing.T) {
	raw, err := os.ReadFile("testdata/patches.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []patchCase
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	update := os.Getenv("FORGE_DASH_UPDATE") == "1"
	for i, c := range cases {
		var a, b any
		if json.Unmarshal(c.A, &a) != nil || json.Unmarshal(c.B, &b) != nil {
			t.Fatalf("%s: a or b is not JSON", c.Name)
		}
		ops, err := json.Marshal(Diff(a, b))
		if err != nil {
			t.Fatal(err)
		}
		if update {
			cases[i].Ops = ops
			continue
		}
		var want, got any
		_ = json.Unmarshal(c.Ops, &want)
		_ = json.Unmarshal(ops, &got)
		if !reflect.DeepEqual(want, got) {
			t.Errorf("%s: Diff made %s, testdata has %s (FORGE_DASH_UPDATE=1 writes it)", c.Name, ops, c.Ops)
		}
	}
	if update {
		out, err := json.MarshalIndent(cases, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile("testdata/patches.json", append(out, '\n'), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}
