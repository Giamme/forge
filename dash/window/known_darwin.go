package main

// A Mac knows the window by the bundle that it runs from (bundle.go): its name, its icon and what opens it are in there.

func (d *desktop) inTaskbar() *taskbarReport { return nil }
func (d *desktop) goByName()                 {}
func (d *desktop) introduce()                {}
func (d *desktop) takeLeave()                {}
