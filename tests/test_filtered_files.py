"""Files that go through a program between git and the disk (`filter=` in .gitattributes): secrets with git-crypt, large files with Git LFS.
git makes no worktree when such a program fails, and forge works in worktrees. git-crypt looks for its keys in the worktree's own git
folder, so that no run started in such a repository; and what git had said about it was thrown away."""
import os
import subprocess
import unittest

import test_script_run as scripted
from test_review_links import ARTIFACT_SH, BASH, ENV_SH

# git-crypt's ways, with turned letters in place of its cipher.
CRYPT = '''#!/bin/sh
[ -f "$(git rev-parse --git-dir)/git-crypt/keys/default" ] || { echo "git-crypt: Error: Unable to open key file" >&2; exit 1; }
exec tr 'A-Za-z' 'N-ZA-Mn-za-m'
'''


class FilterTests(scripted.ScriptRunCase):
    def crypt(self, program):
        """A repository that is unlocked with git-crypt, with one secret file."""
        keys = self.repo / '.git' / 'git-crypt' / 'keys'
        keys.mkdir(parents=True)
        (keys / 'default').write_text('a key\n')
        self.through('git-crypt', '*.env', self.tool('git-crypt', program))
        (self.repo / 'my.env').write_text('TOKEN=one\n')
        self.git('add', '-A')
        self.git('commit', '-qm', 'a secret')
        self.assertEqual(self.git('show', 'HEAD:my.env'), b'GBXRA=bar\n')
        return keys

    def through(self, name, pattern, program):
        """From here on git writes the files of `pattern` through `program smudge`, and reads them through `program clean`."""
        for way in ('smudge', 'clean'):
            self.git('config', 'filter.%s.%s' % (name, way), '"%s" %s' % (program, way))
        self.git('config', 'filter.%s.required' % name, 'true')
        (self.repo / '.gitattributes').write_text('%s filter=%s\n' % (pattern, name))

    def tool(self, name, text):
        (self.bin / name).write_text(text)
        (self.bin / name).chmod(0o755)
        return self.bin / name

    def test_a_run_in_a_repository_with_secrets_in_git_crypt(self):
        keys = self.crypt(CRYPT)
        p = self.plan_of('#!/bin/sh\ncat my.env\necho TOKEN=two > my.env\necho new > a.txt\n')
        r = self.only_a(p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertEqual((self.read(p, 'script.log'), self.branch_file(p, 'my.env')), ('TOKEN=one\n', 'GBXRA=gjb\n'))
        self.assertIn('\n-GBXRA=bar\n+GBXRA=gjb\n', self.read(p, 'changes.diff'))       # what is reviewed has no secret in it
        r = self.run_script('forge-parallel.sh', 'integrate', p, '--approved')
        self.assertEqual((r.returncode, (self.repo / 'my.env').read_text()), (0, 'TOKEN=two\n'), r.stdout)
        self.assertEqual((keys / 'default').read_text(), 'a key\n')              # the worktrees that went had a link to them

    def test_a_worktree_with_secrets_that_was_never_finished_is_made_anew(self):
        went, wt = self.root / 'went', self.root / 'wt'
        # The computer goes off, once, while git writes the files.
        self.crypt(CRYPT.replace('exec ', '[ "$1" = clean ] || [ -e "%s" ] || { : > "%s"; kill -9 0; }\nexec ' % (went, went)))

        def add():
            return subprocess.run([BASH, '-c', '. "$1"; . "$2"; forge_worktree_add "$3" "$4" --detach HEAD', '_', ENV_SH, ARTIFACT_SH, self.repo, wt],
                                  env=self.env, start_new_session=True, capture_output=True, text=True)
        self.assertEqual((add().returncode, (wt / '.git').exists(), (wt / 'my.env').exists()), (-9, True, False))
        self.git('config', 'core.hooksPath', str(self.root / 'hooks'))
        (self.root / 'hooks').mkdir()
        (self.root / 'hooks' / 'post-checkout').write_text('#!/bin/sh\nexit 1\n')
        (self.root / 'hooks' / 'post-checkout').chmod(0o755)
        r = add()
        self.assertEqual((r.returncode, (wt / 'my.env').read_text()), (0, 'TOKEN=one\n'), r.stderr)
        self.assertIn("the repository's post-checkout hook failed; the worktree is used as it is\n", r.stdout)
        self.assertNotIn(b'\nlocked', self.git('worktree', 'list', '--porcelain'))

    def test_git_says_why_it_makes_no_worktree(self):
        self.env.update(GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull)     # the computer's own Git LFS stays out of it
        (self.repo / 'model.bin').write_text('version https://git-lfs.github.com/spec/v1\n')
        self.git('add', '-A')
        self.git('commit', '-qm', 'a large file, as Git LFS has it in git')
        p = self.plan_of(scripted.WRITES_A)
        lfs = self.tool('lfs', '#!/bin/sh\n[ "$1" = smudge ] || exec cat\necho "This repository is over its data quota." >&2\nexit 2\n')
        hint = '. With GIT_LFS_SKIP_SMUDGE=1 set, a run goes without the large files that Git LFS cannot get\n'
        why = 'fatal: model.bin: smudge filter lfs failed'

        def out_of_reach(yes):
            self.through('lfs', '*.bin', lfs)
            self.git('add', '.gitattributes')
            self.git('commit', '-qm', 'through Git LFS', '--allow-empty')
            if not yes:
                self.git('config', '--remove-section', 'filter.lfs')
        out_of_reach(True)
        r = self.only_a(p)
        self.assertEqual(r.returncode, 3, r.stdout)
        said = p / 'tasks' / '_integration' / 'worktree.out'
        self.assertIn('forge: could not create integration worktree: %s — see %s%s' % (why, said, hint), r.stdout)
        self.assertIn('This repository is over its data quota.\n', said.read_text())
        out_of_reach(False)
        r = self.only_a(p)
        self.assertEqual(r.returncode, 0, r.stdout)
        out_of_reach(True)
        r = self.run_script('forge-parallel.sh', 'integrate', p, '--approved')
        self.assertEqual(r.returncode, 3, r.stdout)
        self.assertIn('forge: could not create the worktree to try the merge in: %s — see ' % why, r.stdout)

    def test_the_reason_is_not_what_git_says_of_its_stopping(self):
        said = 'Preparing worktree (detached HEAD 1234567)\nerror: unable to create file a/b.txt: Filename too long\nfatal: Could not reset index file to revision \'HEAD\'.\n'
        why = subprocess.run([BASH, '-c', '. "$1"; . "$2"; forge_worktree_why', '_', ENV_SH, ARTIFACT_SH], input=said, capture_output=True, text=True)
        self.assertEqual(why.stdout, 'error: unable to create file a/b.txt: Filename too long\n', why.stderr)


if __name__ == '__main__':
    unittest.main()
