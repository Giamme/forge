package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"strconv"
	"strings"
	"sync"

	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/notify"
	"github.com/Giamme/forge/dash/internal/plans"
	"github.com/Giamme/forge/dash/internal/server"
)

// planManager is New run's side of the app (E13): the plans it started, kept in the state folder, and
// what `forge run show` says of each. The bell tells of a planning that came to no plan.
func planManager(found forgefind.Result, stateDir string, hub *server.Hub, fetch func(context.Context, string) ([]byte, error),
	center *notify.Center, logger *log.Logger) *plans.Manager {
	opts := plans.Options{Locate: locateRun(fetch), Publish: hub.Publish, Gone: center.PlanGone,
		NoPlan: func(failed plans.Failed) { center.NoPlan(notify.Planning(failed)) }}
	if stateDir != "" {
		opts.File = filepath.Join(stateDir, "plans.json")
	}
	if reader, ok := newForgeReader(found); ok {
		opts.Show = reader.showPlan
	}
	manager, note := plans.New(opts)
	if note != "" {
		logger.Print(note)
	}
	return manager
}

// showPlan is `forge run show DIR`: the plan's state as JSON. When forge refuses, the error is what it
// said on its standard error.
func (f forgeReader) showPlan(ctx context.Context, dir string, logLines, events int) (json.RawMessage, error) {
	out, errs, err := f.output(ctx, ReadTimeout, "run", "show", dir,
		"--log-lines", strconv.Itoa(logLines), "--planner-events", strconv.Itoa(events))
	if err == nil && json.Valid([]byte(out)) {
		return json.RawMessage(out), nil
	}
	said := lastLine(errs)
	switch {
	case said != "":
		return nil, errors.New(said)
	case err != nil:
		return nil, fmt.Errorf("forge run show: %w", err)
	}
	return nil, errors.New("forge run show: its answer is not JSON")
}

// lastLine is the last line of what a command said that is not empty, where it says why it failed.
func lastLine(said string) string {
	said = strings.TrimSpace(said)
	return strings.TrimSpace(said[strings.LastIndexByte(said, '\n')+1:])
}

// tailBuffer keeps the newest max bytes written to it.
type tailBuffer struct {
	mu   sync.Mutex
	max  int
	data []byte
}

func (b *tailBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.data = append(b.data, p...)
	if over := len(b.data) - b.max; over > 0 {
		b.data = append(b.data[:0:0], b.data[over:]...)
	}
	return len(p), nil
}

func (b *tailBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return string(b.data)
}
