package harness

import (
	"context"
	"errors"
	"reflect"
	"testing"
)

// forgeData is a stand-in for forge's data: a body per path.
func forgeData(bodies map[string]string) func(context.Context, string) ([]byte, error) {
	return func(_ context.Context, path string) ([]byte, error) {
		body, ok := bodies[path]
		if !ok {
			return nil, errors.New("404 " + path)
		}
		return []byte(body), nil
	}
}

func TestTheAgentsRunningNowAreReadFromForgesRuns(t *testing.T) {
	fetch := forgeData(map[string]string{
		"/api/runs": `{"runs":[
			{"key":"a82592c2685b","counts":{"RUNNING":1,"DONE":2}},
			{"key":"finished00001","counts":{"DONE":3}},
			{"key":"solo00000002","counts":{"RUNNING":1}}]}`,
		"/api/runs/a82592c2685b": `{"goal":"Add a dark theme","repo":"/home/me/src/app",
			"tasks":[
				{"id":"t1","executions":[
					{"id":"t1-a1-dwarf","role":"dwarf","state":"done","started":1700000000,"model":{"alias":"sol","harness":"codex"}},
					{"id":"t1-a2-dwarf","role":"dwarf","state":"running","started":1700000300.5,"model":{"alias":"astra","harness":"claude"}},
					{"id":"t1-a2-qa","role":"qa","state":"orphaned","started":1700000100,"model":{"alias":"sol","harness":"codex"}}]},
				{"id":"t2","executions":[
					{"id":"t2-a1-dwarf","role":"dwarf","state":"running","started":1700000200,"model":{"alias":"luna","harness":"opencode"}},
					{"id":"t2-a1-tests","role":"tests","state":"running","started":1700000250,"model":null}]}],
			"timeline":{"runs":[
				{"id":"t1-a2-dwarf","role":"dwarf","state":"running","started":1700000300.5,"model":{"alias":"astra","harness":"claude"}}],
				"verifications":[]}}`,
		"/api/runs/solo00000002": `{"goal":null,"repo":"/home/me/src/site","tasks":[],
			"timeline":{"runs":[],"verifications":[
				{"id":"v1","role":"verification","state":"running","started":1700000400,"model":{"alias":"sol","harness":"codex"}}]}}`,
	})
	uses, err := AgentUses(context.Background(), fetch)
	if err != nil {
		t.Fatal(err)
	}
	want := []Use{
		{Harness: "opencode", Kind: "agent", Title: "t2 · dwarf", Detail: "Add a dark theme", Model: "luna", Since: 1700000200000, Run: "a82592c2685b", Task: "t2"},
		{Harness: "claude", Kind: "agent", Title: "t1 · dwarf", Detail: "Add a dark theme", Model: "astra", Since: 1700000300500, Run: "a82592c2685b", Task: "t1"},
		{Harness: "codex", Kind: "agent", Title: "verification", Detail: "site", Model: "sol", Since: 1700000400000, Run: "solo00000002"},
	}
	if !reflect.DeepEqual(uses, want) {
		t.Errorf("uses\n%+v\nwant\n%+v", uses, want)
	}
}

func TestAgentsThatCannotBeReadSayWhy(t *testing.T) {
	if _, err := AgentUses(context.Background(), forgeData(nil)); err == nil {
		t.Error("no run list, and no error")
	}
	if _, err := AgentUses(context.Background(), forgeData(map[string]string{"/api/runs": "<html>"})); err == nil {
		t.Error("a run list that is not JSON, and no error")
	}
	_, err := AgentUses(context.Background(), forgeData(map[string]string{"/api/runs": `{"runs":[{"key":"gone","counts":{"RUNNING":1}}]}`}))
	if err == nil {
		t.Error("a running run that cannot be read, and no error")
	}
	uses, err := AgentUses(context.Background(), forgeData(map[string]string{"/api/runs": `{"runs":[]}`}))
	if err != nil || uses == nil || len(uses) != 0 {
		t.Errorf("no runs: %v %v", uses, err)
	}
}
