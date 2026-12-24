package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/Giamme/forge/dash/internal/command"
	"github.com/Giamme/forge/dash/internal/plans"
)

func TestThePlansTheAppStartedAndAnyPlanForgeLists(t *testing.T) {
	base := t.TempDir()
	mine, theirs, broken := filepath.Join(base, "mine"), filepath.Join(base, "theirs"), filepath.Join(base, "broken")
	for _, dir := range []string{mine, theirs, broken} {
		if err := os.Mkdir(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	asked := map[string][2]int{}
	manager, _ := plans.New(plans.Options{
		Show: func(_ context.Context, dir string, logLines, events int) (json.RawMessage, error) {
			asked[filepath.Base(dir)] = [2]int{logLines, events}
			if dir == broken {
				return nil, errors.New("forge run show: " + dir + " is not a plan dir")
			}
			return json.RawMessage(`{"plan_dir":"x","state":"waiting"}`), nil
		},
		Locate: func(_ context.Context, key string) (command.Run, error) {
			switch key {
			case "aaaaaaaaaaaa":
				return command.Run{Key: key, Dir: theirs, Kind: "plan"}, nil
			case "bbbbbbbbbbbb":
				return command.Run{Key: key, Dir: broken, Kind: "plan"}, nil
			case "cccccccccccc":
				return command.Run{}, command.ErrNoData
			}
			return command.Run{}, command.ErrNoRun
		},
	})
	key := manager.Remember(mine)
	f := newFixture(t, nil, func(o *Options) { o.Plans = manager })
	get := func(path string) (int, map[string]any) {
		t.Helper()
		response := f.do(t, "GET", path, map[string]string{TokenHeader: token}, "")
		body, _ := io.ReadAll(response.Body)
		var answer map[string]any
		if err := json.Unmarshal(body, &answer); err != nil {
			t.Fatalf("GET %s: %s", path, body)
		}
		return response.StatusCode, answer
	}

	status, answer := get("/app/plans")
	list, _ := answer["plans"].([]any)
	if status != http.StatusOK || len(list) != 1 || list[0].(map[string]any)["key"] != key || asked["mine"] != [2]int{0, 0} {
		t.Errorf("GET /app/plans: %d %v (asked %v)", status, answer, asked)
	}
	status, answer = get("/app/plans/" + key)
	if status != http.StatusOK || answer["key"] != key || answer["app"] != true || asked["mine"] != [2]int{40, 30} {
		t.Errorf("GET a plan of the app's: %d %v (asked %v)", status, answer, asked)
	}
	status, answer = get("/app/plans/aaaaaaaaaaaa?log=5000&events=-3")
	if status != http.StatusOK || answer["app"] != false || asked["theirs"] != [2]int{400, 0} {
		t.Errorf("GET a plan forge lists: %d %v (asked %v)", status, answer, asked)
	}
	for path, want := range map[string]int{
		"/app/plans/zzzzzzzzzzzz": http.StatusNotFound,
		"/app/plans/a.b":          http.StatusNotFound,
		"/app/plans/bbbbbbbbbbbb": http.StatusBadGateway,
		"/app/plans/cccccccccccc": http.StatusServiceUnavailable,
	} {
		if status, answer := get(path); status != want || answer["detail"] == "" {
			t.Errorf("GET %s: %d %v, want %d with a detail", path, status, answer, want)
		}
	}
}
