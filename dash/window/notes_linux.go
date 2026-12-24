package main

import (
	"bytes"
	"context"
	"html"
	"image/png"
	"slices"
	"sync"
	"time"

	"github.com/ebitengine/purego"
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
	desktop *desktop

	mu     sync.Mutex
	at     dbus.BusObject    // nil until somebody shows them
	markup bool              // what stands under the title is read as markup
	shown  map[string]uint32 // the desktop's number of each one that it shows
	token  map[uint32]string // its word that the window may come to the front (letForward)
}

func systemNotes(d *desktop) notifier {
	return &busNotes{desktop: d, shown: map[string]uint32{}, token: map[uint32]string{}}
}

// may looks for who shows them, the first time.
func (b *busNotes) may() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.at != nil {
		return notesGranted
	}
	bus, err := dbus.ConnectSessionBus()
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

// meet asks what they can show.
func (b *busNotes) meet(at dbus.BusObject) error {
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
	ctx, done := context.WithTimeout(context.Background(), busWait)
	defer done()
	var id uint32
	err := b.at.CallWithContext(ctx, busName+".Notify", 0, title, b.shown[n.ID], "", n.Title, body,
		[]string{"default", "Show"}, // a press on the note itself; some show it as a key with this word
		map[string]dbus.Variant{"image-data": dbus.MakeVariant(noteIcon())},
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

// picture is one as the bus takes it: its size, the bytes of a row, whether it has a channel for what is seen through it, the bits
// of a channel, the channels, and the pixels.
type picture struct {
	Width, Height, Row int32
	Alpha              bool
	Bits, Channels     int32
	Pixels             []byte
}

// noteIcon is Forge's icon. A desktop knows a program's icon by its entry among those installed, which this one has not.
var noteIcon = sync.OnceValue(func() picture {
	large, err := png.Decode(bytes.NewReader(icon))
	if err != nil {
		panic("icon.png: " + err.Error()) // a test reads it too
	}
	small := shrink(large, large.Bounds(), 96)
	return picture{96, 96, int32(small.Stride), true, 8, 4, small.Pix}
})

// letForward hands on the desktop's word that the person wants this window. Without it a desktop that lets no window push itself
// forward, as GNOME does, only says that Forge is ready.
func letForward(win *application.WebviewWindow, token string) {
	var startedBy func(window uintptr, id string)
	gtk, err := purego.Dlopen("libgtk-4.so.1", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil || token == "" {
		return
	}
	purego.RegisterLibFunc(&startedBy, gtk, "gtk_window_set_startup_id")
	application.InvokeSync(func() {
		if window := uintptr(win.NativeWindow()); window != 0 {
			startedBy(window, token)
		}
	})
}
