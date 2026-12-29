#!/usr/bin/env python3
"""The command line of forge_runtime.py, and of forge_phase.py for `phase`.

A one-task run starts this about forty times, sixteen of them only to write a phase down. Python compiles the
script it is given at every start and keeps nothing, so the code lives in modules, and `phase` loads only its own.
"""
import os
import sys

if __name__ == '__main__' and sys.argv[1:2] == ['phase']:
    from forge_phase import main
else:
    _SCRIPTS = os.path.dirname(os.path.abspath(__file__))
    if _SCRIPTS not in sys.path:        # loaded by path: forge-control.py, tests
        sys.path.insert(0, _SCRIPTS)
    from forge_runtime import *  # noqa: F401,F403
    from forge_runtime import main

if __name__ == '__main__':
    main()
