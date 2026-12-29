"""What a server is checked by where this Python has no certificates of its own.

python.org's Python for the Mac comes without any: until its "Install Certificates.command" was run, every server is a false one
to it. The Mac keeps the list in a file of its own, and by that one forge goes then."""
from __future__ import annotations

import os
import sys

MACS = '/etc/ssl/cert.pem'  # part of macOS


def context():
    """The `context` for urlopen. None, which is urllib's own way, wherever this Python has certificates."""
    if sys.platform != 'darwin' or os.environ.get('SSL_CERT_DIR') or not os.path.exists(MACS):
        return None
    import ssl   # here, not above: it takes 10 ms, and most commands that load this ask no server
    own = ssl.create_default_context()
    if own.cert_store_stats()['x509']:
        return None
    own.load_verify_locations(MACS)
    return own
