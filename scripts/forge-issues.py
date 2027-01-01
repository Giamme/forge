#!/usr/bin/env python3
"""forge issues <run>: file the review findings a run left open as GitHub issues, with plain `gh`.

A run can end with findings nobody will act on: CONFIRMED findings `--qa-threshold` tolerated
(`tasks/<id>/known_issues.md`), PLAUSIBLE findings in a passed task's `qa.last` (with
`--include-plausible`), and whatever a whole-run review left open. This drafts one issue per
finding (or per task/run with `--group`) and creates them only with `--apply`. Findings that were kept to
file with one draft, the same title and text (`forge findings to-file`, a triage's issue), are one issue.

A whole-run review whose integration branch has moved is marked outdated: its findings stay
listed (a later merge may have fixed only some of them) and the issue names the tasks that
merged after it. CONFIRMED findings under `## Accepted by a human despite the reviewer's`
heading are origin `accepted` — a person accepted that verdict — not `tolerated`. A grouped
issue repeats every distinct acceptance in the group, and the outdated-review sentence of
every review in it, not only the first finding's.

<run> is a plan dir, a task dir, a review dir (`<plan>/final-review`), known_issues.md or qa.last.
Tasks that did not pass are skipped: their findings still block them.

Each issue carries a hidden `<!-- forge:finding fp=... -->` marker. The fingerprint is the one
gh-proman computes, and both tools skip a finding either of them already filed, in any state.
When the gh-proman skill is configured for the repository, prefer `gh-proman findings`: it also
adds the issues to the team's project board with a priority. This command is the fallback.

A finding a run's finding sweep (`run --sweep`) fixed stays listed, with `swept` = {task, finding} (null
otherwise), and is never drafted: the sweep task that merged and whose reviewer marked it FIXED is its record.
One the sweep did not fix is drafted as before.

--json lists every finding in `findings` (fp, severity, origin, plan, task, text, `filed`, `review`, `swept`, ...), and
`online`: true when GitHub was asked for the filed state. --offline never runs `gh` (no filed state, publication of
commits judged from local refs only), and neither does a repository with no GitHub name; both list with `online` false. --only FP[,FP] keeps those
fingerprints. --title T makes one issue of all that is drafted, with that title.
--all-runs reads <run> as a repository (or a plan dir naming one) and collects every run of that
repository, whichever checkout started it (the main working tree, a linked worktree, one that is removed), the newest
plan winning for a finding present in several. --to-file keeps only the findings whose record status is `to-file`. A caller filing an explicit selection
passes `--max-issues <len(selection)>`; the default is 10.

--dismiss FP[,FP] / --undismiss FP[,FP] (repeatable, with an optional --reason TEXT of at most 500 characters) mark
findings that need no work, or take the mark back, then exit; they need no network and accept a fingerprint that
matches no current finding. A dismissed finding stays in `findings` with `dismissed` = {at, reason} (null otherwise)
and is left out of the drafts unless --include-dismissed is given. The marks live outside the repository, in
`${XDG_STATE_HOME:-~/.local/state}/forge/findings/<repo_key>.json` (an empty or relative XDG_STATE_HOME counts as
unset); the store directory and file must not be symlinks, and the file must be a regular one. The repository they
belong to is the one <run> resolves to (its identity, shared by every checkout of it); --repo does not change it.
The marks are written to the finding record `<identity key>.record.json` (forge_findings.store): --dismiss sets
status `dismissed`, --undismiss `open`. The old `<checkout key>.json` stores are read, never written. Every finding in
`findings` carries `record` (its record entry, or null) and `status` (open, to-file, filed, fixed, dismissed,
duplicate, swept); a finding that is filed, fixed or a duplicate is never drafted, and --apply records `filed`
with the issue url. A `to-file` record's draft title replaces the generated one and its body follows under Notes.
A repository with no GitHub origin lists with fingerprints computed from an empty slug (and a warning); --apply
still needs a slug (--repo).

A run in several repositories is listed, filed and marked in each of them: a finding belongs to the one that its file is
in, with that one's issues, record and lock. --json then has the lists of all of them, each entry with its `repo` (its name
in the run), and `repos` [{name, repo, online}]. --repo files all of them in the one that it names.

The repository is the run's own, whatever form <run> takes: a file or task dir resolves to its plan dir and that plan's
`repo` file, a solo run dir to its own `repo` file, and --all-runs to the repository it names. Listing, filing and
(un)dismissing all resolve it the same way, so a mark lands in the store a later listing of the run reads. Only a run
that records no repository falls back to the current directory, and the output says so (`warnings`).

Two processes must not file for one repository at once, or both see a fingerprint as unfiled and create it. --apply
holds `<repo_key>.lock` (next to the store, `flock`) from the `gh issue list` lookup to the last `gh issue create`,
and each --dismiss/--undismiss holds it around its read-modify-write. A busy lock is retried for 10 s. Listing
without --apply takes no lock.

With the `findings` decision-model gate on or in shadow (`forge decide gate findings`; ready per `forge-jev.py status
--json`), the findings left to file are sent to `forge-jev.py findings`, once per plan with `--run-dir <plan>`, and each
finding entry and draft carries `gate` = {mode, duplicate_of, concrete, preselect, reason}. A PLAUSIBLE finding that
reads as a preference (`concrete` below `findings_concrete`) has `preselect` false and the reason; every other finding
has it true, and CONFIRMED is never deselected. In `on`, a finding that restates an open issue in other words
(`dup_p` >= `findings_dup`) leaves the drafts for `comments` [{issue, finding, fp}]; --apply posts each with
`gh issue comment <url> --body-file`, carrying the finding and its `forge:finding` marker, and records a receipt
`{fp: {issue, at}}` in `<repo_key>.comments.json` next to the dismissal store (written under the same lock). A comment's
marker is invisible to the issue-body index, so receipts are honoured with the gate on or off: a finding with one is
never drafted, filed or commented again, and shows `commented` = {issue, at}. Shadow adds the same fields and changes
nothing; off or not ready adds none and runs no model request.

Exit codes: 0 ok, 2 usage, `gh` or dismissal store error, 3 busy (another filing or dismissal holds the lock).
"""
from __future__ import annotations

import argparse
import contextlib
import hashlib
import importlib.util
import json
import math
import os
import re
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import forge_posix  # noqa: E402
import forge_repos  # noqa: E402
import forge_utf8  # noqa: E402
from forge_registry import repo_key  # noqa: E402
import forge_identity  # noqa: E402
from forge_findings import status as record_status  # noqa: E402
from forge_findings import store as record_store  # noqa: E402

FINDING_RE = re.compile(r"^\s*[-*]\s*\[(P[0-3])\]\s*\[(CONFIRMED|PLAUSIBLE)\]\s*(\S.*?)\s+[—–]+\s+(.+?)\s*$", re.M)
# gh-proman writes `gh-proman:finding`, this command `forge:finding`; the fingerprints match.
FP_MARK_RE = re.compile(r"<!-- (?:gh-proman|forge):finding fp=([0-9a-f]{12})")
DONE = {"PASS", "MERGED"}
SEVERITIES = ["P0", "P1", "P2", "P3"]
FP_RE = re.compile(r"[0-9a-f]{12}")
LOCK_WAIT = 10.0  # seconds a busy repository lock is retried before `forge issues` gives up (exit 3)
LOCK_POLL = 0.1
REASON_MAX = 500
STORE_MAX = 4 << 20  # a dismissal store is a few hundred bytes per finding; anything bigger is not one

TEXT = {
    "en": {
        "plausible": "To verify: ",
        "tolerated": "Forge review finding left open: it was below the blocking threshold {threshold}, so the "
                     "work was merged without fixing it.",
        "accepted": "A person accepted the work over the reviewer's {status} verdict, so it was merged without fixing it.",
        "accepted_reason": "Reason: {reason}",
        "review": "Forge whole-run review finding left open: check whether it was already fixed before working on it.",
        "outdated": "The review is outdated: {n} {tasks} merged into the integration branch after it{ids}, "
                    "so check whether they fixed it first.",
        "plausible_ctx": "PLAUSIBLE forge review finding (low confidence): verify it before fixing. If it turns out "
                         "to be wrong, close the issue saying why.",
        "group": "Forge review findings left open in run `{plan}` ({n}).",
        "group_runs": "Forge review findings left open in the runs {plans} ({n}).",
        "group_title": "Non-blocking forge findings: {scope}",
        "group_title_accepted": "Accepted forge findings: {scope}",
        "origin": "Origin: forge `{plan}`, task `{task}`, severity {severity}, reviewed by `{reviewer}`{commit}.",
        "headings": ["Context", "Finding", "Tasks", "Closing criteria", "References"],
        "tasks": ["Reproduce the described case", "Fix it", "Add a regression test that fails before the fix"],
        "tasks_plausible": ["Check whether the problem is real (reproduce or refute it)",
                            "If real: fix it and add a regression test"],
        "closing": ["The described case no longer reproduces"],
        "closing_plausible": ["The problem is fixed, or refuted with the reasoning in a comment"],
        "code": "Code",
        "unpublished": "(commit not pushed to GitHub yet)",
        "duplicate_comment": "A forge review finding that looks like this issue, in other words:",
        "notes": "Notes",
    },
    "it": {
        "plausible": "Da verificare: ",
        "tolerated": "Segnalazione della review di forge rimasta aperta: era sotto la soglia bloccante {threshold}, "
                     "quindi il lavoro è stato integrato senza correggerla.",
        "accepted": "Una persona ha accettato il lavoro nonostante il verdetto {status} del revisore, quindi è "
                    "stato integrato senza correggerlo.",
        "accepted_reason": "Motivo: {reason}",
        "review": "Segnalazione della review complessiva di forge rimasta aperta: verificare se è già stata "
                  "corretta prima di lavorarci.",
        "outdated": "La review è obsoleta: {n} {tasks} nel branch di integrazione dopo di essa{ids}, quindi "
                    "verifica prima se l'hanno già corretta.",
        "plausible_ctx": "Segnalazione PLAUSIBILE della review di forge (confidenza bassa): va verificata prima di "
                         "correggere. Se risulta infondata, chiudi l'issue spiegando perché.",
        "group": "Segnalazioni della review di forge rimaste aperte nel run `{plan}` ({n}).",
        "group_runs": "Segnalazioni della review di forge rimaste aperte nei run {plans} ({n}).",
        "group_title": "Segnalazioni forge non bloccanti: {scope}",
        "group_title_accepted": "Segnalazioni forge accettate: {scope}",
        "origin": "Origine: forge `{plan}`, task `{task}`, gravità {severity}, review di `{reviewer}`{commit}.",
        "headings": ["Contesto", "Segnalazione", "Attività", "Criteri di chiusura", "Riferimenti"],
        "tasks": ["Riprodurre il caso descritto", "Correggere",
                  "Aggiungere un test di regressione che fallisce prima della correzione"],
        "tasks_plausible": ["Verificare se il problema è reale (riprodurlo o smentirlo)",
                            "Se reale: correggere e aggiungere un test di regressione"],
        "closing": ["Il caso descritto non si riproduce più"],
        "closing_plausible": ["Il problema è corretto, oppure smentito con motivazione in un commento"],
        "code": "Codice",
        "unpublished": "(commit non ancora pubblicato su GitHub)",
        "duplicate_comment": "Una segnalazione della review di forge che sembra questa issue, con altre parole:",
        "notes": "Note",
    },
}


