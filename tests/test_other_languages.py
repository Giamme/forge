"""forge on a computer in another language. Three things differ there: numbers can have a comma, and the awk of Ubuntu and Debian
(mawk) writes them so; a few letters are in no range from a to z, such as the i in Turkish and the y in Latvian; and
git says what it has to say in that language.

The whole suite, run so by hand (LANG=it_IT.UTF-8, with git's Italian words installed), passes as it does in English."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
sys.path.insert(0, str(SCRIPTS))
import forge_proc  # noqa: E402

BASH = forge_proc.bash_executable() if os.name == 'nt' else 'bash'


def spoken(name: str, folder: Path) -> 'dict | None':
    """What the environment of a computer in that language (`tr_TR`) has. It is made in the folder where this computer does not have
    it, and None where it cannot be made."""
    if shutil.which('locale'):
        there = subprocess.run(['locale', '-a'], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True).stdout.split()
        for known in there:
            if known.lower() in (name.lower() + '.utf-8', name.lower() + '.utf8'):
                return {'LC_ALL': known}
    if shutil.which('localedef'):
        made = folder / (name + '.UTF-8')
        subprocess.run(['localedef', '-c', '-i', name, '-f', 'UTF-8', str(made)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if made.is_dir():
            return {'LOCPATH': str(folder), 'LC_ALL': name + '.UTF-8'}
    return None


class LanguageTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def in_languages(self, *names):
        """The environment for each of these languages that this computer has or can make, one subtest each."""
        found = {name: spoken(name, self.root) for name in names}
        if not any(found.values()):
            self.skipTest('this computer has none of these languages: ' + ', '.join(names))
        for name, there in found.items():
            if there:
                with self.subTest(name):
                    yield name, dict(os.environ, **there)

    def test_what_an_agent_notes_is_kept_with_all_its_letters(self):
        for name, env in self.in_languages('en_US', 'tr_TR', 'lv_LV'):
            repo = self.root / name
            (repo / '.forge').mkdir(parents=True)
            last = self.root / 'last'
            last.write_text('FORGE_LEARNING: verify | Run the Integration suite with -y\nFORGE_LEARNING: FINDING | it is easily missed\n')
            subprocess.run([BASH, (SCRIPTS / 'forge-memory.sh').as_posix(), 'record', repo.as_posix(), '--last', last.as_posix(), '--role', 'qa',
                            '--run-id', 'r1', '--task', 'a'], env=env, stdout=subprocess.DEVNULL, check=True)
            rows = [line.split('\t') for line in (repo / '.forge' / 'ledger.tsv').read_text().splitlines() if not line.startswith('#')]
            self.assertEqual([(row[6], row[7]) for row in rows],
                             [('verify', 'run the integration suite with y'), ('finding', 'it is easily missed')])

    def test_a_verification_lane_may_have_any_letter_in_its_name(self):
        lane = 'die() { echo "$1"; exit 2; }; . "$1"; pp_lane "$2" "unIty[first]=make unit"'
        for name, env in self.in_languages('en_US', 'tr_TR', 'lv_LV'):
            plan = self.root / name
            plan.mkdir()
            done = subprocess.run([BASH, '-c', lane, '_', (SCRIPTS / 'forge-parallel-options.sh').as_posix(), plan.as_posix()], env=env,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            self.assertEqual((done.returncode, done.stdout), (0, ''))
            self.assertEqual((plan / 'verify.d' / 'unIty').read_text(), '#forge: first\nmake unit\n')

    def test_no_script_goes_by_a_range_that_misses_letters(self):
        """A range in a program of sed or grep, or in a regular expression of bash's. In a `case` bash goes by plain letters."""
        missing = []
        for path in sorted(SCRIPTS.glob('*.sh')):
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                if re.match(r'\s*#', line) or 'LC_ALL=C' in line or not re.search(r"\b(?:sed|grep|expr)\b|=~|\bre='", line):
                    continue
                for letters in re.findall(r'\[([^\]\[]*(?:a-z|A-Z)[^\]\[]*)\]', line):
                    wanted = ('iy' if 'a-z' in letters else '') + ('IY' if 'A-Z' in letters else '')
                    if not set(wanted) <= set(re.sub('a-z|A-Z', '', letters)):
                        missing.append(f'{path.name}:{number}: [{letters}]')
        self.assertEqual(missing, [])

    def test_awk_writes_a_fraction_with_a_point(self):
        """Another program reads it, or a person who reads English. (A value given with -v it reads with a point in any language.)"""
        found = []
        for path in sorted(SCRIPTS.glob('*.sh')):
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                for before, program in re.findall(r"(.*?)\bawk\b[^']*'([^']*)'", line):
                    if re.search(r'%[\d.]*[efg]|\bprint\b[^;}]*[/*]', program):
                        found.append(path.name)
                        self.assertTrue(before.endswith('LC_ALL=C '), f'{path.name}:{number}: {program}')
        self.assertIn('forge-parallel.sh', found)

    def test_git_says_in_english_why_it_made_no_commit(self):
        """The page looks for the reason among git's words, so forge's own commits and merges ask for these."""
        said = subprocess.run([BASH, '-c', '. "$1"; git() { printf "%s %s" "$LANGUAGE" "${!#}"; }; forge_git merge', '_',
                               (SCRIPTS / 'forge-artifact.sh').as_posix()], env=dict(os.environ, LANGUAGE='it'), stdout=subprocess.PIPE, text=True)
        self.assertEqual(said.stdout, 'en merge')


if __name__ == '__main__':
    unittest.main()
