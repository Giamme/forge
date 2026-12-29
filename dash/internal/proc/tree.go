package proc

// process is one that runs, as Windows tells of it.
type process struct {
	parent  int   // the number of the one that started it, which can be gone
	started int64 // when, 0 where that cannot be told
}

// treeOf are pid, which is in all, and what it started, through every level, each after the one that started it.
//
// The number of a process is given out again once it is gone, and those that it started keep it as their parent's. So a
// process that is older than the one with that number is another's: `forge dash open`, which starts the app, is gone soon
// after, and the app is no child of a command that comes to have its number.
func treeOf(pid int, all map[int]process) []int {
	children := map[int][]int{}
	for child, p := range all {
		if of := all[p.parent]; child != p.parent && of.started > 0 && p.started >= of.started {
			children[p.parent] = append(children[p.parent], child)
		}
	}
	tree := []int{pid}
	for i := 0; i < len(tree); i++ {
		tree = append(tree, children[tree[i]]...)
	}
	return tree
}
