"""Repositories set up for the commits of a person: commit hooks (husky, pre-commit, commitlint), signed commits, a
post-checkout hook that fails, git with no name for the user, resolutions that git remembers. forge's own commits and
merges leave them out, so a run works there as anywhere; the merge into the user's branch is theirs, and signed when
they sign. What git still refuses is said in its own words. And the settings for what git prints (test_own_git_settings.py).

Uses the fake agent CLI of test_forge.py, driven through SCENARIO, as test_plan_ops.py does."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import os
from pathlib import Path
import subprocess
import sys
import unittest

import test_forge as fixtures
import test_own_git_settings as own

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'ui'))

from forge_ui import reader  # noqa: E402

COMMIT_HOOKS = ('pre-commit', 'prepare-commit-msg', 'commit-msg', 'pre-merge-commit')
REFUSES = '#!/bin/sh\necho "the hook says no" >&2\nexit 1\n'
# As black does under pre-commit: it changes the files, and refuses what was staged before that.
FORMATS = '''#!/bin/sh
for f in $(git diff --cached --name-only --diff-filter=ACM); do echo formatted >> "$f"; done
echo "files were modified by this hook" >&2
exit 1
'''
NO_KEY = '#!/bin/sh\necho "gpg: signing failed: No secret key" >&2\nexit 2\n'
KEY = '''#!/bin/sh
cat >/dev/null
printf '%s\\n' '[GNUPG:] BEGIN_SIGNING H8' '[GNUPG:] SIG_CREATED D 1 8 00 1 X' >&2
printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nSIGNED\\n-----END PGP SIGNATURE-----\\n'
'''


class Repository(unittest.TestCase):
    run_script = fixtures.ForgeTests.run_script
    scenario = fixtures.ForgeTests.scenario

    def setUp(self):
        fixtures.ForgeTests.setUp(self)
        # Only what a test sets up itself: the user of this computer may sign, or have hooks of their own.
        self.env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1')

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.repo, env=self.env, text=True)

    def program(self, path, text):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text.encode())
        path.chmod(0o755)

    def hook(self, name, text, folder='.git/hooks'):
        self.program(self.repo / folder / name, text)


class OwnGitSettingsTests(Repository):
    """Somebody who has set for their own eyes what git prints, signs, and takes in signed commits only."""
    def shown(self, folder, name):
        """The reviewer of this work was shown its patch, as git writes one, and that is what is kept of it."""
        for text in ((folder / 'qa.input').read_text(), (folder / 'changes.diff').read_text()):
            self.assertIn(f'diff --git a/{name} b/{name}\nnew file mode 100644\n', text)
            self.assertNotIn('\x1b[', text)

    def test_a_run_is_accepted_and_the_last_merge_is_theirs(self):
        self.env['GIT_CONFIG_GLOBAL'] = str(own.settings_in(self.root))
        plan = fixtures.ForgeTests.plan(self)
        done = self.run_script('forge-parallel.sh', 'run', plan)
        self.assertEqual(done.returncode, 0, done.stdout)
        for task in ('a', 'b'):
            self.assertTrue((plan / 'tasks' / task / 'merged').exists())
            self.shown(plan / 'tasks' / task, task + '.txt')
        # On their own branch it goes by their rule for merges, and is signed as their commits are.
        before = self.git('rev-parse', 'HEAD')
        done = self.run_script('forge-parallel.sh', 'integrate', plan, '--approved')
        self.assertEqual((done.returncode, self.git('rev-parse', 'HEAD')), (6, before), done.stdout)
        [log] = plan.glob('integrate-*/merge.log')
        self.assertIn('GPG', log.read_text())
        own.settings_in(self.root, **{'merge.verifySignatures': 'false'})
        done = self.run_script('forge-parallel.sh', 'integrate', plan, '--approved')
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual((self.repo / 'b.txt').read_text(), 'implemented\n')
        self.assertIn('gpgsig', self.git('cat-file', 'commit', 'HEAD'))

    def test_a_solo_run_shows_its_reviewer_the_patch(self):
        self.env['GIT_CONFIG_GLOBAL'] = str(own.settings_in(self.root, **{'diff.noprefix': 'true'}))
        done = fixtures.ForgeTests.solo(self)
        self.assertEqual(done.returncode, 0, done.stdout)
        self.shown(self.root / 'solo', 'change.txt')


class CommitHookTests(Repository):
    def plan_of(self, *rows):
        """rows: (id, files, the TASK_ marker by which the fake knows it)."""
        p = self.root / 'plan'; p.mkdir()
        (p / 'tasks.tsv').write_text(''.join(f'{i}\t-\tlow\t{f}\tsol\topus\t{i.upper()}\n' for i, f, _ in rows))
        for i, _, marker in rows:
            t = p / 'tasks' / i; t.mkdir(parents=True)
            (t / 'prompt.md').write_text('Implement change. REQUIREMENT_SENTINEL TASK_' + marker)
        said = self.forge('plan', p, '--repo', self.repo, '--no-memory')
        self.assertEqual(said.returncode, 0, said.stdout)
        return p, said.stdout

    def forge(self, *args):
        r = self.run_script('forge-parallel.sh', *args)
        for broken in ('syntax error', 'unbound variable', 'command not found', 'Traceback'):
            self.assertNotIn(broken, r.stdout)
        return r

    def test_a_run_needs_no_hook_and_no_signature_and_the_merge_into_a_branch_is_signed_as_the_user_signs(self):
        for name in COMMIT_HOOKS:
            self.hook(name, FORMATS if name == 'pre-commit' else REFUSES)
        # As the one of git-lfs on a machine without git-lfs. It runs, for it may be what sets a worktree up.
        self.hook('post-checkout', '#!/bin/sh\necho ran >> "%s"\nexit 2\n' % (self.root / 'ran').as_posix())
        self.program(self.root / 'gpg', NO_KEY)
        for key, value in (('commit.gpgsign', 'true'), ('gpg.format', 'openpgp'), ('gpg.program', (self.root / 'gpg').as_posix())):
            self.git('config', key, value)
        p, said = self.plan_of(('a', 'a.txt', 'a'), ('b', 'b.txt', 'b'))
        self.assertIn('has commit hooks (%s)' % ', '.join(COMMIT_HOOKS), said)
        r = self.forge('run', p)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertTrue((self.root / 'ran').exists())
        accepted = (p / 'accepted.integration').read_text().strip()
        self.assertEqual(self.git('show', accepted + ':a.txt'), 'implemented\n')
        self.assertNotIn('gpgsig', self.git('cat-file', 'commit', accepted))

        before = self.git('rev-parse', 'HEAD')
        r = self.forge('integrate', p, '--approved')
        self.assertEqual(r.returncode, 6, r.stdout)
        self.assertIn('git did not make the merge, though no file conflicts', r.stdout)
        self.assertEqual(self.git('rev-parse', 'HEAD'), before)
        [tried] = reader.detail(p)['integration']['integrations']
        self.assertEqual((tried['state'], tried['conflicts']), ('refused', []))
        # A git of 2022 does not hand on what gpg says.
        self.assertIn(tried['said'], ('gpg: signing failed: No secret key', 'error: gpg failed to sign the data'))

        self.program(self.root / 'gpg', KEY)
        r = self.forge('integrate', p, '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertIn('gpgsig', self.git('cat-file', 'commit', 'HEAD'))
        self.assertEqual((self.repo / 'b.txt').read_text(), 'implemented\n')

    def test_the_hooks_run_when_asked_for_and_what_one_says_is_the_reason(self):
        self.hook('pre-commit', REFUSES)
        self.env['FORGE_COMMIT_HOOKS'] = 'on'
        p, said = self.plan_of(('a', 'a.txt', 'a'))
        self.assertNotIn('commit hooks', said)
        r = self.forge('run', p)
        self.assertEqual(r.returncode, 5, r.stdout)
        [task] = reader.detail(p)['tasks']
        self.assertEqual((task['status'], task['stopped']), ('ERROR', dict(why='error', said='the hook says no')))

    def test_git_without_a_name_for_the_user_merges_and_repeats_no_resolution_that_nobody_reviewed(self):
        for key, value in (('rerere.enabled', 'true'), ('rerere.autoupdate', 'true')):
            self.git('config', key, value)
        # The two lines of this run were brought together once, in either order, by somebody.
        start, back = self.git('rev-parse', 'HEAD').strip(), self.git('symbolic-ref', '--short', 'HEAD').strip()
        for first, second in (('one', 'two'), ('two', 'one')):
            tips = []
            for line in (first, second):
                self.git('checkout', '-q', '--detach', start)
                (self.repo / 'a.txt').write_text(line + '\n')
                self.git('add', 'a.txt'); self.git('commit', '-qm', line)
                tips.append(self.git('rev-parse', 'HEAD').strip())
            with self.assertRaises(subprocess.CalledProcessError):
                self.git('merge', '--no-ff', '-m', 'both', tips[0])
            (self.repo / 'a.txt').write_text('one and two\n')
            self.git('add', 'a.txt'); self.git('commit', '-qm', 'both')
        self.git('checkout', '-q', back)
        for name in ('GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL'):
            self.env.pop(name, None)
        self.git('config', 'user.useConfigOnly', 'true')

        p, _ = self.plan_of(('a', 'a.txt', 'a'), ('e', 'z.txt', 'a'))
        self.scenario({'a.dwarf.1': {'content': 'one'}, 'a.dwarf.2': {'content': 'two'}})
        r = self.forge('run', p, '--max-parallel', 2)
        self.assertEqual(r.returncode, 5, r.stdout)
        tasks = {task['status']: task for task in reader.detail(p)['tasks']}
        self.assertEqual(sorted(tasks), ['CONFLICT', 'MERGED'], r.stdout)
        self.assertEqual(tasks['CONFLICT']['stopped'], dict(why='conflict', files=['a.txt'], tried=False))
        self.assertEqual(self.git('log', '-1', '--format=%cn', (p / 'accepted.integration').read_text().strip()).strip(), 'forge')
        r = self.forge('integrate', p, '--approved')
        self.assertEqual(r.returncode, 0, r.stdout)


class HookNameTests(Repository):
    """forge_commit_hooks: which commit hooks a repository has, husky's stand-ins left out."""

    def names(self):
        script = '. "$1/scripts/forge-artifact.sh"; forge_commit_hooks "$2"'
        return subprocess.check_output(['bash', '-c', script, 'names', ROOT.as_posix(), Path(self.repo).as_posix()], env=self.env, text=True).split()

    def test_they_are_found_where_git_looks_for_them(self):
        self.assertEqual(self.names(), [])
        self.hook('pre-commit', REFUSES)
        self.hook('pre-push', REFUSES)
        self.assertEqual(self.names(), ['pre-commit'])
        self.git('config', 'core.hooksPath', 'tools/hooks')
        self.assertEqual(self.names(), [])
        self.hook('commit-msg', REFUSES, 'tools/hooks')
        self.assertEqual(self.names(), ['commit-msg'])

    def test_husky_has_a_stand_in_for_each_and_only_the_repositorys_own_count(self):
        self.git('config', 'core.hooksPath', '.husky/_')
        for name in COMMIT_HOOKS:
            self.hook(name, '#!/usr/bin/env sh\n. "$(dirname "$0")/h"\n', '.husky/_')
        self.hook('pre-commit', 'npx lint-staged\n', '.husky')
        self.assertEqual(self.names(), ['pre-commit'])


if __name__ == '__main__':
    unittest.main()
