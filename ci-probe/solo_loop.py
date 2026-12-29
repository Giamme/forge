"""The solo run that is stopped by Ctrl-C, again and again; when it does not end, what is there and how far each shell got."""
import os, pathlib, subprocess, sys, time, unittest
sys.path.insert(0, os.getcwd())
import test_stops as S
late = time.monotonic() + int(sys.argv[1])
BASH = r'C:\Program Files\Git\bin\bash.exe'
tells = {}

class Loop(S.ConsoleTests):
    def runTest(self):
        trace = self.root / 'trace'
        if os.environ.get('TRACED') == 'traced':
            trace.mkdir()
            env = self.root / 'env.sh'
            env.write_text('exec 9>>"%s/$$.txt"; BASH_XTRACEFD=9; PS4=\'+ $SECONDS $BASHPID ${BASH_SOURCE##*/}:$LINENO \'; set -x\n' % trace.as_posix(), newline='\n')
            self.env['BASH_ENV'] = env.as_posix()
        run, command = self.solo()
        model = self.model()
        self.person(command, 'ctrl-c')
        self.assertGone(model)
        begun = time.monotonic()
        try:
            command.wait(timeout=45)
            print('ended', command.returncode, round(time.monotonic() - begun, 1), flush=True)
        except subprocess.TimeoutExpired:
            print('HANGS =====', command.pid, sorted(p.name for p in run.iterdir()), flush=True)
            print((run / 'status').read_text() if (run / 'status').exists() else 'no status')
            print(subprocess.run([BASH, '-c', 'ps -ef; for p in /proc/[0-9]*; do echo "$p $(cat $p/ppid 2>/dev/null) $(cat $p/winpid 2>/dev/null) $(tr "\\0" " " < $p/cmdline 2>/dev/null)"; done'],
                                 capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL).stdout)
            print(subprocess.run(['powershell', '-NoProfile', '-Command', 'Get-CimInstance Win32_Process | ? { $_.Name -match "bash|python|sleep|rm|git|cat|sed|awk|conhost" } | % { "$($_.ProcessId) $($_.ParentProcessId) $($_.CommandLine)" }'],
                                 capture_output=True, text=True, timeout=90, stdin=subprocess.DEVNULL).stdout)
            for f in sorted(trace.glob('*.txt'), key=lambda f: f.stat().st_mtime)[-6:] if trace.exists() else []:
                print('---', f.name); print('\n'.join(f.read_text(errors='replace').splitlines()[-45:]))
            sys.stdout.flush()
            self.fail('hangs')

done = bad = 0
while time.monotonic() < late:
    result = unittest.TextTestRunner(stream=open(os.devnull, 'w')).run(Loop())
    done += 1; bad += not result.wasSuccessful()
    for _, said in result.errors + result.failures: print(said[-600:])
print('TOTAL', done, 'bad', bad)