class Fail(Exception):
    pass


class Busy(Fail):
    """The repository lock is held by another filing or dismissal (exit 3, not 2)."""


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def run(cmd, cwd=None, stdin=None, check=True, extra_env=None):
    env = dict(os.environ, LC_ALL="C", GH_PROMPT_DISABLED="1", GH_NO_UPDATE_NOTIFIER="1", **(extra_env or {}))
    try:
        res = subprocess.run(cmd, cwd=cwd, input=stdin, capture_output=True, text=True, env=env, timeout=120)
    except FileNotFoundError:
        raise Fail(f"{cmd[0]} is not installed")
    if check and res.returncode != 0:
        raise Fail(f"{' '.join(cmd[:3])} failed: {(res.stderr or res.stdout).strip()[:400]}")
    return res


# ---------------------------------------------------------------------------------------------- collect

def clean_markdown(text):
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    return re.sub(r"(\*\*|__|`)", "", text).strip()


def parse_findings(text):
    out = []
    for m in FINDING_RE.finditer(text or ""):
        said = contract().split_facts(m.group(4))[0].rstrip()  # #119: the facts suffix is no part of the title
        loc = m.group(3).strip()
        link = re.fullmatch(r"\[([^\]]+)\]\([^)]*\)", loc)
        loc = (link.group(1) if link else loc).strip("` ")
        # `path:12`, `path:12-14`, `path:12:3`; else a path with more after its first line (a list
        # `:442,674`, a range then a note): the path runs to its first `:<digit>`, the line is that number.
        lm = re.match(r"(.+?):(\d+)(?:[-:]\d+)?$", loc) or re.match(r"([^\s,;()]+?):(\d+)(?=[-:,;\s(]|$)", loc)
        out.append({"severity": m.group(1), "confidence": m.group(2), "file": lm.group(1) if lm else loc,
                    "line": int(lm.group(2)) if lm else None, "text": clean_markdown(said),
                    "raw": f"[{m.group(1)}][{m.group(2)}] {loc} — {said.strip()}"})
    return out


_contract = None


def contract():
    """forge-contract.py, loaded by path: its file name is not importable."""
    global _contract
    if _contract is None:
        spec = importlib.util.spec_from_file_location("forge_contract", Path(__file__).resolve().parent / "forge-contract.py")
        _contract = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(_contract)
    return _contract


_LOCATION_RE = re.compile(r"([^\s:`()\[\]]+):(\d+)(?:[-:]\d+)?")
_BULLET_RE = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s*")


def parse_known(text):
    """Findings of a known_issues.md as the gate's tolerated blocks, in whatever form the reviewer wrote them."""
    out = []
    for block in contract().parse_findings(text or ""):
        if block.status not in ("CONFIRMED", "DECISION") or block.severity is None:
            continue
        first = block.text.splitlines()[0]
        # Only the block's own first line: a nested bullet under it is another finding, not this one.
        canonical = parse_findings(first) if block.status == "CONFIRMED" else []
        if canonical:
            out.append(canonical[0])
            continue
        body = _BULLET_RE.sub("", contract().split_facts(first)[0], count=1)
        lm = _LOCATION_RE.search(body)
        if lm:
            file, line = lm.group(1).strip("`*"), int(lm.group(2))
            rest = body[lm.end():]
        else:
            file, line = (body.split() or ["?"])[0].strip("`*:"), None
            rest = body[len(body.split()[0]):] if body.split() else ""
        rest = clean_markdown(rest).strip(" \t—–-:`*")
        sev = f"P{block.severity}"
        loc = f"{file}:{line}" if line else file
        out.append({"severity": sev, "confidence": "CONFIRMED", "file": file, "line": line,
                    "text": rest or clean_markdown(body), "raw": f"[{sev}][CONFIRMED] {loc} — {rest}",
                    # The reviewer left it for the person who asked: `forge issues` files it, no sweep fixes it.
                    **({"decision": True} if block.status == "DECISION" else {})})
    return out


def effective_threshold(task_dir, plan_dir):
    """The blocking threshold a task ran under: its own qa_threshold, else the plan's, else P2; `none` reads P3."""
    for d in (task_dir, plan_dir):
        value = read(d / "qa_threshold").strip().upper() if d else ""
        if value == "NONE":
            return "P3"
        if value in SEVERITIES:
            return value
    return "P2"


def reviewer_spec(task_dir: Path):
    kv = dict(line.split("=", 1) for line in read(task_dir / "qa.resolved").splitlines() if "=" in line)
    return ":".join(x for x in (kv.get("alias"), kv.get("effort"), kv.get("harness")) if x) or "?"


# `final-review-<epoch>-<pid>` or `integrate-<epoch>-<pid>`. `at` is that whole-second epoch.
_REVIEW_KIND = re.compile(r"(final-review|integrate)-([0-9]+)-([0-9]+)\Z")
# What `git rev-parse` writes for a commit: sha1 (40) or sha256 (64), lowercase hex.
_COMMIT = re.compile(r"(?:[0-9a-f]{40}|[0-9a-f]{64})\Z")
# accept appends the reviewer's reply under this heading; findings before it were threshold-tolerated.
_ACCEPTED_HEADING = re.compile(
    r"^## Accepted by a human despite (?:the reviewer's(?:\s+(\S+))?\s+verdict"
    r"|forge's FAIL \(.*\))\s*$", re.M)


def _epoch(text):
    if len(text) > 15:
        return None
    try:
        at = float(text)
    except (ValueError, OverflowError):
        return None
    return at if math.isfinite(at) else None


def review_clock(review_dir: Path):
    """(source, at) of a whole-run review directory.

    `final-review-<epoch>-<pid>` is source `review`. `integrate-<epoch>-<pid>/final-review` is
    source `integrate`, and `at` is the epoch in the integrate directory's name. A directory
    literally named `final-review` with no such parent is a review whose clock is unknown.
    """
    review_dir = Path(review_dir).resolve()
    if review_dir.name == "final-review":
        match = _REVIEW_KIND.fullmatch(review_dir.parent.name)
        if match and match.group(1) == "integrate":
            return "integrate", _epoch(match.group(2))
        return "review", None
    match = _REVIEW_KIND.fullmatch(review_dir.name)
    if match and match.group(1) == "final-review":
        return "review", _epoch(match.group(2))
    return "review", None


def review_relname(plan_dir, review_dir: Path):
    """The review directory's path relative to the plan, posix, after resolving links."""
    review_dir = Path(review_dir).resolve()
    if plan_dir:
        try:
            return review_dir.relative_to(Path(plan_dir).resolve()).as_posix()
        except ValueError:
            pass
    return review_dir.name


def _meta_fields(review_dir: Path):
    fields = {}
    for line in read(review_dir / "review.meta").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip():
            fields[key.strip()] = value.strip()
    return fields


def _known_integration(meta):
    """The `integration=` commit, or None when it is missing or not a commit object name.

    A malformed value is not the commit the review judged, so freshness uses the next rule.
    """
    value = meta.get("integration") or None
    if not value:
        return None
    return value if _COMMIT.fullmatch(value) else None


def _task_id_ok(name: str) -> bool:
    """True for a task id the scheduler and the UI reader both accept.

    Empty, `.`, `..`, a slash, a NUL or U+FFFD are not ids. An id may start with `_`.
    """
    return bool(name) and name not in (".", "..") and "/" not in name and "\0" not in name and "\ufffd" not in name


def _listed_task_ids(plan_dir: Path):
    """Task ids from tasks.tsv, in file order.

    Only those rows are tasks: `tasks/` also holds forge's own directories (for example
    `tasks/_integration`), which are not tasks unless a row lists them. A row needs seven
    columns, the same minimum the UI reader requires. The first of a duplicate id wins.
    """
    found, seen = [], set()
    for line in read(Path(plan_dir) / "tasks.tsv").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        parts = line.split("\t")
        if len(parts) < 7:
            continue
        ident = parts[0]
        if not _task_id_ok(ident) or ident in seen:
            continue
        seen.add(ident)
        found.append(ident)
    return found


def _task_merges(plan_dir: Path):
    """(id, mtime) of every listed task's `merged` marker, oldest merge first, then id.

    The ids are `_listed_task_ids`: a listed `_fix` counts, and an unlisted `tasks/_integration`
    does not. This is the set whose merge times the UI uses for `merged_since`.
    """
    root = Path(plan_dir) / "tasks"
    pairs = []
    for ident in _listed_task_ids(plan_dir):
        marker = root / ident / "merged"
        try:
            if marker.is_file():
                pairs.append((ident, marker.stat().st_mtime))
        except OSError:
            continue
    pairs.sort(key=lambda item: (item[1], item[0]))
    return pairs


def _first_line(path: Path):
    text = read(path)
    return text.splitlines()[0].strip() if text else ""


def review_freshness(accepted, integration, tip, source, at, merges, verdict):
    """(outdated, merged_since) for one final review. Same rule as forge-ui's FinalReviewSummary.

    Null when the review has no verdict or the plan has no `accepted.integration`. Otherwise the
    first rule that applies: a known `integration` commit, else `tip` when `source` is `review`,
    else (an older integrate review) any task merged after `at`. A merge counts when its marker
    mtime is `>= at + 1`. `merged_since` is those ids, oldest first, and is empty unless the
    review is outdated.
    """
    later = []
    if at is not None:
        later = [item for item in merges if item[1] is not None and item[1] >= at + 1]
        later.sort(key=lambda item: (item[1], item[0]))
    ids = [task_id for task_id, _merged_at in later]
    if not verdict or not accepted:
        return None, []
    if integration:
        moved = integration != accepted
    elif source == "review":
        moved = tip != accepted
    else:
        moved = bool(ids)
    return (True, ids) if moved else (False, [])


