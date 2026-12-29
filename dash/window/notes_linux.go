package main

import (
	"context"
	"html"
	"slices"
	"sync"
	"time"

	"github.com/godbus/dbus/v5"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// On a Linux desktop a program of the desktop's own shows what the others tell it over the session's bus
// (https://specifications.freedesktop.org/notification-spec/latest/). It asks the person nothing: what they may be told is theirs
// to say in the desktop's settings. Where nobody shows any the window says so, and the page keeps to its bell.
const (
	busName = "org.freedesktop.Notifications"
	busPath = dbus.ObjectPath("/org/freedesktop/Notifications")
	busWait = 5 * time.Second // the desktop may have to start its program first
)

type busNotes struct {
	desktop *desktop // whose page hears of a press; nil for a program without a window (alert)
	icon    string   // a file, or the name of one that every desktop has

	mu     sync.Mutex
	at     shower            // nil until somebody shows them
	markup bool              // what stands under the title is read as markup
	shown  map[string]uint32 // the desktop's number of each one that it shows
	token  map[uint32]string // its word that the window may come to the front (letForward)
}

// shower is whoever shows them, on the bus.
type shower interface {
	CallWithContext(ctx context.Context, method string, flags dbus.Flags, args ...any) *dbus.Call
	Go(method string, flags dbus.Flags, ch chan *dbus.Call, args ...any) *dbus.Call
}

func systemNotes(d *desktop) notifier {
	return &busNotes{desktop: d, icon: d.iconPath(), shown: map[string]uint32{}, token: map[uint32]string{}}
}

// may looks for who shows them, the first time.
func (b *busNotes) may() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.at != nil {
		return notesGranted
	}
	bus, err := sessionBus()
	if err != nil {
		return ""
	}
	at := bus.Object(busName, busPath)
	if err := b.meet(at); err != nil {
		_ = bus.Close()
		return ""
	}
	heard := make(chan *dbus.Signal, 16)
	bus.Signal(heard)
	if err := bus.AddMatchSignal(dbus.WithMatchObjectPath(busPath), dbus.WithMatchInterface(busName)); err == nil {
		go func() {
			for signal := range heard {
				b.hear(signal)
			}
		}()
	}
	b.at = at
	return notesGranted
}

// sessionBus is the bus of the person's session. Where there is none, none is started.
func sessionBus() (*dbus.Conn, error) {
	bus, err := dbus.SessionBusPrivateNoAutoStartup()
	if err != nil {
		return nil, err
	}
	if err = bus.Auth(nil); err == nil {
		err = bus.Hello()
	}
	if err != nil {
		_ = bus.Close()
		return nil, err
	}
	return bus, nil
}

// meet asks what they can show.
func (b *busNotes) meet(at shower) error {
	var can []string
	ctx, done := context.WithTimeout(context.Background(), busWait)
	defer done()
	err := at.CallWithContext(ctx, busName+".GetCapabilities", 0).Store(&can)
	b.markup = slices.Contains(can, "body-markup")
	return err
}

func (b *busNotes) ask() string { return b.may() }

func (b *busNotes) settings() {} // no desktop says that the person refused them

func (b *busNotes) show(n note) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.at == nil {
		return nil
	}
	body := n.Body
	if b.markup {
		body = html.EscapeString(body)
	}
	actions, hints := []string{}, map[string]dbus.Variant{}
	if b.desktop != nil {
		actions = []string{"default", "Show"} // a press on the note itself; some show it as a key with this word
		hints["desktop-entry"] = dbus.MakeVariant(bundleID)
	}
	ctx, done := context.WithTimeout(context.Background(), busWait)
	defer done()
	var id uint32
	err := b.at.CallWithContext(ctx, busName+".Notify", 0, title, b.shown[n.ID], b.icon, n.Title, body, actions, hints,
		int32(-1), // it stays as long as the desktop keeps one
	).Store(&id)
	if err == nil {
		b.shown[n.ID] = id
	}
	return err
}

func (b *busNotes) takeBack(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if theirs, ok := b.shown[id]; ok {
		delete(b.shown, id)
		b.at.Go(busName+".CloseNotification", dbus.FlagNoReplyExpected, nil, theirs)
	}
}

// hear takes what the desktop says of a note: the person pressed it, or it is gone from the screen.
func (b *busNotes) hear(signal *dbus.Signal) {
	if len(signal.Body) != 2 {
		return
	}
	theirs, _ := signal.Body[0].(uint32)
	b.mu.Lock()
	defer b.mu.Unlock()
	ours := ""
	for id, number := range b.shown {
		if number == theirs {
			ours = id
		}
	}
	if ours == "" {
		return // another program's
	}
	switch signal.Name {
	case busName + ".ActivationToken":
		b.token[theirs], _ = signal.Body[1].(string)
	case busName + ".ActionInvoked":
		go b.desktop.notePressed(ours, b.token[theirs])
	case busName + ".NotificationClosed":
		// Gone from the screen may mean kept in the desktop's list, from where it can be pressed still.
		if reason, _ := signal.Body[1].(uint32); reason != noteExpired {
			delete(b.shown, ours)
		}
		delete(b.token, theirs)
	}
}

const noteExpired = 1

// alert says something without a window, in a notification: a Linux has no box of its own for that.
func alert(what, why string) {
	b := &busNotes{icon: "dialog-error", shown: map[string]uint32{}}
	if b.may() == notesGranted {
		_ = b.show(note{Title: what, Body: why})
	}
}

// letForward hands on the desktop's word that the person wants this window. Without it a desktop that lets no window push itself
// forward, as GNOME does, only says that Forge is ready.
func letForward(win *application.WebviewWindow, token string) {
	var startedBy func(window uintptr, id string)
	if token == "" || !fromGTK(map[any]string{&startedBy: "gtk_window_set_startup_id"}) {
		return
	}
	application.InvokeSync(func() {
		if window := uintptr(win.NativeWindow()); window != 0 {
			startedBy(window, token)
		}
	})
}
