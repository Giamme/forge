package main

import (
	"image"
	"image/color"
	"math"
)

// iconID is the icon's number among the resources of the program for Windows (resources_test.go). Wails gives the window the icon
// of this number too.
const iconID = 3

// shrink is the square box of a picture in size by size pixels. Each of them is the mean of what it covers, by how much of that
// shows. What a system makes of a large icon has edges that are grey, or not smooth.
func shrink(from image.Image, box image.Rectangle, size int) *image.NRGBA {
	to := image.NewNRGBA(image.Rect(0, 0, size, size))
	step := float64(box.Dx()) / float64(size)
	for y := range size {
		for x := range size {
			var red, green, blue, alpha float64
			for v := int(float64(y) * step); float64(v) < float64(y+1)*step; v++ {
				high := math.Min(float64(y+1)*step, float64(v+1)) - math.Max(float64(y)*step, float64(v))
				for u := int(float64(x) * step); float64(u) < float64(x+1)*step; u++ {
					part := high * (math.Min(float64(x+1)*step, float64(u+1)) - math.Max(float64(x)*step, float64(u)))
					r, g, b, a := from.At(box.Min.X+u, box.Min.Y+v).RGBA() // each colour comes times alpha
					red, green, blue, alpha = red+part*float64(r), green+part*float64(g), blue+part*float64(b), alpha+part*float64(a)
				}
			}
			if alpha == 0 {
				continue
			}
			whole := func(of, one float64) uint8 { return uint8(math.Round(math.Min(1, of/one) * 0xff)) }
			to.SetNRGBA(x, y, color.NRGBA{R: whole(red, alpha), G: whole(green, alpha), B: whole(blue, alpha), A: whole(alpha, step*step*0xffff)})
		}
	}
	return to
}
