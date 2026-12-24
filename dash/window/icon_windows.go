package main

import _ "embed"

// icon is the taskbar's and the window lists': the mark alone, as large as the square allows. It is icon-windows.svg at
// 256 pixels.
//
//go:embed icon-windows.png
var icon []byte
