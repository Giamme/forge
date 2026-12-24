package proc

import (
	"slices"
	"testing"
)

func TestATreeHasWhatAProcessStartedAndNoMore(t *testing.T) {
	all := map[int]process{
		4: {parent: 0, started: 1},
		// The app. What started it was 100 and is gone, and a command has that number now.
		200: {parent: 100, started: 10},
		201: {parent: 200, started: 11},
		100: {parent: 200, started: 50},
		// The command's: two levels, and one that started in the same moment as it.
		300: {parent: 100, started: 51},
		301: {parent: 300, started: 60},
		302: {parent: 100, started: 50},
		// Of this one it cannot be told when it started: it is not ours to end.
		303: {parent: 100},
		// One whose number is its parent's.
		304: {parent: 304, started: 70},
	}
	got := treeOf(100, all)
	if got[0] != 100 || slices.Index(got, 300) > slices.Index(got, 301) {
		t.Errorf("not from the top down: %v", got)
	}
	slices.Sort(got)
	if want := []int{100, 300, 301, 302}; !slices.Equal(got, want) {
		t.Errorf("%v, not %v", got, want)
	}
	if got := treeOf(304, all); !slices.Equal(got, []int{304}) {
		t.Errorf("%v", got)
	}
}
