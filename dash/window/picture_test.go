package main

import (
	"image"
	"image/color"
	"testing"
)

// What is made small keeps its colour to the edge, and shows there by how much of the pixel is covered.
func TestASmallPictureHasNoGreyEdge(t *testing.T) {
	red, green := color.NRGBA{R: 200, A: 255}, color.NRGBA{G: 100, A: 255}
	large := image.NewNRGBA(image.Rect(0, 0, 12, 6))
	for y := range 6 {
		for x := range 12 {
			switch {
			case x >= 6:
				large.SetNRGBA(x, y, green) // beside the box
			case x >= 3:
				large.SetNRGBA(x, y, red)
			}
		}
	}
	box := image.Rect(0, 0, 6, 6)
	small := shrink(large, box, 4) // a pixel and a half each
	for x, want := range []color.NRGBA{{}, {}, red, red} {
		if got := small.NRGBAAt(x, 1); got != want {
			t.Errorf("at %d: %v, want %v", x, got, want)
		}
	}
	if got := shrink(large, box, 1).NRGBAAt(0, 0); got != (color.NRGBA{R: 200, A: 128}) {
		t.Errorf("half of a pixel: %v", got)
	}
	if got := shrink(large, image.Rect(6, 0, 12, 6), 2).NRGBAAt(0, 0); got != green {
		t.Errorf("the box beside it: %v", got)
	}
}
