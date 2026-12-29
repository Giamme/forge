package main

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/godbus/dbus/v5"
)

// somePortal answers with one thing, whatever is asked.
type somePortal struct {
	says  any
	fails error
	slow  bool
	asked []any
}

func (p *somePortal) CallWithContext(ctx context.Context, method string, _ dbus.Flags, args ...any) *dbus.Call {
	p.asked = append([]any{method}, args...)
	if p.slow {
		<-ctx.Done()
		return &dbus.Call{Err: ctx.Err()}
	}
	return &dbus.Call{Body: []any{dbus.MakeVariant(p.says)}, Err: p.fails}
}

func TestADesktopSaysWhetherItIsDark(t *testing.T) {
	for _, c := range []struct {
		name string
		at   *somePortal
		dark bool
	}{
		{"nothing chosen", &somePortal{says: uint32(0)}, false},
		{"dark", &somePortal{says: uint32(1)}, true},
		{"light", &somePortal{says: uint32(2)}, false},
		{"dark, wrapped twice", &somePortal{says: dbus.MakeVariant(uint32(1))}, true},
		{"something else", &somePortal{says: "dark"}, false},
		{"no portal", &somePortal{says: uint32(1), fails: errors.New("the bus has no such name")}, false},
		{"no answer", &somePortal{says: uint32(1), slow: true}, false},
	} {
		if dark := wantsDark(c.at, 20*time.Millisecond); dark != c.dark {
			t.Errorf("%s: %v", c.name, dark)
		}
		if len(c.at.asked) != 3 || c.at.asked[0] != portalRead || c.at.asked[1] != "org.freedesktop.appearance" || c.at.asked[2] != "color-scheme" {
			t.Errorf("%s: asked %v", c.name, c.at.asked)
		}
	}
}
