package main

import "github.com/wailsapp/wails/v3/pkg/application"

// screens are the computer's, the first one first. Each has points of its own size, by its scale, and Wails puts them side by
// side.
func (d *desktop) screens() []screen {
	var first, others []screen
	for _, one := range d.app.Screen.GetAll() {
		s := screen{whole: areaOf(one.Bounds), free: areaOf(one.WorkArea)}
		if one.IsPrimary {
			first = append(first, s)
		} else {
			others = append(others, s)
		}
	}
	return append(first, others...)
}

func areaOf(r application.Rect) area { return area{r.X, r.Y, r.Width, r.Height} }
