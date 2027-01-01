#!/usr/bin/env python3
"""forge skills: the agent skills installed on this machine, and which harnesses load them.

  forge skills scan [--json] [--quiet]        rebuild the catalogue and print it
  forge skills list [--harness H] [--json]    the catalogue (built first when there is none)
  forge skills show NAME [--json]             one skill: where it is, which harnesses load it, under what name
  forge skills doctor                         the skills part of `forge doctor`

  forge skills search [TERM]... [--harness H] [--refresh] [--json]
                                              what the marketplace offers
  forge skills install NAME [--harness H]... [--dry-run] [--yes] [--force] [--json]
                                              from its pinned commit, into the harnesses that load it
  forge skills update [NAME]... [--check] [--force] [--json]
                                              marketplace skills to the index's versions
  forge skills remove NAME [--harness H]... [--yes] [--force] [--json]

  forge skills install --extension ID --from FOLDER... [--harness H]... [--in-repo ROOT] [--dry-run] [--yes]
                       [--force] [--json]     the skills that an extension of the dashboard app brings
  forge skills update --extension ID --from FOLDER... [--in-repo ROOT] [--json]
  forge skills remove --extension ID [--in-repo ROOT] [--yes] [--force] [--json]
                                              the app runs these: see its page of the extension

The catalogue is <config home>/forge/skills.json (beside setup.json). Scanning reads the skills folders
of claude, openclaude, codex, opencode, antigravity, grok, pi, kimi, copilot, qwen and vibe, their installed plugins and, inside a
repository, its own skills folders; it changes nothing outside that file. docs/skills-and-agents.md
says where each harness looks.

The marketplace is https://github.com/Giamme/forge-skills: an index of skills that live in their own
repositories, each pinned to a commit. install shows a skill's source, version and license, downloads
exactly its listed files at that commit, checks each one, and runs nothing; without --harness it installs
for every harness the skill is for that is on PATH here. A folder installed by hand, or a marketplace copy
changed since, is replaced only after asking (or with --force). When a run ends, forge says once a day
when installed marketplace skills have newer versions (off in CI and with FORGE_UPDATE_CHECK=off).
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys
import time

_SCRIPTS = str(Path(__file__).resolve().parent)
if _SCRIPTS not in sys.path:
    sys.path.insert(0, _SCRIPTS)
import forge_extension_skills  # noqa: E402
import forge_market  # noqa: E402
import forge_posix  # noqa: E402
import forge_skills  # noqa: E402


def repo_for(args) -> str | None:
    if getattr(args, 'no_project', False):
        return None
    if args.repo and not os.path.isdir(args.repo):
        say_err(f'{args.repo} is not a folder: no project of its own is in this')
    if getattr(args, 'as_saved', False) and not args.repo:   # the one the saved catalogue covers, if any (forge-ui)
        return (forge_skills.load() or {}).get('repo')
    return forge_skills.git_top(args.repo or os.getcwd())


def look(args) -> tuple:
    """(catalogue, kept): a fresh scan, and whether it was saved; why it was not goes to stderr."""
    catalogue = forge_skills.scan(repo=repo_for(args))
    unkept = forge_skills.keep(catalogue)
    if unkept:
        print(f'forge skills: {unkept}', file=sys.stderr)
    return catalogue, not unkept


def build(args) -> dict:
    return look(args)[0]


def current(args) -> tuple:
    """(catalogue, whether it is the first): the saved one, or a scan, saved, when there is none. A repository that
    --repo names and the saved one does not cover is scanned for this answer only. The pages of forge ask with
    --as-saved, and nobody tells them that a skill or a harness came, went or was written to: they get a new scan
    then."""
    catalogue = forge_skills.load()
    if catalogue is None:
        return build(args), True
    if args.repo and not args.no_project:
        repo = repo_for(args)
        if not forge_skills.covers(catalogue, repo):
            return forge_skills.scan(repo=repo), False
    if getattr(args, 'as_saved', False) and forge_skills.changed(catalogue):
        try:
            return build(args), False
        except OSError:   # nowhere to save it: the one there is says most of it
            pass
    return catalogue, False


def cmd_scan(args) -> int:
    catalogue, kept = look(args)
    if args.json:
        print(json.dumps(catalogue, indent=1, sort_keys=True))
    elif args.quiet:
        print(f'forge skills: {len(catalogue["skills"])} skills ' + (f'catalogued in {forge_skills.path()}' if kept else 'found'))
    else:
        print('\n'.join(forge_skills.matrix_lines(catalogue)))
    return 0


def cmd_list(args) -> int:
    if args.harness and args.harness not in forge_skills.HARNESSES:
        print(f'forge skills: unknown harness {args.harness} ({", ".join(forge_skills.HARNESSES)})', file=sys.stderr)
        return 2
    catalogue, first = current(args)
    if args.json:
        out = dict(catalogue)
        if args.harness:
            out['skills'] = [e for e in catalogue['skills'] if args.harness in e['harnesses']]
        print(json.dumps(out, indent=1, sort_keys=True))
        return 0
    if first:
        print('forge skills: no catalogue yet, so this scanned the skills folders first.\n')
    print('\n'.join(forge_skills.matrix_lines(catalogue, harness=args.harness)))
    return 0


def cmd_show(args) -> int:
    catalogue, _first = current(args)
    hits = forge_skills.find(catalogue, args.name)
    if not hits:
        near = forge_skills.closest(catalogue, args.name)
        hint = f' (did you mean {", ".join(near)}?)' if near else ''
        print(f'forge skills: no skill named {args.name} in the catalogue{hint}. '
              '`forge skills scan` refreshes it.', file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps(hits if len(hits) > 1 else hits[0], indent=1, sort_keys=True))
        return 0
    blocks = ['\n'.join(forge_skills.show_lines(e, catalogue)) for e in hits]
    print('\n\n'.join(blocks))
    return 0


def cmd_doctor(args) -> int:
    catalogue = forge_skills.load()
    live = catalogue is None
    if live:
        try:
            catalogue = forge_skills.scan(repo=repo_for(args))
        except Exception as exc:  # noqa: BLE001 - doctor reports, it never fails on this
            print(f'skills       could not scan the skills folders: {exc}')
            return 0
    print('\n'.join(forge_skills.doctor_lines(catalogue, live=live)))
    try:
        import forge_agents
        import forge_skillset
        agents = forge_agents.load_all(repo_for(args))
        if agents:
            broken = [n for n, a in agents.items() if forge_agents.check(a, catalogue, rescan=False)['errors']]
            levels = {}
            for agent in agents.values():
                levels[agent.get('level')] = levels.get(agent.get('level'), 0) + 1
            where = ', '.join(f'{n} {"repository" if lvl == "repo" else "user"}' for lvl, n in sorted(levels.items()))
            text = f'{len(agents)} ({where})'
            if broken:
                text += f'; with problems: {", ".join(broken)} (forge agents check)'
            print(f'agents       {text}')
        else:
            print('agents       none yet: `forge agents create NAME --skill S` makes one (optional)')
        print('\n'.join(forge_skillset.doctor_lines()))
    except Exception as exc:  # noqa: BLE001 - doctor reports, it never fails on this
        print(f'agents       could not read the agents: {exc}')
    return 0


# --- the marketplace ---------------------------------------------------------------------------

def say_err(text: str) -> None:
    print(f'forge skills: {text}', file=sys.stderr)


def interactive() -> bool:
    ci = (os.environ.get('CI') or '').strip().lower()
    return forge_posix.is_terminal(sys.stdin) and not (ci and ci not in ('0', 'false', 'no', 'off'))


def ask_yes(question: str, default: bool = False) -> bool:
    """A yes or no from the terminal; Enter takes the default, end of input says no."""
    print(forge_skills._plain(f'{question} [{"Y/n" if default else "y/N"}] '), end='', flush=True)
    reply = forge_posix.typed_line()
    if not reply:
        print()
        return False
    reply = reply.strip().lower()
    return default if not reply else reply in ('y', 'yes')


def asker(args):
    """What install, update and remove call before replacing or deleting what forge did not write as it
    is: a terminal question, or nothing (skip and say --force) without a terminal, with --force or --json."""
    if args.force or getattr(args, 'json', False) or not interactive():
        return None
    return lambda question: ask_yes(question)


def size_text(n: int) -> str:
    for unit, shift in (('MB', 20), ('KB', 10)):
        if n >= 1 << shift:
            value = n / (1 << shift)
            return f'{value:.1f} {unit}' if value < 10 else f'{value:.0f} {unit}'
    return f'{n} B'


def index_age(index: dict) -> str:
    return forge_skills.age_text(time.time() - float(index['fetched'] or 0))


def kept_note(index: dict) -> str:
    """Why the index is the copy kept from earlier; '' when it was read now, or is kept for the hour."""
    if not index.get('error'):
        return ''
    return f'The index could not be read just now, so this is the copy fetched {index_age(index)}: {index["error"]}'


def refresh_catalogue(args) -> dict | None:
    """Rescan and save the catalogue after a change; None (and a note) when that fails."""
    try:
        return build(args)
    except Exception as exc:  # noqa: BLE001 - the change itself is done; the catalogue can be rebuilt later
        say_err(f'the skills changed, but the catalogue could not be rebuilt ({exc}): run forge skills scan')
        return None


def catalogue_line(catalogue: dict | None, name: str) -> str | None:
    if not catalogue:
        return None
    hits = [e for e in forge_skills.find(catalogue, name) if (e.get('source') or {}).get('kind') == 'marketplace']
    if not hits:
        return None
    entry = hits[0]
    loaded = ', '.join(h for h in forge_skills.HARNESSES if h in entry['harnesses']) or 'no harness'
    clash = '; ' + ', '.join(f'{h} sees another skill named {name}' for h in sorted(entry['clash_in'])) \
        if entry.get('clash_in') else ''
    return (f'Catalogue: {name} from {forge_skills.source_text(entry["source"])}, loaded by {loaded}{clash}.')


def status_of(entry: dict, copies: list) -> str:
    mine = [c for c in copies if c['name'] == entry['name']]
    if not mine:
        return ''
    if any(c['manifest'].get('commit') == entry.get('commit') for c in mine):
        return 'installed'
    return f'installed {forge_market.version_text(mine[0]["manifest"])}, update available'


def cmd_search(args) -> int:
    if args.harness and args.harness not in forge_skills.HARNESSES:
        say_err(f'unknown harness {args.harness} ({", ".join(forge_skills.HARNESSES)})')
        return 2
    try:
        index = forge_market.load_index(refresh=args.refresh)
    except forge_market.MarketError as exc:
        say_err(str(exc))
        return 1
    entries = sorted(index['entries'].values(), key=lambda e: e['name'])
    hits = [e for e in entries if forge_market.matches(e, args.terms)
            and (not args.harness or args.harness in (e.get('harnesses') or forge_skills.HARNESSES))]
    copies = forge_market.installed()
    if args.json:
        out = []
        for entry in hits:
            item = {k: v for k, v in entry.items() if k != 'files'}
            item.update(file_count=len(entry.get('files') or []),
                        size=sum(f['size'] for f in entry.get('files') or []),
                        installed=[{'folder': str(c['folder']), 'commit': c['manifest'].get('commit'),
                                    'version': c['manifest'].get('version'), 'readers': c['readers']}
                                   for c in copies if c['name'] == entry['name']])
            out.append(item)
        print(json.dumps({'index': index['url'], 'fetched': index['fetched'], 'cached': index['cached'],
                          'error': index['error'], 'problems': index['problems'], 'skills': out},
                         indent=1, sort_keys=True))
        return 0
    market = forge_market.market_name(index['url'])
    what = f' match "{" ".join(args.terms)}"' if args.terms else ''
    what += f' for {args.harness}' if args.harness else ''
    print(forge_skills._plain(f'Marketplace {market}: {len(hits)} of {len(entries)} skills{what} (index fetched {index_age(index)})'))
    if kept_note(index):
        print(forge_skills._plain(kept_note(index)))
    print()
    for entry in hits:
        status = status_of(entry, copies)
        head = '  '.join(x for x in (entry['name'], forge_market.version_text(entry), entry.get('license') or '',
                                      entry['repo'], f'[{status}]' if status else '') if x)
        if not forge_market.pinned(entry):
            head += '  (not pinned yet)'
        desc = ' '.join((entry.get('description') or '').split())
        if len(desc) > 110:
            desc = desc[:109].rstrip() + '…'
        print(forge_skills._plain(head))
        if desc:
            print(forge_skills._plain(f'    {desc}'))
    if not hits:
        print('  nothing matches; forge skills search with no terms lists everything')
    for problem in index['problems'][:3]:
        print(forge_skills._plain(f'\nLeft out, the index entry cannot be trusted as written: {problem}'))
    print('\nforge skills install NAME installs one (add --dry-run to see where it would go).')
    return 0


def holder_text(target: dict, entry: dict) -> str:
    """What install does to a target folder, as a note after it."""
    kind, detail = target['holder'], target['detail']
    if kind == 'ours':
        if detail.get('commit') == entry['commit']:
            return ' (already installed)'
        return f' (replaces {forge_market.version_text(detail)} from the marketplace)'
    if kind == 'changed':
        return ' (a marketplace copy changed since it was installed: asks first)'
    if kind == 'hand':
        return ' (holds a skill installed by hand: asks first)'
    if kind == 'extension':
        return f' (holds the skill of the extension {detail.get("extension")}: asks first)'
    if kind == 'link':
        return f' (a link to {detail}: asks first)'
    return ''


def plan_lines(plan: dict) -> list:
    entry = plan['entry']
    home = str(Path.home())
    files = entry['files']
    where = f', {entry["path"]}' if entry['path'] != '.' else ''
    lines = [f'{entry["name"]} {forge_market.version_text(entry)}  (license {entry.get("license") or "not given"})',
             f'  from     {entry["repo"]}{where} at {entry["commit"][:12]}'
             + (f' ({entry["updated"]})' if entry.get('updated') else ''),
             f'  files    {len(files)}, {size_text(sum(f["size"] for f in files))}; '
             'nothing in them runs while installing']
    if entry.get('description'):
        desc = ' '.join(entry['description'].split())
        lines.insert(1, f'  about    {desc[:200] + ("…" if len(desc) > 200 else "")}')
    shown = [forge_skills.short(str(t['folder']), home) for t in plan['targets']]
    width = max(len(x) for x in shown) if shown else 0
    for i, (target, folder) in enumerate(zip(plan['targets'], shown)):
        lines.append(f'  {"into" if i == 0 else "":<7}  {folder:<{width}}  for {", ".join(target["for"])}'
                     f'{holder_text(target, entry)}')
    lines += [f'  note     {n}' for n in plan['notes']]
    return [forge_skills._plain(line) for line in lines]


def plan_json(plan: dict) -> dict:
    entry = plan['entry']
    return {'name': entry['name'], 'version': entry.get('version'), 'commit': entry['commit'],
            'license': entry.get('license'), 'repo': entry['repo'], 'path': entry['path'],
            'description': entry.get('description'), 'updated': entry.get('updated'),
            'file_count': len(entry['files']), 'size': sum(f['size'] for f in entry['files']),
            'harnesses': plan['harnesses'], 'notes': plan['notes'],
            'targets': [{'folder': str(t['folder']), 'for': t['for'], 'readers': t['readers'], 'holder': t['holder']}
                        for t in plan['targets']]}


def named(args) -> bool:
    """Whether the command says what it is about, and in one way: a skill of the marketplace, or an extension."""
    name = getattr(args, 'name', None) or getattr(args, 'names', None)
    if args.extension and name:
        say_err('name a skill of the marketplace or an --extension, not both')
    elif not args.extension and (getattr(args, 'folders', None) or args.in_repo):
        say_err('--from and --in-repo are for the skills of an --extension')
    elif not args.extension and args.command != 'update' and not name:
        say_err(f'{args.command} needs the name of a skill (forge skills search lists the marketplace\'s)')
    else:
        return True
    return False


def told(answer: dict) -> dict:
    """What was done with an extension's skills, for --json."""
    out = {k: [str(f) for f in v] for k, v in answer.items() if k != 'skipped'}
    return dict(out, skipped=[{'folder': str(f), 'why': w} for f, w in answer['skipped']])


