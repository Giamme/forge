package term

import (
	"slices"
	"strconv"
	"strings"
)

// follower reads a terminal's output as it goes by, the way a terminal does, and keeps what the program has
// set in its terminal: its modes (the full screen, the mouse, bracketed paste...), the look of the text to
// come, and a sequence that is not whole yet. A page that draws only the newest part of the output has
// missed them: state is what puts its terminal there. It tells the session, too, what the output says
// beside the screen (heard).
type follower struct {
	at   parsing
	seq  []byte // the sequence under way, from its ESC on
	long bool   // the sequence is longer than seq keeps

	modes    []mode      // the private modes that are not as a terminal starts, in the order they were set
	insert   bool        // text pushes the line on (IRM)
	keypad   bool        // the keypad's own sequences (DECKPAM)
	cursor   string      // the cursor's shape (DECSCUSR); "" is the terminal's own
	charsets [4]byte     // G0 to G3; 0 is ASCII
	charset  int         // which of them is on
	look     []string    // the SGR parameters since the last reset, each as it came
	link     string      // the link the text to come leads to (OSC 8)
	saved    [2][]string // the look kept with the cursor (ESC 7), on the lines and on the full screen
}

type parsing int

const (
	ground  parsing = iota
	escape          // after ESC
	control         // CSI: ESC [
	command         // OSC: ESC ]
	skipped         // DCS, SOS, PM and APC, whose text no page needs
)

// mode is a private mode (CSI ? n h or l).
type mode struct {
	n  int
	on bool
}

const (
	// maxSequence is the longest sequence the follower keeps whole; past it the rest is read and let go.
	maxSequence = 4 << 10
	// maxLook is how many changes of the text's look are kept: the last ones say what it is.
	maxLook = 24
)

// heard is what a piece of output says beside the screen.
type heard struct {
	title   *string // the title the program gave its terminal, as it wrote it; the last one
	bell    bool
	message string // a message for the user (OSC 9, 777 or 99); the last one
	busy    *bool  // it shows a progress (OSC 9;4), or shows none any more
}

// modeFamily names the modes that take each other's place: turning one off turns off whichever is on. 0 is
// a mode that is not followed. The app's terminal knows no other one that lasts (xterm.js, setModePrivate);
// synchronised output (2026) is not kept: a page left in it would never draw.
func modeFamily(n int) int {
	switch n {
	case 9, 1000, 1002, 1003: // what the mouse reports
		return 1000
	case 1006, 1016: // how it says it
		return 1006
	case 47, 1047, 1049: // the full screen
		return 1049
	case 1, 6, 7, 12, 25, 45, 66, 1004, 2004:
		return n
	}
	return 0
}

// startsOn: a terminal starts with these modes on (wrapping, a blinking cursor, a cursor at all), and with
// every other one off.
func startsOn(n int) bool { return n == 7 || n == 12 || n == 25 }

// write reads p, and says what it heard in it.
func (f *follower) write(p []byte) heard {
	var h heard
	for i := 0; i < len(p); i++ {
		if f.at == ground {
			i += text(p[i:])
			if i == len(p) {
				break
			}
		}
		b := p[i]
		switch {
		case b == 0x1b:
			f.finish(&h)
			f.at, f.seq, f.long = escape, append(f.seq[:0], b), false
		case b == 0x18 || b == 0x1a: // CAN and SUB drop a sequence
			f.at = ground
		case b == 0x07 && f.at == command:
			f.finish(&h)
			f.at = ground
		case b < 0x20:
			// Any other control is done at once, also in the middle of a sequence.
			if f.at == ground || f.at == escape || f.at == control {
				f.controlled(b, &h)
			}
		case f.at == escape:
			f.keep(b)
			f.escaped(b)
		case f.at == control:
			switch {
			case b < 0x40:
				f.keep(b)
			case b < 0x7f:
				f.keep(b)
				f.at = ground
				if !f.long {
					f.controls(string(f.seq[2:len(f.seq)-1]), b)
				}
			case b > 0x7f:
				f.at = ground // no sequence holds one
			}
		case f.at == command:
			f.keep(b)
		}
	}
	return h
}

