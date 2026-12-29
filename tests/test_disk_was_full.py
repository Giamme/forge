"""A run goes on after a disk that was full for a while, and so does its way into the user's branch.

No disk is filled here, which takes one of one's own. What a full one does stands in for it: a state whose word could not be
written is a file without one, a git that cannot write says so and gives up, and a large file does not fit any more.
"""
import dataset_isolation  # noqa: F401  keeps forge's dataset and config out of the developer's home
import shutil
import unittest

import test_script_run as scripted

# The real git. While `full` is there its commit of the task fails, once; while a word is in `room`, a git command with it writes
# no file of more than 100 KB.
GIT = """#!/bin/bash
case "$*" in *"forge(a) attempt"*)
  if [ -e "%(full)s" ]; then rm "%(full)s"; echo 'fatal: unable to write new index file: No space left on device' >&2; exit 128; fi ;;
esac
for word in $(cat "%(room)s" 2>/dev/null); do
  case " $* " in *" $word "*) trap '' XFSZ; ulimit -f 100 ;; esac
done
exec "%(git)s" "$@"
"""
LINES = ''.join('line %d of the file\n' % i for i in range(20000))


class DiskWasFullTests(scripted.ScriptRunCase):
    def disk(self):
        self.full, self.room = self.root / 'full', self.root / 'room'
        (self.root / 'first').mkdir()
        (self.root / 'first' / 'git').write_text(GIT % dict(full=self.full, room=self.room, git=shutil.which('git')))
        (self.root / 'first' / 'git').chmod(0o755)
        self.env['PATH'] = '%s:%s' % (self.root / 'first', self.env['PATH'])

    def goes_on_after_a_retry(self, p):
        self.disk()
        self.full.touch()
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual((r.returncode, self.status(p)), (5, 'ERROR'), r.stdout)
        self.assertFalse(self.full.exists())
        r = self.run_script('forge-parallel.sh', 'retry', p, 'a')
        self.assertIn('which nobody judged', r.stdout)
        self.assertEqual((r.returncode, self.status(p)), (0, 'PASS'), r.stdout)

    def test_the_same_work_is_reviewed_where_forge_could_not_finish_the_attempt(self):
        self.goes_on_after_a_retry(self.plan_of(scripted.WRITES_A))
        self.assertEqual(self.calls(), ['qa'])

    def test_so_is_an_implementers(self):
        p = self.plan_of(scripted.WRITES_A)
        (p / 'tasks.tsv').write_text((p / 'tasks.tsv').read_text().replace('\tscript\t', '\tsol\t'))
        self.goes_on_after_a_retry(p)
        self.assertEqual(self.calls(), ['dwarf', 'dwarf', 'qa'])

    def test_a_task_whose_state_could_not_be_written_is_started(self):
        p = self.plan_of(scripted.WRITES_A, with_b=True)
        (p / 'tasks' / 'b' / 'status').write_text('')
        r = self.run_script('forge-parallel.sh', 'run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((p / 'tasks' / 'b' / 'merged').exists(), r.stdout)

    def test_integrate_puts_back_what_git_had_begun_to_write(self):
        (self.repo / 'was large.txt').write_text(LINES)
        self.git('add', '-A')
        self.git('commit', '-qm', 'a large file')
        p = self.plan_of("#!/bin/bash\necho new > a.txt\necho small > 'was large.txt'\nprintf 'a line %d\\n' {1..20000} > large.txt\n")
        self.assertEqual(self.only_a(p).returncode, 0)
        self.disk()
        lock = self.repo / '.git' / 'refs' / 'heads' / (self.git('branch', '--show-current').decode().strip() + '.lock')

        def integrate(room, code, status):
            self.room.write_text(room)
            r = self.run_script('forge-parallel.sh', 'integrate', p, '--approved')
            self.assertEqual((r.returncode, self.git('status', '--porcelain').decode()), (code, status), r.stdout)
            return r.stdout
        said = integrate('--ff-only', 6, '')
        self.assertIn('to the merged work; your branch is as it was', said)
        self.assertNotIn('could not bring back', said)
        log, = p.glob('integrate-*/merge.log')
        self.assertIn('large.txt', log.read_text().splitlines()[-1])      # what the page gives as the reason
        # It had come as far as its index, and another program holds the branch.
        lock.touch()
        self.assertNotIn('could not bring back', integrate('', 6, ''))
        lock.unlink()
        self.assertIn('the next integrate begins with that\n  was large.txt\n', integrate('--ff-only checkout-index', 6, ' D "was large.txt"\n'))
        integrate('', 0, '')
        self.assertEqual([(self.repo / name).read_text() for name in ('a.txt', 'was large.txt')], ['new\n', 'small\n'])


if __name__ == '__main__':
    unittest.main()
