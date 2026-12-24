package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/png"
	"os"
	"testing"
	"unicode/utf16"
)

// Windows takes a program's icon, its name and what it needs of the system from resources in its file. The Go tool links
// resources_windows_amd64.syso into the window's program by itself, and this makes it, from icon-windows.png:
//
//	UPDATE_RESOURCES=1 go test -run TestTheProgramForWindowsSaysWhoItIs .
const resourcesFile = "resources_windows_amd64.syso"

func TestTheProgramForWindowsSaysWhoItIs(t *testing.T) {
	want := resources(t)
	if os.Getenv("UPDATE_RESOURCES") != "" {
		if err := os.WriteFile(resourcesFile, want, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if got, err := os.ReadFile(resourcesFile); err != nil || !bytes.Equal(got, want) {
		t.Errorf("%s is not of this icon and these words (%v): UPDATE_RESOURCES=1 go test -run %s .", resourcesFile, err, t.Name())
	}
}

// The kinds of a resource, as Windows counts them.
const (
	kindIcon     = 3
	kindIcons    = 14 // the list of an icon's sizes
	kindVersion  = 16
	kindManifest = 24
)

// iconSizes are what Windows asks for: 16, 24, 32 and 48 pixels, each at 100, 125, 150 and 200%. The large one is the picture itself.
var iconSizes = []int{16, 20, 24, 30, 32, 36, 40, 48, 64}

type resource struct {
	kind, id uint32
	data     []byte
}

func resources(t *testing.T) []byte {
	large, err := os.ReadFile("icon-windows.png")
	if err != nil {
		t.Fatal(err)
	}
	picture, err := png.Decode(bytes.NewReader(large))
	if err != nil {
		t.Fatal(err)
	}
	var all []resource
	list := words(0, 1, uint16(len(iconSizes)+1))
	add := func(size int, data []byte) {
		id := uint32(len(all) + 1)
		all = append(all, resource{kindIcon, id, data})
		list = append(list, byte(size), byte(size), 0, 0) // 0 stands for 256
		list = append(list, words(1, 32)...)
		list = binary.LittleEndian.AppendUint32(list, uint32(len(data)))
		list = append(list, words(uint16(id))...)
	}
	for _, size := range iconSizes {
		add(size, bitmap(shrink(picture, picture.Bounds(), size)))
	}
	add(256, large)
	return object(append(all, resource{kindIcons, iconID, list}, resource{kindVersion, 1, version()}, resource{kindManifest, 1, []byte(manifest)}))
}

func words(all ...uint16) (b []byte) {
	for _, one := range all {
		b = binary.LittleEndian.AppendUint16(b, one)
	}
	return b
}

func longs(all ...uint32) (b []byte) {
	for _, one := range all {
		b = binary.LittleEndian.AppendUint32(b, one)
	}
	return b
}

// bitmap is a picture as an icon has it: from the bottom up, blue first, and after it one bit for each pixel that is not there.
func bitmap(p *image.NRGBA) []byte {
	size := p.Bounds().Dx()
	b := longs(40, uint32(size), uint32(2*size))
	b = append(b, words(1, 32)...)
	b = append(b, longs(0, 0, 0, 0, 0, 0)...)
	var gone []byte
	for y := size - 1; y >= 0; y-- {
		row := make([]byte, (size+31)/32*4)
		for x := range size {
			c := p.NRGBAAt(x, y)
			b = append(b, c.B, c.G, c.R, c.A)
			if c.A == 0 {
				row[x/8] |= 0x80 >> (x % 8)
			}
		}
		gone = append(gone, row...)
	}
	return append(b, gone...)
}

// version is what Windows says of the program, in the Task Manager and in the menu of its button. Its number is nothing: the same
// file is in each release, and the window knows Forge's from the launcher. Without a place for a number Windows reads none of it.
func version() []byte {
	const unicode = "040904b0"                                                       // American English, in UTF-16
	numbers := longs(0xFEEF04BD, 1<<16, 0, 0, 0, 0, 0x3F, 0, 0x00040004, 1, 0, 0, 0) // a program for Windows
	texts := block("StringFileInfo", true, nil, block(unicode, true, nil,
		block("CompanyName", true, text("Giamme")),
		block("FileDescription", true, text(title)),
		block("InternalName", true, text("forge-dash-window")),
		block("LegalCopyright", true, text("Copyright © 2026 Giamme. MIT License.")),
		block("OriginalFilename", true, text("forge-dash-window.exe")),
		block("ProductName", true, text(title))))
	return block("VS_VERSION_INFO", false, numbers, texts, block("VarFileInfo", true, nil, block("Translation", false, words(0x0409, 0x04b0))))
}

func text(s string) []byte { return words(append(utf16.Encode([]rune(s)), 0)...) }

// block is one piece of a version's resource: its length, its value's length (in letters, of a text), its name, its value and
// the pieces inside, each on a boundary of four bytes.
func block(name string, isText bool, value []byte, inside ...[]byte) []byte {
	b := append(make([]byte, 6), text(name)...)
	b = append(aligned(b, 4), value...)
	for _, one := range inside {
		b = append(aligned(b, 4), one...)
	}
	long, kind := len(value), uint16(0)
	if isText {
		long, kind = long/2, 1
	}
	copy(b, words(uint16(len(b)), uint16(long), kind))
	return b
}

func aligned(b []byte, to int) []byte { return append(b, make([]byte, (to-len(b)%to)%to)...) }

// manifest asks for today's look of the system's boxes and for a window that is sharp on every screen.
const manifest = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1">
  <assemblyIdentity type="win32" name="Giamme.Forge" version="1.0.0.0" processorArchitecture="*"/>
  <dependency>
    <dependentAssembly>
      <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
    </dependentAssembly>
  </dependency>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
    </application>
  </compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3">
    <windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">permonitorv2,permonitor</dpiAwareness>
    </windowsSettings>
  </application>
</assembly>
`

// object puts the resources, which come in order, into a file that a linker takes: one section, .rsrc, with a tree of three
// steps (the kind, the id, the language) and what it leads to. A place in it is counted from the program's start, which only the
// linker knows: it adds that where a relocation says so.
func object(all []resource) []byte {
	const (
		directory, entry, leaf = 16, 8, 16
		deeper                 = 1 << 31 // the entry leads to a directory
		english                = 0x0409
	)
	var kinds []uint32
	of := map[uint32][]resource{}
	for _, one := range all {
		if of[one.kind] == nil {
			kinds = append(kinds, one.kind)
		}
		of[one.kind] = append(of[one.kind], one)
	}
	folder := func(entries int) []byte { return append(longs(0, 0, 0), words(0, uint16(entries))...) }
	ids := directory + entry*len(kinds)
	languages := ids + directory*len(kinds) + entry*len(all)
	leaves := languages + (directory+entry)*len(all)
	top, second, third, last, data := folder(len(kinds)), []byte{}, []byte{}, []byte{}, []byte{}
	var places []uint32
	n := 0
	for _, kind := range kinds {
		top = append(top, longs(kind, uint32(ids+len(second))|deeper)...)
		second = append(second, folder(len(of[kind]))...)
		for _, one := range of[kind] {
			second = append(second, longs(one.id, uint32(languages+len(third))|deeper)...)
			third = append(append(third, folder(1)...), longs(english, uint32(leaves+leaf*n))...)
			places = append(places, uint32(leaves+leaf*n))
			last = append(last, longs(uint32(leaves+leaf*len(all)+len(data)), uint32(len(one.data)), 0, 0)...)
			data = append(data, aligned(one.data, 8)...)
			n++
		}
	}
	section := bytes.Join([][]byte{top, second, third, last, data}, nil)

	const head = 20 + 40 // the file's and the section's
	relocations := head + len(section)
	symbols := relocations + 10*len(places)
	name := []byte(".rsrc\x00\x00\x00")
	b := words(0x8664, 1) // x86-64, one section
	b = append(b, longs(0, uint32(symbols), 1)...)
	b = append(b, words(0, 0)...)
	b = append(b, name...)
	b = append(b, longs(0, 0, uint32(len(section)), head, uint32(relocations), 0)...)
	b = append(b, words(uint16(len(places)), 0)...)
	b = append(b, longs(0x40000040)...) // data that is there from the start, to be read
	b = append(b, section...)
	for _, place := range places {
		b = append(append(b, longs(place, 0)...), words(3)...) // from the program's start, 32 bits
	}
	b = append(b, name...) // the one symbol: the section itself
	b = append(append(b, longs(0)...), words(1, 0)...)
	b = append(b, 3, 0)
	return append(b, longs(4)...) // no names that are longer
}
