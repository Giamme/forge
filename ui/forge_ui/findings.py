"""QA findings, parsed by forge's own contract module (scripts/forge-contract.py), never re-implemented."""
from __future__ import annotations

import functools
import importlib.machinery
import importlib.util
from pathlib import Path
import re
import threading


# build_id() hashes this package only, not forge-contract.py: a server keeps the parser it loaded
# first, and an edit to the contract is picked up by the next server, not by a running one.
CONTRACT = Path(__file__).resolve().parents[2] / 'scripts' / 'forge-contract.py'
_LOCK = threading.Lock()
_STATE = {}
# The contract reads whole replies; this only bounds a pathological file.
_MAX_CHARS = 1000000
_SUMMARY_MAX = 240
_TEXT_MAX = 20000
_GATE = ('threshold', 'decision', 'worst', 'n_confirmed', 'n_unlabelled', 'n_below')


class _ReadOnlyLoader(importlib.machinery.SourceFileLoader):
    def set_data(self, *args, **kwargs):
        pass  # forge-ui writes nothing, not even a .pyc beside forge's scripts


def _load():
    with _LOCK:
        if 'module' not in _STATE:
            try:
                spec = importlib.util.spec_from_file_location(
                    'forge_contract_for_ui', CONTRACT, loader=_ReadOnlyLoader('forge_contract_for_ui', str(CONTRACT)))
                module = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(module)
                if not (callable(module.parse_findings) and hasattr(module._LOCATION, 'search')):
                    raise TypeError('not the forge contract module')
                _STATE['module'] = module
            except Exception:  # a missing or broken contract only turns findings off
                _STATE['module'] = None
        return _STATE['module']


def available() -> bool:
    return _load() is not None


# forge_verdict in scripts/forge-artifact.sh, as forge_dataset.harvest.verdict_of also ports it: only the
# reply's last non-blank line counts, and only as exactly `FORGE_VERDICT: PASS|FAIL`, optionally followed by
# a dash and a gloss. A verdict anywhere else (quoted, followed by more text) is no verdict, as for forge.
_VERDICT = re.compile(r'^FORGE_VERDICT: (PASS|FAIL)([ \t]+(—|–|-)( .*)?)?[ \t]*$')


def verdict(text):
    """PASS, FAIL or None, exactly as forge decides it: from the reply's last non-blank line only.

    None means forge recorded no verdict (UNKNOWN), which forge's gate treats as blocking."""
    lines = [line for line in (text or '').splitlines() if line.strip()]
    match = _VERDICT.match(lines[-1].rstrip('\r')) if lines else None
    return match.group(1) if match else None


@functools.lru_cache(maxsize=32)    # a review is summed up, and then its findings are listed
def _found(module, text):
    try:
        found = []
        for item in module.parse_findings(text):
            severity = item.severity if type(item.severity) is int and 0 <= item.severity <= 3 else None
            if item.status in ('CONFIRMED', 'PLAUSIBLE', 'UNSTATED', 'DECISION') and isinstance(item.text, str):
                found.append((item.status, severity, item.line if type(item.line) is int else None, item.text))
        return tuple(found)
    except Exception:
        return None


def _parse(text):
    module = _load()
    found = _found(module, text[:_MAX_CHARS]) if module is not None and text else None
    return (None, None) if found is None else (module, found)


def summarize(text):
    """FindingsSummary of a reply, or None when there is no text or no contract module."""
    found = _parse(text)[1]
    if found is None:
        return None
    result = dict(P0=0, P1=0, P2=0, P3=0, unlabelled=0, plausible=0, decision=0, confirmed=0, worst=None)
    for status, severity, _, _ in found:
        if status == 'CONFIRMED':
            result['confirmed'] += 1
            if severity is None:
                result['unlabelled'] += 1
            else:
                result['P%d' % severity] += 1
        elif status in ('PLAUSIBLE', 'DECISION'):   # neither blocks, whatever its severity
            result[status.lower()] += 1
        else:
            result['unlabelled'] += 1  # UNSTATED counts as unlabelled, as in the gate
    labelled = [severity for status, severity, _, _ in found if status == 'CONFIRMED' and severity is not None]
    result['worst'] = 'P%d' % min(labelled) if labelled else None
    return result


def headline(first):
    """A finding's first line for a list: one that is longer than a list needs says that it goes on."""
    first = first.strip()
    return first if len(first) <= _SUMMARY_MAX else first[:_SUMMARY_MAX - 1].rstrip() + '…'


def listing(text, limit=200):
    """The first `limit` Findings of a reply, or None when there is no text or no contract module."""
    module, found = _parse(text)
    if found is None:
        return None
    result = []
    for status, severity, line, block in found[:limit]:
        first, facts = block.split('\n', 1)[0], None
        try:
            match = module._LOCATION.search(first)
            # #119: the facts suffix is shown apart, never as part of the summary
            first, facts = module.split_facts(first)[0], module.facts(block)
        except Exception:
            match = None
        result.append(dict(severity=None if severity is None else 'P%d' % severity, status=status,
                           location=match.group(0) if match else None, line=line,
                           summary=headline(first), facts=facts,
                           text=block if len(block) <= _TEXT_MAX else block[:_TEXT_MAX] + '…'))
    return result


def repaired(text):
    """How many findings the reply says its reviewer repaired itself ([FIXED], plan --review-fixes)."""
    module = _load()
    found = getattr(module, 'repaired', None)
    try:
        return len(found(text[:_MAX_CHARS])) if found and text else 0
    except Exception:
        return 0


def reopened(text, why):
    """The reply as forge keeps it once it did not take that repair, for the reason `why`: what the reviewer had marked
    as repaired is open again (forge-contract.py's unfix). The reply as it is without a reason."""
    module = _load() if text and why else None
    unfix = getattr(module, 'unfix', None)
    try:
        return unfix(text, why) if unfix else text
    except Exception:
        return text


def tests(text):
    """What the reply says about its tests (forge-contract.py's tests_report), or None."""
    module = _load()
    report = getattr(module, 'tests_report', None)
    return report(text[:_MAX_CHARS]) if report and text else None


def parse_gate(text):
    """A qa.gate line: threshold, decision, worst, n_confirmed, n_unlabelled, n_below; None if malformed."""
    line = next((item for item in (text or '').splitlines() if item.strip()), None)
    parts = line.rstrip('\r').split('\t') if line else []
    if len(parts) < len(_GATE):
        return None
    result = {}
    for key, value in zip(_GATE, parts):
        value = value.strip()
        if key.startswith('n_'):
            result[key] = int(value) if re.fullmatch(r'[0-9]{1,9}', value) else None
        else:
            result[key] = None if value in ('', '-') else value
    return result
