package main

import (
	"bytes"
	"image/png"
	"testing"
)

func TestTheNumberOnTheButton(t *testing.T) {
	all, err := png.Decode(bytes.NewReader(badges))
	if err != nil {
		t.Fatal(err)
	}
	if box := all.Bounds(); box.Dx() != 10*box.Dy() {
		t.Fatalf("%v is not ten numbers side by side", box)
	}
	seen := map[string]int{}
	for waiting := 1; waiting <= 11; waiting++ {
		data := badgeOf(waiting, 20)
		one, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		if box := one.Bounds(); box.Dx() != 20 || box.Dy() != 20 {
			t.Errorf("%d: %v", waiting, box)
		}
		if before, ok := seen[string(data)]; ok && waiting != 11 {
			t.Errorf("%d looks like %d", waiting, before)
		}
		seen[string(data)] = waiting
	}
	if len(seen) != 10 {
		t.Errorf("%d pictures: 10 and 11 are both 9+", len(seen))
	}
}
