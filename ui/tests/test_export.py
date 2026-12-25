"""The exported page (forge_ui/export.py): one file with its own policy, private texts and paths left
out unless chosen, and the endpoint that serves it as a download."""
from __future__ import annotations

import base64
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import unittest
from unittest import mock
import urllib.error
import urllib.request

from forge_ui import export, reader
from forge_ui.server import make_server
import run_fixture as F


class _Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.csp, self.scripts, self.styles, self._in = None, [], [], None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'meta' and (a.get('http-equiv') or '').lower() == 'content-security-policy':
            self.csp = a.get('content')
        if tag in ('script', 'style'):
            self._in = (tag, a, [])

    def handle_data(self, data):
        if self._in:
            self._in[2].append(data)

    def handle_endtag(self, tag):
        if self._in and tag == self._in[0]:
            kind, attrs, parts = self._in
            (self.scripts if kind == 'script' else self.styles).append((attrs, ''.join(parts)))
            self._in = None


def _sha(text):
    return "'sha256-%s'" % base64.b64encode(hashlib.sha256(text.encode('utf-8')).digest()).decode('ascii')


class ExportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='forge-ui-export-')
        cls.base = Path(cls.temp.name)
        cls.plan, cls.solo = F.make_plan(cls.base / 'p'), F.make_solo(cls.base / 's')
        # Texts the export keeps: one with markup, one naming the run dir and the home dir.
        F.write(cls.plan / 'goal.txt', f'Fixture run in {cls.plan}/notes </script><script>alert(1)</script><!-- & more\n')
        F.write(cls.plan / 'verification.command', f'python3 {cls.plan}/check.py --out {Path.home()}/out\n')
        cls.catalog = reader.Catalog(plans=[cls.plan, cls.solo], registry=False)
        cls.key = reader.run_key(cls.plan)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def build(self, **kw):
        name, body = export.build(self.catalog, self.key, **kw)
        html = body.decode('utf-8')
        page = _Page(); page.feed(html)
        data = next(text for attrs, text in page.scripts if attrs.get('id') == 'forge-snapshot')
        return name, html, page, json.loads(data)

    def test_every_inline_script_and_style_is_allowed_by_hash_and_nothing_else_loads(self):
        name, html, page, snap = self.build()
        self.assertRegex(name, r'^forge-run-[A-Za-z0-9._-]+\.html$')
        csp = dict(d.strip().split(' ', 1) for d in page.csp.split(';') if d.strip())
        self.assertEqual(csp['default-src'], "'none'")
        self.assertEqual(csp['connect-src'], "'none'")
        allowed = csp['script-src'].split()
        runnable = [text for attrs, text in page.scripts if attrs.get('type') in (None, 'importmap')]
        self.assertGreater(len(runnable), 5)
        for text in runnable:
            self.assertIn(_sha(text), allowed)
        self.assertEqual(set(allowed) - {_sha(t) for t in runnable}, {'blob:', export.CDN})
        self.assertEqual([_sha(text) for _, text in page.styles], csp['style-src'].split())
        # the data blocks hold no markup: each script element ends where it should
        self.assertEqual(html.lower().count('</script'), len(page.scripts))
        self.assertIn(f'/api/runs/{self.key}', snap['api'])
        self.assertIn(f'/api/runs/{self.key}/tasks/reader', snap['api'])
        self.assertIn(f'/api/runs/{self.key}/files', snap['api'])
        self.assertEqual([r['key'] for r in snap['api']['/api/runs']['runs']], [self.key])
        self.assertEqual(snap['meta']['key'], self.key)

    def test_the_snapshot_carries_the_repository_fields_of_the_run(self):
        _, _, _, snap = self.build(paths=True)
        run = snap['api']['/api/runs']['runs'][0]
        self.assertEqual({key: run[key] for key in ('repo', 'repo_root', 'repo_worktree', 'repo_branch')},
                         {'repo': '/example/fixture-repo', 'repo_root': '/example/fixture-repo',
                          'repo_worktree': None, 'repo_branch': None})
        self.assertEqual(snap['api'][f'/api/runs/{self.key}']['repo_root'], '/example/fixture-repo')
        # Without paths, a whole absolute path is its last component, as the repo already was.
        _, _, _, snap = self.build()
        self.assertEqual(snap['api']['/api/runs']['runs'][0]['repo_root'], 'fixture-repo')

    def test_prompts_diffs_reports_and_local_paths_stay_out_unless_chosen(self):
        _, html, _, snap = self.build()
        self.assertFalse(snap['meta']['texts'])
        self.assertNotIn('The read is not wrapped', html)                 # a finding's details
        self.assertIn('a missing status file raises', html)               # its headline stays
        self.assertNotIn('A task without a status file has not started', html)   # a diff
        self.assertFalse(any(path.endswith(('/diff', '/transcript', '/checks', '/environment')) for path in snap['api']))
        self.assertNotIn('Finding where the status is read', html)        # what a dwarf thought
        self.assertNotIn(str(self.base), html)
        self.assertNotIn(str(Path.home()) + '/', html.replace('~/', ''))
        self.assertNotIn('/example/', html)                                # a whole absolute path: its last component
        self.assertIn('python3 plan-rich/check.py --out ~/out', html)      # the run dir and home inside a text
        _, full, _, snap = self.build(texts=True, paths=True)
        self.assertTrue(snap['meta']['texts'] and snap['meta']['paths'])
        for text in ('The read is not wrapped', 'A task without a status file has not started', str(self.base),
                     'Finding where the status is read'):
            self.assertIn(text, full)
        self.assertTrue(any(path.endswith('/diff') for path in snap['api']))
        self.assertIn(f'/api/runs/{self.key}/executions/{F.READER_DWARF1}/transcript', snap['api'])
        for path in (f'/executions/{F.READER_DWARF1}/checks', '/tasks/reader/checks', '/environment'):
            self.assertIn(f'/api/runs/{self.key}' + path, snap['api'])

    def test_a_task_header_goal_and_criteria_are_private_text(self):
        header = {'goal': 'Build forge UI', 'header': {
            'title': 'Read', 'goal': 'secret goal', 'criteria': 'secret criteria',
            'links': [{'kind': 'issue', 'number': 1, 'url': 'https://github.com/acme/widgets/issues/1',
                       'source': 'prompt.md'}]}}
        hidden = export._Snapshot(None, 'k', texts=False, paths=True).clean(header)
        self.assertEqual(hidden['goal'], 'Build forge UI')
        self.assertEqual(hidden['header']['goal'], None)
        self.assertEqual(hidden['header']['criteria'], None)
        self.assertEqual(hidden['header']['title'], 'Read')
        self.assertEqual(hidden['header']['links'][0]['url'], 'https://github.com/acme/widgets/issues/1')
        shown = export._Snapshot(None, 'k', texts=True, paths=True).clean(header)
        self.assertEqual(shown['header']['goal'], 'secret goal')
        self.assertEqual(shown['header']['criteria'], 'secret criteria')

    def test_a_persons_decision_reason_is_a_private_text(self):
        # The final review of run 1: `--reason` notes stayed in a no-texts snapshot.
        decision = {'decisions': [{'at': 1.0, 'attempt': 3, 'choice': 'retry=2', 'reason': 'private note'}],
                    'sweep': {'dropped': [{'reason': 'stale'}]}}
        hidden = export._Snapshot(None, 'k', texts=False, paths=True).clean(decision)
        self.assertEqual(hidden['decisions'][0], {'at': 1.0, 'attempt': 3, 'choice': 'retry=2', 'reason': None})
        self.assertEqual(hidden['sweep']['dropped'][0]['reason'], 'stale')     # a machine word, not a note
        shown = export._Snapshot(None, 'k', texts=True, paths=True).clean(decision)
        self.assertEqual(shown['decisions'][0]['reason'], 'private note')

    def test_what_a_person_answered_is_a_private_text(self):
        kept = {'answers': [{'at': 5, 'attempt': 1, 'question': 'Which key signs it?', 'answer': 'The new one.'}]}
        self.assertEqual(export._Snapshot(None, 'k', texts=False, paths=True).clean(kept),
                         {'answers': [{'at': 5, 'attempt': 1, 'question': None, 'answer': None}]})
        self.assertEqual(export._Snapshot(None, 'k', texts=True, paths=True).clean(kept), kept)

    def test_a_root_that_is_a_symlink_is_scrubbed_in_both_spellings(self):
        real = self.base / 'real-home'
        (real / 'out').mkdir(parents=True)
        link = self.base / 'linked-home'
        link.symlink_to(real, target_is_directory=True)
        run = self.base / 'linked'
        shutil.copytree(self.plan, run, symlinks=True)
        F.write(run / 'goal.txt', f'Read {link}/a.txt then {real}/b.txt\n')
        F.write(run / 'verification.command', f'python3 {real}/check.py --out {link}/out\n')
        catalog = reader.Catalog(plans=[run], registry=False)
        with mock.patch.dict(os.environ, {'HOME': str(link), 'USERPROFILE': str(link)}):
            _, body = export.build(catalog, reader.run_key(run))
            _, shared = export.build(catalog, reader.run_key(run), paths=True)
        html = body.decode('utf-8')
        for spelling in (str(link), str(real), os.path.realpath(link)):
            self.assertNotIn(spelling, html)
        self.assertIn('python3 ~/check.py --out ~/out', html)
        self.assertIn(json.dumps(str(real))[1:-1], shared.decode('utf-8'))

    def test_a_run_from_windows_leaves_none_of_the_ways_its_paths_are_written(self):
        snap = export._Snapshot(None, 'k', texts=True, paths=False)
        snap.roots = [(export.forge_posix.path_pattern(root), name) for root, name in
                      (('C:/Users/ann/src/shop', 'shop'), ('C:\\Users\\ann', '~'))]
        for text, want in (('npm test --prefix C:/Users/ann/src/shop', 'npm test --prefix shop'),
                           ('bash /c/Users/ann/check.sh --out C:\\Users\\ann\\out', 'bash ~/check.sh --out ~\\out')):
            self.assertEqual(snap.clean({'command': text}), {'command': want})

    def test_a_strange_run_id_makes_a_plain_file_name(self):
        run = self.base / 'odd'
        shutil.copytree(self.plan, run, symlinks=True)
        (run / 'run_id').write_text('../evil "name"\n')
        catalog = reader.Catalog(plans=[run], registry=False)
        name, _ = export.build(catalog, reader.run_key(run))
        self.assertEqual(name, 'forge-run-evil-name.html')
        self.assertIsNone(export.build(catalog, '0' * 12))

    @unittest.skipUnless(shutil.which('node'), 'node is not installed')
    def test_the_stage_bundle_is_one_valid_module(self):
        text = export.bundle()
        self.assertNotIn("from './", text)
        self.assertIn('export { createStage };', text)
        result = subprocess.run(['node', '--input-type=module', '--check'], input=text.encode(), capture_output=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr.decode(errors='replace'))

    def test_every_script_the_page_loads_is_exported_or_left_out_with_a_reason(self):
        page = _Page(); page.feed((export.STATIC / 'index.html').read_text(encoding='utf-8'))
        loaded = {attrs['src'] for attrs, _ in page.scripts if attrs.get('src')}
        self.assertEqual(loaded - set(export.SCRIPTS) - set(export.LEFT_OUT), set(), 'add each to SCRIPTS or LEFT_OUT')
        self.assertEqual(set(export.SCRIPTS) & set(export.LEFT_OUT), set())
        self.assertEqual(set(export.LEFT_OUT) - loaded, set(), 'LEFT_OUT names a script index.html no longer loads')
        self.assertTrue(all(export.LEFT_OUT.values()))

    def test_the_endpoint_serves_a_download_that_never_runs_on_this_origin(self):
        try:
            srv = make_server(self.catalog, port=0, quiet=True)
        except PermissionError:
            self.skipTest('loopback sockets are blocked in this sandbox')
        thread = threading.Thread(target=srv.serve_forever, daemon=True); thread.start()
        self.addCleanup(lambda: (srv.shutdown(), srv.server_close(), thread.join(timeout=2)))
        url = f'http://127.0.0.1:{srv.server_address[1]}/api/runs/{self.key}/export'
        for query in ('', '?texts=0&paths=0'):  # the default, and what the page's dialog sends
            with urllib.request.urlopen(url + query, timeout=30) as r:
                self.assertEqual(r.status, 200)
                self.assertTrue(r.headers['Content-Type'].startswith('text/html'))
                self.assertRegex(r.headers['Content-Disposition'], r'^attachment; filename="forge-run-[A-Za-z0-9._-]+\.html"$')
                self.assertEqual(r.headers['Content-Security-Policy'], "default-src 'none'; sandbox")
                body = r.read().decode()
                self.assertNotIn(str(self.base), body, query)
                self.assertNotIn('The read is not wrapped', body, query)
        with self.assertRaises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(f'http://127.0.0.1:{srv.server_address[1]}/api/runs/{"0" * 12}/export', timeout=30)
        self.assertEqual(caught.exception.code, 404)


if __name__ == '__main__':
    unittest.main()
