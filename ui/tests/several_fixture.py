"""A run that works in several repositories, as forge leaves its folder (scripts/forge_repos.py): `web` is the plan's first
repository and `api` the other. Both are real, and task `a` changed a.txt in the api and `b` b.txt in the web. The tests of the
data server read it, and so does the contract test of the app (dash/web/src/lib/forge.contract.test.ts)."""
import os
import subprocess

import run_fixture as F

ENV = dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM='1', GIT_AUTHOR_NAME='Ada', GIT_AUTHOR_EMAIL='ada@example.com',
           GIT_COMMITTER_NAME='Ada', GIT_COMMITTER_EMAIL='ada@example.com')
PNG = b'\x89PNG\r\n\x1a\n' + b'0' * 16
REVIEW = 'final-review-1760602000-4242'
TRY = 'integrate-1760603000-4343'


class Shop:
    def build(self, base):
        self.base, self.plan = base, base / 'plan'
        self.repos, self.began, self.ended = {}, {}, {}
        for name, task in (('web', 'b'), ('api', 'a')):
            repo = self.repos[name] = base / 'shop' / name
            repo.mkdir(parents=True)
            self.git(name, 'init', '-q', '-b', 'main')
            self.git(name, 'config', 'core.autocrlf', 'false')
            self.began[name] = self.commit(name, 'base.txt', name + '\n')
            self.git(name, 'checkout', '-q', '-b', 'forge/r1-integration')
            self.ended[name] = self.commit(name, task + '.txt', 'new\n')
            self.git(name, 'checkout', '-q', 'main')
        self.write({'run_id': 'r1', 'repo': self.repos['web'], 'goal.txt': 'Both sides',
                    'repos.tsv': f"web\t{self.repos['web']}\napi\t{self.repos['api']}",
                    'integration.base': self.began['web'], 'accepted.integration': self.ended['web'],
                    'repo.identity': {'root': str(self.repos['web']), 'worktree': None, 'branch': 'main'},
                    'repos/api/repo.identity': {'root': str(self.repos['api']), 'worktree': None, 'branch': 'main'},
                    'repos/api/repo': self.repos['api'], 'repos/api/run_id': 'r1',
                    'repos/api/integration.base': self.began['api'], 'repos/api/accepted.integration': self.ended['api'],
                    'tasks.tsv': 'a\t-\tlow\ta.txt\tluna\topus\tThe api\nb\ta\tlow\tb.txt\tluna\topus\tThe web'})
        for task, name in (('a', 'api'), ('b', 'web')):
            self.write({f'tasks/{task}/repo.name': name, f'tasks/{task}/status': 'MERGED', f'tasks/{task}/merged': '',
                        f'tasks/{task}/changes.diff': self.git(name, 'diff', self.began[name], self.ended[name])})
            os.utime(self.plan / 'tasks' / task / 'merged', (F.T0 + 100, F.T0 + 100))
        return self.plan

    def git(self, name, *args):
        return subprocess.run(['git', '-C', str(self.repos[name]), *args], check=True, capture_output=True, text=True, env=ENV).stdout.strip()

    def commit(self, name, file, text):
        (self.repos[name] / file).write_bytes(text.encode('utf-8'))
        self.git(name, 'add', '-A')
        self.git(name, 'commit', '-qm', file)
        return self.git(name, 'rev-parse', 'HEAD')

    def write(self, files, plan=None):
        for name, value in files.items():
            path = (plan or self.plan) / name
            if isinstance(value, (dict, list)):
                F.write(path, value)
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(f'{value}\n'.encode('utf-8'))      # with the line ends that forge writes, on Windows too

    def merge(self, *names):
        for name in names:
            self.git(name, 'merge', '-q', '--no-ff', '-m', 'By hand', self.ended[name])

    def try_it(self, **states):
        """An integrate: what became of each repository, and the first that stood in the way of them all."""
        first = next(iter(states))
        stopped = next((name for name, state in states.items() if state not in ('trying', 'held')), first)
        self.write({f'{TRY}/integrate.result': f'state={states[stopped]}\nbranch=main\ntarget={self.ended[stopped]}\nat=1760603100\n'
                                               f"repos={' '.join(states)}\nrepo={stopped}"})
        for name, state in states.items():
            self.write({f'{TRY}/repos/{name}/integrate.result': f'state={state}\nbranch=main\ntarget={self.ended[name]}\nat=1760603100'})

    def review(self):
        """The final review of them all, with a finding in the api."""
        self.write({f'{REVIEW}/verdict': 'PASS', f'{REVIEW}/review.meta': '\n'.join([
            'base=' + 'd' * 40, 'tip=' + 'e' * 40, 'source=/x', 'spec=opus', 'threshold=P2', 'integration=' + self.ended['web'],
            *(f'repo.{name}={self.began[name]} {self.ended[name]}' for name in ('web', 'api')),
            *(f'integration.{name}={self.ended[name]}' for name in ('web', 'api'))]),
            f'{REVIEW}/qa.last': '- [P1][CONFIRMED] api/a.txt:1 — both sides must agree on this.\n\nFORGE_VERDICT: PASS'})
        F.link_folder(REVIEW, str(self.plan / 'final-review'))

    def pictures(self):
        """What that review saw of the pages of each, with something that stands out on the api's."""
        shot = {'file': 'shot.png', 'route': '/', 'width': 1280, 'title': 'Start page'}
        for name, more in (('web', {}), ('api', {'notes': ['The page is empty.']})):
            folder = self.plan / REVIEW / 'repos' / name / 'screens'
            self.write({'index.json': {'status': 'ok', 'started': F.T0 + 10, 'ended': F.T0 + 20, 'after': {'status': 'ok', 'images': [dict(shot, **more)]},
                                       'before': {'status': 'ok', 'images': [shot]}}}, folder)
            for side in ('after', 'before'):
                (folder / side).mkdir()
                (folder / side / 'shot.png').write_bytes(PNG + name.encode())

    def checked(self, folder='', **status):
        """What forge wrote of the checks in each repository, and of them all."""
        for at, (name, word) in enumerate(status.items()):
            self.write({f'{folder}repos/{name}/verification.{kind}': value for kind, value in
                        dict(status=word, command=f'test {name}', log=f'{name} says {word}', commit=self.ended[name],
                             **{'runs.tsv': f'1\tinitial\t{int(word != "PASS")}\t0\t2\tverification.run-1.log'}).items()})
            F.execution(self.plan / folder / 'repos' / name, 'verification-' + F.uid(70 + at), 300.0 + 10 * at, 305.0 + 10 * at)
        worst = 'FAIL' if 'FAIL' in status.values() else 'PASS'
        self.write({f'{folder}verification.{kind}': value for kind, value in dict(
            status=worst, command='\n'.join(f'{name}: test {name}' for name in status), log='\n'.join(f'== {name}: {word} ==' for name, word in status.items())).items()})
