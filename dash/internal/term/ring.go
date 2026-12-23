package term

// ring keeps the newest bytes of a session's output, up to its size. Offsets are absolute: the number
// of bytes the session has written since it started, so a page can say where it stopped and go on
// from there, and knows when what it missed is gone.
type ring struct {
	buf   []byte
	start int64 // the offset of the oldest byte kept
	end   int64 // the offset after the newest byte
}

// lineSlack is how much further than it must a cut may go to end on a line's end: a page that
// replays the ring then starts on a fresh line, not in the middle of one or of an escape sequence.
const lineSlack = 4 << 10

func newRing(size int) *ring {
	return &ring{buf: make([]byte, size)}
}

func (r *ring) size() int64 { return int64(len(r.buf)) }

func (r *ring) at(offset int64) byte { return r.buf[offset%r.size()] }

// cutFor is the offset the ring must start at for n more bytes to fit: start itself when they fit.
// A cut goes on to the end of its line when that is near, else to the next character, so it never
// splits a UTF-8 character. n is at most the ring's size.
func (r *ring) cutFor(n int) int64 {
	over := r.end - r.start + int64(n) - r.size()
	if over <= 0 {
		return r.start
	}
	cut := r.start + over
	for offset, limit := cut, min(cut+lineSlack, r.end); offset <= limit; offset++ {
		if r.at(offset-1) == '\n' {
			return offset
		}
	}
	for cut < r.end && r.at(cut)&0xC0 == 0x80 { // a UTF-8 continuation byte
		cut++
	}
	return cut
}

// each hands the bytes before cut to f, oldest first, in pieces.
func (r *ring) each(cut int64, f func([]byte)) {
	for offset := r.start; offset < min(cut, r.end); {
		index := offset % r.size()
		stop := min(r.size(), index+(min(cut, r.end)-offset))
		f(r.buf[index:stop])
		offset += stop - index
	}
}

// drop forgets the bytes before cut.
func (r *ring) drop(cut int64) {
	if cut > r.start {
		r.start = min(cut, r.end)
	}
}

// write appends p, which must fit (cutFor and drop make the room).
func (r *ring) write(p []byte) {
	for len(p) > 0 {
		index := r.end % r.size()
		n := copy(r.buf[index:], p)
		p = p[n:]
		r.end += int64(n)
	}
}

// read copies the bytes from offset on into p, as many as fit, and returns how many.
// offset must be within [start, end].
func (r *ring) read(offset int64, p []byte) int {
	total := 0
	for total < len(p) && offset < r.end {
		index := offset % r.size()
		stop := min(r.size(), index+(r.end-offset))
		n := copy(p[total:], r.buf[index:stop])
		total += n
		offset += int64(n)
	}
	return total
}
