"""git, as forge reads it.

What git prints is for forge here, for the page and for the agents that forge hands it to, and a person's own settings change it.
`diff.mnemonicPrefix` writes one patch in two ways, so that a task's work looked changed after its review. `color.ui = always` puts
colour codes into a patch, and a diff viewer of one's own (`diff.external`, a `textconv`) prints something that is no patch.
`log.showSignature` prints a line about the signature between two lines of a log, `status.showUntrackedFiles = no` leaves a new file
out, and `merge.ff = only` refuses a merge.

So a git whose words forge reads goes by git's own defaults for these, and for these only: what a person chose for their commits,
their signature, their hooks and their network stays as it is. forge-lib-git.sh has the same for the shell scripts (`git`), and
tests/test_own_git_settings.py holds the two lists together.
"""
from __future__ import annotations

DEFAULTS = (
    'color.ui=auto', 'color.diff=auto', 'diff.mnemonicPrefix=false', 'diff.noprefix=false', 'diff.srcPrefix=a/', 'diff.dstPrefix=b/',
    'diff.context=3', 'diff.interHunkContext=0', 'diff.renames=true', 'diff.relative=false', 'diff.submodule=short',
    'diff.ignoreSubmodules=untracked', 'log.showSignature=false', 'status.showUntrackedFiles=normal',
    'merge.ff=true', 'merge.verifySignatures=false', 'submodule.recurse=false',
)
_WITH_A_VALUE = ('-C', '-c', '--git-dir', '--work-tree', '--namespace')


def command(*args) -> list[str]:
    """The words of `git ARGS...`. ARGS may begin with options of git's own, such as `-C DIR`."""
    words, at = [str(arg) for arg in args], 0
    while at < len(words) and words[at].startswith('-'):
        at += 2 if words[at] in _WITH_A_VALUE else 1
    if words[at:at + 1] == ['diff']:
        words[at + 1:at + 1] = ['--no-ext-diff', '--no-textconv']     # no setting can turn these off
    return ['git', *(word for one in DEFAULTS for word in ('-c', one)), *words]