def review_outdated(plan_dir, review_dir):
    """(outdated, merged_since) for the whole-run review directory `review_dir` in `plan_dir`. Of a run in several
    repositories the accepted commit of each counts, so the review is outdated once one of them has moved."""
    if not plan_dir or not review_dir:
        return None, []
    review_dir = Path(review_dir)
    meta = _meta_fields(review_dir)
    source, at = review_clock(review_dir)
    verdict = (_first_line(review_dir / "verdict").split() or [""])[0]
    accepted, integration = _first_line(Path(plan_dir) / "accepted.integration"), _known_integration(meta)
    if forge_repos.several(plan_dir):
        accepted, integration = forge_repos.reviewed(plan_dir, meta)
    return review_freshness(accepted, integration, meta.get("tip") or None, source, at, _task_merges(plan_dir), verdict)


def review_stamp(plan_dir, review_dir):
    """The `review` object a whole-run finding carries, or None when there is no review directory."""
    if not review_dir:
        return None
    outdated, merged_since = review_outdated(plan_dir, review_dir)
    return {"name": review_relname(plan_dir, review_dir), "outdated": outdated, "merged_since": merged_since}


def acceptance_of(task_dir):
    """(status, reason) recorded in `accepted.by`.

    Key=value (`status`, `reason`, …) is the current record. Free text, which older runs wrote,
    is a reason and no status. `reason` is cut to REASON_MAX characters.
    """
    if not task_dir:
        return "", ""
    raw = read(Path(task_dir) / "accepted.by")
    if not raw:
        return "", ""
    fields = {}
    for line in raw.splitlines():
        if not line.strip():
            continue
        if "=" not in line:
            return "", raw[:REASON_MAX]
        key, value = line.split("=", 1)
        key = key.strip()
        if not key or re.search(r"\s", key):
            return "", raw[:REASON_MAX]
        fields[key] = value.strip()
    if not fields:
        return "", raw[:REASON_MAX]
    return fields.get("status", ""), fields.get("reason", "")[:REASON_MAX]


def known_findings(text, task_dir, meta):
    """CONFIRMED findings of a task's known_issues.md, split at the acceptance heading.

    Findings before `## Accepted by a human despite the reviewer's <status> verdict` stay
    `tolerated`. Findings after it are `accepted`. The heading's status is used only when
    `accepted.by` does not record one.
    """
    text = text or ""
    match = _ACCEPTED_HEADING.search(text)
    before, after = (text[:match.start()], text[match.end():]) if match else (text, "")
    found = [{**f, **meta, "origin": "tolerated", "review": None}
             for f in parse_known(before) if f["confidence"] == "CONFIRMED"]
    if match:
        file_status, reason = acceptance_of(task_dir)
        status = file_status or match.group(1) or "UNKNOWN"
        found += [{**f, **meta, "origin": "accepted", "review": None,
                   "accepted_status": status, "accepted_reason": reason}
                  for f in parse_known(after) if f["confidence"] == "CONFIRMED"]
    return found


def task_findings(task_dir: Path, plan_dir, include_plausible, reviewers, review=None):
    """`review` True: task_dir is a whole-run review dir (it may hold a known_issues.md when a threshold applied)."""
    status = (read(task_dir / "status").split() or [""])[0]
    results = {}
    if plan_dir and (plan_dir / "results.tsv").is_file():
        for line in read(plan_dir / "results.tsv").splitlines():
            cols = line.split("\t")
            if len(cols) >= 2:
                results[cols[0]] = cols[1]
    task = task_dir.name
    state = results.get(task, status)
    meta = {"task": task, "commit": read(task_dir / "merged") or read(task_dir / "reviewed.commit"),
            "reviewer": reviewers.get(task) or reviewer_spec(task_dir)}
    whole_run = review is True
    if review is None:
        review = not status and task not in results and not (task_dir / "known_issues.md").exists()
    if review:
        # A review with no task behind it (whole-run review): everything it found is still open.
        stamp = review_stamp(plan_dir, task_dir) if whole_run else None
        found = [{**f, **meta, "task": None if whole_run else task,
                  "origin": "review" if f["confidence"] == "CONFIRMED" else "plausible",
                  "threshold": "-", "review": stamp}
                 for f in parse_findings(read(task_dir / "qa.last"))
                 if f["confidence"] == "CONFIRMED" or include_plausible]
        return found, None
    solo = plan_dir is None and not state and (task_dir / "known_issues.md").is_file()
    if state not in DONE and status not in DONE and not solo:
        return [], f"{task}: status {state or 'unknown'}, its findings still block it"
    threshold = effective_threshold(task_dir, plan_dir)
    meta["threshold"] = threshold
    found = known_findings(read(task_dir / "known_issues.md"), task_dir, meta)
    if include_plausible:
        found += [{**f, **meta, "origin": "plausible", "review": None}
                  for f in parse_findings(read(task_dir / "qa.last")) if f["confidence"] == "PLAUSIBLE"]
    return found, None


def mtime(path: Path):
    try:
        return path.stat().st_mtime
    except OSError:
        return 0.0


def whole_run_review(plan_dir: Path):
    """The plan's canonical latest whole-run review dir, or None.

    `review` publishes `<plan>/final-review` (a link to the newest `final-review-<epoch>-<pid>/`), and
    `integrate --final-review` writes `integrate-*/final-review/` without touching it unless it publishes.
    Any other final-review-* dir is superseded.
    """
    def usable(d):
        return d if (d / "qa.last").is_file() else None
    link = (plan_dir / "final-review").resolve() if (plan_dir / "final-review").is_dir() else None
    published = usable(link) if link else None
    # A published review without qa.last (infra stop, dispatch start failure) is still the latest attempt:
    # an integrate review must beat its own mtime, and nothing older may stand in for it.
    stamp = (mtime(published / "qa.last") if published else
             max(mtime(link / "qa.input"), mtime(link)) if link else None)
    newest = None
    for d in plan_dir.glob("integrate-*/final-review"):
        d = d.resolve()
        if usable(d) and (newest is None or mtime(d / "qa.last") > mtime(newest / "qa.last")):
            newest = d
    if newest and (stamp is None or (newest != link and mtime(newest / "qa.last") > stamp)):
        return newest
    return published


def collect_plan(plan_dir: Path, include_plausible):
    tasks = sorted(d for d in (plan_dir / "tasks").iterdir() if d.is_dir() and not d.name.startswith("_"))
    reviewers = {}
    if (plan_dir / "tasks.tsv").is_file():
        for line in read(plan_dir / "tasks.tsv").splitlines():
            cols = line.split("\t")
            if len(cols) >= 6 and not line.startswith("#"):
                reviewers[cols[0]] = cols[5]
    found, notes = [], []
    for task_dir in tasks:
        items, note = task_findings(task_dir, plan_dir, include_plausible, reviewers)
        found += items
        if note:
            notes.append(note)
    review = whole_run_review(plan_dir)
    if review:
        items, _ = task_findings(review, plan_dir, include_plausible, {}, review=True)
        found += [{**f, "task": None} for f in items]
    # What an adopted range kept (`adopt`), read as an accepted task's are: its known_issues.md holds what fell
    # below the threshold and, under `--approved`, the findings a person kept. Its review never goes stale.
    for row in read(plan_dir / "adoptions.tsv").splitlines() if (plan_dir / "adoptions.tsv").is_file() else []:
        cols = row.split("\t")
        adopted = plan_dir / cols[6] if len(cols) > 6 and cols[6] else None
        if adopted and adopted.is_dir():
            meta = {"task": adopted.name, "commit": cols[2], "reviewer": cols[5],
                    "threshold": effective_threshold(adopted, plan_dir), **({"repo": cols[8]} if len(cols) > 8 else {})}
            found += known_findings(read(adopted / "known_issues.md"), adopted, meta)
            if include_plausible:
                found += [{**f, **meta, "origin": "plausible", "review": None}
                          for f in parse_findings(read(adopted / "qa.last")) if f["confidence"] == "PLAUSIBLE"]
    for f in found:
        f["plan"], f["plan_dir"] = plan_dir.name, str(plan_dir)
    return in_repositories(plan_dir, found), notes


def in_repositories(plan_dir, found):
    """The findings of a run in several repositories, each with the one that it is in (`repo`, its name in the run) and its
    file as that one has it: what a reviewer called api/src/a.ts is src/a.ts in the api. Others are as they were."""
    if not plan_dir or not forge_repos.several(plan_dir):
        return found
    names = [repo.name for repo in forge_repos.all_of(plan_dir)]
    for f in found:
        if f.get("repo") in names:       # an adopted range is in one of them, and its review saw that one alone
            continue
        if f.get("task") is None:
            f["repo"], file = forge_repos.placed(plan_dir, f["file"])
        else:
            f["repo"], file = forge_repos.locate(plan_dir, f["task"], f["file"])
        f["raw"], f["file"] = f["raw"].replace(f["file"], file, 1), file
    return found


def collect_all(path: Path, include_plausible):
    """Every run of the repository <path> names: the registered run dirs of all its checkouts (the main working
    tree, linked worktrees, and checkouts that are gone), newest first."""
    plan_file = path / "repo"
    repo = Path(read(plan_file)) if plan_file.is_file() else path
    ident = forge_identity.identity(path)
    plans, notes = [], []
    for line in forge_identity.run_dirs(ident) if ident else []:
        d = Path(line)
        if not (d / "tasks").is_dir():
            notes.append(f"{line}: no tasks/ directory, skipped")
        elif d not in plans:
            plans.append(d)
    plans.sort(key=lambda d: mtime(d), reverse=True)  # newest first: the first occurrence of a fingerprint wins
    found = []
    for d in plans:
        items, plan_notes = collect_plan(d, include_plausible)
        if forge_repos.several(d):       # what is in this repository; the rest is told where the others are asked for
            here = {one.name for one in forge_repos.all_of(d) if (forge_identity.identity(one.home) or {}).get("key") == ident["key"]}
            items = [f for f in items if f["repo"] in here]
        found += items
        notes += [f"{d.name}: {n}" for n in plan_notes]
    return {"plan": f"{repo.name} (all runs)", "repo_path": str(repo)}, found, notes


def recorded_repo(run_dir: Path):
    """The repository a plan dir or solo run dir records in its `repo` file; None when it records none."""
    return read(run_dir / "repo") or None


