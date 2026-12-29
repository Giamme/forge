"""forge_certs: a Python without certificates, as python.org's for the Mac is until "Install Certificates.command" was run in its
folder, goes by the Mac's own. Without it `forge dash install`, `forge skills` and the check for updates refuse every server."""
import ast
import os
import ssl
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_certs  # noqa: E402

A_CERTIFICATE = '''\
-----BEGIN CERTIFICATE-----
MIIBtDCCAVugAwIBAgIUeqarKVd14bSx+kYKPbjmWk4J+RkwCgYIKoZIzj0EAwIw
JzElMCMGA1UEAwwcQSBzdGFuZC1pbiBmb3IgZm9yZ2UncyB0ZXN0czAgFw0yNjEy
MjUxNjExMjVaGA8yMTI2MTIwMTE2MTEyNVowJzElMCMGA1UEAwwcQSBzdGFuZC1p
biBmb3IgZm9yZ2UncyB0ZXN0czBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABDQc
PLN1wZOvPZwKZW0gcXb2Pv02OYVJApuvECPGBHD65ZQf+i0ZaTL/GqN9CtoeoaoW
LBnXfosQWW/DTzs0QkujYzBhMB0GA1UdDgQWBBR3gZDI7a8E2tHupHiG6eSD0C11
tTAfBgNVHSMEGDAWgBR3gZDI7a8E2tHupHiG6eSD0C11tTAPBgNVHRMBAf8EBTAD
AQH/MA4GA1UdDwEB/wQEAwIBBjAKBggqhkjOPQQDAgNHADBEAiBjXCzmfvevk3gu
8LWZA7GDWAzT8CM5dmGRivc24sjmLAIgDB6eBITTRtyrQ0mC6KdriP/vsLepjiRi
0GA+7tJzoqs=
-----END CERTIFICATE-----
'''


class CertificatesTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='forge-certs-')
        self.addCleanup(folder.cleanup)
        self.macs, self.missing = Path(folder.name) / 'cert.pem', Path(folder.name) / 'missing.pem'
        self.macs.write_text(A_CERTIFICATE)

    def context(self, system='darwin', macs=None, **env):
        """What forge goes by on that system, by a Python whose certificates are where env says: nowhere, unless it does."""
        with mock.patch.object(sys, 'platform', system), mock.patch.object(forge_certs, 'MACS', str(macs or self.macs)), \
                mock.patch.dict(os.environ):
            os.environ.pop('SSL_CERT_DIR', None)
            os.environ.update({'SSL_CERT_FILE': str(self.missing), **env})
            return forge_certs.context()

    def test_a_python_without_certificates_goes_by_the_macs(self):
        context = self.context()
        self.assertEqual(context.cert_store_stats()['x509'], 1)
        self.assertEqual((context.verify_mode, context.check_hostname), (ssl.CERT_REQUIRED, True))

    def test_everybody_else_goes_by_their_own(self):
        self.assertIsNone(self.context(SSL_CERT_FILE=str(self.macs)))
        self.assertIsNone(self.context(SSL_CERT_DIR=str(self.macs.parent)))
        self.assertIsNone(self.context('linux'))
        self.assertIsNone(self.context('win32'))
        self.assertIsNone(self.context(macs=self.missing))

    def test_whoever_asks_a_server_does_so(self):
        asked = []
        for file in sorted((ROOT / 'scripts').rglob('*.py')):
            for node in ast.walk(ast.parse(file.read_text(encoding='utf-8'))):
                if isinstance(node, ast.Call) and getattr(node.func, 'attr', '') in ('urlopen', 'build_opener'):
                    asked.append(file.name)
                    self.assertIn('context=forge_certs.context()', ast.unparse(node), f'{file.name}:{node.lineno}')
        self.assertIn('forge-dash-install.py', asked)


if __name__ == '__main__':
    unittest.main()