def as_shown(args, sources) -> None:
    """Refuse skills that are not those which --expect stands for: a person said yes to what they read."""
    if args.expect and args.expect != forge_extension_skills.digest_of_all(sources):
        raise forge_market.MarketError('the skill is another one than was shown: read it again')


def extension_install(args) -> int:
    planned = forge_extension_skills.plan(args.extension, args.folders or [], args.harness or None, repo=args.in_repo)
    home = str(Path.home())
    if args.dry_run and args.json:
        print(json.dumps(dict(forge_extension_skills.as_json(planned), home=home), indent=1, sort_keys=True))
        return 0
    if not planned['sources']:
        raise forge_market.MarketError('nothing to install: name the folder of each skill with --from')
    as_shown(args, planned['sources'])
    if not args.json:
        print('\n'.join(forge_extension_skills.lines(planned, home)))
    if args.dry_run:
        return 0
    if not args.json and not args.yes and interactive() and not ask_yes('Install?', default=True):
        print('Nothing installed.')
        return 1
    return extension_done(args, forge_extension_skills.install(planned, force=args.force, ask=asker(args)))


def extension_done(args, answer: dict) -> int:
    """Say what was done with an extension's skills. A folder that was left as it is was meant to be, so only an answer
    where nothing else happened is no success."""
    if answer.get('done') or answer.get('removed'):
        refresh_catalogue(args)
    if args.json:
        print(json.dumps(told(answer), indent=1, sort_keys=True))
    else:
        home = str(Path.home())
        for said, key in (('Installed in', 'done'), ('Already in', 'current'), ('Removed', 'removed')):
            for folder in answer.get(key) or []:
                print(forge_skills._plain(f'{said} {forge_skills.short(str(folder), home)}'))
        for folder, why in answer['skipped']:
            print(forge_skills._plain(f'{forge_skills.short(str(folder), home)} {why}'))
        if not any(answer.values()):
            print(f'No skill of {args.extension} is installed.')
    return 1 if answer['skipped'] and not any(v for k, v in answer.items() if k != 'skipped') else 0


