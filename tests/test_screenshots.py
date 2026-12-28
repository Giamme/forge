"""Screenshots of a UI task as it merges (#267): the repo's .forge/screenshots hook, run on the merged commit.

The script is exercised at its own command line on a hand-built repository and plan dir, and end to end
through `plan` / `run` with the fake agent CLI from test_forge.py (fixtures borrowed, not inherited, so
ForgeTests does not run twice). The hook is a bash script writing fixed PNG bytes."""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

import test_forge as fixtures

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / 'scripts' / 'forge-screenshots.py'
HANDOFF = ROOT / 'scripts' / 'forge-handoff.py'
PNG = '\\211PNG\\r\\n\\032\\n'
# HOOK_MODE: ok (two PNGs, a bad one, a text file and its own index.json), fail (one PNG, exit 3),
# sleep (past any timeout), empty (exit 0, nothing written). HOOK_SEEN: where it records what it was given,
# once per task and once per task and phase (merged, after, before, request).
HOOK = r'''#!/bin/bash
task="$1"; checkout="$2"; out="$3"; shift 3
phase="${FORGE_SCREENSHOTS_PHASE:-merged}"
{
  echo "task=$task"
  echo "phase=$phase"
  echo "request=${FORGE_SCREENSHOTS_REQUEST:-}"
  echo "attempt=${FORGE_SCREENSHOTS_ATTEMPT:-}"
  echo "has_c=$([ -f c.txt ] && echo yes || echo no)"
  echo "cwd_is_checkout=$([ "$(pwd -P)" = "$(cd "$checkout" && pwd -P)" ] && echo yes || echo no)"
  echo "env_task=$FORGE_SCREENSHOTS_TASK"
  echo "files=$*"
  echo "has_a=$([ -f a.txt ] && echo yes || echo no)"
  echo "has_b=$([ -f b.txt ] && echo yes || echo no)"
  echo "screens=$(cat "$FORGE_SCREENSHOTS_SCREENS" | head -1)"
} | tee -a "$HOOK_SEEN.$task.$phase" >> "$HOOK_SEEN.$task"
echo "hook output for $task"
case "${HOOK_MODE:-ok}" in
  sleep) sleep 30 ;;
  empty) exit 0 ;;
  fail) printf 'PNGBYTES' > "$out/partial.png"; echo "the dev server did not start" >&2; exit 3 ;;
esac
[ -z "${HOOK_SLEEP:-}" ] || sleep "$HOOK_SLEEP"
if [ -n "${HOOK_WAIT_FOR:-}" ] && [ "$task" = "${HOOK_WAIT_TASK:-}" ] && [ "$phase" = merged ]; then
  # Hold this capture until another task's implementer starts: only a scheduler that does not wait gets there.
  i=0
  while [ "$i" -lt 240 ] && ! grep -q "$HOOK_WAIT_FOR" "$EVENTS" 2>/dev/null; do sleep 0.5; i=$((i + 1)); done
  if grep -q "$HOOK_WAIT_FOR" "$EVENTS" 2>/dev/null; then echo "waited=yes"; else echo "waited=no"; fi >> "$HOOK_SEEN.$task"
fi
printf 'PNGBYTES' > "$out/home-desktop.png"
printf 'PNGBYTES' > "$out/home-phone.png"
printf 'not a png' > "$out/bad.png"
printf 'notes' > "$out/notes.txt"
printf '[{"file": "home-desktop.png", "route": "/", "width": 1280, "state": "default"}, {"file": "home-phone.png", "route": "/", "width": 390}]' > "$out/index.json"
'''.replace('PNGBYTES', PNG)
SCREENS = 'Implement change. REQUIREMENT_SENTINEL TASK_{id}\n\n## Screens\n\n- / at 1280 and 390, default state\n\n## Notes\n\nnot part of it\n'


