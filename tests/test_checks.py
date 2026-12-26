"""forge_checks.py: of a check with several lines each command has to pass, not only the last one."""
import dataset_isolation  # noqa: F401  keeps the run dataset out of the developer's store
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import forge_checks  # noqa: E402
import forge_proc  # noqa: E402

# A text -> the exit code of its check
LISTS = {
    'true\ntrue\n': 0,
    'false\ntrue': 1,
    'true\n(exit 7)\n(exit 5)\ntrue': 7,                 # the first that failed
    '(exit 3) && true\ntrue': 3,
    '(cd / && exit 4)\ntrue': 4,
    '# the tests\nfalse   # all of them\n\n# the linter\ntrue\n': 1,
    'echo a \\\n  b\nfalse\ntrue': 1,
    'true &&\n  false\ntrue': 1,
    'cd / && true\n[ "$PWD" = / ]\nA=1\n[ "$A" = 1 ]': 0,    # one shell for all
    'false || true\ntrue': 0,
    'false || exit 6\ntrue': 6,
    'true || { echo no; exit 4; }\nfalse || { echo no; exit 5; }\ntrue': 5,
    '[ -d /none ] && false\ntrue': 0,                    # not asked for: nothing failed
    '[ -d / ] && false\ntrue': 1,
    '[[ -d / && -z "" ]] && false\ntrue': 1,
    '[ -d / ] && [ -d /none ] && false\ntrue': 0,
    '[ -d / ] && [ -d /none ]\ntrue': 1,                 # it only asks: a check
    'command -v no-such-program >/dev/null && false\ntrue': 0,
    'command -v ls >/dev/null && false\ntrue': 1,
    '! [ -d / ] && false;  # without a root\ntrue': 0,
    '[ -d /none ] && true; false\ntrue': 1,              # the last list of a line says how it ended
    'false; [ -d /none ] && false\ntrue': 0,
    '[ -d /none ] && true || false\ntrue': 1,
    'true\n[ -d /none ] && true': 1,                     # the last line counts as Bash has it
    'true\ntest -f /none &&\n  true': 1,
    'set -u; false --coverage\ntrue': 1,
    'if [ -d /none ]; then\n  false\nelse\n  true\nfi\ntrue': 0,
    'for i in 1 2; do\n  false\ndone\ntrue': 1,
    'case b in\n  a|b) false ;;\n  *) true ;;\nesac\ntrue': 1,
    'check() {\n  false\n}\ncheck\ntrue': 1,
    'echo "a\nfalse\nb"\necho \'if; then\'\nfalse >/dev/null 2>&1\ntrue': 1,
    'set -x\nfalse\ntrue': 1,
    'trap "echo bye" EXIT\nfalse\ntrue': 1,
}
# These say by themselves when they fail
OWN = {
    'false; true': 0,
    'false \\\n  || true': 0,
    'set -euo pipefail\nfalse\ntrue': 1,
    'set -u -o errexit; true\nfalse\ntrue': 1,
    'false\ncode=$?\ntrue\nexit $code': 1,
    'false\nexit 0': 0,
    'true\nexec false': 1,
    'cat <<END\nfalse\nEND\ntrue': 0,
    'echo "never closed\ntrue': None,
    'fi\ntrue': None,
}


class TextTests(unittest.TestCase):
    def ends(self, text):
        return subprocess.run(forge_proc.bash_cmd('-c', text), capture_output=True, text=True, encoding='utf-8')

    def test_each_command_of_a_list_has_to_pass(self):
        for text, code in LISTS.items():
            with self.subTest(text):
                run = forge_checks.every_command(text)
                self.assertNotEqual(run, text)
                self.assertEqual(self.ends(run).returncode, code)

    def test_it_runs_what_bash_alone_runs_and_never_passes_where_that_fails(self):
        for asked in ('[ -d /none ]', '[ -d / ]', '! test -d /none', '[[ -d / ]] && [ -d /none ]', 'command -v no-such-program'):
            for line in ('? && echo a', '? && echo a; echo b', 'echo a; ? && echo b;', '? && echo a || echo b', '? &&\n echo a | cat',
                         'if ?; then echo a; fi'):
                text = '\n'.join([line.replace('?', asked)] * 2)
                with self.subTest(text):
                    alone, each = self.ends(text), self.ends(forge_checks.every_command(text))
                    self.assertEqual(each.stdout.split('\nforge: ')[0].rstrip(), alone.stdout.rstrip())
                    self.assertTrue(each.returncode or not alone.returncode)

    def test_a_text_that_decides_by_itself_stays_as_it_is(self):
        for text, code in OWN.items():
            with self.subTest(text):
                self.assertEqual(forge_checks.every_command(text), text)
                if code is not None:
                    self.assertEqual(self.ends(text).returncode, code)

    def test_all_of_them_run_and_the_output_ends_with_those_that_failed(self):
        done = self.ends(forge_checks.every_command("echo one; (exit 3)\necho two\nprintf '%s\\n' \\\n  “ż” && false\necho three\n"))
        self.assertEqual(done.returncode, 3)
        self.assertEqual(done.stdout, 'one\ntwo\n“ż”\nthree\n\nforge: 2 of 4 commands failed:\n'
                                      "  echo one; (exit 3) (exit code 3)\n  printf '%s\\n' “ż” && false (exit code 1)\n")


if __name__ == '__main__':
    unittest.main()