def extension_update(args) -> int:
    sources = [forge_extension_skills.read_source(folder) for folder in args.folders or []]
    as_shown(args, sources)
    extension_done(args, forge_extension_skills.update(args.extension, sources, repo=args.in_repo))
    return 0   # a copy that stays as somebody changed it is no failure of an update


def extension_remove(args) -> int:
    if not args.json and not args.yes and interactive() and not ask_yes(f'Remove the skills of {args.extension}?'):
        print('Nothing removed.')
        return 1
    return extension_done(args, forge_extension_skills.remove(args.extension, force=args.force, ask=asker(args),
                                                              repo=args.in_repo))


def of_extension(args, act) -> int:
    """Run act for an extension's skills, and say what went wrong as every forge skills command does."""
    try:
        return act(args)
    except (forge_market.MarketError, OSError) as exc:
        say_err(str(exc))
        return 1


def cmd_install(args) -> int:
    if not named(args):
        return 2
    if args.extension:
        return of_extension(args, extension_install)
    try:
        plan = forge_market.plan_install(args.name, args.harness or None)
    except forge_market.MarketError as exc:
        say_err(str(exc))
        return 1
    entry = plan['entry']
    if args.json and args.dry_run:
        print(json.dumps(plan_json(plan), indent=1, sort_keys=True))
        return 0
    if not args.json:
        print('\n'.join(plan_lines(plan)))
        if kept_note(plan['index']):
            print(forge_skills._plain(f'  note     {kept_note(plan["index"])}'))
    if args.dry_run:
        return 0
    if not args.json and not args.yes and interactive() and not ask_yes('Install?', default=True):
        print('Nothing installed.')
        return 1
    current = [t for t in plan['targets'] if t['holder'] == 'ours' and t['detail'].get('commit') == entry['commit']
               and not args.force]
    plan = dict(plan, targets=[t for t in plan['targets'] if t not in current])
    try:
        result = forge_market.install(plan, force=args.force, ask=asker(args))
    except (forge_market.MarketError, OSError) as exc:
        say_err(f'nothing was installed: {exc}')
        return 1
    catalogue = refresh_catalogue(args) if result['done'] else forge_skills.load()
    if args.json:
        print(json.dumps(dict(plan_json(plan), done=[str(f) for f in result['done']],
                              current=[str(t['folder']) for t in current],
                              skipped=[{'folder': str(f), 'why': w} for f, w in result['skipped']]),
                         indent=1, sort_keys=True))
        return 1 if result['skipped'] else 0
    home = str(Path.home())
    for folder, why in result['skipped']:
        print(forge_skills._plain(f'{forge_skills.short(str(folder), home)} {why}'))
    if result['done']:
        served = sorted({h for t in plan['targets'] if t['folder'] in result['done'] for h in t['for']},
                        key=forge_market.ORDER.index)
        print(f'Installed {entry["name"]} {forge_market.version_text(entry)} for {", ".join(served)}.')
    elif current and not result['skipped']:
        print(f'{entry["name"]} {forge_market.version_text(entry)} is already installed there.')
    line = catalogue_line(catalogue, entry['name'])
    if line:
        print(forge_skills._plain(line))
    return 1 if result['skipped'] else 0


