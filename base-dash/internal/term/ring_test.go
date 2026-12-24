package term

import (
	"bytes"
	"strings"
	"testing"
)

func TestTheRingKeepsTheNewestBytesAcrossItsEnd(t *testing.T) {
	r := newRing(16)
	var all []byte
	for i := 0; i < 10; i++ {
		chunk := []byte(strings.Repeat(string(rune('a'+i)), 5))
		r.drop(r.cutFor(len(chunk)))
		r.write(chunk)
		all = append(all, chunk...)
		if r.end-r.start > r.size() {
			t.Fatalf("the ring holds %d bytes, more than its %d", r.end-r.start, r.size())
		}
		got := make([]byte, r.end-r.start)
		if n := r.read(r.start, got); n != len(got) {
			t.Fatalf("read %d of %d", n, len(got))
		}
		if want := all[r.start:]; !bytes.Equal(got, want) {
			t.Fatalf("after %d writes: %q, want %q", i+1, got, want)
		}
	}
	if r.end != 50 {
		t.Fatalf("end %d, want 50", r.end)
	}
	// A read from the middle, into a short buffer.
	part := make([]byte, 3)
	if n := r.read(r.end-4, part); n != 3 || string(part) != "jjj" {
		t.Fatalf("partial read %q (%d)", part[:n], n)
	}
}

func TestACutEndsOnALineWhenOneEndsNearby(t *testing.T) {
	r := newRing(32)
	r.write([]byte("first line\nsecond line\nthird"))
	cut := r.cutFor(10) // 6 bytes over: "first " must go, and the line with it
	if cut != int64(len("first line\n")) {
		t.Fatalf("cut at %d, want the start of the second line (%d)", cut, len("first line\n"))
	}
}

func TestACutNeverSplitsACharacter(t *testing.T) {
	r := newRing(lineSlack * 4)
	text := strings.Repeat("é", lineSlack*2) // two bytes each, and no newline anywhere
	r.write([]byte(text))
	cut := r.cutFor(lineSlack*2 + 1) // one byte into a character
	if cut%2 != 0 {
		t.Fatalf("cut at %d: inside a two-byte character", cut)
	}
	r.drop(cut)
	rest := make([]byte, r.end-r.start)
	r.read(r.start, rest)
	if !strings.HasPrefix(string(rest), "é") {
		t.Fatalf("what is kept starts with %q", rest[:2])
	}
}
