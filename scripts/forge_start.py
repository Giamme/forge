#!/usr/bin/env python3
"""How `forge` starts what does its commands.

    forge_start.py SCRIPT [ARGS...]     SCRIPT with its whole path: one of forge's, in Python or in Bash

Agents cut what a command says (`forge skills update 2>&1 | head -5`), and people press Ctrl-C. The first ended a command half way
through its work, and both were answered with a page of Python. A script in Python runs in this same process, as if Python itself had
been given it.
"""
import os
import signal
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))


def main() -> None:
    script, args = sys.argv[1], sys.argv[2:]
    if not script.endswith('.py'):
        import forge_proc
        forge_proc.exec_or_exit(forge_proc.bash_cmd(script, *args))
    import runpy

    import forge_posix
    forge_posix.let_words_go()
    sys.argv = [script, *args]
    runpy.run_path(script, run_name='__main__')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:       # one that the command did not answer itself
        try:
            sys.stdout.flush()
        except OSError:
            pass
        if os.name == 'nt':
            sys.exit(130)
        signal.signal(signal.SIGINT, signal.SIG_DFL)    # a shell is told that it was Ctrl-C, and stops its own script too
        os.kill(os.getpid(), signal.SIGINT)
