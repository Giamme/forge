package term

import (
	"os"
	"sync"
	"time"
	"unsafe"

	"github.com/Giamme/forge/dash/internal/proc"
	"golang.org/x/sys/windows"
)

// conpty is a process on a Windows pseudo console (ConPTY, Windows 10 1809 and later). The console
// host turns what programs write to the console into VT sequences on the output pipe, and the VT
// sequences on the input pipe into console input.
type conpty struct {
	in, out *os.File
	pid     int
	waited  chan struct{} // closed once Wait has the exit code

	mu      sync.Mutex
	console windows.Handle // zero once closed
	process windows.Handle // zero once Wait has closed it
}

func start(sp spec) (program, error) {
	var inRead, inWrite, outRead, outWrite windows.Handle
	if err := windows.CreatePipe(&inRead, &inWrite, nil, 0); err != nil {
		return nil, notStarted(err)
	}
	if err := windows.CreatePipe(&outRead, &outWrite, nil, 0); err != nil {
		_ = windows.CloseHandle(inRead)
		_ = windows.CloseHandle(inWrite)
		return nil, notStarted(err)
	}
	var console windows.Handle
	err := windows.CreatePseudoConsole(windows.Coord{X: int16(sp.cols), Y: int16(sp.rows)}, inRead, outWrite, 0, &console)
	// The console host has its own copies of its ends of the pipes.
	_ = windows.CloseHandle(inRead)
	_ = windows.CloseHandle(outWrite)
	if err != nil {
		_ = windows.CloseHandle(inWrite)
		_ = windows.CloseHandle(outRead)
		return nil, notStarted(err)
	}
	process, pid, err := spawn(console, sp)
	if err != nil {
		// The output first: the console host must not wait to write what nobody reads.
		_ = windows.CloseHandle(outRead)
		_ = windows.CloseHandle(inWrite)
		windows.ClosePseudoConsole(console)
		return nil, notStarted(err)
	}
	return &conpty{
		in:      os.NewFile(uintptr(inWrite), "conpty-input"),
		out:     os.NewFile(uintptr(outRead), "conpty-output"),
		pid:     pid,
		waited:  make(chan struct{}),
		console: console,
		process: process,
	}, nil
}

func spawn(console windows.Handle, sp spec) (windows.Handle, int, error) {
	attrs, err := windows.NewProcThreadAttributeList(1)
	if err != nil {
		return 0, 0, err
	}
	defer attrs.Delete()
	// The attribute's value is the console handle itself, not its address.
	if err := attrs.Update(windows.PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, *(*unsafe.Pointer)(unsafe.Pointer(&console)), unsafe.Sizeof(console)); err != nil {
		return 0, 0, err
	}
	startup := windows.StartupInfoEx{ProcThreadAttributeList: attrs.List()}
	startup.Cb = uint32(unsafe.Sizeof(startup))
	// Standard handles of none: not the app's own (a log file, say), so the program's are the console's.
	startup.Flags = windows.STARTF_USESTDHANDLES

	app, err := windows.UTF16PtrFromString(sp.path)
	if err != nil {
		return 0, 0, err
	}
	line := windows.ComposeCommandLine(sp.argv)
	if proc.MSYSProgram(sp.path) {
		line = proc.MSYSCommandLine(sp.argv) // Git Bash reads its command line by MSYS2's rules
	}
	commandLine, err := windows.UTF16PtrFromString(line)
	if err != nil {
		return 0, 0, err
	}
	dir, err := windows.UTF16PtrFromString(sp.dir)
	if err != nil {
		return 0, 0, err
	}
	env, err := envBlock(sp.env)
	if err != nil {
		return 0, 0, err
	}
	var info windows.ProcessInformation
	flags := uint32(windows.CREATE_UNICODE_ENVIRONMENT | windows.EXTENDED_STARTUPINFO_PRESENT)
	if err := windows.CreateProcess(app, commandLine, nil, nil, false, flags, env, dir, &startup.StartupInfo, &info); err != nil {
		return 0, 0, err
	}
	_ = windows.CloseHandle(info.Thread)
	return info.Process, int(info.ProcessId), nil
}

// envBlock is env as CreateProcess takes it: each NAME=value ends with a NUL, and one more ends the block.
func envBlock(env []string) (*uint16, error) {
	var block []uint16
	for _, entry := range env {
		encoded, err := windows.UTF16FromString(entry)
		if err != nil {
			return nil, err
		}
		block = append(block, encoded...)
	}
	if len(block) == 0 {
		block = append(block, 0)
	}
	block = append(block, 0)
	return &block[0], nil
}

func (p *conpty) Read(b []byte) (int, error) { return p.out.Read(b) } // EOF once the console closes

func (p *conpty) Write(b []byte) (int, error) { return p.in.Write(b) }

func (p *conpty) Resize(cols, rows int) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.console == 0 {
		return nil
	}
	return windows.ResizePseudoConsole(p.console, windows.Coord{X: int16(cols), Y: int16(rows)})
}

func (p *conpty) Pid() int { return p.pid }

func (p *conpty) Wait() int {
	p.mu.Lock()
	process := p.process
	p.mu.Unlock()
	_, _ = windows.WaitForSingleObject(process, windows.INFINITE)
	var code uint32
	_ = windows.GetExitCodeProcess(process, &code)
	close(p.waited)
	p.mu.Lock()
	_ = windows.CloseHandle(process)
	p.process = 0
	p.mu.Unlock()
	return int(code)
}

// Exited closes the console: its host keeps the output open after the program exits. What the
// program wrote last first gets a moment to come through.
func (p *conpty) Exited() {
	time.Sleep(200 * time.Millisecond)
	p.closeConsole()
}

func (p *conpty) closeConsole() {
	p.mu.Lock()
	console := p.console
	p.console = 0
	p.mu.Unlock()
	if console != 0 {
		windows.ClosePseudoConsole(console)
	}
}

// Foreground: a console has no process group in front.
func (p *conpty) Foreground() int { return p.pid }

// Redraw: the console host draws its whole screen when it starts and when it is resized.
func (p *conpty) Redraw() {}

// Hangup closes the console, which ends the programs attached to it as closing a console window
// does; the program itself is killed if it is still there after grace. Programs started from the
// terminal that have no console (a window of their own) stay, as they do when a console window closes.
func (p *conpty) Hangup(grace time.Duration) {
	p.closeConsole()
	select {
	case <-p.waited:
	case <-time.After(grace):
		p.mu.Lock()
		if p.process != 0 {
			_ = windows.TerminateProcess(p.process, 1)
		}
		p.mu.Unlock()
	}
	_ = p.in.Close()
	_ = p.out.Close()
}
