"""The forge that npm installed says which keys it drops after a Ctrl-C. With KEYS=kept it leaves them where they are."""
import os
from pathlib import Path
import sys

path = Path(sys.argv[1]) / 'node_modules/@giamme/forge/scripts/forge_proc.py'
text = path.read_text('utf-8')
old = "            _kernel32.FlushConsoleInputBuffer(msvcrt.get_osfhandle(console))\n"
assert text.count(old) == 1, text.count(old)
new = '''            import struct
            import sys
            handle, size, mode = ctypes.c_void_p(msvcrt.get_osfhandle(console)), _wintypes.DWORD(), _wintypes.DWORD()
            records = ctypes.create_string_buffer(20 * 64)
            ctypes.windll.kernel32.PeekConsoleInputW(handle, records, 64, ctypes.byref(size))
            ctypes.windll.kernel32.GetConsoleMode(handle, ctypes.byref(mode))
            with open(os.environ['KEYS_LOG'], 'a') as log:
                print(os.getpid(), os.path.basename(sys.argv[0]), sys.argv[1:2], 'mode', hex(mode.value),
                      [struct.unpack_from('<HxxiHHHHI', records, 20 * number) for number in range(size.value)], file=log)
'''
path.write_text(text.replace(old, new + ('' if os.environ.get('KEYS') == 'kept' else old)), 'utf-8')
print('patched:', path)
