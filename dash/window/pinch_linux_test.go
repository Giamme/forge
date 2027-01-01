package main

import (
	"math"
	"testing"
)

func TestThePageIsToldOfAPinch(t *testing.T) {
	if got, want := string(pinchCommand(1.5, 0.25, 0.75)), `{"kind":"pinch","times":1.5,"x":0.25,"y":0.75}`; got != want {
		t.Errorf("the page hears %s, want %s", got, want)
	}
	for _, times := range []float64{0, -1, 1, math.NaN(), math.Inf(1)} {
		if words := pinchCommand(times, 0.5, 0.5); words != nil {
			t.Errorf("fingers %v times as far apart: the page hears %s", times, words)
		}
	}
	if words := pinchCommand(1.5, math.Inf(1), 0.5); words != nil { // a window with no width yet
		t.Errorf("at no place: the page hears %s", words)
	}
}
