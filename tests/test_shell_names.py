"""forge-parallel.sh and the libraries it sources run in one shell, where a second definition of a function
silently replaces the first: a new report helper once took the name of the block that lists the waiting decisions."""
import collections
import re
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'


class ShellNamesTests(unittest.TestCase):
    def test_no_function_is_defined_twice_in_one_shell(self):
        main = SCRIPTS / 'forge-parallel.sh'
        text = main.read_text(encoding='utf-8')
        sourced = {SCRIPTS / n for n in re.findall(r'(?m)^[^#\n]*?(?:source|\.) "\$SKILL_DIR/scripts/(forge-[a-z-]+\.sh)"', text)}
        libs = set(SCRIPTS.glob('forge-lib-*.sh'))
        self.assertIn(SCRIPTS / 'forge-artifact.sh', sourced)
        self.assertGreater(len(libs), 5)
        found = collections.defaultdict(list)
        for path in sorted({main} | sourced | libs):
            for number, line in enumerate(path.read_text(encoding='utf-8').splitlines(), 1):
                name = re.match(r'([A-Za-z_]\w*)\(\)\s*\{', line)
                if name:
                    found[name[1]].append(f'{path.name}:{number}')
        self.assertEqual({k: v for k, v in found.items() if len(v) > 1}, {})


if __name__ == '__main__':
    unittest.main()
