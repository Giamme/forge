package main

import (
	"bytes"
	"image"
	_ "image/png"
	"os"
	"testing"
)

// drawn is what of a picture is there, but for its shadow, as parts of its width: from its left edge and to its right.
func drawn(t *testing.T, file string) (size int, from, to float64) {
	t.Helper()
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	picture, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	box := picture.Bounds()
	if box.Dx() != box.Dy() {
		t.Fatalf("%s is %v, not a square", file, box)
	}
	first, last := box.Dx(), 0
	for y := box.Min.Y; y < box.Max.Y; y++ {
		for x := box.Min.X; x < box.Max.X; x++ {
			if _, _, _, alpha := picture.At(x, y).RGBA(); alpha > 0xe000 {
				first, last = min(first, x), max(last, x+1)
			}
		}
	}
	return box.Dx(), float64(first) / float64(box.Dx()), float64(last) / float64(box.Dx())
}

// A Mac's icons are a tile of 824 in a square of 1024. One that fills the square is larger than its neighbours in the Dock.
func TestTheIconIsAsLargeAsItsNeighbours(t *testing.T) {
	size, from, to := drawn(t, "icon.png")
	if size < 512 {
		t.Errorf("%d pixels are too few for a Dock on a sharp screen", size)
	}
	if from < 0.09 || from > 0.105 || to < 0.895 || to > 0.91 {
		t.Errorf("the tile goes from %.3f to %.3f of the square, not from 0.098 to 0.902", from, to)
	}
}

// Windows draws it at 16 pixels too, where room around it is lost.
func TestTheIconFillsItsSquareOnWindows(t *testing.T) {
	size, from, to := drawn(t, "icon-windows.png")
	if size != 256 || from > 0.1 || to < 0.9 {
		t.Errorf("%d pixels, from %.3f to %.3f of the square", size, from, to)
	}
}
