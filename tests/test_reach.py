"""forge_reach: what forge says when nothing answered at an address. The app says the same (dash/internal/reach)."""
import errno
import http.client
import socket
import ssl
import sys
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_reach  # noqa: E402

GITHUB = 'GitHub cannot be reached. This computer seems to be offline, or GitHub is down '


class ReachTests(unittest.TestCase):
    def test_no_answer_is_said_in_words(self):
        for url, reason, said in [
            ('https://raw.githubusercontent.com/a/b', socket.gaierror(-2, 'Name or service not known'), GITHUB + '(Name or service not known)'),
            ('https://api.github.com', OSError(errno.ENETUNREACH, 'Network is unreachable'), GITHUB + '(Network is unreachable)'),
            ('https://github.com/a', ConnectionRefusedError(errno.ECONNREFUSED, 'Connection refused'), GITHUB + '(Connection refused)'),
            ('https://github.com/a', http.client.RemoteDisconnected('Remote end closed connection without response'),
             GITHUB + '(Remote end closed connection without response)'),
            ('https://github.com/a', socket.timeout('timed out'), GITHUB + '(no answer in time)'),
            ('https://go.dev/dl', TimeoutError('timed out'),
             'go.dev cannot be reached. This computer seems to be offline, or go.dev is down (no answer in time)'),
            ('https://notgithub.com', TimeoutError('timed out'),
             'notgithub.com cannot be reached. This computer seems to be offline, or notgithub.com is down (no answer in time)'),
        ]:
            for error in (urllib.error.URLError(reason), reason):   # while it connects, and while it reads
                with self.subTest(said, error=type(error).__name__):
                    self.assertEqual(forge_reach.unreached(url, error), said)
                    self.assertEqual(forge_reach.words(url, error), said)

    def test_what_did_answer_stays_in_its_own_words(self):
        for error, said in [
            (urllib.error.URLError(ssl.SSLCertVerificationError(1, 'certificate verify failed')), 'certificate verify failed'),
            (urllib.error.URLError(OSError('Tunnel connection failed: 403 Forbidden')), 'Tunnel connection failed: 403 Forbidden'),
            (OSError(errno.ENOSPC, 'No space left on device'), 'No space left on device'),
            (urllib.error.HTTPError('https://github.com', 503, 'Service Unavailable', None, None), 'HTTP Error 503: Service Unavailable'),
            (ValueError('x' * 900), 'x' * 200),
        ]:
            with self.subTest(said[:40]):
                self.assertIsNone(forge_reach.unreached('https://github.com', error))
                self.assertTrue(forge_reach.words('https://github.com', error).endswith(said), forge_reach.words('https://github.com', error))

    def test_a_real_request_that_nothing_answers(self):
        with socket.socket() as held:
            held.bind(('127.0.0.1', 0))
            address = 'https://127.0.0.1:%d' % held.getsockname()[1]   # held, and nobody listens there
            with self.assertRaises(urllib.error.URLError) as raised:
                urllib.request.build_opener(urllib.request.ProxyHandler({})).open(address, timeout=5)
        self.assertRegex(forge_reach.words(address, raised.exception), r'^127\.0\.0\.1 cannot be reached\. This computer seems to be offline, or 127\.0\.0\.1 is down \(.+\)$')


if __name__ == '__main__':
    unittest.main()
