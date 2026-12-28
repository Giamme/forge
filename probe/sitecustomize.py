"""Where the time goes: each Python writes down twice a second what it is doing (PROBE_TRACE names the folder)."""
import faulthandler
import os
import sys
import time
if os.environ.get('PROBE_TRACE'):
    out = open(os.path.join(os.environ['PROBE_TRACE'], f'{time.time():.3f}-{os.getpid()}.txt'), 'w')
    print(' '.join(getattr(sys, 'orig_argv', ['python', *getattr(sys, 'argv', [])]))[:200], file=out, flush=True)
    faulthandler.dump_traceback_later(0.5, repeat=True, file=out)