def cmd_update(args) -> int:
    if not named(args):
        return 2
    if args.extension:
        return of_extension(args, extension_update)
    copies = forge_market.installed(names=set(args.names) if args.names else None)
    if not copies:
        if args.json:
            print(json.dumps({'skills': []}))
        elif args.names:
            say_err(f'no skill from the marketplace named {", ".join(args.names)} is installed')
        else:
            print('No skills from the marketplace are installed (forge skills search lists what it offers).')
        return 1 if args.names else 0
    try:
        rows = forge_market.update(args.names or None, force=args.force, ask=asker(args), check_only=args.check)
    except forge_market.MarketError as exc:
        say_err(str(exc))
        return 1
    if any(r['status'] in ('updated', 'partial') for r in rows):
        refresh_catalogue(args)
    if args.json:
        print(json.dumps({'skills': rows}, indent=1, sort_keys=True, default=str))
    else:
        home = str(Path.home())
        text = {'current': 'up to date', 'would-update': 'has a newer version: forge skills update installs it',
                'updated': 'updated', 'partial': 'updated where it was unchanged', 'kept': 'kept', 'failed': 'not updated'}
        for row in rows:
            moved = f'{row["from"]} -> {row["to"]}' if row['to'] else row['from']
            print(forge_skills._plain(f'{row["name"]}  {moved}  {text[row["status"]]}'
                                      + (f': {row["note"]}' if row['note'] else '')))
            for folder, why in row['skipped']:
                print(forge_skills._plain(f'  {forge_skills.short(folder, home)} {why}'))
    return 1 if any(r['status'] in ('failed', 'partial') or r['skipped'] for r in rows) else 0


