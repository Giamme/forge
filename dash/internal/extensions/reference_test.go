package extensions

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// The guide's reference is written from the schema and the method table: it cannot drift from them.
func TestTheGuidesReferenceIsTheCodes(t *testing.T) {
	file := filepath.Join("..", "..", "..", "docs", "extensions.md")
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	start, end := strings.Index(text, ReferenceStart), strings.Index(text, ReferenceEnd)
	if start < 0 || end < start {
		t.Fatalf("%s has no written reference between its fences", file)
	}
	want := Reference()
	got := text[start : end+len(ReferenceEnd)]
	if got == want {
		return
	}
	if os.Getenv("UPDATE_DOCS") == "1" {
		if err := os.WriteFile(file, []byte(text[:start]+want+text[end+len(ReferenceEnd):]), 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	t.Fatalf("%s's reference is not the schema's and the method table's: UPDATE_DOCS=1 go test ./internal/extensions -run Guide rewrites it", file)
}

func TestTheReferenceNamesEveryFieldAndMethod(t *testing.T) {
	ref := Reference()
	for _, want := range []string{"`forge_dash_extension`", "`panels[].page`", "`actions.{name}.run`", "`permissions.folders`", "`on[].when`",
		"`runs.control`", "`files.write`", "`ui.copy` | none, after a click", "`run.ended`", "`fd-tree`", "`.fd-pane`", "`data-tip`", "`~kit/history.js`"} {
		if !strings.Contains(ref, want) {
			t.Errorf("the reference has no %s", want)
		}
	}
}
