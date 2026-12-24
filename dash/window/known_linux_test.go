package main

import (
	"bytes"
	"image/png"
	"testing"
)

func TestTheIconIsThereForEachList(t *testing.T) {
	want := []int{16, 24, 32, 48, 64, 128, 256}
	icons := iconsForLists()
	if len(icons) != len(want) {
		t.Fatalf("%d sizes", len(icons))
	}
	for i, one := range icons {
		picture, err := png.Decode(bytes.NewReader(one))
		if err != nil || picture.Bounds().Dx() != want[i] {
			t.Errorf("the size %d: %v, %v", want[i], picture.Bounds(), err)
		}
	}
}