def load():
    spec = importlib.util.spec_from_file_location('forge_screenshots', SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def write_hook(repo):
    hook = repo / '.forge' / 'screenshots'
    hook.parent.mkdir(exist_ok=True)
    hook.write_text(HOOK)
    hook.chmod(0o755)
    return hook


class SectionTests(unittest.TestCase):
    def test_the_screens_section_ends_at_the_next_heading_of_its_level(self):
        mod = load()
        self.assertEqual(mod.screens_section(SCREENS.format(id='a')), '- / at 1280 and 390, default state')
        self.assertEqual(mod.screens_section('x\n### Screens\n/a\n#### wide\n/b\n## Next\n'), '/a\n#### wide\n/b')
        self.assertEqual(mod.screens_section('## screens\n'), '')
        self.assertIsNone(mod.screens_section('## Screenshots of nothing\nScreens are mentioned here\n'))

    def test_ui_files_are_components_styles_and_templates(self):
        mod = load()
        self.assertEqual(mod.looks_like_ui(['src/app.py', 'src/Button.tsx', 'web/site.css', 'src/components/',
                                            'templates/base.txt', 'README.md']),
                         ['src/Button.tsx', 'web/site.css', 'src/components/', 'templates/base.txt'])


class ScriptTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name).resolve()
        self.repo = self.root / 'repo'; self.repo.mkdir()
        self.env = dict(os.environ, GIT_AUTHOR_NAME='t', GIT_AUTHOR_EMAIL='t@t', GIT_COMMITTER_NAME='t',
                        GIT_COMMITTER_EMAIL='t@t', HOOK_SEEN=str(self.root / 'seen'))
        self.env.pop('FORGE_SCREENSHOTS_TIMEOUT', None)
        self.git('init', '-q')
        (self.repo / 'a.txt').write_text('merged work\n')
        self.git('add', '-A'); self.git('commit', '-qm', 'merged')
        self.commit = self.git('rev-parse', 'HEAD')
        self.plan = self.root / 'plan'
        (self.plan / 'tasks' / 'a').mkdir(parents=True)
        (self.plan / 'tasks' / 'b').mkdir(parents=True)
        (self.plan / 'tasks.tsv').write_text('a\t-\tlow\tsrc/Home.tsx,a.txt\tsol\topus\tA\nb\t-\tlow\tsrc/pages/b.vue\tsol\topus\tB\n')
        (self.plan / 'tasks/a/prompt.md').write_text(SCREENS.format(id='a'))
        (self.plan / 'tasks/b/prompt.md').write_text('Implement change. TASK_b\n')
        (self.plan / 'repo').write_text(str(self.repo) + '\n')
        (self.plan / 'wt_root').write_text(str(self.root / 'wt') + '\n')

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.repo), *args], env=self.env, check=True,
                              capture_output=True, text=True).stdout.strip()

    def script(self, *args):
        return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], env=self.env, capture_output=True,
                              text=True, timeout=120)

    def capture(self, task='a'):
        result = self.script('capture', self.plan, task, self.commit)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result

    def index(self, task='a'):
        return json.loads((self.plan / 'tasks' / task / 'screenshots' / 'index.json').read_text())

    def seen(self, task='a'):
        lines = (self.root / f'seen.{task}').read_text().splitlines()
        return dict(line.split('=', 1) for line in lines if '=' in line)

    def test_a_hook_writes_pngs_into_the_task_dir_with_an_index_and_one_line(self):
        write_hook(self.repo)
        result = self.capture()
        dest = self.plan / 'tasks/a/screenshots'
        self.assertEqual(sorted(p.name for p in dest.iterdir()), ['home-desktop.png', 'home-phone.png', 'hook.log', 'index.json'])
        index = self.index()
        self.assertEqual((index['status'], index['commit'], index['reason']), ('ok', self.commit, None))
        self.assertEqual(index['images'], [
            {'file': 'home-desktop.png', 'commit': self.commit, 'route': '/', 'width': 1280, 'state': 'default'},
            {'file': 'home-phone.png', 'commit': self.commit, 'route': '/', 'width': 390}])
        self.assertIn(f'forge: screenshots for a: {dest} (2 images)', result.stderr)
        self.assertNotIn('warning', result.stderr)
        self.assertIn('hook output for a', (dest / 'hook.log').read_text())
        seen = self.seen()
        self.assertEqual((seen['cwd_is_checkout'], seen['env_task'], seen['files'], seen['has_a']),
                         ('yes', 'a', 'src/Home.tsx a.txt', 'yes'))
        self.assertEqual(seen['screens'], '- / at 1280 and 390, default state')
        self.assertEqual(self.git('status', '--porcelain'), '?? .forge/')      # the repo itself is only read
        self.assertEqual(self.git('worktree', 'list').count('\n'), 0)

    def test_a_new_capture_replaces_the_last_one(self):
        write_hook(self.repo)
        self.capture()
        self.env['HOOK_MODE'] = 'fail'
        self.capture()
        self.assertEqual(sorted(p.name for p in (self.plan / 'tasks/a/screenshots').iterdir()),
                         ['hook.log', 'index.json', 'partial.png'])

    def test_a_failing_hook_is_one_warning_and_keeps_what_it_wrote(self):
        write_hook(self.repo)
        self.env['HOOK_MODE'] = 'fail'
        result = self.capture()
        index = self.index()
        self.assertEqual((index['status'], index['reason']), ('failed', 'the hook exited 3'))
        self.assertEqual([item['file'] for item in index['images']], ['partial.png'])
        self.assertEqual(result.stderr.count('forge: warning: screenshots for a failed: the hook exited 3'), 1, result.stderr)
        self.assertIn('the task stays MERGED', result.stderr)
        self.assertIn('the dev server did not start', (self.plan / 'tasks/a/screenshots/hook.log').read_text())

    def test_a_hook_that_writes_no_png_failed(self):
        write_hook(self.repo)
        self.env['HOOK_MODE'] = 'empty'
        result = self.capture()
        self.assertEqual((self.index()['status'], self.index()['reason']), ('failed', 'the hook wrote no PNG into its out dir'))
        self.assertIn('forge: warning: screenshots for a failed', result.stderr)

    def test_a_slow_hook_is_stopped_at_the_timeout(self):
        write_hook(self.repo)
        self.env.update(HOOK_MODE='sleep', FORGE_SCREENSHOTS_TIMEOUT='1')
        started = time.monotonic()
        result = self.capture()
        self.assertLess(time.monotonic() - started, 20)
        self.assertEqual((self.index()['status'], self.index()['reason']), ('timeout', 'the hook ran past 1s and was stopped'))
        self.assertEqual(result.stderr.count('forge: warning: screenshots for a failed'), 1, result.stderr)

    def test_without_a_hook_or_a_screens_section_nothing_happens(self):
        for command in ('capture', 'start'):
            result = self.script(command, self.plan, 'a', self.commit)
            self.assertEqual((result.returncode, result.stderr), (0, ''))
        self.assertFalse((self.plan / 'tasks/a/screenshots').exists())
        write_hook(self.repo)
        for command in ('capture', 'start'):
            result = self.script(command, self.plan, 'b', self.commit)
            self.assertEqual((result.returncode, result.stderr), (0, ''))
        self.assertFalse((self.plan / 'tasks/b/screenshots').exists())
        self.assertFalse((self.root / 'seen.b').exists())

    @unittest.skipIf(os.name == 'nt', 'POSIX permissions')
    def test_a_hook_others_can_write_is_not_run(self):
        write_hook(self.repo).chmod(0o777)
        result = self.capture()
        self.assertIn('not running', result.stderr)
        self.assertIn('writable by others', result.stderr)
        self.assertFalse((self.root / 'seen.a').exists())

    def test_start_returns_at_once_and_the_capture_finishes_on_its_own(self):
        write_hook(self.repo)
        self.env['HOOK_SLEEP'] = '2'
        started = time.monotonic()
        proc = subprocess.Popen([sys.executable, str(SCRIPT), 'start', str(self.plan), 'a', self.commit], env=self.env,
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.assertEqual(proc.wait(timeout=60), 0)
        self.assertLess(time.monotonic() - started, 2)
        index = self.plan / 'tasks/a/screenshots/index.json'
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and not (index.exists() and json.loads(index.read_text())['status'] != 'running'):
            time.sleep(0.2)
        self.assertEqual(self.index()['status'], 'ok')

    def test_the_plan_table_names_who_is_captured_and_suggests_the_rest(self):
        self.assertEqual(self.script('table', self.plan).stdout, 'screens: nobody sees this project\'s pages in the reviews of a: '
                         'FORGE_BROWSER names no-browser-in-tests, which is not there\n')
        write_hook(self.repo)
        out = self.script('table', self.plan).stdout
        self.assertIn('screenshots: .forge/screenshots captures a after each merges', out)
        self.assertIn('screenshots: b touch UI files but have no ## Screens section', out)

    def test_a_bad_commit_is_a_usage_error(self):
        self.assertEqual(self.script('capture', self.plan, 'a', 'HEAD').returncode, 2)

    # --- the task's own loop (#272): the review's before/after captures and the implementer's round -----

    def review_setup(self):
        """A base with a design board in the repo, an attempt over it, and a brief naming three references."""
        write_hook(self.repo)
        (self.repo / 'design').mkdir()
        (self.repo / 'design/board.png').write_bytes(b'\x89PNG\r\n\x1a\nboard')
        self.git('add', '-A', '--', 'design'); self.git('commit', '-qm', 'board')
        base = self.git('rev-parse', 'HEAD')
        (self.repo / 'b.txt').write_text('the attempt\n')
        self.git('add', 'b.txt'); self.git('commit', '-qm', 'attempt')
        attempt = self.git('rev-parse', 'HEAD')
        (self.plan / 'tasks/a/phone.jpg').write_bytes(b'\xff\xd8\xffphone')
        (self.plan / 'tasks/a/prompt.md').write_text(
            'Make the glow visible. TASK_a\n\n## Screens\n\n- / at 1280 and 390, busy state\n'
            '- reference: design/board.png — the mockup board\n- ![phone mockup](phone.jpg)\n'
            '- reference: ../../repo/a.txt\n- reference: missing.png\n')
        return base, attempt

    def test_the_review_captures_the_attempt_and_its_base_beside_the_brief_s_references(self):
        base, attempt = self.review_setup()
        result = self.script('review', self.plan, 'a', base, attempt, '2')
        self.assertEqual(result.returncode, 0, result.stderr)
        dest = self.plan / 'tasks/a/qa-screens'
        index = json.loads((dest / 'index.json').read_text())
        self.assertEqual((index['status'], index['commit'], index['base'], index['attempt']), ('ok', attempt, base, '2'))
        self.assertEqual([i['file'] for i in index['after']['images']], ['home-desktop.png', 'home-phone.png'])
        self.assertEqual(index['before']['status'], 'ok')
        self.assertEqual([(r['file'], r['note']) for r in index['references']],
                         [('board.png', 'the mockup board'), ('phone.jpg', 'phone mockup')])
        self.assertEqual(index['references'][0]['source'], f'design/board.png at {base[:12]}')
        self.assertEqual(index['references'][1]['source'], 'tasks/a/phone.jpg')
        self.assertEqual([m['path'] for m in index['missing_references']], ['../../repo/a.txt', 'missing.png'])
        self.assertEqual((dest / 'reference/board.png').read_bytes(), b'\x89PNG\r\n\x1a\nboard')
        # The hook ran on the attempt (which has b.txt) and on the base (which does not), outside the repo.
        after, before = (dict(line.split('=', 1) for line in (self.root / f'seen.a.{phase}').read_text().splitlines())
                         for phase in ('after', 'before'))
        self.assertEqual((after['has_b'], before['has_b'], after['attempt']), ('yes', 'no', '2'))
        # The prompt section names every image, says how to see them, and asks for evidence=seen.
        out = result.stdout
        self.assertIn(f'After this attempt (commit {attempt[:12]}):', out)
        self.assertIn(f'  - {dest / "after/home-desktop.png"} — / at 1280, default', out)
        self.assertIn(f'Before it (the task\'s base, {base[:12]}):', out)
        self.assertIn(f'  - {dest / "reference/board.png"} — the mockup board', out)
        self.assertIn('(reference missing.png not shown: not found', out)
        self.assertIn('evidence=seen', out)
        self.assertIn('  | - / at 1280 and 390, busy state', out)
        self.assertEqual((dest / 'prompt.txt').read_text(), out)
        # A harness that takes images gets the after images first, then the base, then the references.
        self.assertEqual((dest / 'images.list').read_text().splitlines(),
                         [str(dest / 'after/home-desktop.png'), str(dest / 'after/home-phone.png'),
                          str(dest / 'before/home-desktop.png'), str(dest / 'before/home-phone.png'),
                          str(dest / 'reference/board.png'), str(dest / 'reference/phone.jpg')])
        self.assertIn('the review sees 2 captures of attempt 2 (2 of its base)', result.stderr)
        # A QA-only resume of the same commit reuses the captures: the hook does not run again.
        runs = (self.root / 'seen.a').read_text().count('task=a')
        again = self.script('review', self.plan, 'a', base, attempt, '2')
        self.assertEqual(again.stdout, out)
        self.assertEqual((self.root / 'seen.a').read_text().count('task=a'), runs)

    def test_a_failed_review_capture_is_said_in_the_prompt_and_reviewed_from_the_code(self):
        base, attempt = self.review_setup()
        self.env['HOOK_MODE'] = 'empty'
        result = self.script('review', self.plan, 'a', base, attempt, '1')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('Forge could not capture this attempt (the hook wrote no PNG into its out dir', result.stdout)
        self.assertIn('a missing capture is not a finding', result.stdout)
        self.assertNotIn('evidence=seen', result.stdout)
        self.assertEqual((self.plan / 'tasks/a/qa-screens/images.list').read_text(), '')
        self.assertIn('forge: warning: a: the review capture of attempt 1 failed', result.stderr)

    def test_without_a_section_the_hook_is_not_run_and_without_the_hook_the_reviewer_knows_it(self):
        base, attempt = self.review_setup()
        stale = self.plan / 'tasks/b/qa-screens'; stale.mkdir()
        for task in ('b',):
            for args in (('review', self.plan, task, base, attempt, '1'), ('offer', self.plan, task)):
                result = self.script(*args)
                self.assertEqual((result.returncode, result.stdout, result.stderr), (0, '', ''))
        self.assertFalse(stale.exists())
        self.assertIn('FORGE_CAPTURE: <which screens', self.script('offer', self.plan, 'a').stdout)
        (self.repo / '.forge/screenshots').unlink()
        self.assertEqual(self.script('offer', self.plan, 'a').stdout, '')
        self.assertTrue(self.script('review', self.plan, 'a', base, attempt, '1').stdout.startswith(
            'Screens: nobody has seen what this attempt looks like. Forge could not open the page: FORGE_BROWSER names'))

    def test_an_implementer_s_capture_request_is_answered_once_per_attempt_from_its_working_tree(self):
        write_hook(self.repo)
        (self.repo / 'c.txt').write_text('not committed yet\n')
        last = self.root / 'dwarf.last'
        last.write_text('The glow is in place.\n\nFORGE_CAPTURE: / at 390, busy state\n')
        head, status = self.git('rev-parse', 'HEAD'), self.git('status', '--porcelain')
        result = self.script('request', self.plan, 'a', self.repo, '3', '--last', last)
        self.assertEqual(result.returncode, 0, result.stderr)
        dest = self.plan / 'tasks/a/capture-request'
        index = json.loads((dest / 'index.json').read_text())
        self.assertEqual((index['status'], index['attempt'], index['request']), ('ok', '3', '/ at 390, busy state'))
        seen = dict(line.split('=', 1) for line in (self.root / 'seen.a.request').read_text().splitlines())
        self.assertEqual((seen['has_c'], seen['request']), ('yes', '/ at 390, busy state'))
        self.assertIn(f'  - {dest / "home-phone.png"} — / at 390', result.stdout)
        self.assertIn('only capture round', result.stdout)
        # The snapshot commit is on no branch: HEAD, the index and the files are as they were.
        self.assertEqual((self.git('rev-parse', 'HEAD'), self.git('status', '--porcelain')), (head, status))
        self.assertNotEqual(index['commit'], head)
        # One round per attempt; the next attempt may ask again; no request, no round.
        self.assertEqual(self.script('request', self.plan, 'a', self.repo, '3', '--last', last).returncode, 1)
        self.assertEqual(self.script('request', self.plan, 'a', self.repo, '4', '--last', last).returncode, 0)
        last.write_text('Done.\n')
        self.assertEqual(self.script('request', self.plan, 'a', self.repo, '5', '--last', last).returncode, 1)

    def test_a_ui_task_whose_brief_talks_about_its_look_is_pointed_out(self):
        write_hook(self.repo)
        (self.plan / 'tasks/b/prompt.md').write_text('Make the glow clearly visible. TASK_b\n')
        out = self.script('table', self.plan).stdout
        self.assertIn('b (its brief talks about how it looks) touch UI files', out)


class RunnerTests(unittest.TestCase):
    setUp = fixtures.ForgeTests.setUp
    git = fixtures.ForgeTests.git
    run_script = fixtures.ForgeTests.run_script
    calls = fixtures.ForgeTests.calls
    scenario = fixtures.ForgeTests.scenario

    def plan(self):
        write_hook(self.repo)
        self.env.update(HOOK_SEEN=str(self.root / 'seen'), EVENTS=str(self.root / 'events'))
        p = self.root / 'plan'
        for task in ('a', 'b'):
            (p / 'tasks' / task).mkdir(parents=True)
            (p / 'tasks' / task / 'prompt.md').write_text(SCREENS.format(id=task))
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\tsol\topus\tA\nb\ta\tlow\tb.txt\tsol\topus\tB\n')
        result = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn('screenshots: .forge/screenshots captures a, b after each merges', result.stdout)
        return p

    def index(self, p, task):
        path = p / 'tasks' / task / 'screenshots' / 'index.json'
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline and not (path.exists() and json.loads(path.read_text())['status'] != 'running'):
            time.sleep(0.2)
        return json.loads(path.read_text())

    def seen(self, task):
        lines = (self.root / f'seen.{task}').read_text().splitlines()
        return dict(line.split('=', 1) for line in lines if '=' in line)

    def test_each_merged_task_is_captured_on_the_merged_commit_while_the_run_goes_on(self):
        p = self.plan()
        self.env.update(HOOK_WAIT_TASK='a', HOOK_WAIT_FOR='^b.txt dwarf')
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        a, b = self.index(p, 'a'), self.index(p, 'b')
        self.assertEqual((a['status'], b['status']), ('ok', 'ok'))
        self.assertTrue((p / 'tasks/a/merged').exists() and (p / 'tasks/b/merged').exists())
        # b's capture runs on the commit that merged b, so it shows a's work too; a's did not have b's yet.
        self.assertEqual((self.seen('a')['has_a'], self.seen('a')['has_b']), ('yes', 'no'))
        self.assertEqual((self.seen('b')['has_a'], self.seen('b')['has_b']), ('yes', 'yes'))
        self.assertEqual(b['commit'], (p / 'accepted.integration').read_text().strip())
        # The scheduler did not wait for a's capture: b's implementer started while it was still going.
        self.assertEqual(self.seen('a')['waited'], 'yes')
        self.assertIn(f'forge: screenshots for a: {p / "tasks/a/screenshots"} (2 images)', result.stdout)
        self.assertIn(f'forge: screenshots for b: {p / "tasks/b/screenshots"} (2 images)', result.stdout)
        # forge handoff lists the captures for the driving session to relay.
        shown = subprocess.run([sys.executable, str(HANDOFF), str(p), '--json'], capture_output=True, text=True,
                               env=self.env, timeout=60)
        self.assertEqual(shown.returncode, 0, shown.stderr)
        listed = {item['task']: item for item in json.loads(shown.stdout)['screenshots']}
        self.assertEqual(sorted(listed), ['a', 'b'])
        self.assertEqual((listed['a']['status'], listed['a']['images'], listed['a']['dir']),
                         ('ok', ['home-desktop.png', 'home-phone.png'], str(p / 'tasks/a/screenshots')))
        text = subprocess.run([sys.executable, str(HANDOFF), str(p)], capture_output=True, text=True, env=self.env, timeout=60)
        self.assertIn('Screenshots (newest first', text.stdout)
        self.assertIn(f'  a: ok, 2 images in {p / "tasks/a/screenshots"}', text.stdout)

    def test_a_failing_hook_changes_no_status_and_no_verdict(self):
        p = self.plan()
        self.env['HOOK_MODE'] = 'fail'
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual((self.index(p, 'a')['status'], self.index(p, 'b')['status']), ('failed', 'failed'))
        self.assertTrue((p / 'tasks/a/merged').exists() and (p / 'tasks/b/merged').exists())
        self.assertEqual(result.stdout.count('forge: warning: screenshots for a failed: the hook exited 3'), 1, result.stdout)
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'])

    def test_the_implementer_gets_one_capture_round_and_the_reviewer_sees_before_and_after(self):
        # #272: a claude implementer asks to see its change; a codex reviewer that takes images gets them attached.
        write_hook(self.repo)
        codex = self.bin / 'codex'
        codex.write_text(fixtures.FAKE.replace('--approve-for-me --base', '--approve-for-me --image --base'))
        codex.chmod(0o755)
        self.env.update(HOOK_SEEN=str(self.root / 'seen'))
        self.scenario({'a.dwarf.1': {'message': 'Glow added.\nFORGE_CAPTURE: / at 390, busy'},
                       # The follow-up names no task, so the fake CLI calls its task `change`.
                       'change.dwarf.*': {'no_edit': True, 'message': 'Looked at it: the glow shows. Done.'}})
        p = self.root / 'plan'
        (p / 'tasks' / 'a').mkdir(parents=True)
        (p / 'tasks' / 'a' / 'prompt.md').write_text(SCREENS.format(id='a'))
        (p / 'tasks.tsv').write_text('a\t-\tlow\ta.txt\topus\tsol\tA\n')
        result = self.run_script('forge-parallel.sh', 'plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(result.returncode, 0, result.stdout)
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        t = p / 'tasks' / 'a'
        self.assertEqual(self.calls(), ['dwarf', 'dwarf', 'qa'])
        self.assertIn('FORGE_CAPTURE: <which screens', (t / 'dwarf.input').read_text())
        # The round: the working tree before forge committed it, then the same session continued with the images.
        self.assertEqual(json.loads((t / 'capture-request/index.json').read_text())['request'], '/ at 390, busy')
        self.assertIn(str(t / 'capture-request' / 'home-phone.png'), (t / 'dwarf.capture.input').read_text())
        self.assertIn('--resume', (t / 'dwarf.cmd').read_text())
        self.assertIn('FORGE_CAPTURE', (t / 'dwarf.precapture.last').read_text())
        self.assertEqual((t / 'dwarf.last').read_text().strip(), 'Looked at it: the glow shows. Done.')
        # The review: after and before captures in the prompt, attached to the codex reviewer.
        qa_input = (t / 'qa.input').read_text()
        self.assertIn('After this attempt (commit', qa_input)
        self.assertIn(str(t / 'qa-screens/before/home-desktop.png'), qa_input)
        self.assertIn('--image ' + str(t / 'qa-screens/after/home-desktop.png'), (t / 'qa.cmd').read_text())
        after = dict(line.split('=', 1) for line in (self.root / 'seen.a.after').read_text().splitlines())
        before = dict(line.split('=', 1) for line in (self.root / 'seen.a.before').read_text().splitlines())
        self.assertEqual((after['has_a'], before['has_a']), ('yes', 'no'))
        self.assertTrue((t / 'merged').exists())

    def test_an_implementer_whose_session_cannot_continue_is_not_offered_a_round(self):
        p = self.plan()          # implementers on codex (sol)
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertNotIn('FORGE_CAPTURE', (p / 'tasks/a/dwarf.input').read_text())
        self.assertIn('Screens: this task changes how something looks', (p / 'tasks/a/qa.input').read_text())
        self.assertEqual(self.calls(), ['dwarf', 'qa', 'dwarf', 'qa'])

    def test_without_the_hook_the_reviewer_is_told_that_nobody_saw_it(self):
        p = self.plan()
        (self.repo / '.forge' / 'screenshots').unlink()
        result = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertNotIn('screenshots', result.stdout)
        self.assertEqual(result.stdout.count('nobody sees the pages of this run in its reviews: FORGE_BROWSER names'), 1, result.stdout)
        self.assertIn('Screens: nobody has seen what this attempt looks like', (p / 'tasks/a/qa.input').read_text())
        self.assertFalse((p / 'tasks/a/screenshots').exists())


if __name__ == '__main__':
    unittest.main()
