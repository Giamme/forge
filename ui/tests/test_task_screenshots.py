"""Screenshots captured after a task merged (#267): TaskDetail.screenshots and the PNG route that serves them.
The review's captures, the brief's references and the implementer's capture round (#272): TaskDetail.review_screens,
TaskDetail.capture_request and their image route. The same of a group's review and of the review of the whole run, and
what the run's own answer says of them all: Task.screens."""
import http.client
import json
import os
from pathlib import Path
import tempfile
import threading
import time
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
                       {'file': 'home-phone.png', 'route': '/', 'width': 390, 'notes': ['"Start" is covered.', 7, '']},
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
            'images': [{'file': 'home-desktop.png', 'route': '/', 'state': 'default', 'title': None, 'width': 1280, 'notes': []},
                       {'file': 'home-phone.png', 'route': '/', 'state': None, 'title': None, 'width': 390,
                        'notes': ['"Start" is covered.']}]})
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
        dest = self.plan / 'tasks' / 'reader' / 'qa-screens'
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
        self.assertEqual((shots['reason'], shots['offer']), (None, None))
        self.assertEqual(shots['after']['images'],
                         [{'file': 'home-desktop.png', 'route': '/', 'state': None, 'title': None, 'width': 1280, 'notes': []}])
        self.assertEqual((shots['before']['status'], shots['before']['reason'], len(shots['before']['images'])),
                         ('failed', 'the hook exited 1', 1))
        self.assertEqual(shots['references'], [{'file': 'board.jpg', 'path': 'design/board.jpg', 'note': 'the mockup'}])
        self.assertEqual(shots['missing_references'], [{'path': 'missing.png', 'reason': 'not found'}])
        asked = detail['capture_request']
        self.assertEqual((asked['request'], asked['attempt'], [i['file'] for i in asked['images']]), ('/ at 390', '2', ['home-phone.png']))
        page = reader.task_detail(self.plan, 'page')
        self.assertEqual((page['review_screens'], page['capture_request']), (None, None))

    def test_a_look_that_kept_no_pictures_says_what_it_came_to(self):
        dest = self.plan / 'tasks' / 'page' / 'qa-screens'
        dest.mkdir()
        for told in ({'status': 'same'}, {'status': 'unseen', 'reason': 'its pages need a server', 'offer': 'npm start'}):
            (dest / 'index.json').write_text(json.dumps(dict(told, attempt='1', commit='c' * 40, after={}, before={})))
            shots = reader.task_detail(self.plan, 'page')['review_screens']
            self.assertEqual({key: shots[key] for key in ('status', 'reason', 'offer')}, dict({'reason': None, 'offer': None}, **told))
            self.assertEqual((shots['after'], shots['before']), ({'status': None, 'reason': None, 'images': []},) * 2)
            # The run says so too, and why: a person need not open each task to learn that nobody saw its pages.
            self.assertEqual(self.screens('page'), self.told(
                images=0, unseen=dict(reason='its pages need a server', offer='npm start') if told['status'] == 'unseen' else None))
        (dest / 'index.json').write_text(json.dumps({'status': 'as ever'}))
        self.assertIsNone(reader.task_detail(self.plan, 'page')['review_screens']['status'])

    def test_a_run_of_one_task_shows_what_its_reviewer_saw(self):
        solo = F.make_solo(self.base)
        self.assertIsNone(reader.task_detail(solo, 'solo')['review_screens'])
        (solo / 'screens' / 'after').mkdir(parents=True)
        (solo / 'screens' / 'after' / 'home-390.png').write_bytes(PNG)
        (solo / 'screens' / 'secret.png').write_bytes(PNG)
        (solo / 'screens' / 'index.json').write_text(json.dumps({
            'attempt': '', 'status': 'ok', 'after': {'status': 'ok', 'images': [{'file': 'home-390.png', 'route': '/', 'width': 390}]}}))
        shots = reader.task_detail(solo, 'solo')['review_screens']
        self.assertEqual((shots['status'], shots['attempt'], [item['file'] for item in shots['after']['images']]),
                         ('ok', None, ['home-390.png']))
        self.assertEqual(reader.capture_file(solo, 'solo', 'qa-screens/after', 'home-390.png'), (PNG, 'image/png'))
        for task, folder, name in (('other', 'qa-screens/after', 'home-390.png'), ('solo', 'screenshots', 'home-390.png'),
                                   ('solo', 'capture-request', 'home-390.png'), ('solo', 'qa-screens/before', 'home-390.png'),
                                   ('solo', 'qa-screens/after', 'secret.png')):
            self.assertIsNone(reader.capture_file(solo, task, folder, name), (task, folder, name))

    def test_the_server_serves_the_review_images_from_their_own_folders_only(self):
        self.review_screens()
        base = f'/api/runs/{self.key}/tasks/reader'
        status, headers, body = self.get(base + '/qa-screens/after/home-desktop.png?v=9.5')
        self.assertEqual((status, headers['Content-Type'], body), (200, 'image/png', PNG))
        status, headers, body = self.get(base + '/qa-screens/reference/board.jpg')
        self.assertEqual((status, headers['Content-Type'], body), (200, 'image/jpeg', JPEG))
        self.assertEqual(self.get(base + '/capture-request/home-phone.png')[0], 200)
        for path in ('/qa-screens/reference/fake.png', '/qa-screens/after/board.jpg', '/qa-screens/after/index.json',
                     '/qa-screens/elsewhere/home-desktop.png', '/qa-screens/home-desktop.png',
                     '/capture-request/index.json', '/qa-screens/after/..%2F..%2Fscreenshots%2Fhome-desktop.png'):
            self.assertEqual(self.get(base + path)[0], 404, path)
        self.assertEqual(self.get(f'/api/runs/{self.key}/tasks/page/qa-screens/after/home-desktop.png')[0], 404)

    # --- what the run's own answer says of them ---

    def screens(self, task='reader'):
        return next(item for item in reader.detail(self.plan)['tasks'] if item['id'] == task).get('screens', 'none')

    def told(self, **over):
        return dict(dict(images=0, taking=None, at=None, notes=[], unseen=None), **over)

    def capture(self, folder, task='reader', **index):
        dest = self.plan / 'tasks' / task / folder
        dest.mkdir(exist_ok=True)
        (dest / 'index.json').write_text(json.dumps(index))

    def test_the_run_says_how_many_pictures_a_task_has(self):
        covered = ['"Start" is covered.']
        self.assertEqual(self.screens(), self.told(images=3, at=130.5, notes=covered))
        self.assertEqual(self.screens('page'), 'none')
        self.review_screens()
        self.assertEqual(self.screens(), self.told(images=3, at=130.5, notes=covered))
        # The capture after the merge failed: what its review saw is how it looks.
        self.capture('screenshots', status='failed', reason='the hook exited 1', started=140.0, ended=141.0, images=[])
        self.assertEqual(self.screens(), self.told(images=2, at=141.0))
        # One that never got a picture has been tried all the same.
        self.capture('screenshots', 'page', status='timeout', started=1.0, ended=601.0, images=[])
        self.assertEqual(self.screens('page'), self.told(at=601.0))

    def test_the_run_says_what_stands_out_on_a_page_and_did_not_before(self):
        def shot(name, *notes):
            return {'file': name + '.png', 'notes': list(notes)}
        self.capture('qa-screens', status='ok', started=1.0, ended=2.0,
                     before={'images': [shot('home', 'A file did not load.')]},
                     after={'images': [shot('home', 'A file did not load.', '"Start" is covered.'), shot('phone', '"Start" is covered.')]})
        self.capture('screenshots', status='running', started=1.0, ended=None, images=[])
        self.assertEqual(self.screens()['notes'], ['"Start" is covered.'])
        # As it is now, not as a review saw it once; and what was so before is told by the review of it alone.
        self.capture('screenshots', status='ok', started=3.0, ended=4.0, images=[shot('home', 'A file did not load.', 'The page is empty.')])
        self.assertEqual(self.screens()['notes'], ['The page is empty.'])
        # Each once, and no more of them than a person would read.
        self.capture('screenshots', status='ok', started=3.0, ended=4.0,
                     images=[shot('home', *map(str, range(9))), shot('phone', *map(str, range(5, 25)))])
        self.assertEqual(self.screens()['notes'], [str(n) for n in range(20)])

    def test_a_review_that_could_look_later_leaves_no_word_that_it_could_not(self):
        self.capture('qa-screens', status='unseen', reason='no browser', started=1.0, ended=2.0)
        self.capture('screenshots', status='failed', reason='the hook exited 1', started=3.0, ended=4.0, images=[])
        self.assertEqual(self.screens(), self.told(at=4.0, unseen=dict(reason='no browser', offer=None)))
        self.capture('screenshots', status='ok', started=3.0, ended=4.0, images=[{'file': 'home-desktop.png'}])
        self.assertEqual(self.screens(), self.told(images=1, at=4.0))

    def test_the_run_says_while_pictures_are_taken(self):
        now = time.time()
        self.capture('screenshots', status='running', started=now - 20, ended=None, images=[])
        self.assertEqual(self.screens(), self.told(taking=now - 20))
        # Nothing takes that long: it ended with the computer.
        self.capture('screenshots', status='running', started=now - 3600, ended=None, images=[])
        self.assertEqual(self.screens(), self.told())
        # A review's, and the one an implementer asked for, belong to a try: with it they end.
        for folder in ('qa-screens', 'capture-request'):
            self.capture(folder, 'graph', status='running', started=now - 3600, ended=None, images=[])
            (self.plan / 'tasks/graph/status').write_text('RUNNING\n')
            self.assertEqual(self.screens('graph')['taking'], now - 3600)
            (self.plan / 'tasks/graph/status').write_text('FAIL\n')
            self.assertEqual(self.screens('graph')['taking'], None)

    def test_a_damaged_index_takes_nothing_from_the_run(self):
        for text in ('[1]', '{"images": 3}', '{"after": {"images": {"a": 1}}, "started": "x"}', '{'):
            (self.shots / 'index.json').write_text(text)
            self.assertIn(self.screens(), ('none', self.told()), text)

    # --- the reviews of a group and of the whole run, and a run of one task ---

    def seen(self, folder, **over):
        """A review's own capture in `folder`: one picture of the page as it was and one as it is."""
        for side in ('after', 'before'):
            (folder / side).mkdir(parents=True, exist_ok=True)
            (folder / side / 'index-1280.png').write_bytes(PNG)
        note = 'A click on "Start" does not reach it.'
        (folder / 'index.json').write_text(json.dumps(dict({
            'attempt': '', 'commit': 'c' * 40, 'base': 'b' * 40, 'status': 'ok', 'started': 1.0, 'ended': 9.5,
            'after': {'status': 'ok', 'images': [{'file': 'index-1280.png', 'route': '/', 'width': 1280, 'notes': [note]}]},
            'before': {'status': 'ok', 'images': [{'file': 'index-1280.png', 'route': '/', 'width': 1280}]}}, **over)))
        return self.told(images=1, at=9.5, notes=[note])

    def test_a_group_and_the_whole_run_show_what_their_reviews_saw(self):
        F.write(self.plan / 'groups.tsv', 'look\tgroup\topus\treader,page\tThe look\tIt all fits\n'
                                          'rest\tgroup\topus\tdocs\tThe rest\tIt is told\n')
        run = reader.detail(self.plan)
        name = run['final_reviews'][0]['name']
        self.assertEqual([item.get('screens') for item in (*run['groups'], *run['final_reviews'])], [None] * (2 + len(run['final_reviews'])))
        self.assertIsNone(reader.group_detail(self.plan, 'look')['review_screens'])
        self.assertIsNone(reader.final_review_detail(self.plan, name)['review_screens'])
        for folder, kind, ident in ((self.plan / 'groups/look/screens', 'groups', 'look'),
                                    (self.plan / name / 'screens', 'final-reviews', name)):
            told = self.seen(folder)
            run = reader.detail(self.plan)
            listed = run['groups'][0] if kind == 'groups' else run['final_reviews'][0]
            self.assertEqual(listed['screens'], told, kind)
            status, _, body = self.get(f'/api/runs/{self.key}/{kind}/{ident}')
            shots = json.loads(body)['review_screens']
            self.assertEqual((status, shots['status'], [len(shots[side]['images']) for side in ('after', 'before')]), (200, 'ok', [1, 1]))
            base = f'/api/runs/{self.key}/{kind}/{ident}/qa-screens'
            for side in ('after', 'before'):
                status, headers, body = self.get(f'{base}/{side}/index-1280.png?v=9.5')
                self.assertEqual((status, headers['Content-Type'], body), (200, 'image/png', PNG), (kind, side))
            (folder / 'secret.png').write_bytes(PNG)
            for path in (f'{base}/after/index.json', f'{base}/after/..%2Fsecret.png', f'{base}/after/gone.png', f'{base}/secret.png',
                         f'{base}/reference/index-1280.png', f'/api/runs/{self.key}/{kind}/{ident}/screenshots/index-1280.png',
                         f'/api/runs/{self.key}/{kind}/other/qa-screens/after/index-1280.png',
                         f'/api/runs/{"0" * 12}/{kind}/{ident}/qa-screens/after/index-1280.png'):
                self.assertEqual(self.get(path)[0], 404, path)

    def test_the_review_at_the_way_into_main_has_its_pictures_inside_it(self):
        folder = self.plan / 'integrate-1760699000-7' / 'final-review'
        F.write(folder / 'verdict', 'PASS\n')
        self.seen(folder / 'screens')
        listed = reader.detail(self.plan)['final_reviews'][0]
        self.assertEqual((listed['name'], listed['screens']['images']), ('integrate-1760699000-7', 1))
        path = f'/api/runs/{self.key}/final-reviews/integrate-1760699000-7/qa-screens/after/index-1280.png'
        self.assertEqual(self.get(path)[0], 200)

    def test_a_group_takes_pictures_while_it_is_reviewed(self):
        F.write(self.plan / 'groups.tsv', 'look\tgroup\topus\treader,page\tThe look\tIt all fits\n')
        self.seen(self.plan / 'groups/look/screens', status='running', ended=None, after={}, before={})
        for status, taking in (('REVIEWING', 1.0), ('ERROR', None)):
            F.write(self.plan / 'groups/look/status', status + '\n')
            self.assertEqual(reader.detail(self.plan)['groups'][0]['screens'], self.told(taking=taking), status)

    def test_a_run_of_one_task_says_so_too(self):
        solo = F.make_solo(self.base)
        self.assertNotIn('screens', reader.detail(solo, 'solo')['tasks'][0])
        told = self.seen(solo / 'screens')
        self.assertEqual(reader.detail(solo, 'solo')['tasks'][0]['screens'], told)

    def test_pictures_taken_after_the_end_of_the_run_move_its_time(self):
        """The app reads a run at rest again only when the list says that it changed."""
        def updated():
            return reader.summarize(self.plan)['updated']
        before, later = updated(), time.time() + 500
        os.utime(self.shots / 'index.json', (later, later))
        self.assertEqual(updated(), before)     # no capture ever began in this plan
        (self.plan / 'screenshots.lock').write_text('')
        self.assertEqual(updated(), later)
        os.utime(self.shots / 'index.json', (later + 5, later + 5))
        self.assertEqual(updated(), later + 5)


if __name__ == '__main__':
    unittest.main()
