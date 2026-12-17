package app

import (
	"context"
	"errors"
	"testing"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/live"
)

func TestARunsFolderComesFromForgesRunList(t *testing.T) {
	list := `{"runs": [{"key": "3f9a0c1d2e4b", "path": "/work/plan", "kind": "plan"},
	                  {"key": "aaaaaaaaaaaa", "path": "relative", "kind": "solo"}]}`
	fetch := func(_ context.Context, path string) ([]byte, error) {
		if path != "/api/runs" {
			t.Errorf("read %s", path)
		}
		return []byte(list), nil
	}
	locate := locateRun(fetch)
	run, err := locate(context.Background(), "3f9a0c1d2e4b")
	if err != nil || run != (command.Run{Key: "3f9a0c1d2e4b", Dir: "/work/plan", Kind: "plan"}) {
		t.Errorf("found %+v, %v", run, err)
	}
	if _, err := locate(context.Background(), "000000000000"); !errors.Is(err, command.ErrNoRun) {
		t.Errorf("a run forge does not list: %v", err)
	}
	if _, err := locate(context.Background(), "aaaaaaaaaaaa"); err == nil {
		t.Error("a run listed without an absolute folder is refused")
	}
	down := locateRun(func(context.Context, string) ([]byte, error) { return nil, live.ErrDown })
	if _, err := down(context.Background(), "3f9a0c1d2e4b"); !errors.Is(err, command.ErrNoData) {
		t.Errorf("while the data server is down: %v", err)
	}
}