def cmd_remove(args) -> int:
    if not named(args):
        return 2
    if args.extension:
        return of_extension(args, extension_remove)
    copies = forge_market.installed(names={args.name})
    if args.harness:
        unknown = [h for h in args.harness if h not in forge_skills.HARNESSES]
        if unknown:
            say_err(f'unknown harness {", ".join(unknown)} ({", ".join(forge_skills.HARNESSES)})')
            return 2
        copies = [c for c in copies if set(c['readers']) & set(args.harness)]
    home = str(Path.home())
    if copies and not args.json and not args.yes and interactive():
        where = ', '.join(forge_skills.short(str(c['folder']), home) for c in copies)
        if not ask_yes(forge_skills._plain(f'Remove {args.name} ({where})?')):
            print('Nothing removed.')
            return 1
    result = forge_market.remove(args.name, args.harness or None, force=args.force, ask=asker(args))
    if result['removed']:
        refresh_catalogue(args)
    if args.json:
        print(json.dumps(dict(result, skipped=[{'folder': f, 'why': w} for f, w in result['skipped']]),
                         indent=1, sort_keys=True))
        return 0 if result['removed'] else 1
    for folder in result['removed']:
        print(forge_skills._plain(f'Removed {forge_skills.short(folder, home)}'))
    for folder, why in result['skipped']:
        print(forge_skills._plain(f'{forge_skills.short(folder, home)} {why}'))
    for folder in result['hand']:
        print(forge_skills._plain(f'{forge_skills.short(folder, home)} was not installed from the marketplace: '
                                  'left as it is (delete it yourself if you mean to)'))
    if result['lost']:
        print(f'{", ".join(result["lost"])} read the same folder, so they no longer load {args.name} either.')
    if not (result['removed'] or result['skipped'] or result['hand']):
        say_err(f'no skill named {args.name} from the marketplace is installed'
                + (f' where {", ".join(args.harness)} loads skills' if args.harness else ''))
    return 0 if result['removed'] else 1


