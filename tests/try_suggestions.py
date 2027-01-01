#!/usr/bin/env python3
"""Tries twenty usual requests in a planning chat, with a real model: does forge suggest the right extension, and none where
none helps?

It is no test that runs by itself, for each request is a model call and costs. It needs forge's app (forge dash), for what the
app tells forge in its chats, and a model that you can use. The project is read and not changed, and the chats go when it ends.

  python3 tests/try_suggestions.py --repo ~/src/shop --model sonnet:medium [--only 1,5] [--at-once 4]

tests/suggest-cases.json has the requests and what fits each: an extension's id, or null for none. Exit 1 when one does not fit.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent.parent
CASES = ROOT / 'tests' / 'suggest-cases.json'
SUGGESTED = re.compile(r'```+\s*forge-suggest[^\n]*\n(.*?)(?:```|\Z)', re.S)


def suggested(text: str) -> str | None:
    """The extension that an answer suggests."""
    block = SUGGESTED.search(text)
    named = block and re.search(r'^\W*extension\s*:\s*[`"\']?([a-z0-9-]+)', block.group(1), re.M | re.I)
    return named.group(1) if named else None


def forge(*args, env=None, **more):
    return subprocess.run([str(ROOT / 'forge'), *map(str, args)], capture_output=True, text=True, env=env, **more)


def ask(request: str, repo: Path, model: str, knows: Path, home: Path, n: int) -> tuple:
    """(what was suggested, the answer) to one request, in a chat of its own."""
    env = dict(os.environ, FORGE_DATA_HOME=str(home))
    chat = home / f'chat-{n}'
    made = forge('run', 'chat', 'new', '--repo', repo, '--model', model, '--chat-dir', chat, env=env)
    if made.returncode:
        return None, f'no chat: {made.stderr.strip()}'
    said = forge('run', 'chat', 'say', chat, '--text-file', '-', '--knows', knows, env=env, input=request)
    if said.returncode:
        return None, f'no answer: {(said.stdout or said.stderr).strip()[-400:]}'
    text = json.loads(said.stdout)['messages'][-1]['text']
    return suggested(text), text


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n', 1)[0])
    parser.add_argument('--repo', required=True, type=Path)
    parser.add_argument('--model', required=True)
    parser.add_argument('--only', help='numbers of requests, from 1, with commas')
    parser.add_argument('--at-once', type=int, default=3)
    args = parser.parse_args()
    listed = forge('dash', 'ext', 'list', '--for-planning', '--json', '--project', args.repo)
    if listed.returncode:
        print(f'the app does not say what it has: {listed.stderr.strip()}', file=sys.stderr)
        return 2
    cases = list(enumerate(json.loads(CASES.read_text(encoding='utf-8')), 1))
    if args.only:
        cases = [case for case in cases if str(case[0]) in args.only.split(',')]
    wrong = 0
    with tempfile.TemporaryDirectory(prefix='forge-suggest-') as tmp, ThreadPoolExecutor(args.at_once) as pool:
        knows = Path(tmp) / 'knows.json'
        knows.write_text(json.dumps({'text': json.loads(listed.stdout)['told']}), encoding='utf-8')
        answers = pool.map(lambda case: ask(case[1]['request'], args.repo.resolve(), args.model, knows, Path(tmp), case[0]), cases)
        for (n, case), (found, text) in zip(cases, answers):
            fits = found in case['suggest'] and not text.startswith(('no chat', 'no answer'))
            wrong += not fits
            print(f'{"ok " if fits else "NO "} {n:2}  {found or "none":14} {case["request"]}', flush=True)
            if not fits:
                print(f'        fits: {", ".join(one or "none" for one in case["suggest"])}\n        said: {" ".join(text.split())[:300]}')
    print(f'{len(cases) - wrong} of {len(cases)} fit')
    return 1 if wrong else 0


if __name__ == '__main__':
    sys.exit(main())
