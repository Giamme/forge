"""What forge says when the agent that calls it runs its commands in a sandbox: Codex's own (its default) and Claude Code's.

    python3 agents_sandbox.py CLONE FOLDER codex|claude|free writes|watch|writes,watch

FOLDER is new, and NOT under /tmp, where both may write. Codex's sandbox is `codex sandbox` of the real program, Claude Code's is the
package that it uses (@anthropic-ai/sandbox-runtime; it wants ripgrep, and on Linux bubblewrap and socat). No model is called: there are
stand-ins for the agents that forge starts. CODEX_BIN, SRT_CLI, NODE_BIN and TOOLS (folders for PATH) say where the programs are.

writes: every command that writes, from inside: is what it says one line a person can act on? (40 s)
watch:  a run is at work outside, and the agent looks at it from inside with the commands that only read. (40 s)"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

clone, root = (Path(word).resolve() for word in sys.argv[1:3])
mode, trials = sys.argv[3], sys.argv[4].split(',')
CODEX = os.environ.get('CODEX_BIN', '/tmp/w/harness/codex/x/package/vendor/x86_64-unknown-linux-musl/bin/codex')
SRT = os.environ.get('SRT_CLI', '/tmp/w/srt/pkg/node_modules/@anthropic-ai/sandbox-runtime/dist/cli.js')
NODE = os.environ.get('NODE_BIN', '/opt/node22/bin/node')
TOOLS = os.environ.get('TOOLS', '/tmp/w/srt/deb/x/usr/bin:/usr/local/bin:/usr/bin:/bin')
S, F = clone / 'scripts', clone / 'forge'
source = (clone / 'tests/test_forge.py').read_text()
names = {}
ids = "CLAUDE_SESSION = '5f0c2a8e-1d2b-4c3d-9e4f-0123456789ab'\nCODEX_THREAD = '6a1b3c4d-5e6f-7081-92a3-b4c5d6e7f809'\n"
exec(ids + source[source.index("FAKE = '''"):source.index('def link_tools')], names)


def run(words, how='free', limit=60):
    command = {'free': ['bash', '-c', words],
               'codex': [CODEX, 'sandbox', '-c', 'sandbox_mode="workspace-write"', '--', 'bash', '-c', words],
               'claude': [NODE, SRT, '--settings', str(base / 'srt.json'), '--', 'bash', '-c', words]}[how]
    more = {'CODEX_HOME': str(base / 'codexhome')} if how == 'codex' else {}
    began = time.monotonic()
    try:
        done = subprocess.run(command, cwd=shop, env=dict(env, **more), capture_output=True, timeout=limit, stdin=subprocess.DEVNULL)
        code, out, err = done.returncode, done.stdout, done.stderr
    except subprocess.TimeoutExpired as late:
        code, out, err = 'LATE', late.stdout or b'', late.stderr or b''
    out, err = (re.sub(r'token=[\w-]+', 'token=…', said.decode('utf-8', 'replace')) for said in (out, err))
    return code, [line for line in (out + ('\n-- stderr\n' + err if err.strip() else '')).splitlines() if line.strip()], time.monotonic() - began


def told(label, answer, lines=9):
    code, said, took = answer
    cut = said if len(said) <= lines else said[:lines // 2] + [f'   … {len(said) - lines} lines …'] + said[-(lines - lines // 2):]
    print(f'== {label}: {code} after {took:.1f} s', *('    ' + line[:260] for line in cut), sep='\n', flush=True)


def plan_folder(name):
    where = home / 'plans' / name
    for task in ('till', 'stock'):
        (where / 'tasks' / task).mkdir(parents=True)
        (where / 'tasks' / task / 'prompt.md').write_text(f'Implement change. TASK_{task}\n')
    (where / 'goal.txt').write_text(f'{name}\n')
    (where / 'tasks.tsv').write_text('till\t-\tlow\ttill.txt\tsol\topus\tThe till\nstock\ttill\tlow\tstock.txt\tsol\topus\tThe stock\n')
    return where


base = root / mode
home, fakes, shop = base / 'home', base / 'fakes', base / 'home/shop'
for folder in (fakes, home / '.claude/skills', home / '.codex/skills', shop, base / 'tmp', base / 'codexhome'):
    folder.mkdir(parents=True)
Path('/tmp/claude').mkdir(exist_ok=True)        # Claude Code makes it by itself
(home / '.gitconfig').write_text('[user]\n\tname = Ada\n\temail = ada@example.invalid\n[init]\n\tdefaultBranch = main\n')
for name, text in {'claude': names['FAKE'], 'codex': names['FAKE'], 'gh': '#!/bin/sh\nexit 1\n'}.items():
    (fakes / name).write_text(text)
    (fakes / name).chmod(0o755)
env = {key: value for key, value in os.environ.items()
       if not key.startswith(('XDG_', 'FORGE_', 'SSH_', 'CLAUDE', 'CODEX', 'SANDBOX_', 'CCR_', 'GITHUB_', 'ACTIONS_', 'RUNNER_', 'INPUT_'))
       and key not in ('DISPLAY', 'TERM_PROGRAM', 'IS_SANDBOX', 'SBX_TELEMETRY') and 'proxy' not in key.lower()}
env.update(HOME=str(home), PATH=f'{fakes}:{TOOLS}', CALLS=str(shop / '.calls'), FORGE_RIPWIRE='off', GIT_CONFIG_GLOBAL=str(home / '.gitconfig'),
           TMPDIR=str(base / 'tmp'), FORGE_UPDATE_CHECK='off')
(base / 'srt.json').write_text(json.dumps({'network': {'allowedDomains': [], 'deniedDomains': []}, 'filesystem': {
    'denyRead': [], 'allowWrite': [str(shop), str(base / 'tmp')], 'denyWrite': []}}))
run('git init -q; printf "base\\n" > base.txt; printf ".calls\\n" > .gitignore; git add -A; git commit -qm start')
told('install, outside', run(f'bash {S}/forge-install.sh'), 4)
print(f'\n######## {mode} on {sys.platform}', flush=True)
told('what it may write', run('for d in . .git .git/hooks "$HOME" "$HOME/.local/state" "$TMPDIR" /tmp; do mkdir -p "$d" 2>/dev/null; if ( : > "$d/.try" ) 2>/dev/null; '
                              'then rm -f "$d/.try"; echo "yes $d"; else echo "no  $d"; fi; done; env | grep "^CODEX_SANDBOX\\|^SANDBOX_RUNTIME"; '
                              'python3 -c "import sys; sys.path.insert(0, sys.argv[1]); import forge_sandbox as f; print(f.whose())" ' + str(S), mode), 20)

if 'writes' in trials:
    where, fresh, gone = (plan_folder(name) for name in ('the-shop', 'not-planned', 'gone'))
    for plan in (where, gone):
        print('plan, outside:', run(f'bash {S}/forge-parallel.sh plan {plan} --repo {shop} --no-memory')[0])
    steps = [line.split(' | ', 1) for line in f'''solo | bash {S}/forge-solo.sh --dwarf sol --qa opus --request - <<< "Implement change."
solo with a folder | bash {S}/forge-solo.sh {home}/one --dwarf sol --qa opus --request - <<< "Implement change."
auto | echo "Implement change." > g.md; bash {S}/forge-parallel.sh auto {home}/auto --repo {shop} --goal-file g.md --planner opus --dwarf sol --qa opus
plan | bash {S}/forge-parallel.sh plan {fresh} --repo {shop} --no-memory
run | bash {S}/forge-parallel.sh run {where}
retry | bash {S}/forge-parallel.sh retry {where} till
integrate | bash {S}/forge-parallel.sh integrate {where} --approved
verify | bash {S}/forge-parallel.sh verify {where}
review | bash {S}/forge-parallel.sh review {where} --qa opus
forge run plan | bash {F} run plan --repo {shop} --goal-file - <<< "Implement change."
forge run start | bash {F} run start {where}
forge run discard | bash {F} run discard {gone}
forge run chat | bash {F} run chat new --repo {shop} --model opus --json <<< "hello"
handoff resume | bash {F} handoff resume {where} --harness codex
handoff show | bash {F} handoff show {where}
control set | bash {F} control set {where} max-parallel 2
control stop | bash {F} control stop {where}
control pin | bash {F} control pin {where} till --dwarf opus
runs rm | bash {F} runs rm {gone} --yes
runs compact | bash {F} runs compact {gone}
memory | bash {F} memory show {shop}
issues | bash {F} issues --repo {shop}
config set | bash {F} config set verify.command "true" --repo {shop}
profile | bash {F} profile save mine --dwarf sol --qa opus
setup | bash {F} setup --defaults
install | bash {F} install
skills | bash {F} skills list
models | bash {F} models
dash open | bash {F} dash open --no-browser
dash show | bash {F} dash show {where}
dash status | bash {F} dash status
dash stop | bash {F} dash stop
ui open | bash {F} ui open --no-browser
ui status | bash {F} ui status'''.splitlines()]
    with ThreadPoolExecutor(5) as pool:
        for (label, _), answer in zip(steps, pool.map(lambda step: run(step[1], mode), steps)):
            told(label, answer)

if 'watch' in trials:
    where = plan_folder('at-work')
    (fakes / 'codex-real').write_text(names['FAKE'])
    (fakes / 'codex-real').chmod(0o755)
    (fakes / 'codex').write_text('#!/bin/bash\n[[ " $* " == *" exec "* && " $* " != *" --help "* && " $* " == *" -m "* ]] && sleep 30\n'
                                 'exec "$(dirname "$0")/codex-real" "$@"\n')
    print('plan, outside:', run(f'bash {S}/forge-parallel.sh plan {where} --repo {shop} --no-memory')[0])
    told('forge run start, outside', run(f'bash {F} run start {where}'), 3)
    print('forge dash open, outside:', run(f'bash {F} dash open --no-browser')[0], ' forge ui open, outside:', run(f'bash {F} ui open --no-browser')[0])
    for _ in range(80):
        time.sleep(0.25)
        if 'RUNNING' in ''.join(path.read_text() for path in where.glob('tasks/*/status')):
            break
    print('at work:', {path.parent.name: path.read_text().strip() for path in where.glob('tasks/*/status')}, flush=True)
    steps = [('forge watch', f'bash {F} watch {where}', 12), ('forge runs', f'bash {F} runs --all', 40), ('forge run show', f'bash {F} run show {where}', 40),
             ('forge control show', f'bash {F} control show {where}', 40), ('forge handoff resume', f'bash {F} handoff resume {where} --harness codex', 40)]
    from_inside = [('run', f'bash {S}/forge-parallel.sh run {where}', 40), ('forge usage', f'bash {F} usage {where}', 40)]
    from_inside += [(f'forge {app} {word}', f'bash {F} {app} {word}', 40) for app in ('dash', 'ui') for word in ('status', 'open', 'stop')]
    with ThreadPoolExecutor(6) as pool:
        jobs = [(label, how, pool.submit(run, words, how, limit)) for label, words, limit in steps for how in ('free', mode)]
        jobs += [(label, mode, pool.submit(run, words, mode, limit)) for label, words, limit in from_inside]
        for label, how, job in jobs:
            told(f'{label} [{how}]', job.result())
    told('the app is still open, outside', run(f'bash {F} dash status; bash {F} ui status'))
    run(f'bash {F} dash stop --force; bash {F} ui stop')
    told('the run, outside', run(f'bash {F} watch {where}', limit=150), 5)