// text is how many bytes of p are plain text: up to the next control the follower acts on.
func text(p []byte) int {
	for i, b := range p {
		if b < 0x20 && (b == 0x1b || b == 0x07 || b == 0x0e || b == 0x0f) {
			return i
		}
	}
	return len(p)
}

func (f *follower) keep(b byte) {
	if len(f.seq) >= maxSequence {
		f.long = true
		return
	}
	f.seq = append(f.seq, b)
}

func (f *follower) controlled(b byte, h *heard) {
	switch b {
	case 0x07:
		h.bell = true
	case 0x0e:
		f.charset = 1
	case 0x0f:
		f.charset = 0
	}
}

// escaped takes b, the byte after ESC or after what stands between them (ESC ( 0).
func (f *follower) escaped(b byte) {
	between := string(f.seq[1 : len(f.seq)-1])
	switch {
	case b < 0x30:
		return // more is to come
	case between == "" && b == '[':
		f.at = control
		return
	case between == "" && b == ']':
		f.at = command
		return
	case between == "" && (b == 'P' || b == 'X' || b == '^' || b == '_'):
		f.at = skipped
		return
	}
	f.at = ground
	switch {
	case between == "":
		switch b {
		case 'c': // a terminal as it starts
			*f = follower{seq: f.seq}
		case '7':
			f.save()
		case '8':
			f.restore()
		case '=', '>':
			f.keypad = b == '='
		case 'n', 'o':
			f.charset = 2 + int(b-'n')
		}
	case len(between) == 1:
		if set := strings.IndexByte("()*+", between[0]); set >= 0 {
			f.charsets[set] = b
			if b == 'B' {
				f.charsets[set] = 0
			}
		}
	}
}

// controls takes a whole CSI sequence: what stands before its last byte, and that byte.
func (f *follower) controls(body string, last byte) {
	prefix := byte(0)
	if body != "" && body[0] >= '<' && body[0] <= '?' {
		prefix, body = body[0], body[1:]
	}
	params, between := body, ""
	if at := strings.IndexFunc(body, func(r rune) bool { return r < 0x30 }); at >= 0 {
		params, between = body[:at], body[at:]
	}
	switch {
	case (last == 'h' || last == 'l') && between == "" && (prefix == 0 || prefix == '?'):
		for _, param := range strings.Split(params, ";") {
			n, _ := strconv.Atoi(param)
			if prefix == '?' {
				f.setMode(n, last == 'h')
			} else if n == 4 {
				f.insert = last == 'h'
			}
		}
	case prefix != 0:
	case last == 'm' && between == "":
		f.setLook(params)
	case last == 's' && between == "":
		f.save()
	case last == 'u' && between == "":
		f.restore()
	case last == 'q' && between == " ":
		f.cursor = params
		if params == "0" {
			f.cursor = ""
		}
	case last == 'p' && between == "!": // a soft reset: all but the full screen, the mouse and the blinking
		f.modes = slices.DeleteFunc(f.modes, func(m mode) bool {
			family := modeFamily(m.n)
			return family != 1049 && family != 1000 && family != 1006 && family != 12
		})
		f.insert, f.keypad, f.cursor, f.look, f.link, f.charsets, f.charset = false, false, "", nil, "", [4]byte{}, 0
		f.save()
	}
}

func (f *follower) setMode(n int, on bool) {
	if on && (n == 1048 || n == 1049) {
		f.save()
	}
	if family := modeFamily(n); family != 0 {
		f.modes = slices.DeleteFunc(f.modes, func(m mode) bool { return modeFamily(m.n) == family })
		if on != startsOn(n) {
			f.modes = append(f.modes, mode{n, on})
		}
	}
	if !on && (n == 1048 || n == 1049) {
		f.restore()
	}
}

// save keeps the look with the cursor's place, and restore takes it back: the full screen has its own.
func (f *follower) save() { f.saved[f.screen()] = slices.Clone(f.look) }

func (f *follower) restore() { f.look = slices.Clone(f.saved[f.screen()]) }

func (f *follower) screen() int {
	if f.fullScreen() {
		return 1
	}
	return 0
}

// setLook takes the parameters of an SGR sequence: the look of the text that follows.
func (f *follower) setLook(params string) {
	reset, only := resetsLook(params)
	if reset {
		f.look = f.look[:0]
	}
	if only {
		return
	}
	if len(f.look) == maxLook {
		f.look = slices.Delete(f.look, 0, 1)
	}
	f.look = append(f.look, params)
}

