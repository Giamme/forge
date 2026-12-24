package main

import (
	"bytes"
	"crypto/sha256"
	"debug/macho"
	"encoding/binary"
	"testing"
)

// macProgram is as much of a Mac's program as a signature is about: its commands, its code from page 4096 on, and the part at
// its end that holds a signature, with a line of the linker's in it when it has one.
func macProgram(linkerSigned bool) []byte {
	little := binary.LittleEndian
	const code, end = 4096, 3*4096 + 100
	var commands bytes.Buffer
	count := uint32(0)
	put := func(values ...any) {
		for _, value := range values {
			_ = binary.Write(&commands, little, value)
		}
	}
	name := func(text string) (out [16]byte) {
		copy(out[:], text)
		return out
	}
	segment := func(called string, at, length uint64, sections int) {
		count++
		put(uint32(macho.LoadCmdSegment64), uint32(72+80*sections), name(called), uint64(1<<32)+at, length, at, length, int32(5), int32(5), uint32(sections), uint32(0))
	}
	segment("__TEXT", 0, 2*4096, 1)
	put(name("__text"), name("__TEXT"), uint64(1<<32)+code, uint64(4096), uint32(code), [7]uint32{})
	linkedit := uint64(end - 2*4096)
	if linkerSigned {
		linkedit += 60
	}
	segment("__LINKEDIT", 2*4096, linkedit, 0)
	if linkerSigned {
		count++
		put(uint32(signCommand), uint32(signCommandSize), uint32(end), uint32(60))
	}
	head := []uint32{macho.Magic64, uint32(macho.CpuArm64), 0, uint32(macho.TypeExec), count, uint32(commands.Len()), 0, 0}
	var program bytes.Buffer
	_ = binary.Write(&program, little, head)
	program.Write(commands.Bytes())
	program.Write(make([]byte, code-program.Len()))
	for i := program.Len(); i < end; i++ {
		program.WriteByte(byte(i * 7))
	}
	if linkerSigned {
		program.WriteString(string(bytes.Repeat([]byte("a.out "), 10)))
	}
	return program.Bytes()
}

// readSignature reads the signature of program: its parts, and where it begins.
func readSignature(t *testing.T, program []byte) (parts map[uint32][]byte, at uint32) {
	t.Helper()
	file, err := macho.NewFile(bytes.NewReader(program))
	if err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, load := range file.Loads {
		if raw := load.Raw(); binary.LittleEndian.Uint32(raw) == signCommand {
			found++
			at = binary.LittleEndian.Uint32(raw[8:])
			if length := binary.LittleEndian.Uint32(raw[12:]); int(at+length) != len(program) {
				t.Errorf("the signature is at %d and %d long, in a program of %d", at, length, len(program))
			}
		}
	}
	if found != 1 {
		t.Fatalf("it has %d signatures", found)
	}
	if last := file.Segment("__LINKEDIT"); last.Offset+last.Filesz != uint64(len(program)) || last.Memsz < last.Filesz {
		t.Errorf("its last part ends at %d of %d, with room for %d of %d", last.Offset+last.Filesz, len(program), last.Memsz, last.Filesz)
	}
	big, whole := binary.BigEndian, program[at:]
	if big.Uint32(whole) != signWhole || int(big.Uint32(whole[4:])) != len(whole) {
		t.Errorf("the signature begins with %x and says it is %d long, of %d", whole[:4], big.Uint32(whole[4:]), len(whole))
	}
	parts = map[uint32][]byte{}
	for i := range big.Uint32(whole[8:]) {
		line := whole[12+8*i:]
		data := whole[big.Uint32(line[4:]):]
		parts[big.Uint32(line)] = data[:big.Uint32(data[4:])]
	}
	return parts, at
}

func TestTheProgramInTheBundleNamesItInItsSignature(t *testing.T) {
	info := infoPlist("0.24")
	for name, program := range map[string][]byte{"for an Apple chip": macProgram(true), "for an Intel chip, with no signature": macProgram(false)} {
		t.Run(name, func(t *testing.T) {
			before := bytes.Clone(program)
			out, err := signed(program, bundleID, info)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(program, before) {
				t.Error("it changed the program it was given")
			}
			again, _ := signed(program, bundleID, info)
			if !bytes.Equal(out, again) {
				t.Error("the same program is signed another way the second time, so the bundle would be written anew each time")
			}
			if once, err := signed(out, bundleID, info); err != nil || !bytes.Equal(once, out) {
				t.Errorf("what is signed already changes when it is signed again: %v", err)
			}
			// All but the commands at its head is as it was.
			if !bytes.Equal(out[4096:3*4096+100], program[4096:3*4096+100]) {
				t.Error("the program itself is another")
			}

			parts, at := readSignature(t, out)
			big, directory := binary.BigEndian, parts[0]
			if big.Uint32(directory) != signDirectory || big.Uint32(directory[12:]) != signAdHoc {
				t.Fatalf("the directory begins with %x", directory[:16])
			}
			said := directory[big.Uint32(directory[20:]):]
			if id := string(said[:bytes.IndexByte(said, 0)]); id != bundleID {
				t.Errorf("it names %q", id)
			}
			hashes := directory[big.Uint32(directory[16:]):]
			if limit := big.Uint32(directory[32:]); limit != at {
				t.Errorf("it holds the program up to %d, and the signature is at %d", limit, at)
			}
			for page := range big.Uint32(directory[28:]) {
				want := sha256.Sum256(out[page*4096 : min((page+1)*4096, at)])
				if !bytes.Equal(hashes[page*32:(page+1)*32], want[:]) {
					t.Errorf("page %d is not what it says", page)
				}
			}
			if pages := int(big.Uint32(directory[28:])); pages != 4 || len(hashes) != 4*32 {
				t.Errorf("it has %d pages and %d bytes of hashes", pages, len(hashes))
			}
			special := directory[big.Uint32(directory[16:])-2*32:]
			held := map[string][]byte{"the requirements": parts[2], "the bundle's Info.plist": info}
			for i, what := range []string{"the requirements", "the bundle's Info.plist"} {
				if want := sha256.Sum256(held[what]); !bytes.Equal(special[i*32:(i+1)*32], want[:]) {
					t.Errorf("%s is not what it says", what)
				}
			}
		})
	}
}

func TestWhatIsNoProgramOfAMacIsNotSigned(t *testing.T) {
	cut := macProgram(true)
	full := macProgram(false)
	binary.LittleEndian.PutUint32(full[32+72+48:], 32+72+80+72+8) // its code begins right behind the commands
	for name, program := range map[string][]byte{
		"a text": []byte("the window of 0.24"), "nothing": nil, "a program cut short": cut[:len(cut)-1], "no room for a command": full,
	} {
		if out, err := signed(program, bundleID, nil); err == nil {
			t.Errorf("%s was signed: %d bytes", name, len(out))
		}
	}
}