def cmd_notice(_args) -> int:
    try:
        line = forge_market.notice()
    except Exception:  # noqa: BLE001 - never let the notice change a run's outcome
        line = None
    if line:
        print(line)
    return 0


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else list(argv)
    if argv[:1] == ['notice']:   # what the runners call when a run ends (forge-metrics.sh); not in the help
        return cmd_notice(None)
    parser = argparse.ArgumentParser(prog='forge skills', description=__doc__.split('\n\n')[0],
                                     formatter_class=argparse.RawDescriptionHelpFormatter,
                                     epilog='\n\n'.join(__doc__.split('\n\n')[1:]))
    sub = parser.add_subparsers(dest='command', metavar='COMMAND')

    def common(p):
        p.add_argument('--repo', help='the repository whose own skills folders count (default: the one you are in)')
        p.add_argument('--no-project', action='store_true', help="leave the repository's own skills folders out")
        p.add_argument('--as-saved', action='store_true',
                       help='the project folders the saved catalogue covers unless --repo is given; scans again when a skill or a harness changed')
        return p

    def brought(p, folders=True):
        p.add_argument('--extension', metavar='ID', help='the skills that this extension of the dashboard app brings')
        p.add_argument('--in-repo', metavar='ROOT', help="with --extension: in this repository's own skills folders")
        if folders:
            p.add_argument('--from', metavar='FOLDER', action='append', dest='folders',
                           help='with --extension: the folder of one of its skills (repeatable)')
            p.add_argument('--expect', metavar='DIGEST', help='with --extension: refuse skills that are not the ones a dry run showed')
        return p

    p = common(sub.add_parser('scan', help='rebuild the catalogue and print it'))
    p.add_argument('--json', action='store_true', help='print the catalogue as JSON')
    p.add_argument('--quiet', action='store_true', help='one line instead of the table')
    p.set_defaults(func=cmd_scan)
    p = common(sub.add_parser('list', help='the catalogue: every skill and the harnesses that load it'))
    p.add_argument('--harness', metavar='H', help='only what harness H loads, under the names it uses')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_list)
    p = common(sub.add_parser('show', help='one skill in detail'))
    p.add_argument('name', help='the skill: its name, the name one harness calls it, or its id (name#hash)')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_show)
    p = common(sub.add_parser('doctor', help='catalogue age, skills no harness loads, broken links, clashes'))
    p.set_defaults(func=cmd_doctor)
    p = sub.add_parser('search', help='what the marketplace offers')
    p.add_argument('terms', nargs='*', metavar='TERM', help='words to look for in names, descriptions, tags and repositories')
    p.add_argument('--harness', metavar='H', help='only skills listed for harness H')
    p.add_argument('--refresh', action='store_true', help='read the index now, not the copy cached for an hour')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_search)
    p = brought(common(sub.add_parser('install', help='install a skill from the marketplace, at its pinned commit')))
    p.add_argument('name', nargs='?', help='the skill, as forge skills search names it')
    p.add_argument('--harness', metavar='H', action='append', choices=forge_skills.HARNESSES,
                   help='install for H (repeatable); default: every harness the skill is for that is on PATH')
    p.add_argument('--dry-run', action='store_true', help='show the source, version, license and folders; install nothing')
    p.add_argument('--yes', action='store_true', help='do not ask before installing')
    p.add_argument('--force', action='store_true', help='replace a folder installed by hand or changed since, without asking')
    p.add_argument('--json', action='store_true', help='print the outcome as JSON (asks nothing)')
    p.set_defaults(func=cmd_install)
    p = brought(common(sub.add_parser('update', help='bring marketplace skills to the versions the index pins')))
    p.add_argument('names', nargs='*', metavar='NAME', help='only these skills (default: every one installed)')
    p.add_argument('--check', action='store_true', help='only say which skills have a newer version')
    p.add_argument('--force', action='store_true', help='replace copies changed since they were installed, without asking')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_update)
    p = brought(common(sub.add_parser('remove', help='remove a skill installed from the marketplace')), folders=False)
    p.add_argument('name', nargs='?')
    p.add_argument('--harness', metavar='H', action='append',
                   help='only the copies in folders H reads (other harnesses reading them lose it too)')
    p.add_argument('--yes', action='store_true', help='do not ask before removing')
    p.add_argument('--force', action='store_true', help='also remove copies changed since they were installed')
    p.add_argument('--json', action='store_true')
    p.set_defaults(func=cmd_remove)
    args = parser.parse_args(argv)
    if not getattr(args, 'func', None):
        parser.print_help(sys.stderr)
        return 2
    return args.func(args)


if __name__ == '__main__':
    sys.exit(main())
