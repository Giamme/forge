"""On the Mac: which form of the hook is heard by its bash 3.2 in the moment a harness was started, and does the real
dispatch then end what it started?"""
import os, pathlib, subprocess, sys, tempfile, time, textwrap

ROOT = pathlib.Path(sys.argv[1]).resolve()
sys.path.insert(0, str(ROOT / 'tests'))
os.chdir(ROOT / 'tests')
print(subprocess.run(['bash', '--version'], capture_output=True, text=True).stdout.splitlines()[0], flush=True)

TELL = 'trap - DEBUG; echo "HEARD at [$BASH_COMMAND]" >&2; kill -TERM $$'
FORMS = {
    'as it is in the test': 'trap \'case "$BASH_COMMAND" in "hpid=\\$!") %s ;; esac\' DEBUG' % TELL,
    'what it sees': 'trap \'echo "sees [$BASH_COMMAND]" >&2\' DEBUG',
    'what it sees within a case': 'trap \'case "$BASH_COMMAND" in zzz) ;; *) echo "case sees [$BASH_COMMAND]" >&2 ;; esac\' DEBUG',
    'case, any end': 'trap \'case "$BASH_COMMAND" in hpid=*) %s ;; esac\' DEBUG' % TELL,
    'kept first': 'trap \'now="$BASH_COMMAND"; case "$now" in "hpid=\\$!") %s ;; esac\' DEBUG' % TELL,
    'by a test': 'trap \'[ "$BASH_COMMAND" != "hpid=\\$!" ] || { %s; }\' DEBUG' % TELL,
    'by a double test': 'trap \'[[ "$BASH_COMMAND" != "hpid=\\$!" ]] || { %s; }\' DEBUG' % TELL,
    'by a function': 'worst() { [ "$1" != "hpid=\\$!" ] || { %s; }; }\ntrap \'worst "$BASH_COMMAND"\' DEBUG' % TELL,
}
MINI = textwrap.dedent('''\
    #!/usr/bin/env bash
    starting=1
    on_signal() { echo "on_signal $1, starting=$starting" >&2; signalled=$1; }
    trap 'on_signal 143' TERM
    ( exec sleep 1 ) > /dev/null 2>&1 &
    hpid=$!
    starting=0
    echo "over, signalled=[$signalled]" >&2
    ''')
with tempfile.TemporaryDirectory() as tmp:
    tmp = pathlib.Path(tmp)
    (tmp / 'mini-forge-dispatch.sh').write_text(MINI)
    for name, form in FORMS.items():
        hook = tmp / 'hook.sh'
        hook.write_text('case "$0" in *forge-dispatch.sh)\n%s ;;\nesac\n' % form.replace('\n', '\n  '))
        run = subprocess.run(['bash', str(tmp / 'mini-forge-dispatch.sh')], env={**os.environ, 'BASH_ENV': str(hook)},
                             capture_output=True, text=True, timeout=30)
        print('--- %s: rc %d\n%s' % (name, run.returncode, textwrap.indent(run.stdout + run.stderr, '    ')), flush=True)

import test_interrupt_harness as T      # the real dispatch, with each form that could do
import json, unittest

class Try(T.StoppedDispatchTests):
    def runTest(self): pass

for name, form in FORMS.items():
    if 'sees' in name:
        continue
    one = Try(); one.setUp()
    try:
        hook = one.root / 'worst-moment.sh'
        hook.write_text('case "$0" in *forge-dispatch.sh)\n%s ;;\nesac\n' % form)
        one.env['BASH_ENV'] = str(hook)
        began = time.monotonic()
        dispatch = one.dispatch()
        try:
            out, _ = dispatch.communicate(timeout=25)
            end = 'rc %s' % dispatch.returncode
        except subprocess.TimeoutExpired:
            end = 'STILL GOING'
            print(subprocess.run(['ps', '-A', '-ww', '-o', 'pid=,ppid=,pgid=,stat=,args='], capture_output=True, text=True).stdout
                  and '\n'.join(l for l in subprocess.run(['ps', '-A', '-ww', '-o', 'pid=,ppid=,pgid=,stat=,args='], capture_output=True, text=True).stdout.splitlines() if str(one.root) in l or 'forge-' in l))
            for pid in one.left():
                try: os.kill(pid, 9)
                except OSError: pass
            dispatch.kill(); out, _ = dispatch.communicate(timeout=30)
        left = one.left()
        print('=== the real dispatch, %s: %s after %.1f s, left: %s\n%s' % (name, end, time.monotonic() - began, left, textwrap.indent(out or '', '    ')), flush=True)
    finally:
        one.doCleanups()