// resetsLook says whether SGR parameters set the text back to plain, and whether they do nothing else. A 0
// that is part of a colour (38;5;0) is no reset.
func resetsLook(params string) (reset, only bool) {
	parts := strings.Split(params, ";")
	only = true
	for i := 0; i < len(parts); i++ {
		switch parts[i] {
		case "", "0":
			reset, only = true, true
		case "38", "48", "58":
			only = false
			if i+1 < len(parts) && parts[i+1] == "5" {
				i += 2
			} else if i+1 < len(parts) && parts[i+1] == "2" {
				i += 4
			}
		default:
			only = false
		}
	}
	return reset, reset && only
}

// finish ends an OSC sequence: its text says something beside the screen, or where a link leads.
func (f *follower) finish(h *heard) {
	if f.at != command || f.long {
		return
	}
	number, said, _ := strings.Cut(string(f.seq[2:]), ";")
	switch number {
	case "0", "2":
		h.title = &said
	case "8":
		if _, to, _ := strings.Cut(said, ";"); to != "" {
			f.link = said
		} else {
			f.link = ""
		}
	case "9":
		if progress, ok := strings.CutPrefix(said, "4"); ok && (progress == "" || progress[0] == ';') {
			busy := len(progress) > 1 && progress[1] != '0'
			h.busy = &busy
		} else if first, _, more := strings.Cut(said, ";"); !more || strings.Trim(first, "0123456789") != "" {
			h.message = said // not one of the numbered orders some Windows terminals take
		}
	case "777":
		if note, ok := strings.CutPrefix(said, "notify;"); ok {
			h.message = strings.Replace(note, ";", ": ", 1)
		}
	case "99":
		if about, note, ok := strings.Cut(said, ";"); ok && !strings.Contains(about, "e=1") && !strings.Contains(about, "p=close") && !strings.Contains(about, "p=?") {
			h.message = note
		}
	}
}

// fullScreen says whether the program draws on the whole screen, as an editor does, and not line by line.
func (f *follower) fullScreen() bool {
	return slices.ContainsFunc(f.modes, func(m mode) bool { return modeFamily(m.n) == 1049 })
}

// state is what puts a terminal that was just reset where this output left it.
func (f *follower) state() string {
	var b strings.Builder
	dress := func(look []string) {
		for _, params := range look {
			b.WriteString("\x1b[" + params + "m")
		}
	}
	// The look kept with the cursor, on the lines and then on the full screen, before anything else is set.
	for screen, look := range f.saved {
		if screen == 1 && f.fullScreen() {
			b.WriteString("\x1b[?1047h")
		}
		if len(look) > 0 && screen <= f.screen() {
			dress(look)
			b.WriteString("\x1b7\x1b[m")
		}
	}
	for _, m := range f.modes {
		if modeFamily(m.n) == 1049 {
			continue
		}
		b.WriteString("\x1b[?" + strconv.Itoa(m.n))
		if m.on {
			b.WriteByte('h')
		} else {
			b.WriteByte('l')
		}
	}
	if f.insert {
		b.WriteString("\x1b[4h")
	}
	if f.keypad {
		b.WriteString("\x1b=")
	}
	if f.cursor != "" {
		b.WriteString("\x1b[" + f.cursor + " q")
	}
	for i, set := range f.charsets {
		if set != 0 {
			b.Write([]byte{0x1b, "()*+"[i], set})
		}
	}
	switch f.charset {
	case 1:
		b.WriteByte(0x0e)
	case 2, 3:
		b.Write([]byte{0x1b, 'n' + byte(f.charset-2)})
	}
	dress(f.look)
	if f.link != "" {
		b.WriteString("\x1b]8;" + f.link + "\x1b\\")
	}
	// The sequence under way: what follows ends it.
	switch {
	case f.at == ground:
	case f.at == skipped:
		b.WriteString("\x1b_")
	case f.long && f.at == command:
		b.WriteString("\x1b]9999;") // its text was let go: what is left of it says nothing
	case f.long:
		b.WriteString("\x1b[")
	default:
		b.Write(f.seq)
	}
	return b.String()
}