def collect(path: Path, include_plausible, all_runs=False):
    """(meta, findings, notes); meta["repo_path"] is the run's recorded repository, None when it records none. Of a run in several
    repositories each finding has the `repo` that it is in, and meta["repos"] is (name, folder, run dir or home) of each that is
    asked about here: all of the run's, or for a task those that its findings are in, its own first."""
    meta, found, notes = _collect(path, include_plausible, all_runs)
    plan_dir, task = meta.pop("plan_dir", None), meta.pop("task", None)
    if plan_dir and forge_repos.several(plan_dir):
        in_repositories(plan_dir, found)
        repos = forge_repos.all_of(plan_dir)
        if task:
            own, there = forge_repos.task_name(plan_dir, task), {f["repo"] for f in found}
            repos = [one for one in repos if one.name == own] + [one for one in repos if one.name != own and one.name in there]
        meta["repos"] = [(one.name, one.path, str(one.home)) for one in repos]
    return meta, found, notes


def _collect(path: Path, include_plausible, all_runs):
    path = path.resolve()
    if all_runs:
        if not path.is_dir():
            raise Fail(f"{path}: --all-runs needs a repository or plan directory")
        return collect_all(path, include_plausible)
    if path.is_file():
        if path.name not in ("known_issues.md", "qa.last"):
            raise Fail(f"{path}: expected a forge plan or task directory, known_issues.md or qa.last")
        parent = path.parent
        is_task = parent.parent.name == "tasks"
        if is_task:
            plan_root = parent.parent.parent
        elif (parent / "tasks").is_dir():
            plan_root = parent
        elif parent.parent.name.startswith("integrate-") and (parent.parent.parent / "tasks").is_dir():
            plan_root = parent.parent.parent
        elif (parent.parent / "tasks").is_dir():
            plan_root = parent.parent
        else:
            plan_root = parent
        solo_known = plan_root == parent and path.name == "known_issues.md"
        is_review = not is_task and not read(parent / "status") and not solo_known
        meta = {"task": None if is_review else parent.name, "threshold": "-" if is_review else effective_threshold(parent, plan_root if plan_root != parent else None),
                "commit": read(parent / "merged") or read(parent / "reviewed.commit"),
                "reviewer": reviewer_spec(parent)}
        meta["plan"], meta["plan_dir"] = (plan_root.name, str(plan_root))
        if is_review:
            stamp = review_stamp(plan_root, parent)
            found = [{**f, **meta, "origin": "review" if f["confidence"] == "CONFIRMED" else "plausible", "review": stamp}
                     for f in parse_findings(read(path)) if f["confidence"] == "CONFIRMED" or include_plausible]
        elif path.name == "known_issues.md":
            found = known_findings(read(path), parent, meta)
            if include_plausible:
                found += [{**f, **meta, "origin": "plausible", "review": None}
                          for f in parse_findings(read(path)) if f["confidence"] == "PLAUSIBLE"]
        else:
            found = [{**f, **meta, "origin": "tolerated" if f["confidence"] == "CONFIRMED" else "plausible", "review": None}
                     for f in parse_findings(read(path)) if f["confidence"] == "CONFIRMED" or include_plausible]
        # plan_root is the plan dir, or for a file outside any plan (a solo run's) the dir holding it
        return {"plan": plan_root.name, "repo_path": recorded_repo(plan_root), "plan_dir": str(plan_root),
                "task": parent.name if is_task else None}, found, []
    if (path / "tasks").is_dir():
        found, notes = collect_plan(path, include_plausible)
        return {"plan": path.name, "repo_path": recorded_repo(path), "plan_dir": str(path)}, found, notes
    if not ((path / "qa.last").is_file() or (path / "known_issues.md").is_file()):
        raise Fail(f"{path} is not a forge run: no tasks/, qa.last or known_issues.md")
    if path.parent.name == "tasks":
        plan_dir = path.parent.parent
    elif (path.parent / "tasks").is_dir():
        plan_dir = path.parent
    elif path.parent.name.startswith("integrate-") and (path.parent.parent / "tasks").is_dir():
        plan_dir = path.parent.parent
    else:
        plan_dir = None
    reviewers = {}
    if plan_dir and (plan_dir / "tasks.tsv").is_file():
        for line in read(plan_dir / "tasks.tsv").splitlines():
            cols = line.split("\t")
            if len(cols) >= 6 and not line.startswith("#"):
                reviewers[cols[0]] = cols[5]
    found, note = task_findings(path, plan_dir, include_plausible, reviewers,
                                review=True if plan_dir and path.parent.name != "tasks" and not read(path / "status") else None)
    for f in found:
        f["plan"], f["plan_dir"] = (plan_dir or path).name, str(plan_dir or path)
    # a task or review dir in a plan: the plan's repository; a solo run dir: its own
    return {"plan": (plan_dir or path).name, "repo_path": recorded_repo(plan_dir or path), "plan_dir": str(plan_dir or path),
            "task": path.name if path.parent.name == "tasks" else None}, found, [note] if note else []


def enclosing_run_dir(path):
    """The run dir (the dir holding a `repo` file) that <path> is, or sits at most three levels inside; None when
    it is not inside one. A checkout (a dir with `.git`) ends the walk."""
    current = Path(path).resolve()
    if current.is_file():
        current = current.parent
    for _ in range(4):
        if (current / "repo").is_file():
            return current
        if (current / ".git").exists() or current.parent == current:
            return None
        current = current.parent
    return None


def run_identity(args, meta):
    """The repository identity of the run, resolved once: from the run dir <run> is or sits in (a run whose
    checkout is gone still names its repository; a task or review dir has no `repo` file of its own, so it is the
    plan dir that is asked), else from the recorded checkout, else from the current directory."""
    ident = None
    if meta["repo_path"]:
        run_dir = meta.get("home") or enclosing_run_dir(args.run)
        ident = forge_identity.identity(run_dir) if run_dir else None
        if ident is None:
            ident = forge_identity.identity(meta["repo_path"])
    if ident is None:
        ident = forge_identity.identity(os.getcwd())
    if ident is None:
        raise Fail(f"{args.run}: cannot tell which repository this run belongs to")
    return ident


def run_repository(meta, ident=None):
    """(repo_path, warnings): the run's recorded checkout, else the current directory with a warning saying so.

    A recorded checkout that no longer exists (a removed worktree) gives way to the repository's root, with a
    warning. Listing, filing and (un)dismissing all go through here, so they agree on the repository.
    """
    if meta["repo_path"]:
        recorded = meta["repo_path"]
        if ident is not None and ident.get("root") and not os.path.isdir(recorded):
            return ident["root"], [f"the recorded checkout {recorded} no longer exists; using the repository "
                                   f"root {ident['root']}"]
        return recorded, []
    cwd = os.getcwd()
    return cwd, [f"run {meta['plan']} records no repository; using the current directory {cwd}"]


# ---------------------------------------------------------------------------------------------- draft

def fingerprint(slug, f):
    """Identical to gh-proman's finding_fp: keep the two in step."""
    norm = re.sub(r"\s+", " ", f["text"].lower())[:160]
    return hashlib.sha1(f"{slug.lower()}|{f['file']}|{norm}".encode("utf-8")).hexdigest()[:12]


def finding_key(f):
    """A finding's fingerprint without the repository, for what is recorded before any slug is known: the
    finding sweep (forge-sweep.py) keys its findings by it. In a run in several repositories it has the name of
    the finding's own in it."""
    return fingerprint(f.get("repo") or "", f)


def swept(plan_dir):
    """{finding_key: {task, finding}} for the findings a merged sweep task's reviewer marked FIXED."""
    fixed = {}
    tasks = Path(plan_dir) / "tasks"
    if not tasks.is_dir():
        return fixed
    for task_dir in sorted(tasks.iterdir()):
        if not (task_dir / "merged").exists() or not (task_dir / "sweep.outcome.json").is_file():
            continue
        try:
            items = json.loads(read(task_dir / "sweep.outcome.json"))["findings"]
        except (ValueError, KeyError, TypeError):
            continue
        for item in items if isinstance(items, list) else []:
            if isinstance(item, dict) and item.get("status") == "fixed" and isinstance(item.get("key"), str):
                fixed.setdefault(item["key"], {"task": task_dir.name, "finding": item.get("id")})
    return fixed


def mark_swept(found):
    """Set `swept` on each finding a sweep of its own plan fixed (None otherwise)."""
    plans = {}
    for f in found:
        plan_dir = f.get("plan_dir")
        if plan_dir not in plans:
            plans[plan_dir] = swept(plan_dir) if plan_dir else {}
        f["swept"] = plans[plan_dir].get(finding_key(f)) if f.get("task") else None


def github_slug(repo_path):
    res = run(["git", "-C", repo_path, "remote", "get-url", "origin"], check=False)
    m = re.search(r"github\.com[:/]([^/\s]+)/([^/\s]+?)(?:\.git)?/?$", res.stdout.strip())
    return f"{m.group(1)}/{m.group(2)}" if m else None


def title_for(f, lang):
    first = re.split(r"(?<=[.!?])\s", f["text"], maxsplit=1)[0].rstrip(". ")
    if len(first) > 90:
        first = first[:87].rsplit(" ", 1)[0] + "…"
    prefix = TEXT[lang]["plausible"] if f["origin"] == "plausible" else ""
    return f"[{f['severity']}] {prefix}{os.path.basename(f['file'])}: {first}"


def escape(text):
    return text.replace("<!--", "&lt;!--").replace("-->", "--&gt;")


def published(slug, repo_path, commit, offline=False):
    """True when the commit is on GitHub; with `offline`, only remote-tracking refs can prove it."""
    if repo_path and run(["git", "-C", repo_path, "branch", "-r", "--contains", commit], check=False).stdout.strip():
        return True
    if offline:
        return False
    return run(["gh", "api", f"repos/{slug}/commits/{commit}", "--jq", ".sha"], check=False).returncode == 0


def merged_since_text(ids, lang):
    """Ids cut after 5, as `(a, b, c, d, e, +N more)`, or "" when there are none."""
    shown = [str(item) for item in ids[:5]]
    extra = len(ids) - len(shown)
    names = ", ".join(shown)
    if extra:
        more = f"+{extra} altri" if lang == "it" else f"+{extra} more"
        names = f"{names}, {more}" if names else more
    return f" ({names})" if names else ""


def outdated_line(lang, review):
    """The sentence an outdated whole-run review adds after the context line, or ""."""
    if not review or review.get("outdated") is not True:
        return ""
    ids = list(review.get("merged_since") or [])
    n = len(ids)
    if lang == "it":
        tasks = "task è stato integrato" if n == 1 else "task sono stati integrati"
    else:
        tasks = "task" if n == 1 else "tasks"
    return TEXT[lang]["outdated"].format(n=n, tasks=tasks, ids=merged_since_text(ids, lang))


