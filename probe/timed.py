"""timed.py NAME...: runs these tests and says how long each one took"""
import os
import sys
import time
import unittest

os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tests'))
sys.path.insert(0, os.getcwd())


class Timed(unittest.TextTestResult):
    def startTest(self, test):  # noqa: N802
        self.began = time.monotonic()
        super().startTest(test)

    def stopTest(self, test):  # noqa: N802
        bad = any(test.id() == getattr(one, 'test_case', one).id() for one, _why in self.failures + self.errors)
        print(f'{time.monotonic() - self.began:6.1f}s {"RED" if bad else "   "} {test.id()}', flush=True)
        super().stopTest(test)


done = unittest.TextTestRunner(stream=sys.stdout, resultclass=Timed, verbosity=0).run(
    unittest.defaultTestLoader.loadTestsFromNames(sys.argv[1:]))
for test, why in done.skipped:
    print('skipped:', test.id(), '-', why)
sys.exit(not done.wasSuccessful())
