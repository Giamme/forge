package main

import (
	"bytes"
	"crypto/sha256"
	"debug/macho"
	"encoding/binary"
	"errors"
)

// A Mac knows a program by its signature as well. The linker signs what is made for an Apple chip, which runs nothing without
// one, and names it "a.out", in no bundle. The system shows no notifications of such a program, whatever the bundle around it
// says. The program in Forge.app therefore has a signature that names the bundle and holds its Info.plist. Like the linker's it
// is one "ad hoc": it says that the program is as it was written, and nothing of who wrote it.
//
// `codesign --sign -` writes the same. It needs Xcode's tools for it, which most Macs do not have.

// What a signature is made of (cs_blobs.h of Apple's xnu). All its numbers stand with the highest byte first.
const (
	signCommand      = 0x1d       // the load command that says where the signature is
	signCommandSize  = 16         // the command, its size, where, how long
	signWhole        = 0xfade0cc0 // the signature: a list of the parts below
	signDirectory    = 0xfade0c02 // what the program is: its name, and a hash of each of its pages
	signRequirements = 0xfade0c01 // what the program asks of others: nothing
	signCertificates = 0xfade0b01 // who vouches for it: nobody

	signVersion    = 0x20400
	signAdHoc      = 0x2
	signSHA256     = 2
	signPageBits   = 12
	signMainBinary = 1
	signHead       = 88 // the numbers of the directory, before the name and the hashes
)

// signed is program, one for a single kind of Mac, with a signature that names id and holds info, the bundle's Info.plist.
func signed(program []byte, id string, info []byte) ([]byte, error) {
	file, err := macho.NewFile(bytes.NewReader(program))
	if err != nil {
		return nil, err
	}
	const commandsAt = 32 // in a program of 64 bits
	if file.Magic != macho.Magic64 || file.ByteOrder != binary.LittleEndian {
		return nil, errors.New("not a program of 64 bits")
	}
	little, big := binary.LittleEndian, binary.BigEndian
	var text, last *macho.Segment
	at, lastAt, signAt := commandsAt, 0, 0
	for _, load := range file.Loads {
		raw := load.Raw()
		if little.Uint32(raw) == signCommand {
			signAt = at
		}
		if segment, ok := load.(*macho.Segment); ok {
			switch segment.Name {
			case "__TEXT":
				text = segment
			case "__LINKEDIT":
				last, lastAt = segment, at
			}
		}
		at += len(raw)
	}
	if text == nil || last == nil || last.Offset+last.Filesz != uint64(len(program)) {
		return nil, errors.New("not laid out as the linker does it")
	}

	out := bytes.Clone(program)
	if signAt != 0 { // the one there goes, and the new one takes its place
		out = out[:little.Uint32(out[signAt+8:])]
	} else { // a program for an Intel chip has none: its command goes into the room that the linker left behind the others
		for _, section := range file.Sections {
			if section.Offset != 0 && int(section.Offset) < at+signCommandSize {
				return nil, errors.New("no room for a signature")
			}
		}
		signAt = at
		little.PutUint32(out[signAt:], signCommand)
		little.PutUint32(out[signAt+4:], signCommandSize)
		little.PutUint32(out[16:], file.Ncmd+1)
		little.PutUint32(out[20:], file.Cmdsz+signCommandSize)
		out = append(out, make([]byte, -len(out)&15)...)
	}
	end := len(out)

	pages := (end + 1<<signPageBits - 1) >> signPageBits
	requirements := part(signRequirements, make([]byte, 4)) // none of them
	certificates := part(signCertificates, nil)
	const special = 2 // the hashes of what goes with the program: the bundle's Info.plist, and the requirements
	directory := signHead + len(id) + 1 + (special+pages)*sha256.Size
	parts := 12 + 3*8 // the head of the list, and a line of it for each part
	size := parts + directory + len(requirements) + len(certificates)
	size += -size & 15

	// Where the signature is stands in the pages that it holds, so that comes first.
	little.PutUint32(out[signAt+8:], uint32(end))
	little.PutUint32(out[signAt+12:], uint32(size))
	length := uint64(end+size) - last.Offset
	little.PutUint64(out[lastAt+48:], length)
	little.PutUint64(out[lastAt+32:], max(last.Memsz, length))

	var b bytes.Buffer
	put := func(numbers ...uint32) {
		for _, n := range numbers {
			_ = binary.Write(&b, big, n)
		}
	}
	put(signWhole, uint32(size), 3)
	put(0, uint32(parts))
	put(2, uint32(parts+directory))
	put(0x10000, uint32(parts+directory+len(requirements)))

	put(signDirectory, uint32(directory), signVersion, signAdHoc)
	put(uint32(signHead+len(id)+1+special*sha256.Size), signHead) // where the hashes of the pages begin, and where the name
	put(special, uint32(pages), uint32(end))
	b.Write([]byte{sha256.Size, signSHA256, 0, signPageBits})
	put(0, 0, 0, 0) // what it does not have: pieces, a team
	_ = binary.Write(&b, big, []uint64{0, text.Offset, text.Filesz, signMainBinary})
	b.WriteString(id + "\x00")
	for _, held := range [][]byte{requirements, info} { // backwards from the pages: the second, the first
		sum := sha256.Sum256(held)
		b.Write(sum[:])
	}
	for from := 0; from < end; from += 1 << signPageBits {
		sum := sha256.Sum256(out[from:min(from+1<<signPageBits, end)])
		b.Write(sum[:])
	}
	b.Write(requirements)
	b.Write(certificates)
	b.Write(make([]byte, size-b.Len()))
	return append(out, b.Bytes()...), nil
}

// part is one of a signature's: what it is, its length with these two numbers, and what is in it.
func part(kind uint32, data []byte) []byte {
	out := binary.BigEndian.AppendUint32(nil, kind)
	return append(binary.BigEndian.AppendUint32(out, uint32(8+len(data))), data...)
}