def accepted_line(lang, finding):
    """The sentence for a finding a person accepted, including the recorded reason, or ""."""
    if not finding or finding.get("origin") != "accepted":
        return ""
    t = TEXT[lang]
    line = t["accepted"].format(status=finding.get("accepted_status") or "UNKNOWN")
    reason = finding.get("accepted_reason") or ""
    if reason:
        line += " " + t["accepted_reason"].format(reason=escape(reason))
    return line


def acceptance_lines(lang, items):
    """One sentence per distinct acceptance, in first-seen order.

    `--group run` puts every accepted finding of the plan in one issue. Tasks record their
    own verdict and reason (`accepted.by`); each distinct pair is its own sentence, so a
    later task's acceptance is not replaced by the first finding's.
    """
    lines, seen = [], set()
    for finding in items:
        line = accepted_line(lang, finding)
        if line and line not in seen:
            seen.add(line)
            lines.append(line)
    return lines


def outdated_lines(lang, items):
    """The outdated-review sentence for every distinct review in the group, in first-seen order.

    Severity order can put a task's PLAUSIBLE finding ahead of the outdated review's, and
    that first finding has no review. The warning still follows the context line, once per
    distinct sentence.
    """
    lines, seen = [], set()
    for finding in items:
        line = outdated_line(lang, finding.get("review") if finding else None)
        if line and line not in seen:
            seen.add(line)
            lines.append(line)
    return lines


def body_for(slug, repo_path, items, lang, offline=False):
    t = TEXT[lang]
    h = t["headings"]
    first = items[0]
    plan = first["plan"]
    plausible = all(f["origin"] == "plausible" for f in items)
    accepted = acceptance_lines(lang, items)
    plans = list(dict.fromkeys(f["plan"] for f in items))
    if len(plans) > 1:
        context = t["group_runs"].format(plans=", ".join(f"`{name}`" for name in plans), n=len(items))
    elif len(items) > 1:
        context = t["group"].format(plan=plan, n=len(items))
    elif plausible:
        context = t["plausible_ctx"]
    elif first["origin"] == "review":
        context = t["review"]
    elif accepted:
        context = accepted[0]
    else:
        context = t["tolerated"].format(threshold=first["threshold"])
    commit = f", commit `{first['commit'][:12]}`" if first.get("commit") else ""
    lines = [f"## {h[0]}", context]
    # A grouped issue's context line is the group intro, so every distinct acceptance follows it.
    if len(items) > 1:
        lines.extend(accepted)
    lines.extend(outdated_lines(lang, items))
    lines += ["",
              t["origin"].format(plan=plan, task=first["task"] or "final-review", severity=first["severity"],
                                 reviewer=first["reviewer"], commit=commit), "", f"## {h[1]}"]
    for f in items:
        lines += [f"> {escape(f['raw'])}", ""]
    lines.append(f"## {h[2]}")
    if len(items) == 1:
        lines += [f"- [ ] {x}" for x in (t["tasks_plausible"] if plausible else t["tasks"])]
    else:
        lines += [f"- [ ] [{f['severity']}] `{f['file']}{':' + str(f['line']) if f['line'] else ''}`: "
                  f"{escape(f['text'])[:160]}" for f in items]
    lines += ["", f"## {h[3]}"] + [f"- [ ] {x}" for x in (t["closing_plausible"] if plausible else t["closing"])]
    lines += ["", f"## {h[4]}"]
    for f in items:
        loc = f"{f['file']}{':' + str(f['line']) if f['line'] else ''}"
        if f.get("commit") and published(slug, repo_path, f["commit"], offline):
            anchor = f"#L{f['line']}" if f["line"] else ""
            lines.append(f"- {t['code']}: https://github.com/{slug}/blob/{f['commit']}/{f['file']}{anchor}")
        else:
            lines.append(f"- {t['code']}: `{loc}` {t['unpublished'] if f.get('commit') else ''}".rstrip())
    lines.append("")
    lines += [f"<!-- forge:finding fp={f['fp']} source=forge:{f['plan']}/{f['task'] or 'final-review'} -->" for f in items]
    return "\n".join(lines)


def existing_issues(slug):
    res = run(["gh", "issue", "list", "--repo", slug, "--state", "all", "--limit", "1000",
               "--json", "number,url,state,title,body"])
    return json.loads(res.stdout or "[]")


def norm_title(title):
    return re.sub(r"\W+", " ", re.sub(r"^\[P[0-3]\]\s*", "", title).lower()).strip()


# ---------------------------------------------------------------------------------------------- state

def findings_dir() -> Path:
    """`${XDG_STATE_HOME:-~/.local/state}/forge/findings`; an empty or relative XDG_STATE_HOME counts as unset.

    Forge keeps its own data out of the user's tree, and a relative state home would name a directory below
    the current one, usually the repository.
    """
    for candidate in (os.environ.get("XDG_STATE_HOME") or "", "~/.local/state"):
        try:
            base = Path(candidate).expanduser() if candidate else None
        except RuntimeError:  # no home directory to expand "~" against
            base = None
        if base is not None and base.is_absolute():
            return base / "forge" / "findings"
    raise Fail("cannot place the dismissal store: no home directory and no absolute XDG_STATE_HOME")


def store_dir(create):
    """The findings directory after an lstat check that it is a real directory, not a symlink; None when absent."""
    path = findings_dir()
    if create:
        try:
            path.mkdir(mode=0o700, parents=True, exist_ok=True)
        except OSError as exc:
            raise Fail(f"{path}: cannot create the dismissal store directory: {exc.strerror or exc}")
    try:
        mode = os.lstat(path).st_mode
    except FileNotFoundError:
        if create:
            raise Fail(f"{path}: the dismissal store directory vanished")
        return None
    except OSError as exc:
        raise Fail(f"{path}: cannot use the dismissal store directory: {exc.strerror}")
    if not stat.S_ISDIR(mode):
        raise Fail(f"{path}: the dismissal store directory must be a real directory, not a symlink")
    return path


def _read_store(name, noun, shape, valid):
    """The parsed JSON of `<findings dir>/<name>`, `{}` when it does not exist yet.

    Read with the checks every store gets: a regular file (no symlink, FIFO or device), no larger than
    STORE_MAX, a JSON object of fingerprints whose values `valid` accepts. `noun` and `shape` word the errors.
    """
    base = store_dir(create=False)
    if base is None:
        return {}
    path = base / name
    not_regular = f"{path}: the {noun} must be a regular file, not a symlink or special file"
    try:
        if not stat.S_ISREG(os.lstat(path).st_mode):
            raise Fail(not_regular)
        # NOFOLLOW again for a swap after the lstat; NONBLOCK so a FIFO cannot hold the open
        with os.fdopen(
            forge_posix.open_nofollow(path, os.O_RDONLY | forge_posix.O_NOFOLLOW | forge_posix.O_NONBLOCK),
            "rb",
        ) as fh:
            if not stat.S_ISREG(os.fstat(fh.fileno()).st_mode):
                raise Fail(not_regular)
            raw = fh.read(STORE_MAX + 1)
    except FileNotFoundError:
        return {}
    except OSError as exc:
        raise Fail(f"{path}: cannot read the {noun}: {exc.strerror}")
    try:
        data = json.loads(raw.decode("utf-8")) if len(raw) <= STORE_MAX else None
    except ValueError:
        data = None
    if not (isinstance(data, dict) and all(FP_RE.fullmatch(fp) and valid(v) for fp, v in data.items())):
        raise Fail(f"{path}: not a {noun} ({shape}); fix or remove it")
    return data


def _write_store(name, noun, data):
    """Replace `<findings dir>/<name>` atomically: a temp file in the same directory, fsynced, then renamed over it."""
    base = store_dir(create=True)
    path = base / name
    try:
        fd, tmp = tempfile.mkstemp(prefix=f".{name.removesuffix('.json')}.", suffix=".tmp", dir=base)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(data, fh, indent=2, sort_keys=True, ensure_ascii=False)
                fh.write("\n")
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp, path)
        except BaseException:
            with contextlib.suppress(OSError):
                os.unlink(tmp)
            raise
    except OSError as exc:
        raise Fail(f"{path}: cannot write the {noun}: {exc.strerror}")

def load_dismissed(key):
    """The repository's dismissals under `key`, `{fp: {"at": epoch, "reason": str}}`; empty when it has none yet.

    Read through the record store: the record `<key>.record.json` and the old `<key>.json` dismissals, the
    record winning (a finding reopened there is not dismissed). Read only: nothing writes `<key>.json` any more.
    """
    return {fp: {"at": int(v["at"]), "reason": v.get("reason", "")}
            for fp, v in load_record({"key": key}).items()
            if v.get("status") == "dismissed" and isinstance(v.get("at"), (int, float))}


def _valid_receipt(v):
    return (isinstance(v, dict) and isinstance(v.get("issue"), str)
            and isinstance(v.get("at"), (int, float)) and not isinstance(v["at"], bool))


def _comment_receipts(key):
    data = _read_store(f"{key}.comments.json", "comment-receipt store", "{fingerprint: {issue, at}}", _valid_receipt)
    return {fp: {"issue": v["issue"], "at": v["at"]} for fp, v in data.items()}


def load_comments(ident):
    """The repository's comment receipts, `{fp: {"issue": url, "at": epoch}}`; empty when it has none yet.

    A comment's fingerprint marker is invisible to the issue-body index that guards filing, so this record is
    what keeps one duplicate from being commented on every run. They live in `<identity key>.comments.json`; the
    old `<checkout key>.comments.json` of every checkout is read too (the newest receipt wins) and never written.
    """
    key = ident["key"]
    merged = {}
    for checkout in forge_identity.checkouts(ident):
        try:
            old_key = repo_key(checkout)
        except (OSError, ValueError, RuntimeError, UnicodeError):
            continue
        if old_key == key:
            continue
        try:
            old = _comment_receipts(old_key)
        except Fail:
            continue                       # an unreadable old store is skipped, as the record store skips old dismissals
        for fp, receipt in old.items():
            if fp not in merged or receipt["at"] > merged[fp]["at"]:
                merged[fp] = receipt
    merged.update(_comment_receipts(key))
    return merged


def save_comments(ident, data):
    _write_store(f"{ident['key']}.comments.json", "comment-receipt store", data)


