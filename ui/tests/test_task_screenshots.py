"""Screenshots captured after a task merged (#267): TaskDetail.screenshots and the PNG route that serves them.
The review's captures, the brief's references and the implementer's capture round (#272): TaskDetail.review_screens,
TaskDetail.capture_request and their image route."""
import http.client
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest

from forge_ui import reader
from forge_ui.server import make_server
import run_fixture as F

PNG = b'\x89PNG\r\n\x1a\n' + b'pixels'
JPEG = b'\xff\xd8\xff' + b'jpeg pixels'


class ScreenshotTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.plan = F.make_plan(self.base)
        self.key = reader.run_key(self.plan)
        self.shots = self.plan / 'tasks' / 'reader' / 'screenshots'
        self.shots.mkdir()
        (self.shots / 'home-desktop.png').write_bytes(PNG)
        (self.shots / 'home-phone.png').write_bytes(PNG)
        (self.shots / 'fake.png').write_bytes(b'not a png')
        (self.shots / 'index.json').write_text(json.dumps({
            'task': 'reader', 'commit': 'c' * 40, 'status': 'ok', 'reason': None, 'started': 100.0, 'ended': 130.5,
            'images': [{'file': 'home-desktop.png', 'route': '/', 'width': 1280, 'state': 'default', 'commit': 'c' * 40},
                       {'file': 'home-phone.png', 'route': '/', 'width': 390},
                       {'file': 'gone.png', 'route': '/x'},
                       {'file': '../escape.png'}]}))
        catalog = reader.Catalog(plans=[self.plan], registry=False)
        self.server = make_server(catalog, port=0, quiet=True)
        thread = threading.Thread(target=self.server.serve_forever, kwargs={'poll_interval': 0.05}, daemon=True)
        thread.start()

        def stop():
            self.server.shutdown()
            self.server.server_close()
            thread.join()
        self.addCleanup(stop)

    def get(self, path):
        conn = http.client.HTTPConnection('127.0.0.1', self.server.server_address[1], timeout=10)
        try:
            conn.request('GET', path)
            response = conn.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            conn.close()

    def test_the_task_detail_lists_the_images_that_are_there(self):
        shots = reader.task_detail(self.plan, 'reader')['screenshots']
        self.assertEqual(shots, {
            'status': 'ok', 'reason': None, 'commit': 'c' * 40, 'started': 100.0, 'ended': 130.5,
            'images': [{'file': 'home-desktop.png', 'route': '/', 'state': 'default', 'title': None, 'width': 1280},
                       {'file': 'home-phone.png', 'route': '/', 'state': None, 'title': None, 'width': 390}]})
        self.assertIsNone(reader.task_detail(self.plan, 'page')['screenshots'])

    def test_a_failed_capture_says_why(self):
        (self.shots / 'index.json').write_text(json.dumps({'status': 'timeout', 'reason': 'the hook ran past 600s and was stopped',
                                                           'images': []}))
        shots = reader.task_detail(self.plan, 'reader')['screenshots']
        self.assertEqual((shots['status'], shots['reason'], shots['images']),
                         ('timeout', 'the hook ran past 600s and was stopped', []))

    def test_the_server_serves_the_pngs_and_nothing_else(self):
        status, headers, body = self.get(f'/api/runs/{self.key}/tasks/reader/screenshots/home-desktop.png?v=130.5')
        self.assertEqual((status, headers['Content-Type'], body), (200, 'image/png', PNG))
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
        status, _, body = self.get(f'/api/runs/{self.key}/tasks/reader')
        self.assertEqual(status, 200)
        self.assertEqual([item['file'] for item in json.loads(body)['screenshots']['images']],
                         ['home-desktop.png', 'home-phone.png'])
        (self.plan / 'tasks/reader/secret.png').write_bytes(PNG)
        (self.base / 'outside.png').write_bytes(PNG)
        if hasattr(os, 'symlink'):
            try:
                os.symlink(self.base / 'outside.png', self.shots / 'link.png')
            except OSError:
                pass
        for name in ('fake.png', 'gone.png', 'index.json', 'link.png', '..%2Fsecret.png', '%2E%2E', '.hidden.png'):
            self.assertEqual(self.get(f'/api/runs/{self.key}/tasks/reader/screenshots/{name}')[0], 404, name)
        self.assertEqual(self.get(f'/api/runs/{self.key}/tasks/nosuch/screenshots/home-desktop.png')[0], 404)
        self.assertEqual(self.get(f'/api/runs/{self.key}/tasks/page/screenshots/home-desktop.png')[0], 404)
        self.assertEqual(self.get(f'/api/runs/{"0" * 12}/tasks/reader/screenshots/home-desktop.png')[0], 404)


    def review_screens(self):
        dest = self.plan / 'tasks' / 'reader' / 'review-screens'
        for side in ('after', 'before', 'reference'):
            (dest / side).mkdir(parents=True)
        (dest / 'after/home-desktop.png').write_bytes(PNG)
        (dest / 'before/home-desktop.png').write_bytes(PNG)
        (dest / 'reference/board.jpg').write_bytes(JPEG)
        (dest / 'reference/fake.png').write_bytes(b'not a png')
        (dest / 'index.json').write_text(json.dumps({
            'task': 'reader', 'attempt': '2', 'commit': 'c' * 40, 'base': 'b' * 40, 'status': 'ok', 'started': 1.0, 'ended': 9.5,
            'after': {'status': 'ok', 'reason': None, 'images': [{'file': 'home-desktop.png', 'route': '/', 'width': 1280},
                                                                 {'file': 'gone.png'}]},
            'before': {'status': 'failed', 'reason': 'the hook exited 1', 'images': [{'file': 'home-desktop.png', 'route': '/'}]},
            'references': [{'file': 'board.jpg', 'path': 'design/board.jpg', 'note': 'the mockup'}, {'file': '../x.png'}],
            'missing_references': [{'path': 'missing.png', 'reason': 'not found'}]}))
        asked = self.plan / 'tasks' / 'reader' / 'capture-request'
        asked.mkdir()
        (asked / 'home-phone.png').write_bytes(PNG)
        (asked / 'index.json').write_text(json.dumps({'attempt': '2', 'request': '/ at 390', 'status': 'ok', 'ended': 5.0,
                                                      'images': [{'file': 'home-phone.png', 'width': 390}]}))
        return dest

    def test_the_task_detail_lists_what_the_review_and_the_implementer_saw(self):
        self.review_screens()
        detail = reader.task_detail(self.plan, 'reader')
        shots = detail['review_screens']
        self.assertEqual((shots['status'], shots['attempt'], shots['commit'], shots['base']), ('ok', '2', 'c' * 40, 'b' * 40))
        self.assertEqual(shots['after']['images'], [{'file': 'home-desktop.png', 'route': '/', 'state': None, 'title': None, 'width': 1280}])
        self.assertEqual((shots['before']['status'], shots['before']['reason'], len(shots['before']['images'])),
                         ('failed', 'the hook exited 1', 1))
        self.assertEqual(shots['references'], [{'file': 'board.jpg', 'path': 'design/board.jpg', 'note': 'the mockup'}])
        self.assertEqual(shots['missing_references'], [{'path': 'missing.png', 'reason': 'not found'}])
        asked = detail['capture_request']
        self.assertEqual((asked['request'], asked['attempt'], [i['file'] for i in asked['images']]), ('/ at 390', '2', ['home-phone.png']))
        page = reader.task_detail(self.plan, 'page')
        self.assertEqual((page['review_screens'], page['capture_request']), (None, None))

    def test_the_server_serves_the_review_images_from_their_own_folders_only(self):
        self.review_screens()
        base = f'/api/runs/{self.key}/tasks/reader'
        status, headers, body = self.get(base + '/review-screens/after/home-desktop.png?v=9.5')
        self.assertEqual((status, headers['Content-Type'], body), (200, 'image/png', PNG))
        status, headers, body = self.get(base + '/review-screens/reference/board.jpg')
        self.assertEqual((status, headers['Content-Type'], body), (200, 'image/jpeg', JPEG))
        self.assertEqual(self.get(base + '/capture-request/home-phone.png')[0], 200)
        for path in ('/review-screens/reference/fake.png', '/review-screens/after/board.jpg', '/review-screens/after/index.json',
                     '/review-screens/elsewhere/home-desktop.png', '/review-screens/home-desktop.png',
                     '/capture-request/index.json', '/review-screens/after/..%2F..%2Fscreenshots%2Fhome-desktop.png'):
            self.assertEqual(self.get(base + path)[0], 404, path)
        self.assertEqual(self.get(f'/api/runs/{self.key}/tasks/page/review-screens/after/home-desktop.png')[0], 404)

if __name__ == '__main__':
    unittest.main()
