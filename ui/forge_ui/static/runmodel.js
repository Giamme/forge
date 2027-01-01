/* forge-ui run model: pure data for the 3D stage, the 2D views and the inspector. No DOM, no I/O.
   A plain script in the page (window.ForgeRunModel) and a CommonJS module under node:test.
   plate() is archivision's lib/layout.js (MIT, © 2026 Giamme), with the size function passed in so run
   blocks and task blocks can size themselves. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ForgeRunModel = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const list = v => Array.isArray(v) ? v : [];
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const DONE = new Set(['MERGED', 'PASS', 'NOCHANGES']);
  const BAD = new Set(['FAIL', 'ERROR', 'CONFLICT', 'INFRA', 'TIMEOUT', 'INVALIDATED', 'INTERRUPTED', 'UNKNOWN', 'BLOCKED']);
  // NEEDS_INPUT (an answer) and NEEDS_DECISION (a choice): stopped for the user. EXTERNAL (#227): a step done outside
  // forge, waiting on its owner. Neither DONE nor BAD, so never a failure.
  const WAITING = new Set(['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL']);
  const isWaiting = status => WAITING.has(status);
  const WEIGHT = { low: 1, medium: 2, high: 3 };
  const weight = t => WEIGHT[String(t && t.difficulty || '').toLowerCase()] || 2;
  const alias = spec => spec ? String(spec).split(':')[0] : null;
  const basename = p => p ? String(p).split(/[\\/]/).filter(Boolean).pop() || String(p) : '—';
  // What a run (or a models row) is grouped under: its repository root, else the checkout it started in (an older server).
  const repoKey = run => (run && (run.repo_root || run.repo)) || null;
  // The repositories of a run that works in several of them ([] of any other), and their names where a run's repository is named.
  const reposOf = run => list(run && run.repos).filter(r => r && typeof r.path === 'string');
  const repoNames = run => reposOf(run).map(r => basename(r.root || r.path)).join(', ') || basename(run && run.repo);
  // Whether a run works in this repository, named by its root or by the checkout that the run started in.
  const worksIn = (run, repo) => repoKey(run) === repo || run.repo === repo || reposOf(run).some(r => r.root === repo || r.path === repo);
  // The run list's "by repo" order: the name of each run's repository root.
  const compareRepo = (a, b) => basename(repoKey(a)).localeCompare(basename(repoKey(b)));
  // What a run shows where its repository is named. `name` is the root's basename. `worktree` is the
  // checkout it started in when that is not the root — "forge-c2 (fix/milestone-c2)", or the basename
  // alone when the branch is unknown — and null for the main checkout. A summary that lacks
  // repo_root, repo_worktree and repo_branch (an older server or export) keeps basename(repo). A run in
  // several repositories names them all, and none of its checkouts.
  const repoLabel = run => {
    if (reposOf(run).length) return { name: repoNames(run), worktree: null };
    const name = basename(run && (run.repo_root || run.repo));
    const path = run && typeof run.repo_worktree === 'string' ? run.repo_worktree : '';
    if (!path) return { name, worktree: null };
    const branch = typeof run.repo_branch === 'string' ? run.repo_branch.trim() : '';
    const leaf = basename(path);
    return { name, worktree: branch ? `${leaf} (${branch})` : leaf };
  };
  function fmtDur(s) {
    s = num(s); if (s === null) return '—';
    s = Math.max(0, Math.round(s));
    if (s < 60) return s + 's';
    if (s < 3600) return Math.floor(s / 60) + 'm' + String(s % 60).padStart(2, '0') + 's';
    return Math.floor(s / 3600) + 'h' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') + 'm';
  }

  /* ---------- archivision's plate: one district per layer, wrapped into rows ---------- */
  const GAPX = 18, PADX = 22, TOPPAD = 44, BOTPAD = 16, ROWGAP = 18, DGAP = 18;
  // modules: [{ id, layer, … }] in display order; layers: [{ id }] in display order.
  function plate({ modules, layers }, size) {
    const used = layers.filter(l => modules.some(m => m.layer === l.id));
    if (!modules.length) return { px: 900, py: 400, place: {}, districts: [], rows: 0 };
    const AREA = Math.sqrt(modules.reduce((t, m) => { const [w, d] = size(m); return t + (w + GAPX) * (d + TOPPAD + BOTPAD + ROWGAP); }, 0));
    const PXT = Math.max(2 * PADX + Math.max(...modules.map(m => size(m)[0])),
      Math.round((AREA * 1.12 >= 1600 ? AREA * 1.12 : Math.max(900, Math.min(1600, AREA * 1.35))) / 10) * 10);
    const dists = [];
    for (const l of used) {
      let chunk = [], cw = 2 * PADX - GAPX;
      for (const m of modules.filter(x => x.layer === l.id)) {
        const [w] = size(m);
        if (chunk.length && cw + GAPX + w > PXT) { dists.push({ layer: l.id, mods: chunk }); chunk = []; cw = 2 * PADX - GAPX; }
        chunk.push(m); cw += GAPX + w;
      }
      if (chunk.length) dists.push({ layer: l.id, mods: chunk });
    }
    const rows = []; let row = [], rx = 0;
    for (const d of dists) {
      d.w = 2 * PADX + d.mods.reduce((a, m) => a + size(m)[0], 0) + GAPX * (d.mods.length - 1);
      d.d = TOPPAD + Math.max(...d.mods.map(m => size(m)[1])) + BOTPAD;
      if (row.length && rx + DGAP + d.w > PXT) { rows.push(row); row = []; rx = 0; }
      row.push(d); rx += (row.length > 1 ? DGAP : 0) + d.w;
    }
    if (row.length) rows.push(row);
    const PX = Math.max(PXT, ...rows.map(r => r.reduce((a, d) => a + d.w, 0) + DGAP * (r.length - 1)));
    const place = {}, districts = [];
    let y = 0;
    rows.forEach(r => {
      const w0 = r.reduce((a, d) => a + d.w, 0) + DGAP * (r.length - 1), extra = PX - w0, dmax = Math.max(...r.map(d => d.d));
      let x = 0;
      r.forEach((d, i) => {
        const w = d.w + (i === r.length - 1 ? extra : 0);
        districts.push({ layer: d.layer, x, y, w, d: dmax });
        let bx = x + PADX;
        for (const m of d.mods) { const [bw, bd, bh] = size(m); place[m.id] = [bx, y + TOPPAD, bw, bd, Math.round(bh)]; bx += bw + GAPX; }
        x += w + DGAP;
      });
      y += dmax + ROWGAP;
    });
    return { px: PX, py: y - ROWGAP, place, districts, rows: rows.length };
  }

  /* ---------- statuses ---------- */
  // A waiting task is in neither set: a run with nothing else left is pending, not failed and not done.
  function runState(run) {
    const counts = run && run.counts || {};
    if (counts.RUNNING) return 'live';
    if (Object.keys(counts).some(s => BAD.has(s) && counts[s] > 0)) return 'failed';
    const total = Object.values(counts).reduce((a, n) => a + (n || 0), 0);
    if (total && Object.keys(counts).every(s => DONE.has(s) || !counts[s])) return 'done';
    return 'pending';
  }
  // What one dwarf/qa/task execution ended as, in the task status vocabulary.
  function execStatus(e) {
    if (!e) return 'PENDING';
    if (e.state === 'running') return 'RUNNING';
    if (e.state === 'orphaned') return 'INTERRUPTED';
    if (e.timed_out) return 'TIMEOUT';
    if (e.infra_class) return 'INFRA';
    if (e.role === 'qa' && (e.verdict === 'PASS' || e.verdict === 'FAIL')) return e.verdict;
    if (e.exit_code === 0) return e.role === 'qa' ? 'UNKNOWN' : 'PASS';
    return 'ERROR';
  }
  // The clock a run is drawn at: now, unless the run has not changed for longer than any dispatch may take
  // (twice its timeout), in which case what still says RUNNING died with its process and stops at that point.
  function liveNow(run, now) {
    const t = num(now); if (t === null) return null;
    const upd = num(run && run.updated); if (upd === null) return t;
    const timeout = num(run && run.settings && run.settings.timeout) || 3600;
    return Math.min(t, upd + 2 * Math.max(timeout, 600));
  }
  const execEnd = (e, now) => num(e.ended) ?? (e.state === 'running' && num(now) !== null ? Math.max(num(e.started) || now, now) : num(e.started));

  /* ---------- filters and the atlas (every run on one plate) ---------- */
  function matchRun(run, f, now) {
    f = f || {};
    const text = String(f.text || '').trim().toLowerCase();
    if (text && ![run.goal, run.repo, ...reposOf(run).map(r => r.path), run.run_id, run.path, ...list(run.models)].some(v => String(v || '').toLowerCase().includes(text))) return false;
    if (f.state && runState(run) !== f.state) return false;
    // a saved filter may name the checkout a run started in (a worktree) rather than its root: it still matches that run
    if (f.repo && !worksIn(run, f.repo)) return false;
    if (f.kind && run.kind !== f.kind) return false;
    if (f.model && !list(run.models).some(m => alias(m) === f.model)) return false;
    if (f.ageDays && num(now) !== null && !(num(run.updated) !== null && run.updated >= now - f.ageDays * 86400)) return false;
    if (f.verdict) {
      // An outdated published review matches OUTDATED, not the verdict it gave.
      const review = runReviewStatus(run);
      const v = review != null ? review : (run.verification_status || null);
      if (f.verdict === 'none' ? v : v !== f.verdict) return false;
    }
    return true;
  }
  function filterOptions(runs) {
    const repos = new Map(), models = new Set();
    for (const r of list(runs)) {
      for (const key of [repoKey(r), ...reposOf(r).map(one => one.root || one.path)]) if (key && !repos.has(key)) repos.set(key, basename(key));
      for (const m of list(r.models)) if (alias(m)) models.add(alias(m));
    }
    return { repos: [...repos].map(([path, name]) => ({ path, name })), models: [...models].sort() };
  }
  const atlasSize = m => {
    const n = Math.max(1, m.tasks.length);
    return [clamp(170 + Math.min(24, n) * 9, 190, 400), 150, 36 + Math.min(26, n * 1.4)];
  };
  // The newest runs first; by default the last `limit` runs within `days` (never fewer than `floor` when there are any).
  function atlasModel(runs, f, { now = null, showAll = false, limit = 60, days = 14, floor = 12 } = {}) {
    const sorted = list(runs).slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));
    let shown = sorted;
    if (!showAll) {
      const recent = num(now) === null ? sorted : sorted.filter(r => (r.updated || 0) >= now - days * 86400);
      shown = (recent.length >= Math.min(floor, sorted.length) ? recent : sorted.slice(0, floor)).slice(0, limit);
    }
    const layers = [], seen = new Set();
    const layerOf = r => 'repo:' + (repoKey(r) || '?');
    for (const r of shown) {
      const id = layerOf(r), key = repoKey(r);
      if (!seen.has(id)) { seen.add(id); layers.push({ id, name: basename(key), repo: key }); }
    }
    const modules = shown.map(r => ({ id: r.key, layer: layerOf(r), run: r, state: runState(r),
      tasks: list(r.task_statuses).length ? list(r.task_statuses) : Object.entries(r.counts || {}).flatMap(([s, n]) => Array.from({ length: Math.min(n, 60) }, (_, i) => ({ id: s + i, status: s }))),
      match: matchRun(r, f, now) }));
    const p = plate({ modules, layers }, atlasSize);
    return { layers, modules, ...p, hidden: sorted.length - shown.length, total: sorted.length, matches: modules.filter(m => m.match).length };
  }

  /* ---------- the plan: waves as districts, then the finish line ---------- */
  // Column of every task: its wave, else one right of its deepest dependency (graph.js's rule).
  function columns(tasks) {
    const byId = new Map(list(tasks).map(t => [t.id, t])), col = new Map(), floating = [];
    for (const t of list(tasks)) {
      const w = Math.floor(Number(t.wave));
      if (t.wave !== null && t.wave !== undefined && Number.isFinite(w) && w >= 1) col.set(t.id, w); else { col.set(t.id, 1); floating.push(t); }
    }
    for (let pass = 0; pass < floating.length + 1; pass++) {
      let changed = false;
      for (const t of floating) {
        let deepest = 0;
        for (const d of list(t.deps)) if (d !== t.id && byId.has(d)) deepest = Math.max(deepest, col.get(d));
        const want = deepest ? deepest + 1 : 1;
        if (want !== col.get(t.id)) { col.set(t.id, want); changed = true; }
      }
      if (!changed) break;
    }
    return { col, inferred: new Set(floating.map(t => t.id)) };
  }
  const TASK_H = { low: 42, medium: 54, high: 66 };
  const planSize = m => m.kind === 'task' ? [230, 168, TASK_H[String(m.task.difficulty || '').toLowerCase()] || 50] : [210, 150, 46];
  // Integration is running only while a task is; a finished run with a task that never merged is blocked there.
  function integrationStatus(statuses) {
    if (!statuses.length) return 'PENDING';
    if (statuses.some(s => s === 'RUNNING')) return 'RUNNING';
    if (statuses.every(s => s === 'MERGED')) return 'MERGED';
    if (statuses.some(s => s === 'PENDING' || s === 'PASS' || s === 'AWAITING')) return 'PENDING';
    // only the user is missing (an answer or a decision): the integration waits, not for a fix
    if (statuses.some(isWaiting) && statuses.every(s => s === 'MERGED' || isWaiting(s))) return 'WAITING';
    return 'BLOCKED';
  }
  // How one final review reads as a stage. OUTDATED only once it is done and the reader says the
  // integration branch has moved: a running review, and a review the reader still calls current, keep their verdict.
  function finalStatus(fr) {
    if (!fr || typeof fr !== 'object') return null;
    if (fr.state === 'running') return 'RUNNING';
    if (fr.state === 'infra') return 'INFRA';
    if (fr.state === 'done' && fr.outdated === true) return 'OUTDATED';
    return fr.verdict || 'UNKNOWN';
  }
  // RunSummary carries the published verdict as a string plus final_review_outdated. Same rule as finalStatus.
  function runReviewStatus(summary) {
    if (!summary) return null;
    const v = summary.final_review;
    if (v && typeof v === 'object') return finalStatus(v);
    if (typeof v !== 'string' || !v) return null;
    return summary.final_review_outdated === true ? 'OUTDATED' : v;
  }
  // The lamp and status word for a task. Accepting a merge does not change the recorded status
  // or the run's counts: only the display says ACCEPTED, and only once the task has merged.
  function taskStatus(t) {
    if (!t) return 'PENDING';
    if (t.status === 'MERGED' && t.accepted === true) return 'ACCEPTED';
    return t.status || 'PENDING';
  }
  // An infrastructure stop's cause as a short label, shared by the task table, the panel and the checks view.
  // A cause the page does not know (an older run's `quota`) is shown as it was written; no cause is null.
  const CAUSE_LABELS = { capacity: 'at capacity', rate_limit: 'rate limited', usage_limit: 'usage limit', budget: 'out of budget',
    auth: 'login needed', network: 'network down', provider_down: 'provider down', empty: 'empty answer', cancelled: 'cancelled' };
  const causeLabel = cause => cause ? (Object.prototype.hasOwnProperty.call(CAUSE_LABELS, cause) ? CAUSE_LABELS[cause] : String(cause)) : null;
  // Words the page shows in place of a status word. IMPLEMENTED is a member whose work is in and whose group has not reviewed it,
  // SPLITTING a task that a planner is asked to split now, AWAITING one that is reviewed again once another task's change is in.
  const STATUS_LABELS = { IMPLEMENTED: 'awaiting group review', EXTERNAL: 'waiting on a person', SPLITTING: 'being split', AWAITING: 'awaiting another task' };
  function statusLabel(status) {
    const word = status == null ? '' : String(status);
    return Object.prototype.hasOwnProperty.call(STATUS_LABELS, word) ? STATUS_LABELS[word] : word;
  }
  // The status word, with an INFRA task's cause after it (`INFRA · usage limit`); plain `INFRA` when no cause was recorded.
  // One with a label reads as that. The word itself stays the lamp class (taskStatus).
  function statusText(t) {
    const status = taskStatus(t);
    if (status === 'INFRA') {
      const label = causeLabel(t.infra && t.infra.cause);
      return label ? `INFRA · ${label}` : status;
    }
    return statusLabel(status);
  }
  const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // When a limit resets, in local time: `resets 14:05` today, `resets Fri 09:00` within the next six days, else
  // `resets Nov 3 09:00`. Null without a reset (epoch seconds, or null) or without now to compare it with.
  function resetText(epoch, now) {
    const at = num(epoch), t = num(now);
    if (at === null || t === null) return null;
    const when = new Date(at * 1000), today = new Date(t * 1000);
    if (Number.isNaN(when.getTime()) || Number.isNaN(today.getTime())) return null;
    const clock = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
    const days = Math.round((new Date(when.getFullYear(), when.getMonth(), when.getDate()) - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
    if (days === 0) return `resets ${clock}`;
    if (days > 0 && days < 7) return `resets ${DAY_NAMES[when.getDay()]} ${clock}`;
    return `resets ${MONTH_NAMES[when.getMonth()]} ${when.getDate()} ${clock}`;
  }
  // Verdict column and the 2D graph's tick or cross. text is the words, status the lamp class,
  // mark the cross (FAIL) or tick (PASS). An acceptance names FAIL or UNKNOWN and never invents a FAIL,
  // and it draws no mark: the graph must not put a red cross on a task a human accepted.
  function taskVerdict(t) {
    if (taskStatus(t) === 'ACCEPTED') {
      const over = t.accepted_over === 'FAIL' || t.accepted_over === 'UNKNOWN' ? t.accepted_over : null;
      return { text: over ? over + ' · accepted' : 'accepted', status: 'accepted', mark: null };
    }
    const v = t && t.verdict ? String(t.verdict) : null;
    return { text: v, status: v ? v.toLowerCase() : 'unknown', mark: v === 'PASS' || v === 'FAIL' ? v : null };
  }
  // One attempt in the history. The attempt that was accepted is ACCEPTED; every earlier attempt
  // keeps the status it ended with. execStatus itself is unchanged, so a QA part still shows the
  // reviewer's verdict and an execution detail does too.
  function attemptStatus(task, attempt, raw) {
    if (taskStatus(task) !== 'ACCEPTED') return raw;
    const n = num(attempt), want = num(task.accepted_attempt);
    if (n !== null && want !== null && n === want) return 'ACCEPTED';
    return raw;
  }
  // The send-backs forge writes into attempts.tsv without a reviewer's verdict. The task status stays FAIL, but each
  // is a failed attempt with its own word, and a note says what forge did with it.
  const SENT_BACK = new Map([['BOUNCED', 'sent back: the review left blocking findings unaddressed'],
    ['INCOMPLETE', 'sent back: the dwarf said it did not finish'],
    ['CUTOFF', 'sent back: the dwarf hit its output limit before it wrote anything']]);
  const attemptNote = status => SENT_BACK.get(status) || null;
  const attemptFailed = status => status === 'FAIL' || status === 'ERROR' || SENT_BACK.has(status);
  // The run's attribution (attribution.json) as the line under its verification result, or null when it names nothing.
  function attributionLine(a) {
    if (!a || typeof a !== 'object') return null;
    const n = num(a.verification_runs), runs = (word) => n === null ? '' : ` (${n} ${word}${n === 1 ? '' : 's'})`;
    if (a.culprit) return `integration failure: merge ${a.culprit} breaks verification${runs('verification run')}`;
    if (a.base_fails === true) return `the base already fails verification${runs('run')}`;
    if (a.inconclusive) return `attribution inconclusive: ${a.inconclusive}${runs('run')}`;
    return null;
  }
  function shortTip(tip) {
    if (tip === null || tip === undefined || tip === '') return '—';
    return String(tip).slice(0, 7);
  }
  // "<verdict> at <tip7>; N tasks merged since: <ids>", ids cut after 5.
  function reviewSinceLine(src) {
    if (!src) return '';
    const ids = list(src.merged_since).map(id => String(id));
    const shown = ids.slice(0, 5), extra = ids.length - shown.length;
    const names = shown.join(', ') + (extra > 0 ? ' +' + extra + ' more' : '');
    const n = ids.length;
    return `${src.verdict || 'UNKNOWN'} at ${shortTip(src.tip)}; ${n} ${n === 1 ? 'task' : 'tasks'} merged since` + (names ? ': ' + names : '');
  }
  // The newest final review that had started by t. Same pick stateAt has always made.
  function reviewAt(run, t) {
    const started = r => num(r && r.started) ?? num(r && r.at);
    const fr = list(run && run.final_reviews).filter(r => r && (started(r) ?? Infinity) <= t);
    return fr.sort((a, b) => (a.at || 0) - (b.at || 0)).pop() || null;
  }
  // When an outdated review starts to show as OUTDATED. The current flag is the truth; this only places it.
  // First id in merged_since, else (that list is empty) the first merge at or after the review's `at`,
  // else the review's end when no merge time is known. A current review (outdated false or null) has no moment.
  function outdatedMoment(run, review) {
    if (!review || review.outdated !== true) return null;
    const merges = list(run && run.integration && run.integration.merged).filter(m => m && num(m.at) !== null);
    const since = list(review.merged_since);
    if (since.length) {
      const times = merges.filter(m => m.id === since[0]).map(m => m.at);
      if (times.length) return Math.min(...times);
      return num(review.ended);
    }
    const at = num(review.at);
    if (at !== null) {
      const later = merges.filter(m => m.at >= at).map(m => m.at);
      if (later.length) return Math.min(...later);
    }
    return num(review.ended);
  }
  // Status of one review at time t. Before it ends it is RUNNING. OUTDATED only at and after outdatedMoment,
  // and only when the review is done and currently outdated, so the present matches finalStatus.
  function finalAt(run, review, t) {
    if (!review) return 'NONE';
    if (review.state === 'running') return 'RUNNING';
    const ended = num(review.ended);
    const end = ended !== null ? ended : (review.state === 'done' || review.state === 'infra' ? num(review.at) : null);
    if (end === null) return finalStatus(review) || 'RUNNING';
    if (end > t) return 'RUNNING';
    if (review.state === 'infra') return 'INFRA';
    if (review.state === 'done' && review.outdated === true) {
      const from = outdatedMoment(run, review);
      if (from === null || t >= from) return 'OUTDATED';
    }
    return review.verdict || 'UNKNOWN';
  }
  function finishState(run) {
    const fr = run.final_review, v = run.verification, ig = run.integration;
    const tasks = list(run.tasks), merged = tasks.filter(t => t.status === 'MERGED').length;
    const frObj = fr && typeof fr === 'object' ? fr : null;
    return {
      integration: { status: integrationStatus(tasks.map(t => t.status)),
        merged, total: tasks.length, base: ig && ig.base || null, accepted: ig && ig.accepted || null },
      verification: { status: v && v.state === 'running' ? 'RUNNING' : v && v.status ? String(v.status).toUpperCase() : 'PENDING',
        command: v && v.command || null, runs: list(v && v.runs).length, mode: v && v.mode === 'lanes' && list(v.lanes).length ? 'lanes' : 'single',
        lanes: list(v && v.lanes).map(l => ({ name: l.name, state: l.state })), reruns: list(v && v.runs).filter(r => r.kind !== 'initial').length },
      final: { status: !frObj ? (run.settings && run.settings.final_qa ? 'PENDING' : 'NONE') : finalStatus(frObj),
        requested: !!(fr || run.settings && run.settings.final_qa), spec: frObj && frObj.spec || run.settings && run.settings.final_qa || null, findings: frObj && frObj.findings || null,
        count: list(run.final_reviews).length,
        verdict: frObj && frObj.verdict || null, tip: frObj && frObj.tip || null, merged_since: list(frObj && frObj.merged_since) },
    };
  }
  function planModel(run) {
    const tasks = list(run && run.tasks), solo = run && run.kind === 'solo';
    const { col, inferred } = columns(tasks);
    const used = [...new Set(tasks.map(t => col.get(t.id)))].sort((a, b) => a - b);
    const layers = used.map(c => ({ id: 'w' + c, name: solo ? 'Solo run' : 'Wave ' + c + (tasks.some(t => col.get(t.id) === c && inferred.has(t.id)) && !list(run.waves).length ? ' · inferred' : ''), wave: c }));
    const modules = tasks.map(t => ({ id: 't:' + t.id, kind: 'task', layer: 'w' + col.get(t.id), task: t }));
    const flows = [];
    const ids = new Set(tasks.map(t => t.id));
    for (const t of tasks) for (const d of new Set(list(t.deps))) if (ids.has(d) && d !== t.id) flows.push({ from: 't:' + d, to: 't:' + t.id, kind: 'dep' });
    if (!solo && tasks.length) {
      layers.push({ id: 'finish', name: 'Finish', finish: true });
      for (const [id, name] of [['f:integration', 'Integration'], ['f:verification', 'Verification'], ['f:final', 'Final review']]) modules.push({ id, kind: 'finish', layer: 'finish', name });
      const needed = new Set(tasks.flatMap(t => list(t.deps)));
      for (const t of tasks) if (!needed.has(t.id)) flows.push({ from: 't:' + t.id, to: 'f:integration', kind: 'finish' });
      flows.push({ from: 'f:integration', to: 'f:verification', kind: 'finish' }, { from: 'f:verification', to: 'f:final', kind: 'finish' });
    }
    const p = plate({ modules, layers }, planSize);
    return { layers, modules, flows, ...p, finish: solo ? null : finishState(run) };
  }

  /* ---------- inside a task: one zone per attempt, its dwarf, its review and the shadow reviews ---------- */
  // shadow.status is written only when a shadow review ends (done, timeout, error, …): none means it still runs
  const shadowStatus = s => s.verdict || (s.status == null ? 'RUNNING' : s.status === 'done' ? 'UNKNOWN' : s.status === 'timeout' || s.status === 'overtime' ? 'TIMEOUT' : 'ERROR');
  function taskParts(task) {
    const execs = list(task && task.executions);
    const byAttempt = new Map();
    const put = (a, p) => { const k = a == null ? 'other' : String(a); if (!byAttempt.has(k)) byAttempt.set(k, []); byAttempt.get(k).push(p); };
    for (const e of execs) {
      if (e.role !== 'dwarf' && e.role !== 'qa') continue;
      // The part keeps execStatus. The accepted attempt is relabelled by attemptStatus on the
      // attempt itself; painting this part ACCEPTED would hide the reviewer's verdict.
      put(e.attempt, { id: e.id, kind: e.role, exec: e, status: execStatus(e), label: e.role === 'dwarf' ? 'DWARF' : 'QA', spec: e.model && e.model.spec || null, attempt: e.attempt });
    }
    for (const s of list(task && task.shadow)) {
      put(s.attempt, { id: 'shadow:' + s.attempt + '-' + s.k, kind: 'shadow', shadow: s, exec: s.execution ? { id: s.execution } : null,
        status: shadowStatus(s), label: 'SHADOW', spec: s.spec || null, attempt: s.attempt });
    }
    if (!byAttempt.size) {
      put(1, { id: 'plan:dwarf', kind: 'dwarf', planned: true, status: 'PENDING', label: 'DWARF', spec: task && task.dwarf || null, attempt: 1 });
      put(1, { id: 'plan:qa', kind: 'qa', planned: true, status: 'PENDING', label: 'QA', spec: task && task.qa || null, attempt: 1 });
    }
    const keys = [...byAttempt.keys()].sort((a, b) => a === 'other' ? 1 : b === 'other' ? -1 : Number(a) - Number(b));
    const order = { dwarf: 0, qa: 1, shadow: 2 };
    const zones = [], parts = [], links = [];
    for (const k of keys) {
      const ps = byAttempt.get(k).sort((a, b) => order[a.kind] - order[b.kind] || (num(a.exec && a.exec.started) || 0) - (num(b.exec && b.exec.started) || 0));
      zones.push({ name: k === 'other' ? 'Other' : 'Attempt ' + k, attempt: k === 'other' ? null : Number(k), parts: ps.map(p => p.id) });
      parts.push(...ps);
      const dw = ps.filter(p => p.kind === 'dwarf').pop(), qa = ps.filter(p => p.kind === 'qa').pop();
      if (dw && qa) links.push({ from: dw.id, to: qa.id, kind: 'flow' });
      for (const sh of ps.filter(p => p.kind === 'shadow')) if (qa) links.push({ from: qa.id, to: sh.id, kind: 'shadow', agree: sh.shadow.agreement || 'unknown' });
    }
    // Between attempts: the review that failed attempt n hands over to the next dwarf, labelled with the
    // models when that retry was escalated. Escalations are matched by time: their attempt column counts differently.
    const byId = new Map(parts.map(p => [p.id, p]));
    const handover = i => {
      const prev = zones[i - 1].parts.map(id => byId.get(id)).filter(p => p.kind !== 'shadow'), next = zones[i].parts.map(id => byId.get(id));
      return [prev[prev.length - 1], next.find(p => p.kind === 'dwarf') || next[0]];
    };
    const escalated = new Map();
    for (const esc of list(task && task.escalations)) {
      const at = num(esc.at); if (at === null) continue;
      const z = zones.findIndex(z => z.attempt !== null && z.parts.some(id => { const e = byId.get(id).exec; return e && num(e.started) !== null && e.started >= at; }));
      if (z > 0 && !escalated.has(z)) escalated.set(z, esc);
    }
    for (let i = 1; i < zones.length; i++) {
      const [a, b] = handover(i), esc = escalated.get(i);
      if (a && b) links.push(esc ? { from: a.id, to: b.id, kind: 'escalation', label: `${esc.from || '?'} → ${esc.to || '?'}` } : { from: a.id, to: b.id, kind: 'retry' });
    }
    return { zones, parts, links };
  }

  /* ---------- timings ---------- */
  function taskTimes(task, run, now) {
    const execs = list(task && task.executions).filter(e => e.role === 'task' || e.role === 'solo');
    const all = list(task && task.executions);
    const starts = (execs.length ? execs : all).map(e => num(e.started)).filter(v => v !== null);
    const ends = (execs.length ? execs : all).map(e => execEnd(e, now)).filter(v => v !== null);
    const first = starts.length ? Math.min(...starts) : null, last = ends.length ? Math.max(...ends) : null;
    const model = all.filter(e => e.role === 'dwarf' || e.role === 'qa').reduce((a, e) => a + (num(e.phases && e.phases.model) || 0), 0);
    const busy = execs.reduce((a, e) => { const s = num(e.started), x = execEnd(e, now); return a + (s !== null && x !== null ? x - s : 0); }, 0);
    let ready = null;
    if (run) {
      const byId = new Map(list(run.tasks).map(t => [t.id, t]));
      const deps = list(task.deps).map(d => byId.get(d)).filter(Boolean);
      const at = deps.map(d => num(d.merged_at)).filter(v => v !== null);
      ready = deps.length ? (at.length === deps.length ? Math.max(...at) : null) : num(run.timeline && run.timeline.started);
    }
    const tokens = all.reduce((a, e) => { const t = e.tokens || {}; return { input: a.input + (num(t.input) || 0), output: a.output + (num(t.output) || 0), cached: a.cached + (num(t.cached) || 0) }; }, { input: 0, output: 0, cached: 0 });
    return { first, last, busy, model, overhead: Math.max(0, busy - model), wait: first !== null && ready !== null ? Math.max(0, first - ready) : null, ready, tokens };
  }
  function metricValue(task, metric, run, now) {
    if (!task) return null;
    if (metric === 'duration') { const t = taskTimes(task, null, now); return t.busy || null; }
    if (metric === 'tokens') { const t = taskTimes(task, null, now).tokens; return t.input + t.output || null; }
    if (metric === 'attempts') return num(task.attempt) || list(task.executions).filter(e => e.role === 'task').length || null;
    if (metric === 'model') return alias(task.dwarf);
    return null;
  }

  /* ---------- projected schedule: forge-schedule.py's rules, run forward from now ---------- */
  function normPath(p) {
    const out = [];
    for (const s of String(p).split('/')) { if (!s || s === '.') continue; if (s === '..' && out.length && out[out.length - 1] !== '..') out.pop(); else out.push(s); }
    return (String(p).startsWith('/') ? '/' : '') + out.join('/') || '.';
  }
  function overlap(a, b) {
    const A = list(a).filter(p => p && p !== '-').map(normPath), B = list(b).filter(p => p && p !== '-').map(normPath);
    return A.some(x => B.some(y => x === '.' || y === '.' || x === y || x.startsWith(y + '/') || y.startsWith(x + '/')));
  }
  function estimates(run) {
    const tasks = list(run && run.tasks), samples = [];
    for (const t of tasks) for (const e of list(t.executions)) if (e.role === 'task' && num(e.duration_s) !== null) samples.push(e.duration_s / weight(t));
    samples.sort((a, b) => a - b);
    const unit = samples.length ? samples[Math.floor(samples.length / 2)] : 600;
    return t => Math.max(30, unit * weight(t));
  }
  function projectSchedule(run, { now = null, maxParallel = null } = {}) {
    const tasks = list(run && run.tasks), est = estimates(run), cap = Math.max(1, num(maxParallel) || num(run && run.settings && run.settings.max_parallel) || 3);
    const byId = new Map(tasks.map(t => [t.id, t]));
    const lastEnd = Math.max(...tasks.flatMap(t => list(t.executions).map(e => execEnd(e, now)).filter(v => v !== null)), num(run && run.timeline && run.timeline.started) || 0);
    let clock = num(now) !== null ? now : lastEnd || 0;
    const merged = new Map(), active = new Map(), out = {};
    for (const t of tasks) {
      if (t.status === 'MERGED') merged.set(t.id, num(t.merged_at) || clock);
      else if (t.status === 'PASS') merged.set(t.id, clock);   // the scheduler merges a saved PASS before anything starts
      else if (t.status === 'RUNNING') {
        const tl = taskTimes(t, null, clock);
        const end = Math.max(clock + 30, (tl.first !== null ? tl.first : clock) + est(t));
        active.set(t.id, end); out[t.id] = { start: tl.first !== null ? tl.first : clock, end, running: true };
      }
    }
    const pending = tasks.filter(t => !merged.has(t.id) && !active.has(t.id) && ['PENDING', 'BLOCKED', 'INFRA'].includes(t.status || 'PENDING')).map(t => t.id);
    let guard = tasks.length * 4 + 8;
    while ((pending.length || active.size) && guard-- > 0) {
      for (const id of pending.slice()) {
        if (active.size >= cap) break;
        const t = byId.get(id);
        if (list(t.deps).some(d => byId.has(d) && !merged.has(d))) continue;
        if ([...active.keys()].some(o => overlap(t.files, byId.get(o).files))) continue;
        const end = clock + est(t);
        active.set(id, end); out[id] = { start: clock, end, ghost: true };
        pending.splice(pending.indexOf(id), 1);
      }
      if (!active.size) break;
      const [id, end] = [...active].sort((a, b) => a[1] - b[1])[0];
      clock = Math.max(clock, end); active.delete(id); merged.set(id, end);
    }
    for (const id of pending) out[id] = { start: null, end: null, blocked: true };
    return out;
  }

  /* ---------- the run's clock: hours in which nothing ran are folded ---------- */
  // A run that was stopped overnight, or that waited hours for an answer or for a usage limit, is mostly nothing: on a
  // plain axis its work is a few ticks at both ends, and a replay plays the night. So whatever places a run on time
  // (the execution, the replay and its slider) goes by a clock that runs as time does while anything ran, and passes
  // over a longer stretch of nothing in 4% of the time worked. Longer is five minutes, which are the pace of a run, or a
  // quarter of the work of a shorter one (from a minute on), and twice what is left of it.
  const FOLD_SHARE = .04;
  const foldsFrom = width => Math.max(2 * width, clamp(width / FOLD_SHARE / 4, 60, 300));
  // spans: [[start, end], …] in seconds since the epoch, in any order; a moment is a span without a length. fold: how
  // wide a folded stretch is, to keep an axis as it was while its last block grows.
  function clockOf(spans, { fold = null } = {}) {
    const busy = [];
    for (const [s, e] of spans.slice().sort((a, b) => a[0] - b[0])) {
      const last = busy[busy.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e); else busy.push([s, Math.max(s, e)]);
    }
    if (!busy.length) return null;
    const start = busy[0][0], end = busy[busy.length - 1][1];
    const width = num(fold) ?? Math.max(1, FOLD_SHARE * busy.reduce((sum, [s, e]) => sum + e - s, 0));
    const folds = [];
    let gone = 0;   // the seconds taken out so far
    for (let i = 1; i < busy.length; i++) {
      const from = busy[i - 1][1], to = busy[i][0];
      if (to - from <= foldsFrom(width)) continue;
      folds.push({ from, to, at: from - start - gone });
      gone += to - from - width;
    }
    // at: where a moment is on this clock, in its seconds since the start; time: the moment there
    const at = t => {
      let out = t - start;
      for (const f of folds) {
        if (t <= f.from) break;
        if (t < f.to) return f.at + (t - f.from) / (f.to - f.from) * width;
        out -= f.to - f.from - width;
      }
      return out;
    };
    const time = c => {
      let out = start + c;
      for (const f of folds) {
        if (c <= f.at) break;
        if (c < f.at + width) return f.from + (c - f.at) / width * (f.to - f.from);
        out += f.to - f.from - width;
      }
      return out;
    };
    // The moments a ruler names, up to `until` on this clock: every `step` seconds from the start, and the first after
    // each fold, all with room to be read; of two folds close together the later one has the name, for more follows it.
    // words(seconds): how the ruler says a moment. It says nothing twice: after an hour there are no half minutes in it.
    const ticks = (step, until, words = fmtDur) => {
      const room = .6 * step, named = [], out = [start];
      for (const { to } of folds.slice().reverse()) if (!named.length || at(named[0]) - at(to) >= room) named.unshift(to);
      const add = t => { if (words(t - start) !== words(out[out.length - 1] - start)) out.push(t); };
      for (let i = 0; i <= folds.length; i++) {
        const from = i ? folds[i - 1].to : start, to = i < folds.length ? folds[i].from - step / 3 : time(until);
        if (named.includes(from)) add(from);
        for (let n = Math.ceil((from - start + room) / step); start + n * step <= to; n++) add(start + n * step);
      }
      return out;
    };
    return { start, end, total: at(end), fold: width, folds, at, time, ticks };
  }
  // runClock is the clock of what the run did, from its first start to its last end (timeRange); null before it starts.
  function runClock(run, { now = null } = {}) {
    const range = timeRange(run, now); if (!range) return null;
    const spans = [[range.start, range.start], [range.end, range.end]];
    const add = (s, e) => { if (s !== null && s >= range.start) spans.push([s, e !== null && e > s ? e : s]); };
    for (const t of list(run.tasks)) { for (const x of list(t.executions)) add(num(x.started), execEnd(x, now)); add(num(t.merged_at), null); }
    for (const m of list(run.integration && run.integration.merged)) add(num(m && m.at), null);
    for (const r of list(run.final_reviews)) add(num(r.started) ?? num(r.at), execEnd(r, now));
    for (const v of list(run.timeline && run.timeline.verifications)) add(num(v.started), execEnd(v, now));
    for (const l of list(run.verification && run.verification.lanes)) for (const r of list(l && l.runs)) add(num(r && r.started) ?? num(r && r.ended), num(r && r.ended));
    return clockOf(spans);
  }

  /* ---------- execution: attempts placed on the run's clock, in lanes ---------- */
  const LANE_D = 118, BLOCK_D = 90, EXEC_PAD = 40, RULER = 60;
  function execItems(run, now) {
    const items = [];
    for (const t of list(run && run.tasks)) {
      const execs = list(t.executions);
      let tops = execs.filter(e => e.role === 'task');
      if (!tops.length) tops = execs.filter(e => e.role === 'solo');
      if (!tops.length && execs.length) {             // no task-level record: span its dwarf and qa calls
        const s = Math.min(...execs.map(e => num(e.started)).filter(v => v !== null));
        if (Number.isFinite(s)) tops = [{ id: 'span:' + t.id, role: 'task', started: s, ended: Math.max(...execs.map(e => execEnd(e, now) || s)), state: execs.some(e => e.state === 'running') ? 'running' : 'done', attempt: t.attempt, synthetic: true }];
      }
      const rows = list(t.attempts);
      for (const e of tops) {
        const start = num(e.started); if (start === null) continue;
        const kids = execs.filter(k => k !== e && (k.parent === e.id || e.synthetic || (tops.length === 1 && !k.parent && (k.role === 'dwarf' || k.role === 'qa'))));
        const row = rows.filter(r => r.attempt === e.attempt).pop();
        let status = e.state === 'running' ? 'RUNNING' : row ? row.status : e.state === 'orphaned' ? 'INTERRUPTED' : t.status === 'MERGED' && e === tops[tops.length - 1] ? 'MERGED' : execStatus(e);
        if (e === tops[tops.length - 1] && t.status === 'MERGED') status = 'MERGED';
        status = attemptStatus(t, e.attempt, status);
        const end = execEnd(e, now);
        const running = kids.find(k => k.state === 'running');
        items.push({ id: e.id, task: t.id, attempt: e.attempt, start, end: end !== null ? Math.max(end, start) : start, running: e.state === 'running',
          status, role: running ? running.role : null, phase: running ? running.phase : null,
          segs: kids.filter(k => k.role === 'dwarf' || k.role === 'qa').map(k => ({ id: k.id, role: k.role, start: num(k.started), end: execEnd(k, now), status: execStatus(k) })).filter(s => s.start !== null) });
      }
    }
    return items;
  }
  // A verification run's status: exit 0 passed, any other exit failed, no exit is RUNNING while it runs and UNKNOWN after.
  const runStatus = (exit, running) => exit === 0 ? 'PASS' : num(exit) !== null ? 'FAIL' : running ? 'RUNNING' : 'UNKNOWN';
  const LANE_STATUS = { flaky: 'FLAKY', known: 'KNOWN' };
  // The finish rows' verification items, each with its `row`: in lanes mode a row per lane of the newest verification,
  // one item per run of it (the newest verification's earlier executions stay boxes on a VERIFY row); in single mode
  // the newest verification split into its runs, back to back from its start (`approx`: the execution also covers
  // discovery and fingerprinting, and a run's duration its fingerprint), else one box per execution.
  function verifyItems(run, now) {
    const v = run && run.verification, execs = list(run && run.timeline && run.timeline.verifications).filter(e => num(e.started) !== null);
    const newest = execs.reduce((a, e) => !a || e.started >= a.started ? e : a, null);
    const lanes = v && v.mode === 'lanes' ? list(v.lanes).filter(l => l && l.name) : [];
    const out = [];
    for (const e of execs) {
      if (e === newest && lanes.length) continue;
      const runs = e === newest ? list(v && v.runs) : [];
      const running = e.state === 'running';
      if (!runs.length) {
        out.push({ id: e.id, kind: 'verification', row: 'verification', start: e.started, end: execEnd(e, now) || e.started,
          status: running ? 'RUNNING' : e.exit_code === 0 ? 'PASS' : e.exit_code == null ? 'UNKNOWN' : 'FAIL', segs: [] });
        continue;
      }
      let t = e.started;
      runs.forEach((r, i) => {
        const d = Math.max(0, num(r.duration_s) || 0), rerun = r.kind !== 'initial';
        out.push({ id: `vrun:${e.id}:${r.n ?? i + 1}`, kind: 'verification', row: 'verification', exec: e.id, approx: true, rerun,
          start: t, end: t + d, status: runStatus(num(r.exit), false), segs: [],
          title: `verify · run ${r.n ?? i + 1}${rerun ? ' (' + String(r.kind).replace('_', ' ') + ')' : ''} · approximate placement` });
        t += d;
      });
      // runs.tsv gains a row when a run ends: a verification still going is in a run that is not listed yet
      if (running && num(now) !== null && now > t) out.push({ id: `vrun:${e.id}:now`, kind: 'verification', row: 'verification', exec: e.id, approx: true,
        start: t, end: now, status: 'RUNNING', segs: [], title: 'verify · the current run · approximate placement' });
    }
    for (const l of lanes) {
      const runs = list(l.runs);
      runs.forEach((r, i) => {
        const s = num(r.started); if (s === null) return;
        const last = i === runs.length - 1, running = last && l.state === 'running' && num(r.ended) === null;
        const end = num(r.ended) ?? (running && num(now) !== null ? Math.max(s, now) : s);
        const status = last && LANE_STATUS[l.state] ? LANE_STATUS[l.state] : runStatus(num(r.exit), running);
        const k = num(r.k) ?? i + 1, rerun = r.kind === 'rerun';
        const notes = [l.group ? 'group ' + l.group : null, l.first ? 'runs first' : null].filter(Boolean);
        out.push({ id: `vlane:${l.name}:${k}`, kind: 'verification', row: 'vlane:' + l.name, vlane: l.name, k, rerun, exec: newest ? newest.id : null,
          start: s, end, running, status, segs: [], title: `verify · ${l.name} · ${rerun ? 'rerun ' + (k - 1) : 'run ' + k}${notes.length ? ' · ' + notes.join(' · ') : ''}` });
      });
    }
    return { items: out, lanes: lanes.map(l => l.name) };
  }
  // scale: {t0, t1} of a previous model, kept while every block still fits inside it, so a live run does not
  // change the time axis (and so every block) on each poll
  function execModel(run, { now = null, ghosts = true, maxParallel = null, scale = null } = {}) {
    const items = execItems(run, now);
    const cap = Math.max(1, num(maxParallel) || num(run && run.settings && run.settings.max_parallel) || 3);
    const live = items.some(i => i.running) || list(run && run.tasks).some(t => t.status === 'RUNNING')
      || !!(run && run.verification && run.verification.state === 'running');
    const proj = ghosts && run && run.kind !== 'solo' ? projectSchedule(run, { now: now !== null ? now : undefined, maxParallel: cap }) : {};
    for (const [id, p] of Object.entries(proj)) if (p.ghost && p.start !== null) items.push({ id: 'ghost:' + id, task: id, ghost: true, start: p.start, end: p.end, status: 'PENDING', segs: [] });
    const verify = verifyItems(run, now), extra = verify.items;
    for (const r of list(run && run.final_reviews)) {
      const s = num(r.started) ?? num(r.at); if (s === null) continue;
      const e = num(r.ended) ?? (r.state === 'running' && num(now) !== null ? now : s + 1);
      extra.push({ id: 'review:' + r.name, kind: 'review', row: 'review', review: r.name, start: s, end: Math.max(s, e), status: r.state === 'running' ? 'RUNNING' : r.verdict || 'UNKNOWN', findings: r.findings || null, segs: [] });
    }
    const all = items.concat(extra);
    if (!all.length) return { items: [], extra: [], lanes: 0, cap, overLimit: false, t0: null, t1: null, span: 60, folds: [], k: 1, px: 900, py: 300, ruler: [], live, nowX: null };
    const spans = all.map(i => [i.start, i.end]);
    if (num(now) !== null && live) spans.push([now, now]);
    let clock = clockOf(spans);
    const t0 = clock.start;
    let span = clock.total;
    // scale: the model as it was, whose axis is kept while every block still fits
    if (scale && num(scale.t0) === t0 && num(scale.t1) !== null && clock.end <= scale.t1) { clock = clockOf(spans, scale); span = num(scale.span) ?? clock.at(scale.t1); }
    else if (live) {
      // headroom, rounded to a whole step, so growing blocks do not rescale every poll
      const raw = Math.max(60, span * 1.25 + 120), unit = [60, 300, 600, 1800, 3600, 7200, 21600].find(u => raw / u <= 12) || 21600;
      span = Math.ceil(raw / unit) * unit;
    }
    span = Math.max(60, span);
    const W = clamp(260 * Math.sqrt(Math.max(1, items.length)), 900, 2600), k = W / span;
    // greedy interval partitioning: the real attempts first (in start order), then the projected ones
    const lanesEnd = [];
    const place = it => {
      let lane = lanesEnd.findIndex(e => e <= it.start + 1);
      if (lane < 0) { lane = lanesEnd.length; lanesEnd.push(it.end); } else lanesEnd[lane] = it.end;
      it.lane = lane;
    };
    items.filter(i => !i.ghost).sort((a, b) => a.start - b.start || a.end - b.end).forEach(place);
    items.filter(i => i.ghost).sort((a, b) => a.start - b.start).forEach(place);
    const lanes = Math.max(1, lanesEnd.length);
    const x = t => EXEC_PAD + clock.at(t) * k;
    for (const it of items) { it.x = x(it.start); it.w = Math.max(22, (it.end - it.start) * k); it.y = RULER + it.lane * LANE_D + (LANE_D - BLOCK_D) / 2; it.d = BLOCK_D; }
    const fy = RULER + lanes * LANE_D + 24;
    // finish rows: VERIFY (single-command verifications), a row per verification lane, FINAL REVIEW
    const finishLanes = [['verification', 'verification', 'VERIFY', 'verify'], ...verify.lanes.map(n => ['vlane:' + n, 'verification', 'VERIFY · ' + n, 'verify · ' + n]),
      ['review', 'review', 'FINAL REVIEW', 'final review']].filter(([row]) => extra.some(e => e.row === row));
    finishLanes.forEach(([row], i) => extra.filter(e => e.row === row).forEach(e => { e.lane = 'f' + i; e.x = x(e.start); e.w = Math.max(22, (e.end - e.start) * k); e.y = fy + i * LANE_D + (LANE_D - BLOCK_D) / 2; e.d = BLOCK_D; }));
    const steps = [60, 300, 600, 900, 1800, 3600, 7200, 14400, 43200, 86400];
    const step = steps.find(s => span / s <= 10) || 86400;
    const ruler = clock.ticks(step, span).map(t => ({ t, x: x(t), label: fmtDur(t - t0) }));
    // the stretches in which nothing ran, each as wide as it is drawn
    const folds = clock.folds.map(f => ({ from: f.from, to: f.to, x: x(f.from), w: clock.fold * k, label: fmtDur(f.to - f.from) }));
    return { items, extra, lanes, finishLanes: finishLanes.map(([row, kind, name, label], i) => ({ kind, row, name, label, y: fy + i * LANE_D })), cap, overLimit: lanes > cap, t0, t1: clock.time(span), span, fold: clock.fold, folds, at: clock.at, k,
      px: EXEC_PAD * 2 + W, py: fy + finishLanes.length * LANE_D + 10, laneD: LANE_D, ruler, live, nowX: num(now) !== null && live ? x(now) : null, x };
  }

  /* ---------- the critical path and how busy the slots were ---------- */
  function criticalPath(run, { now = null } = {}) {
    const tasks = list(run && run.tasks), byId = new Map(tasks.map(t => [t.id, t]));
    const T = new Map(tasks.map(t => [t.id, taskTimes(t, null, now)]));
    const end = t => num(t.merged_at) ?? T.get(t.id).last;
    const timed = tasks.filter(t => end(t) !== null);
    if (timed.length) {
      let cur = timed.reduce((a, b) => end(b) > end(a) ? b : a);
      const ids = [cur.id], waits = [], seen = new Set(ids);
      for (;;) {
        const deps = list(cur.deps).map(d => byId.get(d)).filter(d => d && !seen.has(d.id) && end(d) !== null);
        if (!deps.length) break;
        const d = deps.reduce((a, b) => end(b) > end(a) ? b : a);
        const first = T.get(cur.id).first;
        if (first !== null && first - end(d) > 30) waits.push({ from: d.id, to: cur.id, seconds: first - end(d) });
        ids.unshift(d.id); seen.add(d.id); cur = d;
      }
      return { mode: 'exec', ids, waits };
    }
    // nothing ran yet: the heaviest chain by difficulty
    const best = new Map(), visiting = new Set();
    const walk = t => {
      if (best.has(t.id)) return best.get(t.id);
      if (visiting.has(t.id)) return { w: 0, path: [] };
      visiting.add(t.id);
      let top = { w: 0, path: [] };
      for (const d of list(t.deps)) { const dt = byId.get(d); if (dt && dt !== t) { const r = walk(dt); if (r.w > top.w) top = r; } }
      visiting.delete(t.id);
      const r = { w: top.w + weight(t), path: top.path.concat(t.id) }; best.set(t.id, r); return r;
    };
    let top = { w: 0, path: [] };
    for (const t of tasks) { const r = walk(t); if (r.w > top.w) top = r; }
    return { mode: 'plan', ids: top.path, waits: [] };
  }
  function concurrency(run, { now = null } = {}) {
    const ev = [];
    for (const t of list(run && run.tasks)) for (const e of list(t.executions)) {
      if (!['task', 'dwarf', 'qa', 'solo'].includes(e.role)) continue;
      const s = num(e.started), x = execEnd(e, now); if (s === null || x === null) continue;
      const key = e.role === 'solo' ? 'task' : e.role;
      ev.push([s, key, 1], [Math.max(s, x), key, -1]);
    }
    ev.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    const cur = { task: 0, dwarf: 0, qa: 0 }, series = [];
    let peak = 0;
    for (const [t, k, d] of ev) {
      cur[k] += d;
      if (series.length && series[series.length - 1].t === t) Object.assign(series[series.length - 1], cur);
      else series.push({ t, ...cur });
      peak = Math.max(peak, cur.task, cur.dwarf + cur.qa);
    }
    return { series, peak, cap: num(run && run.settings && run.settings.max_parallel) || 3 };
  }

  /* ---------- replay: what every node looked like at time t ---------- */
  function stateAt(run, t) {
    const tasks = {};
    for (const task of list(run && run.tasks)) {
      const execs = list(task.executions);
      let status = 'PENDING', role = null;
      if (num(task.merged_at) !== null && task.merged_at <= t) status = 'MERGED';
      else {
        const cover = execs.filter(e => num(e.started) !== null && e.started <= t && (execEnd(e, t) === null || execEnd(e, t) > t || (e.state === 'running' && num(e.ended) === null)));
        const top = cover.find(e => e.role === 'task' || e.role === 'solo') || cover[0];
        if (top) { status = 'RUNNING'; const k = cover.find(e => e.role === 'dwarf' || e.role === 'qa'); role = k ? k.role : null; }
        else {
          const rows = list(task.attempts).filter(r => num(r.at) !== null && r.at <= t);
          if (rows.length) status = rows[rows.length - 1].status;
          else if (execs.some(e => num(e.started) !== null && e.started <= t)) status = 'RUNNING';
        }
      }
      tasks[task.id] = { status, role };
    }
    const last = reviewAt(run, t);
    const final = finalAt(run, last, t);
    const vs = list(run && run.timeline && run.timeline.verifications).filter(v => num(v.started) !== null && v.started <= t);
    const lv = vs.pop();
    const verification = !lv ? 'PENDING' : num(lv.ended) !== null && lv.ended <= t ? runStatus(num(lv.exit_code), false) : 'RUNNING';
    return { t, tasks, final, verification, lanes: lanesAt(run, t), integration: integrationStatus(Object.values(tasks).map(s => s.status)) };
  }
  // The finish node's verification LEDs: one per lane coloured by its state (at the replay time when `at` is
  // stateAt's), else one per run of the command by its exit; a run with no exit is UNKNOWN, never FAIL.
  const LED_STATE = { pass: 'PASS', fail: 'FAIL', running: 'RUNNING', flaky: 'FLAKY', known: 'KNOWN', interrupted: 'INTERRUPTED' };
  function verifyLeds(run, at) {
    const v = run && run.verification;
    if (v && v.mode === 'lanes' && list(v.lanes).length) {
      if (at && at.lanes) return at.lanes.map(l => l.status === 'PENDING' ? null : l.status);
      return list(v.lanes).filter(l => l && l.name).map(l => LED_STATE[l.state] || null);
    }
    return list(v && v.runs).map(r => runStatus(num(r.exit), false));
  }
  // Each verification lane at time t (lanes mode, else null): PENDING before its first run, RUNNING during a run,
  // between runs and after the last the status of the run that ended last, a flaky or known lane's own at its end.
  function lanesAt(run, t) {
    const v = run && run.verification;
    if (!v || v.mode !== 'lanes' || !list(v.lanes).length) return null;
    return list(v.lanes).filter(l => l && l.name).map(l => {
      let status = 'PENDING';
      const runs = list(l.runs);
      runs.forEach((r, i) => {
        const s = num(r.started), e = num(r.ended), last = i === runs.length - 1;
        if (s === null || s > t) return;
        if (e === null || e > t) { status = 'RUNNING'; return; }
        status = last && LANE_STATUS[l.state] ? LANE_STATUS[l.state] : runStatus(num(r.exit), false);
      });
      return { name: l.name, status };
    });
  }
  function timeRange(run, now) {
    const s = [], e = [];
    for (const t of list(run && run.tasks)) {
      for (const x of list(t.executions)) { if (num(x.started) !== null) s.push(x.started); const end = execEnd(x, now); if (end !== null) e.push(end); }
      // The merged marker is written after the attempt ends. Leave it out and the slider stops on the
      // verdict while the current view already shows the review as OUTDATED.
      if (num(t.merged_at) !== null) e.push(t.merged_at);
    }
    // Same marker, as integration.merged. That list is what outdatedMoment reads, and a run detail can carry it
    // without the task's merged_at matching, so the range has to take it on its own.
    for (const m of list(run && run.integration && run.integration.merged)) if (num(m && m.at) !== null) e.push(m.at);
    // One that runs now goes on to now, as a task's attempt does.
    for (const r of list(run && run.final_reviews)) { const v = num(r.started) ?? num(r.at), end = execEnd(r, now); if (v !== null) s.push(v); if (end !== null) e.push(end); }
    for (const v of list(run && run.timeline && run.timeline.verifications)) { const end = execEnd(v, now); if (num(v.started) !== null) s.push(v.started); if (end !== null) e.push(end); }
    for (const l of list(run && run.verification && run.verification.lanes)) for (const r of list(l && l.runs)) if (num(r && r.ended) !== null) e.push(r.ended);
    if (!s.length) return null;
    return { start: Math.min(...s), end: Math.max(...e, ...s) };
  }
  // A task's route through the plan: the tasks it waits on, however indirectly (ancestors), and the tasks that wait
  // on it (descendants). Unknown ids and dependency cycles end the walk instead of looping.
  function lineage(run, id) {
    const up = new Map(), down = new Map();
    for (const t of list(run && run.tasks)) {
      if (!t || t.id == null) continue;
      up.set(t.id, list(t.deps));
      for (const d of list(t.deps)) { if (!down.has(d)) down.set(d, []); down.get(d).push(t.id); }
    }
    const walk = next => {
      const out = new Set(), stack = [...(next.get(id) || [])];
      while (stack.length) { const x = stack.pop(); if (x === id || out.has(x) || !up.has(x)) continue; out.add(x); stack.push(...(next.get(x) || [])); }
      return out;
    };
    return { ancestors: walk(up), descendants: walk(down) };
  }
  // Events worth flashing during a replay: attempts ending, escalations, merges, reviews.
  function events(run) {
    const out = [];
    for (const t of list(run && run.tasks)) {
      for (const a of list(t.attempts)) if (num(a.at) !== null) out.push({ t: a.at, kind: 'attempt', task: t.id, status: a.status, attempt: a.attempt });
      for (const e of list(t.escalations)) if (num(e.at) !== null) out.push({ t: e.at, kind: 'escalation', task: t.id, from: e.from, to: e.to });
      if (num(t.merged_at) !== null) out.push({ t: t.merged_at, kind: 'merge', task: t.id });
    }
    for (const r of list(run && run.final_reviews)) if (num(r.ended) !== null) out.push({ t: r.ended, kind: 'review', name: r.name, verdict: r.verdict });
    return out.sort((a, b) => a.t - b.t);
  }

  // Changes when what is drawn changes shape (not when a status or a time moves).
  function structureKey(run) {
    return JSON.stringify([run && run.key, run && run.kind,
      list(run && run.tasks).map(t => [t.id, list(t.deps), t.wave, t.difficulty]),
      !!(run && run.final_review), list(run && run.final_reviews).length]);
  }
  function innerKey(task) {
    return JSON.stringify([list(task && task.executions).filter(e => e.role === 'dwarf' || e.role === 'qa').map(e => e.id), list(task && task.shadow).map(s => [s.attempt, s.k]), list(task && task.escalations).length]);
  }

  /* ---------- quick jump: an index of runs and tasks, ranked against what was typed ---------- */
  function searchIndex(runs) {
    const out = [];
    for (const r of list(runs)) {
      const goal = String(r.goal || 'Untitled run').split('\n')[0], n = num(r.task_count) || list(r.task_statuses).length;
      out.push({ id: 'run:' + r.key, kind: 'run', key: r.key, label: goal, sub: `${repoNames(r)} · ${r.run_id || r.key} · ${r.kind === 'solo' ? 'solo' : n + ' task' + (n === 1 ? '' : 's')}`,
        ids: [r.run_id, r.key].filter(Boolean), words: [repoNames(r), ...list(r.models)], t: num(r.updated) || 0, state: runState(r), href: '#/runs/' + encodeURIComponent(r.key) });
      if (r.kind === 'solo') continue;
      for (const t of list(r.task_statuses)) {
        if (!t || !t.id) continue;
        const shown = taskStatus(t);
        out.push({ id: `task:${r.key}:${t.id}`, kind: 'task', key: r.key, task: t.id, label: t.title ? `${t.id} · ${t.title}` : t.id, sub: `${goal} · ${String(shown).toLowerCase()}`,
          ids: [t.id], words: [r.run_id, repoNames(r)].filter(Boolean), t: num(r.updated) || 0, status: shown, subSearch: false,   // not found through its run's goal
          href: `#/runs/${encodeURIComponent(r.key)}/tasks/${encodeURIComponent(t.id)}` });
      }
    }
    return out;
  }
  // how well one query token matches a text: exact, prefix, word start, substring, then a loose subsequence
  function tokenScore(text, q, loose = true) {
    const s = String(text || '').toLowerCase(); if (!s || !q) return null;
    if (s === q) return { score: 100, at: 0, len: q.length };
    const i = s.indexOf(q);
    if (i === 0) return { score: 80, at: 0, len: q.length };
    if (i > 0) return { score: /[^a-z0-9]/.test(s[i - 1]) ? 65 : 50, at: i, len: q.length };
    if (!loose || q.length < 2) return null;
    let j = 0, run = 0, best = 0, starts = 0, first = -1, last = -1;
    for (let k = 0; k < s.length && j < q.length; k++) {
      if (s[k] !== q[j]) { run = 0; continue; }
      if (first < 0) first = k;
      run++; best = Math.max(best, run); if (k === 0 || /[^a-z0-9]/.test(s[k - 1])) starts++;
      j++; last = k;
    }
    if (j < q.length || last - first + 1 > q.length * 3) return null;     // all of it, close together
    return { score: Math.max(5, 18 + best * 3 + starts * 4 - (s.length - q.length) / 8), at: -1, len: 0 };
  }
  // entries from searchIndex() and any others ({id, kind, label, sub, ids, words, t}); recent: {id: epoch} picked before
  function searchRank(entries, query, { now = null, recent = {}, limit = 40 } = {}) {
    const q = String(query || '').trim().toLowerCase(), tokens = q.split(/\s+/).filter(Boolean);
    const t0 = num(now) ?? Math.max(0, ...list(entries).map(e => num(e.t) || 0));
    const fresh = e => num(e.t) ? 12 * Math.exp(-Math.max(0, t0 - e.t) / (7 * 86400)) : 0;
    const scored = [];
    for (const e of list(entries)) {
      let total = 0, mark = null;
      if (!tokens.length) total = (recent[e.id] ? 200 + (recent[e.id] / 1e10) : 0) + (e.state === 'live' ? 30 : 0) + fresh(e) + (e.kind === 'run' ? 5 : e.kind === 'command' ? 1 : -50);
      else {
        let ok = true;
        for (const tok of tokens) {
          let best = null;
          const fields = [[e.label, 1, true], ...list(e.ids).map(v => [v, 1.15, true]), ...(e.subSearch === false ? [] : [[e.sub, .55, false]]), ...list(e.words).map(v => [v, .6, false])];
          for (const [text, w, loose] of fields) {
            const m = tokenScore(text, tok, loose); if (!m) continue;
            const sc = m.score * w;
            if (!best || sc > best.sc) best = { sc };
          }
          if (!best) { ok = false; break; }
          total += best.sc;
          const at = String(e.label || '').toLowerCase().indexOf(tok);
          if (at >= 0 && !mark) mark = [at, at + tok.length];
        }
        if (!ok) continue;
        total += fresh(e) + (recent[e.id] ? 15 : 0) + (e.state === 'live' ? 4 : 0);
      }
      if (total > 0 || !tokens.length) scored.push({ ...e, score: total, mark });
    }
    scored.sort((a, b) => b.score - a.score || (b.t || 0) - (a.t || 0) || String(a.label).localeCompare(String(b.label)));
    return scored.slice(0, limit);
  }

  /* ---------- notifications: what changed between two polls of the run list ---------- */
  // Waiting statuses are absent: a task that stops for the user (NEEDS_INPUT, NEEDS_DECISION) is not a failure.
  const FAILING = new Set(['FAIL', 'ERROR', 'CONFLICT', 'TIMEOUT', 'INVALIDATED', 'INTERRUPTED', 'BLOCKED']);
  // prev, next: RunSummary lists (prev null on the first poll, which is only a baseline). A run that has not
  // changed for two hours (stale: its process died) never fires.
  function statusEvents(prev, next, { now = null, staleAfter = 7200 } = {}) {
    if (!Array.isArray(prev)) return [];
    const before = new Map(prev.map(r => [r.key, r])), out = [], t = num(now);
    for (const r of list(next)) {
      const p = before.get(r.key); if (!p) continue;
      if (t !== null && num(r.updated) !== null && t - r.updated > staleAfter) continue;
      const goal = String(r.goal || 'Untitled run').split('\n')[0], base = { key: r.key, run_id: r.run_id || '', goal, repo: repoNames(r), t: num(r.updated) };
      const was = runState(p), is = runState(r);
      if (was === 'live' && (is === 'done' || is === 'failed')) out.push({ ...base, kind: is === 'done' ? 'run-done' : 'run-failed', id: `run|${r.key}|${is}`, href: '#/runs/' + encodeURIComponent(r.key) });
      const old = new Map(list(p.task_statuses).map(x => [x.id, x.status]));
      for (const x of list(r.task_statuses)) {
        if (!FAILING.has(x.status) || old.get(x.id) === x.status || !old.has(x.id)) continue;
        out.push({ ...base, kind: 'task-failed', task: x.id, status: x.status, title: x.title || '', id: `task|${r.key}|${x.id}|${x.status}`, href: `#/runs/${encodeURIComponent(r.key)}/tasks/${encodeURIComponent(x.id)}` });
      }
      if ((r.final_review === 'PASS' || r.final_review === 'FAIL') && p.final_review !== r.final_review) out.push({ ...base, kind: 'review', verdict: r.final_review, id: `review|${r.key}|${r.final_review}`, href: `#/runs/${encodeURIComponent(r.key)}/final-review` });
    }
    return out;
  }

  /* ---------- the finding sweep (run --sweep): what it fixed, and each finding's lamp ---------- */
  // RunDetail.sweep → the run's one-line account, or null when the run was never swept
  function sweepLine(sweep) {
    if (!sweep) return null;
    const tasks = list(sweep.tasks).length, n = num(sweep.findings) || 0, fixed = num(sweep.fixed) || 0;
    const left = list(sweep.dropped).length + n - fixed;
    if (!tasks) return `nothing to fix; ${left} left for forge issues`;
    return `${tasks} fix task${tasks === 1 ? '' : 's'} · ${fixed} of ${n} finding${n === 1 ? '' : 's'} fixed · ${left} left for forge issues`;
  }
  // a swept finding's status → its lamp state (style.css .st-*) and what it says
  const SWEEP_STATES = { fixed: ['pass', 'fixed'], 'not-fixed': ['fail', 'not fixed'], unreported: ['unknown', 'not reported by the review'] };
  function sweepState(status) {
    const s = SWEEP_STATES[status];
    return s ? { lamp: s[0], text: s[1] } : { lamp: 'pending', text: 'its fix task has not merged' };
  }

  /* ---------- the retro report (retro.md, retro/notes.jsonl) ---------- */
  // RunDetail.retro → the Retro section's one line, e.g. "5 notes: 3 you can fix, 2 for forge · 4 verified, 1 claimed · 1 blocking".
  // Unsure notes are named only when there are some. Null when the run has no retro record.
  function retroSummary(retro) {
    if (!retro || typeof retro !== 'object') return null;
    const n = key => num(retro[key]) || 0, word = (count, one, many) => `${count} ${count === 1 ? one : many}`;
    if (!n('notes')) return '0 notes';
    const fixable = [`${n('user')} you can fix`, `${n('forge')} for forge`];
    if (n('unsure')) fixable.push(`${n('unsure')} not sure who`);
    return `${word(n('notes'), 'note', 'notes')}: ${fixable.join(', ')} · ${n('verified')} verified, ${n('claimed')} claimed · ${n('blocking')} blocking`;
  }

  /* ---------- the handoff (forge handoff: handoff.driver.json, handoff.notes.jsonl) ---------- */
  // RunDetail.handoff.driver → one line, e.g. "claude-code · session 1da3e1ef… · since 2h05m · seen 4m10s ago".
  // A stale driver (last seen over 12 hours ago) says another session may claim the run. Null when no driver.
  function handoffDriverLine(driver, nowSec) {
    if (!driver || typeof driver !== 'object' || typeof driver.harness !== 'string' || !driver.harness) return null;
    const now = num(nowSec) === null ? Date.now() / 1000 : nowSec, since = num(driver.since), seen = num(driver.last_seen);
    const parts = [driver.harness];
    if (typeof driver.session === 'string' && driver.session) parts.push('session ' + (driver.session.length > 12 ? driver.session.slice(0, 8) + '…' : driver.session));
    if (since !== null) parts.push('since ' + fmtDur(now - since));
    if (seen !== null) parts.push('seen ' + fmtDur(now - seen) + ' ago');
    const line = parts.join(' · ');
    return driver.stale ? line + ' (stale: another session can claim the run)' : line;
  }

  /* ---------- decomposition: a split task's subtasks as a tidy tree (depth across, siblings down) ---------- */
  // nodes: a task's decomposition.nodes (tree order, parent ids); returns {pos: {id: {col, row, depth}}, edges: [[parent, child]], cols, rows}
  function nodeTree(nodes) {
    const ns = list(nodes).filter(n => n && n.id), ids = new Set(ns.map(n => n.id)), kids = new Map();
    const roots = [];
    for (const n of ns) {
      const p = n.parent && ids.has(n.parent) && n.parent !== n.id ? n.parent : null;
      if (p) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(n.id); } else roots.push(n.id);
    }
    const pos = {}, edges = [], seen = new Set();
    let next = 0, cols = 0;
    const place = (id, depth) => {
      if (seen.has(id)) return null; seen.add(id);                         // a cycle in bad data stops here
      const ch = (kids.get(id) || []).map(k => place(k, depth + 1)).filter(r => r !== null);
      for (const k of kids.get(id) || []) if (pos[k]) edges.push([id, k]);
      const row = ch.length ? (ch[0] + ch[ch.length - 1]) / 2 : next++;
      pos[id] = { col: depth, row, depth }; cols = Math.max(cols, depth + 1);
      return row;
    };
    for (const r of roots) place(r, 0);
    for (const n of ns) if (!seen.has(n.id)) place(n.id, 0);               // what a cycle left out
    return { pos, edges, cols, rows: next };
  }

  return { liveNow, runState, execStatus, matchRun, filterOptions, atlasModel, repoKey, repoLabel, repoNames, reposOf, compareRepo, columns, planModel, finishState,
    finalStatus, runReviewStatus, reviewSinceLine, reviewAt, taskStatus, statusText, statusLabel, causeLabel, resetText, taskVerdict, attemptStatus, attemptNote, attemptFailed, isWaiting,
    attributionLine, taskParts,
    taskTimes, metricValue, overlap, projectSchedule, clockOf, runClock, execModel, verifyLeds, criticalPath, concurrency, stateAt, timeRange, events, lineage, structureKey, innerKey,
    fmtDur, alias, basename, weight, searchIndex, searchRank, statusEvents, nodeTree, sweepLine, sweepState, retroSummary, handoffDriverLine };
});