@contextlib.contextmanager
def repo_lock(ident, label):
    """Hold the repository's `<key>.lock` (flock, next to the stores) through the record store; busy for
    LOCK_WAIT seconds raises Busy. `ident` is the repository identity, or its key.

    The lock is its own file, opened in place and never replaced, because the stores are: a lock on a store
    file would stay with the old inode after an atomic save.
    """
    if isinstance(ident, str):
        ident = {"key": ident}
    waited = record_store.LOCK_WAIT
    record_store.LOCK_WAIT = LOCK_WAIT
    try:
        with record_store.lock(ident):
            yield
    except record_store.Busy:
        raise Busy(f"busy: another filing or dismissal for {label} is in progress")
    except (record_store.Corrupt, record_store.Invalid) as exc:
        raise Fail(str(exc))
    finally:
        record_store.LOCK_WAIT = waited


def load_record(ident):
    """{fp: entry}: the finding record of the repository, old dismissals merged in. Fail when it is unusable."""
    try:
        return record_store.load(ident)
    except (record_store.Corrupt, record_store.Invalid) as exc:
        raise Fail(str(exc))


def carried_record(ident, slug, found, **how):
    """`load_record` for a repository called `slug` now, and its earlier names: see forge_findings.store.carried."""
    try:
        return record_store.carried(ident, slug, [(f["file"], f["text"]) for f in found], **how)
    except (record_store.Corrupt, record_store.Invalid) as exc:
        raise Fail(str(exc))


def set_record_status(ident, fps, status, **fields):
    try:
        return record_store.set_status(ident, fps, status, "issues", locked=True, **fields)
    except record_store.Busy as exc:
        raise Busy(str(exc))
    except (record_store.Corrupt, record_store.Invalid) as exc:
        raise Fail(str(exc))


NO_REASON = "dismissed with forge issues"  # a record's `dismissed` needs a reason; --dismiss without one gets this


def dismiss(args):
    """--dismiss / --undismiss: write the repository's finding record under its lock. No network: <run> is only
    read to find the repository it resolves to. Of a run in several repositories each fingerprint is marked where the
    run has a finding with it, and one that no finding has in the first of them."""
    meta, found, _notes = collect(Path(args.run), True, args.all_runs)
    if not meta.get("repos"):
        return dismiss_in(args, meta)
    warnings, left = [], [*args.dismiss, *args.undismiss]
    parts = []
    for part, items in repositories(meta, found):
        ident = run_identity(args, part)
        slug = args.repo or github_slug(run_repository(part, ident)[0]) or forge_identity.github_slug(ident) or ""
        here = {fingerprint(slug, f) for f in items}
        parts.append((part, [fp for fp in left if fp in here]))
        left = [fp for fp in left if fp not in here]
    parts[0][1].extend(left)
    for part, fps in parts:
        if fps:
            own = argparse.Namespace(**{**vars(args), "dismiss": [fp for fp in args.dismiss if fp in fps],
                                        "undismiss": [fp for fp in args.undismiss if fp in fps]})
            warnings += dismiss_in(own, part)["warnings"]
    return {"ok": True, "dismissed": args.dismiss, "undismissed": args.undismiss, "warnings": warnings}


def repositories(meta, found):
    """(meta, findings) of each repository of a run in several, as a run in that one alone has them."""
    return [({**meta, "repo_path": path, "home": home, "name": name}, [f for f in found if f["repo"] == name])
            for name, path, home in meta["repos"]]


def dismiss_in(args, meta):
    ident = run_identity(args, meta)
    repo_path, warnings = run_repository(meta, ident)
    with repo_lock(ident, args.repo or github_slug(repo_path) or forge_identity.github_slug(ident) or repo_path):
        data = load_record(ident)
        # dismissing again without a --reason keeps the earlier mark, with its reason and date
        marks = [fp for fp in args.dismiss if (data.get(fp) or {}).get("status") != "dismissed" or args.reason is not None]
        if marks:
            set_record_status(ident, marks, "dismissed", reason=args.reason or NO_REASON)
        lifts = [fp for fp in args.undismiss if (data.get(fp) or {}).get("status") == "dismissed"]
        if lifts:
            set_record_status(ident, lifts, "open")
    return {"ok": True, "dismissed": args.dismiss, "undismissed": args.undismiss, "warnings": warnings}


# ---------------------------------------------------------------------------------------------- findings gate

GATE_SITE = "jev-findings"
GATE_CANDIDATES = 5   # open issues with the most words in common with a finding, besides its same-title one
GATE_DEFAULTS = {"findings_dup": 0.85, "findings_concrete": 0.50}
_CONTENT_WORD_RE = re.compile(r"[a-z]{4,}")


def content_words(text):
    return set(_CONTENT_WORD_RE.findall((text or "").lower()))


def number(value):
    """`value` when it is a finite number that is not a bool, else None."""
    ok = isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
    return float(value) if ok else None


def gate_env(cwd):
    """FORGE_DECIDE_REPO for the gate subprocesses: the repository's top level, as forge_decide_env exports it.

    `status` has no --repo, so without it the repo level of the configuration (.forge/decide.json, the repo profile)
    would not apply to the readiness this script reads, while the verb, given --repo, would apply it.
    """
    res = run(["git", "rev-parse", "--show-toplevel"], cwd=cwd, check=False)
    top = res.stdout.strip() if res.returncode == 0 else ""
    return {"FORGE_DECIDE_REPO": top or os.path.realpath(cwd)}


