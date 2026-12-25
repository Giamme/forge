package harness

import (
	"cmp"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// lookOut tells of a Forge and of a harness that come while the app runs, as by npm in a terminal. What the app updates itself it
// tells of once that is over (Ended).
func (m *Manager) lookOut(ctx context.Context) {
	ticker := time.NewTicker(m.opts.Look)
	defer ticker.Stop()
	last, since := m.files(), m.opts.Now()
	marks, moved := m.marks(), true
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		now, known := m.files(), m.ownSelf().seen
		switch {
		case !now.same(last): // it may still be on its way
			last, since = now, m.opts.Now()
		case now.same(known), m.changing(ForgeID):
		case now.sameProgram(known) && m.opts.Now().Sub(since) < appFollows:
		default:
			self := m.lookAtSelf(ctx)
			m.mu.Lock()
			m.self = self
			m.mu.Unlock()
			m.publish()
		}
		if now := m.marks(); now != marks {
			marks, moved = now, true // the same holds for a harness
		} else if moved && !m.changing(IDs...) {
			moved = false
			if places := m.places(); places != m.scanned() {
				m.Scan(ctx)
				go m.checkNew(ctx)
			}
		}
	}
}

// changing says whether the app itself is at work on one of them now.
func (m *Manager) changing(ids ...string) bool {
	return m.opts.Changing != nil && slices.ContainsFunc(ids, m.opts.Changing)
}

// marks are when something last came into a folder that harnesses are found in, or into one that has a harness. They cost next to
// nothing, so they are what is looked at all the time. Only once they have changed does the app look where each harness is.
func (m *Manager) marks() string {
	m.mu.Lock()
	harnesses := m.scan.Harnesses
	m.mu.Unlock()
	sys := m.opts.System
	var marks strings.Builder
	for _, dir := range filepath.SplitList(sys.Path) {
		marks.WriteString(mark(dir))
	}
	for _, dir := range knownFolders(sys) {
		marks.WriteString(mark(dir.path))
	}
	for _, found := range harnesses {
		if found.Real != "" {
			marks.WriteString(mark(found.Real) + mark(filepath.Dir(found.Real)))
		}
	}
	return marks.String()
}

// places are where each harness is, and when that one came. npm may give a file of the next version the same time, but its folder is
// a new one.
func (m *Manager) places() string {
	sys := m.opts.System
	known := knownFolders(sys)
	var places strings.Builder
	for _, entry := range m.opts.Catalogue.Harnesses {
		if at := cmp.Or(resolveBinary(sys, entry.ID, entry.Binary), lookInAll(known, entry.Binary, sys)); at != "" {
			at = realPath(at)
			places.WriteString(at + " " + mark(at) + mark(filepath.Dir(at)))
		}
		places.WriteByte('\n')
	}
	return places.String()
}

// scanned are the places as they were when the last scan began.
func (m *Manager) scanned() string {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.looked
}

func mark(path string) string {
	info, err := os.Stat(path)
	if err != nil {
		return "- "
	}
	return fmt.Sprintf("%d,%d ", info.ModTime().UnixNano(), info.Size())
}