def findings_gate(cwd):
    """(mode, {threshold: value}) when the findings gate is shadow or on and can be asked, else None.

    Readiness is `forge-jev.py status --json` -> gates.findings.ready, the way the shell reads it, so the run
    flags, the kill switch, the privacy floor and a missing key all count. A gate that cannot answer behaves as
    off: any failure here is None, and nothing about filing changes.
    """
    here = Path(__file__).resolve().parent
    try:
        env = gate_env(cwd)
        res = run([sys.executable, str(here / "forge-jev.py"), "status", "--json"], cwd=cwd, check=False, extra_env=env)
        found = json.loads(res.stdout)["gates"]["findings"] if res.returncode == 0 else None
        if not (isinstance(found, dict) and found.get("ready") is True and found.get("mode") in ("shadow", "on")):
            return None
        limits = dict(GATE_DEFAULTS)
        try:
            from forge_jev import threshold, use_repo
            use_repo(env["FORGE_DECIDE_REPO"])
            limits = {name: threshold(name, site=GATE_SITE) for name in GATE_DEFAULTS}
        except Exception:  # a threshold that cannot be read keeps its default
            pass
        return found["mode"], limits
    except (Fail, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
        return None


def ask_findings(cwd, todo, open_issues, open_titles, lang):
    """{fp: {duplicate_of, dup_p, concrete}} from `forge-jev.py findings`, one subprocess per plan.

    Each finding is compared with the open issue that has its title, if one does, and with the open issues
    sharing the most content words with it. A plan whose call fails (no answer, bad output) adds nothing.
    """
    here = Path(__file__).resolve().parent
    words = {i["number"]: content_words(f"{i.get('title')} {i.get('body')}") for i in open_issues}
    by_url = {i["url"]: i for i in open_issues}
    plans = {}
    for f in todo:
        plans.setdefault(f["plan_dir"], []).append(f)
    answers, env = {}, gate_env(cwd)
    for plan_dir, items in plans.items():
        candidates, entries = {}, []
        for f in items:
            chosen = []
            titled = by_url.get(open_titles.get(norm_title(title_for(f, lang))))
            if titled:
                chosen.append(titled)
            mine = content_words(f["text"])
            ranked = sorted(((len(mine & words[i["number"]]), i["number"], i) for i in open_issues if i is not titled),
                            key=lambda r: (-r[0], r[1]))
            chosen += [i for shared, _n, i in ranked if shared][:GATE_CANDIDATES]
            for i in chosen:
                candidates.setdefault(str(i["number"]), {"id": str(i["number"]), "title": i.get("title") or "",
                                                         "body": i.get("body") or ""})
            entries.append({"fp": f["fp"], "plan": f["plan"], "severity": f["severity"], "status": f["confidence"],
                            "location": f"{f['file']}:{f['line']}" if f["line"] else f["file"], "text": f["text"],
                            "candidates": [str(i["number"]) for i in chosen]})
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as fh:
            json.dump({"findings": entries, "candidates": list(candidates.values())}, fh)
        try:
            res = run([sys.executable, str(here / "forge-jev.py"), "findings", "--repo", cwd, "--input", fh.name,
                       "--run-dir", plan_dir], cwd=cwd, check=False, extra_env=env)
            rows = json.loads(res.stdout) if res.returncode == 0 else []
        except (ValueError, Fail, OSError, subprocess.SubprocessError):
            rows = []
        finally:
            os.unlink(fh.name)
        for row in rows if isinstance(rows, list) else []:
            if isinstance(row, dict) and isinstance(row.get("fp"), str):
                answers[row["fp"]] = row
    return answers


def gate_fields(f, row, mode, limits, urls):
    """The `gate` object of one finding from its answer row, as the module docstring of the verb defines it."""
    dup_p, concrete = number(row.get("dup_p")), number(row.get("concrete"))
    duplicate = urls.get(str(row.get("duplicate_of"))) if dup_p is not None and dup_p >= limits["findings_dup"] else None
    deselect = f["confidence"] == "PLAUSIBLE" and concrete is not None and concrete < limits["findings_concrete"]
    return {"mode": mode, "duplicate_of": duplicate, "concrete": concrete, "preselect": not deselect,
            "reason": f"reads as a preference, not a defect (p={concrete:.2f})" if deselect else None}


def draft_gate(fields):
    """The gate object of a draft that groups several findings: pre-selected when any of them is."""
    kept = [g for g in fields if g["preselect"]]
    levels = [g["concrete"] for g in fields if g["concrete"] is not None]
    return {"mode": fields[0]["mode"], "duplicate_of": next((g["duplicate_of"] for g in fields if g["duplicate_of"]), None),
            "concrete": min(levels) if levels else None, "preselect": bool(kept),
            "reason": None if kept else fields[0]["reason"]}


def comment_body(f, lang):
    return "\n".join([TEXT[lang]["duplicate_comment"], "", f"> {escape(f['raw'])}", "",
                      f"<!-- forge:finding fp={f['fp']} source=forge:{f['plan']}/{f['task'] or 'final-review'} -->"])


def post_comments(ident, comments, by_fp, lang):
    """Comment on the issue each reworded duplicate restates, and record a receipt for each: the marker in a
    comment is invisible to the issue-body index, so without the receipt the next run would comment again.
    Runs under the repository lock `--apply` holds. A comment that fails is reported and gets no receipt."""
    receipts = load_comments(ident)
    done = []
    for c in comments:
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8") as fh:
            fh.write(comment_body(by_fp[c["fp"]], lang))
        try:
            run(["gh", "issue", "comment", c["issue"], "--body-file", fh.name])
        except Fail as exc:
            done.append({**c, "error": str(exc)})
            continue
        finally:
            os.unlink(fh.name)
        receipts[c["fp"]] = {"issue": c["issue"], "at": int(time.time())}
        save_comments(ident, receipts)
        done.append(dict(c))
    return done


# ---------------------------------------------------------------------------------------------- main

def split_fps(values):
    """Repeatable, comma-separated fingerprints, deduplicated in order; None when one is not 12 hex characters."""
    fps = [x.strip() for v in values for x in v.split(",")]
    return None if any(not FP_RE.fullmatch(x) for x in fps) else list(dict.fromkeys(fps))


def build_parser():
    ap = argparse.ArgumentParser(prog="forge issues", description=__doc__.split("\n\n")[0],
                                 formatter_class=argparse.RawDescriptionHelpFormatter,
                                 epilog="\n\n".join(__doc__.split("\n\n")[1:]))
    ap.add_argument("run", help="plan dir, task dir, review dir, known_issues.md or qa.last "
                                "(with --all-runs: a repository, or a plan dir naming one)")
    ap.add_argument("--include-plausible", action="store_true", help="also file PLAUSIBLE findings, as 'To verify'")
    ap.add_argument("--min-severity", choices=SEVERITIES, help="file only findings at least this severe")
    ap.add_argument("--group", choices=["finding", "task", "run"], default="finding",
                    help="one issue per finding (default), per task, or one checklist issue per run")
    ap.add_argument("--repo", help="owner/repo (default: the run's repository, from its origin remote)")
    ap.add_argument("--lang", choices=sorted(TEXT), default="en", help="language of the issue text (default en)")
    ap.add_argument("--label", action="append", default=[], help="label to add if the repo has it; repeatable")
    ap.add_argument("--title", metavar="T",
                    help=f"make one issue of it all, with this title (at most {record_store.MAX_TITLE} characters)")
    ap.add_argument("--apply", action="store_true", help="create the issues (default: show drafts only)")
    ap.add_argument("--confirm-new", action="store_true", help="create even when an issue with the same title exists")
    ap.add_argument("--max-issues", type=int, default=10,
                    help="create at most this many per call (default 10); filing a --only selection: pass its size")
    ap.add_argument("--offline", action="store_true", help="never run `gh`: no filed state, local refs only")
    ap.add_argument("--only", action="append", default=[], metavar="FP",
                    help="keep only this 12-hex fingerprint; repeatable or comma-separated")
    ap.add_argument("--to-file", action="store_true",
                    help="keep only the findings whose record status is to-file (may be combined with --only: both must match)")
    ap.add_argument("--all-runs", action="store_true",
                    help="collect every run of the repository: its main checkout, linked worktrees and removed ones")
    ap.add_argument("--dismiss", action="append", default=[], metavar="FP",
                    help="mark this 12-hex fingerprint as needing no work, then exit; repeatable or comma-separated")
    ap.add_argument("--undismiss", action="append", default=[], metavar="FP",
                    help="take the mark back, then exit; repeatable or comma-separated")
    ap.add_argument("--reason", help=f"why --dismiss marks them (at most {REASON_MAX} characters)")
    ap.add_argument("--include-dismissed", action="store_true", help="draft dismissed findings too")
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    return ap


def main(argv=None):
    ap = build_parser()
    args = ap.parse_args(argv)
    if args.offline and args.apply:
        ap.error("--offline cannot be combined with --apply")
    only = split_fps(args.only)
    if only is None:
        ap.error("--only takes 12-hex-character fingerprints, repeated or comma-separated")
    args.only = only
    args.dismiss, args.undismiss = split_fps(args.dismiss), split_fps(args.undismiss)
    if args.dismiss is None or args.undismiss is None:
        ap.error("--dismiss and --undismiss take 12-hex-character fingerprints, repeated or comma-separated")
    dismissing = bool(args.dismiss or args.undismiss)
    if dismissing and args.apply:
        ap.error("--dismiss and --undismiss cannot be combined with --apply")
    if set(args.dismiss) & set(args.undismiss):
        ap.error("a fingerprint cannot be both --dismiss and --undismiss")
    if args.title is not None:
        args.title = args.title.strip()
        if dismissing:
            ap.error("--title goes with the draft of an issue, not with --dismiss or --undismiss")
        if not 1 <= len(args.title) <= record_store.MAX_TITLE or not args.title.isprintable():
            ap.error(f"--title is one line of 1 to {record_store.MAX_TITLE} characters")
    if args.reason is not None:
        if not args.dismiss:
            ap.error("--reason goes with --dismiss")
        try:
            args.reason.encode("utf-8")
        except UnicodeEncodeError:
            ap.error("--reason must be valid UTF-8")
        if len(args.reason) > REASON_MAX:
            ap.error(f"--reason is at most {REASON_MAX} characters")
    try:
        parts = [dismiss(args)] if dismissing else filed(args)
        out = as_one(parts)
    except Fail as exc:
        print(f"forge issues: {exc}", file=sys.stderr)
        return 3 if isinstance(exc, Busy) else 2
    if args.json:
        print(json.dumps(out, indent=2, ensure_ascii=False))
    elif dismissing:
        for warning in out["warnings"]:
            print(f"warning: {warning}")
        for verb in ("dismissed", "undismissed"):
            if out[verb]:
                print(f"{verb} {len(out[verb])} finding(s): {', '.join(out[verb])}")
    else:
        for part in parts:
            print_human(part, args.apply)
    return 0


def finding_entry(f, filed=None, dismissed=None, commented=None, record=None):
    entry = {"fp": f["fp"], "severity": f["severity"], "confidence": f["confidence"], "origin": f["origin"],
            "plan": f["plan"], "plan_dir": f["plan_dir"], "task": f["task"], "file": f["file"],
            "summary": (f["text"].splitlines() or [""])[0][:160], "text": f["text"],
            "reviewer": f["reviewer"], "commit": f.get("commit") or "",
            "review": f.get("review"), "swept": f.get("swept"),
            "filed": {"url": filed["url"], "state": filed["state"]} if filed else None,
            "dismissed": dismissed, "record": record}
    entry["status"] = record_status.effective(record, entry, None)
    if commented:
        entry["commented"] = commented    # only a finding with a receipt has the key: the rest is as before
    return entry


def file_findings(args):
    return as_one(filed(args))


def filed(args):
    """What was listed, drafted and created: one answer, or for a run in several repositories one of each. A finding belongs to
    one of them, and so do the issues, the record and the lock that go with it."""
    meta, found, notes = collect(Path(args.run), args.include_plausible, args.all_runs)
    mark_swept(found)
    if not meta.get("repos"):
        return [file_in(args, meta, found, notes)]
    answers, told, most = [], [], args.max_issues
    for part, items in repositories(meta, found):
        own = argparse.Namespace(**{**vars(args), "max_issues": most})
        answers.append({"name": part["name"], **file_in(own, part, items, [] if answers else notes)})
        most = max(0, most - sum(1 for made in answers[-1].get("created") or [] if made.get("url")))
        told.append({entry["fp"] for entry in answers[-1]["findings"]})
    for answer in answers:      # a fingerprint that another one of them has is not missing
        answer["notes"] = [note for note in answer["notes"]
                           if not any(note.startswith(f"--only {fp}:") for fps in told for fp in fps)]
    return answers


def as_one(answers):
    """The answers of the repositories of a run as one object: every entry has its `repo` by its name in the run, and `repos` has
    the `name` and the GitHub name (`repo`) of each."""
    if len(answers) == 1 and "name" not in answers[0]:
        return answers[0]
    lists = ("findings", "already_filed", "drafts", "comments", "created", "commented")
    out = {"repos": [{key: answer[key] for key in ("name", "repo", "online")} for answer in answers],
           "online": all(answer["online"] for answer in answers), "plan": answers[0]["plan"],
           "notes": [note for answer in answers for note in answer["notes"]],
           "warnings": [f"{answer['name']}: {warning}" for answer in answers for warning in answer["warnings"]],
           "summary": {key: sum(answer["summary"][key] for answer in answers) for key in answers[0]["summary"]}}
    for key in lists:
        if any(key in answer for answer in answers):
            out[key] = [{**item, "repo": answer["name"]} for answer in answers for item in answer.get(key) or []]
    out["findings"].sort(key=lambda entry: SEVERITIES.index(entry["severity"]))
    return out


def file_in(args, meta, found, notes):
    ident = run_identity(args, meta)
    repo_path, warnings = run_repository(meta, ident)
    slug = args.repo or github_slug(repo_path) or forge_identity.github_slug(ident)
    if not slug:
        problem = f"{repo_path} has no GitHub origin remote; pass --repo owner/repo"
        if args.apply:
            raise Fail("; ".join(warnings + [problem]))
        warnings = warnings + [f"{problem}. Listing without a repository name: fingerprints are computed with an "
                               "empty one, so they differ from the ones a named repository gives"]
    if args.min_severity:
        cut = SEVERITIES.index(args.min_severity)
        found = [f for f in found if SEVERITIES.index(f["severity"]) <= cut]
    # Filing is list-then-create, so no other filing or dismissal for this repository may run in between: the
    # lock covers the lookup, the drafts (which ask `gh` whether commits are published) and every create.
    with repo_lock(ident, slug or repo_path) if args.apply else contextlib.nullcontext():
        return list_and_file(args, meta, found, notes, repo_path, slug or "", warnings, ident)


def listing(path, include_plausible=True, include_dismissed=True, online=False, all_runs=True):
    """The `--json` object of a listing without `--apply`, for callers in this process (forge-findings, forge-ui).

    Offline unless `online`. Raises Fail (Busy included) exactly as `main` would print it.
    """
    argv = [] if online else ["--offline"]
    argv += ["--include-plausible"] if include_plausible else []
    argv += ["--include-dismissed"] if include_dismissed else []
    argv += ["--all-runs"] if all_runs else []
    return file_findings(build_parser().parse_args([*argv, "--json", "--", str(path)]))


def draft_notes(record):
    """(title, body) a `to-file` record carries for its issue; "" for what it does not."""
    draft = (record or {}).get("draft") if (record or {}).get("status") == "to-file" else None
    draft = draft if isinstance(draft, dict) else {}
    return str(draft.get("title") or ""), str(draft.get("body") or "")


def list_and_file(args, meta, found, notes, repo_path, slug, warnings, ident):
    offline = args.offline or not slug     # no repository name, nothing to ask GitHub about
    # --repo names where to file, which need not be this repository: what was recorded under this one's own name is not
    # said of that one, only what was recorded without a name.
    how = dict(earlier=[""], keep=False) if args.repo else dict(locked=args.apply)
    record, names = carried_record(ident, slug, found, **how)
    receipts = load_comments(ident)
    issues = [] if offline else existing_issues(slug)
    filed = {fp: issue for issue in issues for fp in FP_MARK_RE.findall(issue.get("body") or "")}
    only = set(args.only)
    seen, todo, already, entries = set(), [], [], []
    known = set()
    for f in found:
        f["fp"] = fingerprint(slug, f)
        # an issue filed before the repository had this name on GitHub is marked with the one it had
        marks = [f["fp"], *(fingerprint(name, f) for name in names)]
        known.add(f["fp"])
        rec = record.get(f["fp"])
        if f["fp"] in seen or (only and f["fp"] not in only) \
                or (args.to_file and (rec or {}).get("status") != "to-file"):
            continue
        seen.add(f["fp"])
        issue = next((filed[fp] for fp in marks if fp in filed), None)
        mark = {"at": int(rec["at"]), "reason": rec.get("reason", "")} \
            if rec and rec.get("status") == "dismissed" and isinstance(rec.get("at"), (int, float)) else None
        receipt = next((receipts[fp] for fp in marks if fp in receipts), None)
        entry = finding_entry(f, issue, mark, receipt, rec)
        entries.append(entry)
        if issue:
            already.append({"finding": f["raw"], "issue": issue["url"], "state": issue["state"]})
        elif receipt:                      # commented on an issue as a duplicate: as good as filed
            state = next((i["state"] for i in issues if i["url"] == receipt["issue"]), "UNKNOWN")
            already.append({"finding": f["raw"], "issue": receipt["issue"], "state": state})
        elif f.get("swept"):
            continue                       # fixed in the run by its finding sweep
        elif entry["status"] in ("filed", "fixed", "duplicate"):
            continue                       # the record says it has an issue, is fixed, or is another finding's twin
        elif entry["status"] != "dismissed" or args.include_dismissed:
            todo.append(f)
    notes = notes + [f"--only {fp}: no such open finding" for fp in args.only if fp not in known]
    entries.sort(key=lambda e: SEVERITIES.index(e["severity"]))
    open_issues = [i for i in issues if i.get("state") == "OPEN"]
    open_titles = {norm_title(i["title"]): i["url"] for i in open_issues}
    gates, comments = {}, None
    ready = findings_gate(repo_path) if todo else None
    if ready:
        mode, limits = ready
        urls = {str(i["number"]): i["url"] for i in open_issues}
        answers = ask_findings(repo_path, todo, open_issues, open_titles, args.lang)
        gates = {f["fp"]: gate_fields(f, answers[f["fp"]], mode, limits, urls) for f in todo if f["fp"] in answers}
        for entry in entries:
            if entry["fp"] in gates:
                entry["gate"] = gates[entry["fp"]]
        comments = [] if gates else None
        if mode == "on" and gates:
            comments = [{"issue": gates[f["fp"]]["duplicate_of"], "finding": f["raw"], "fp": f["fp"]}
                        for f in todo if f["fp"] in gates and gates[f["fp"]]["duplicate_of"]]
            todo = [f for f in todo if f["fp"] not in {c["fp"] for c in comments}]
    keyed = {}
    for f in todo:
        if args.title:
            key = "all"
        elif args.group == "finding":
            kept = draft_notes(record.get(f["fp"]))
            key = kept if kept[0] else id(f)     # kept together under one title: one issue
        else:
            key = (f["plan"], f["origin"], f["task"] if args.group == "task" else "")
        keyed.setdefault(key, []).append(f)
    t = TEXT[args.lang]
    drafts = []
    for items in keyed.values():
        items.sort(key=lambda f: SEVERITIES.index(f["severity"]))
        written = [draft_notes(record.get(f["fp"])) for f in items]
        if args.title:
            title = args.title
        elif written[0][0] and len({name for name, _text in written}) == 1:
            title = written[0][0]          # the title a person wrote for it in the record
        elif len(items) == 1:
            title = title_for(items[0], args.lang)
        else:
            scope = (items[0]["task"] or items[0]["plan"]) if args.group == "task" else items[0]["plan"]
            origin = items[0]["origin"]
            if origin == "accepted":
                title = f"[{items[0]['severity']}] {t['group_title_accepted'].format(scope=scope)}"
            else:
                prefix = t["plausible"] if origin == "plausible" else ""
                title = f"[{items[0]['severity']}] {prefix}{t['group_title'].format(scope=scope)}"
        body = body_for(slug, repo_path if meta["repo_path"] else None, items, args.lang, offline)
        extra = list(dict.fromkeys(text for _title, text in written if text))
        if extra:
            body = "\n".join([body, "", f"## {t['notes']}", *[escape(text) for text in extra]])
        drafts.append({"title": title, "severity": items[0]["severity"], "origin": items[0]["origin"],
                       "findings": [f["raw"] for f in items], "fingerprints": [f["fp"] for f in items],
                       "same_title": None if offline else open_titles.get(norm_title(title)),
                       "body": body})
        if any(f["fp"] in gates for f in items):
            drafts[-1]["gate"] = draft_gate([gates[f["fp"]] for f in items if f["fp"] in gates])
    drafts.sort(key=lambda d: SEVERITIES.index(d["severity"]))
    # `online`: GitHub was asked which issues exist. False under --offline and when the repository has no GitHub
    # name, where a listing without --offline still asks nothing (forge-ui says so instead of "read from GitHub").
    out = {"repo": slug, "online": not offline, "plan": meta["plan"], "notes": notes, "warnings": warnings,
           "summary": {"findings": len(seen), "already_filed": len(already),
                       "dismissed": sum(1 for e in entries if e["dismissed"]),
                       **{name: sum(1 for e in entries if e["status"] == status)
                          for name, status in (("fixed", "fixed"), ("duplicate", "duplicate"), ("to_file", "to-file"))},
                       "swept": sum(1 for e in entries if e["swept"]), "drafts": len(drafts),
                       **{o: sum(1 for f in todo if f["origin"] == o)
                          for o in ("tolerated", "accepted", "review", "plausible")}},
           "findings": entries, "already_filed": already, "drafts": drafts}
    if comments is not None:
        out["comments"] = comments
    if args.apply:
        def record_filed(draft, url):
            if url.startswith("https://"):
                set_record_status(ident, draft["fingerprints"], "filed", issue=url)
        out["created"] = create(slug, drafts, args, record_filed)
        for d in drafts:
            d.pop("body")
        if comments:
            by_fp = {f["fp"]: f for f in found}
            out["commented"] = post_comments(ident, comments, by_fp, args.lang)
    return out


def create(slug, drafts, args, on_created=None):
    labels = []
    if args.label:
        res = run(["gh", "label", "list", "--repo", slug, "--limit", "500", "--json", "name"], check=False)
        have = {x["name"] for x in json.loads(res.stdout or "[]")} if res.returncode == 0 else set()
        labels = [x for x in args.label if x in have]
    created = []
    for i, d in enumerate(drafts):
        if i >= args.max_issues:
            created.append({"title": d["title"], "skipped": f"over --max-issues {args.max_issues}; run again"})
            continue
        if d["same_title"] and not args.confirm_new:
            created.append({"title": d["title"], "skipped": "an open issue has the same title", "issue": d["same_title"]})
            continue
        with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8") as fh:
            fh.write(d["body"])
        try:
            cmd = ["gh", "issue", "create", "--repo", slug, "--title", d["title"], "--body-file", fh.name]
            for label in labels:
                cmd += ["--label", label]
            res = run(cmd)
        finally:
            os.unlink(fh.name)
        url = next((w for w in res.stdout.split() if w.startswith("https://")), res.stdout.strip())
        created.append({"title": d["title"], "url": url})
        if on_created:
            on_created(d, url)
    missing = sorted(set(args.label) - set(labels))
    if missing:
        created.append({"note": f"labels not in {slug}, left off: {', '.join(missing)}"})
    return created


def print_human(out, applied):
    s = out["summary"]
    dismissed = f", {s['dismissed']} dismissed" if s["dismissed"] else ""
    dismissed += f", {s['swept']} fixed by the run's finding sweep" if s.get("swept") else ""
    where = f"{out['name']}, {out['repo'] or 'no GitHub remote'}" if out.get("name") else out["repo"] or "(no GitHub remote)"
    print(f"{where} · run {out['plan']}: {s['findings']} finding(s), {s['already_filed']} already filed{dismissed}, "
          f"{s['drafts']} draft(s) ({s['tolerated']} tolerated, {s['accepted']} accepted, "
          f"{s['review']} review, {s['plausible']} plausible)")
    for warning in out["warnings"]:
        print(f"  warning: {warning}")
    for note in out["notes"]:
        print(f"  skipped {note}")
    for a in out["already_filed"]:
        print(f"  filed   {a['issue']} ({a['state'].lower()}): {a['finding'][:100]}")
    if applied:
        for c in out.get("commented", []):
            print(f"  comment failed {c['issue']}: {c['error']}" if "error" in c else f"  commented {c['issue']}")
        for c in out["created"]:
            if "note" in c:
                print(f"  note    {c['note']}")
            elif "url" in c:
                print(f"  created {c['url']}  {c['title']}")
            else:
                print(f"  skipped {c['title']}: {c['skipped']}{' ' + c['issue'] if c.get('issue') else ''}")
        return
    for c in out.get("comments", []):
        print(f"  comment {c['issue']}: {c['finding'][:100]}")
    outdated = {e["fp"] for e in out["findings"] if (e.get("review") or {}).get("outdated") is True}
    for d in out["drafts"]:
        flag = f"  (open issue with the same title: {d['same_title']})" if d["same_title"] else ""
        mark = " (outdated review)" if any(fp in outdated for fp in d["fingerprints"]) else ""
        skip = f"  (not pre-selected: {d['gate']['reason']})" if d.get("gate") and not d["gate"]["preselect"] else ""
        print(f"  draft   {d['title']}{mark}{flag}{skip}")
    if out["drafts"] or out.get("comments"):
        print("Nothing created: add --apply to file these.")


if __name__ == "__main__":
    forge_utf8.again()
    sys.exit(main())
