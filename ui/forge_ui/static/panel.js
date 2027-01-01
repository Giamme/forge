/* forge-ui inspector: what a selected node is, which model owned it, what prompt launched it, how long it
   took and what its reviewer found. Defines window.ForgePanel.render(host, ctx). All API values enter the
   DOM as text. Large texts (prompts, reports) come from the lazy endpoints and are fetched once per node.
   A task opens on its header (title, goal, links, and the prompt, approach and acceptance criteria) and
   its attempt trail, then its summary (#133 B), then its brief questions (#135) when it has them, and the chips and the rest.
   The run's and a task's write controls are controls.js's (ForgeControls); this file only says where they stand. */
window.ForgePanel = (() => {
  'use strict';
  const RM = window.ForgeRunModel;
  const C = window.ForgeChecks || null;                     // checksview.js: Now, checks, the scheduler
  const list = v => Array.isArray(v) ? v : [];
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const display = v => v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v);
  const STATUSES = new Set(['merged', 'pass', 'running', 'pending', 'fail', 'error', 'infra', 'timeout', 'unknown', 'invalidated', 'blocked',
    'interrupted', 'nochanges', 'conflict', 'accepted', 'none', 'outdated', 'needs_input', 'needs_decision', 'external', 'waiting', 'implemented']);
  const cache = new Map();                                  // path → {data, error, at}
  const shownText = new Map();                              // task id → which header text is open (prompt, approach, criteria)
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = display(text);
    if (className) node.className = className;
    return node;
  }
  function chip(value, cls) {
    const s = String(value || 'unknown').toLowerCase();
    return el('span', value || '—', 'chip st-' + (cls || (STATUSES.has(s) ? s : 'unknown')));
  }
  // a finding's severity: its own shape and ramp (style.css .sev-P0…P3), never a status lamp
  const plate = spec => window.ForgeIcons ? window.ForgeIcons.modelPlate(spec) : el('span', spec || '—', 'mono');
  const plates = specs => { const s = el('span', undefined, 'plates'); for (const x of specs) s.append(plate(x)); return specs.length ? s : undefined; };
  // a long path cut in the middle: its head gives way, its last part always shows; copying takes all of it
  function midPath(v) {
    const s = String(v || ''), i = s.lastIndexOf('/', s.length - 2);
    if (!s) return undefined;
    const out = el('span', undefined, 'mid-path'); out.title = s;
    out.append(el('span', i > 0 ? s.slice(0, i + 1) : '', 'mid-head'), el('span', i > 0 ? s.slice(i + 1) : s, 'mid-tail'));
    return out;
  }
  const sevChip = (text, sev) => el('span', text, 'chip sev-chip sev-' + (/^P[0-3]$/.test(sev) ? sev : 'none'));
  function time(v) {
    if (num(v) === null) return '—';
    const d = new Date(v * 1000); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
  }
  function fields(parent, entries) {
    const dl = el('dl', undefined, 'fields');
    for (const [label, value, mono] of entries) {
      if (value === undefined) continue;
      dl.append(el('dt', label));
      const dd = el('dd', undefined, mono ? 'mono' : '');
      dd.append(value instanceof Node ? value : document.createTextNode(display(value)));
      dl.append(dd);
    }
    parent.append(dl); return dl;
  }
  function section(parent, title) { const s = el('section', undefined, 'insp-section'); s.append(el('h3', title)); parent.append(s); return s; }
  function details(parent, title, value, key, { open = false, cls = '' } = {}) {
    const d = el('details', undefined, cls); d.dataset.keep = key; if (open) d.open = true;
    if (key && String(key).endsWith('known_issues')) d.id = key;
    const pre = el('pre', value); pre.dataset.scroll = key + '-text';
    d.append(el('summary', title), pre); parent.append(d); return d;
  }
  function link(text, hash, onClick) {
    const a = el('a', text); a.href = hash;
    if (onClick) a.addEventListener('click', e => { e.preventDefault(); onClick(); });
    return a;
  }
  function muted(parent, text) { parent.append(el('p', text, 'muted')); }
  // The acceptance chip is a key to the Known issues text in this panel, not another route.
  function acceptedChip(task) {
    const over = task.accepted_over === 'FAIL' || task.accepted_over === 'UNKNOWN' ? task.accepted_over : null;
    const id = 'task-' + task.id + '-known_issues';
    const a = el('a', over ? 'accepted over ' + over : 'accepted', 'chip st-accepted');
    a.href = '#' + id;
    a.addEventListener('click', event => {
      event.preventDefault();
      const node = document.getElementById(id);
      if (!node) return;
      node.open = true;
      node.scrollIntoView({ block: 'nearest' });
    });
    return a;
  }
  // who decided an escalation: policy, a human's retry --dwarf (retry) or a pin; older rows read as policy
  const sourcePlate = source => el('span', source || 'policy', 'plate src-plate src-' + String(source || 'policy').replace(/[^a-z]/g, ''));
  // the write controls of a plan run (task undefined) or of one of its tasks; a page without controls.js says it is read-only
  function controlsSection(host, ctx, task) {
    if (ctx.run.kind === 'solo') return;
    if (ctx.run.removed) { muted(section(host, 'Controls'), `Read-only: this run was made with ${ctx.run.removed.name}, which forge ${ctx.run.removed.since} removed.`); return; }
    if (window.ForgeControls && window.ForgeUI && window.ForgeUI.confirmInline) { window.ForgeControls[task ? 'mountTask' : 'mountRun'](host, ctx, task); return; }
    const s = section(host, 'Controls');
    muted(s, 'Read-only: this page cannot change the run.');
  }
  // A task that stopped NEEDS_INPUT: the question it asked, and the command that answers it. The copy stays in
  // every mode. When controls are on, a plan (not a solo run) can send the answer from here: that post is not
  // destructive, so it needs no confirm. A solo run still shows only the question.
  const shellWord = s => /^[\w@%+=:,./-]+$/.test(s) ? s : "'" + String(s).replace(/'/g, "'\\''") + "'";
  // An INFRA task: why its dispatch stopped (the cause, the stage, the model it ran on), when its limit resets, and
  // whether the user must act: the reader's answer from forge's cause table (after the run too), else a live
  // scope pause that names the task in its `tasks`
  function infraSection(host, ctx, task) {
    const s = section(host, 'Stopped on infrastructure'), inf = task.infra || {};
    fields(s, [['Cause', RM.causeLabel(inf.cause)], ['Stage', inf.stage], ['Harness', inf.harness, true], ['Model', inf.model, true],
      ['Reset', RM.resetText(inf.reset_at, ctx.now) || undefined]]);
    const pause = list(ctx.run.scheduler && ctx.run.scheduler.pauses).find(p => list(p.tasks).includes(task.id)) || {};
    const hint = inf.hint || pause.hint;
    if (inf.needs_you === true || pause.needs_you === true) s.append(el('p', 'needs you' + (hint ? `: ${hint}` : ''), 'warn'));
  }
  // An external step (#227): done outside forge by its owner. While it waits: who, since when, what counts as done,
  // and the command that marks it done. Once done: the evidence it was marked done with.
  function externalSection(host, ctx, task) {
    const x = task.external || {}, done = x.done || null;
    const s = section(host, done ? 'External step: done' : 'Waiting on a person');
    if (!done) muted(s, 'forge does not run this step. Its dependents start once its owner marks it done.');
    fields(s, [['Owner', x.owner || '—'], ['Done when', x.done_when || '—'],
      ['Waiting since', !done && num(x.since) !== null ? new Date(x.since * 1000).toLocaleString() : undefined],
      ['Evidence', done ? done.evidence : undefined, true], ['Done by', done ? done.by || undefined : undefined]]);
    if (done || ctx.run.kind === 'solo') return;
    const plan = ctx.run.path ? shellWord(ctx.run.path) : '<plan>';
    const text = `forge control done ${plan} ${shellWord(task.id)} --evidence "…"`;
    const copy = el('button', 'Copy command'); copy.type = 'button';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; }
      catch (_) { copy.textContent = 'Copy failed: select the command instead'; }
    });
    const line = el('div', undefined, 'waiting-cmd');
    line.append(el('pre', text, 'cmd'), copy);
    s.append(line);
  }
  function waitingSection(host, ctx, task) {
    const s = section(host, 'Waiting for you');
    muted(s, 'This task stopped for an answer only you can give. Nothing retries it until you answer.');
    s.append(el('pre', task.needs_input != null ? task.needs_input : `The question is not recorded: tasks/${task.id}/needs_input.md is missing.`));
    if (ctx.run.kind === 'solo') return;
    const plan = ctx.run.path ? shellWord(ctx.run.path) : '<plan>';
    const text = `forge-parallel.sh retry ${plan} ${shellWord(task.id)} --answer "…"`;
    const copy = el('button', 'Copy command'); copy.type = 'button';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; }
      catch (_) { copy.textContent = 'Copy failed: select the command instead'; }
    });
    const line = el('div', undefined, 'waiting-cmd');
    line.append(el('pre', text, 'cmd'), copy);
    s.append(line);
    const U = window.ForgeUI;
    if (!U || !U.controlsEnabled) return;
    // In the tree before controlsEnabled answers, with data-hold. A poll rebuilds this inspector
    // through controls.js hold(), which only puts back a [data-hold][data-editing] node that the
    // new tree already contains. Appending the box from the promise leaves the draft behind.
    const box = answerField(ctx, task, U);
    s.append(box);
    U.controlsEnabled().then(on => {
      if (!s.isConnected || on) return;
      dropHold(s, 'answer:');
    });
  }
  // The draft of one waiting task. data-editing is set while the field is in use, so hold() keeps
  // this node (its text and its focus) instead of the empty one the next draw builds.
  function answerField(ctx, task, U) {
    const run = ctx.run || {};
    const box = el('div', undefined, 'waiting-cmd');
    box.dataset.hold = 'answer:' + run.key + ':' + task.id;
    const field = el('textarea');
    field.setAttribute('aria-label', 'Answer');
    field.rows = 3;
    field.maxLength = 8000;
    field.autocomplete = 'off';
    const send = el('button', 'Send answer'); send.type = 'button';
    const msgs = el('div');
    const mark = () => { box.dataset.editing = '1'; };
    field.addEventListener('focus', mark);
    field.addEventListener('input', mark);
    field.addEventListener('blur', () => {
      if (box.dataset.busy) return;
      if (!String(field.value || '').trim()) delete box.dataset.editing;
    });
    send.addEventListener('click', () => { sendWaitingAnswer(box, field, send, msgs, ctx, task, U); });
    box.append(field, send, msgs);
    return box;
  }
  function dropHold(root, prefix) {
    const pending = [root];
    while (pending.length) {
      const node = pending.pop();
      for (const child of [...(node.children || [])]) {
        if (child.dataset && String(child.dataset.hold || '').startsWith(prefix)) child.remove();
        else pending.push(child);
      }
    }
  }
  // What the answer endpoint means for the page. `live` is the scheduler's word; anything else is the error
  // sentence outcomeText already uses for every other write.
  function answerLive(answer) {
    if (!answer || typeof answer !== 'object' || answer.ok === false) return null;
    const data = answer.data && typeof answer.data === 'object' ? answer.data : answer;
    if (data.live === true) return true;
    if (data.live === false) return false;
    return null;
  }
  function answerOutcome(answer) {
    const live = answerLive(answer);
    if (live === true) return 'Queued: the running scheduler resumes the task';
    if (live === false) return 'Prepared: the next run dispatches the task';
    const say = window.ForgeUI && window.ForgeUI.outcomeText;
    if (typeof say === 'function') return say(answer).text;
    const r = answer || {};
    return r.detail || r.error || 'failed';
  }
  async function sendWaitingAnswer(box, field, send, msgs, ctx, task, U) {
    if (box.dataset.busy) return;
    const text = String(field.value || '').trim();
    if (!text) {
      if (U && U.outcome) U.outcome(msgs, { ok: false, status: 400, error: 'invalid', detail: 'the answer is empty' });
      return;
    }
    box.dataset.editing = '1';
    box.dataset.busy = '1';
    send.disabled = true;
    const run = ctx.run || {};
    const path = '/api/runs/' + encodeURIComponent(run.key) + '/tasks/' + encodeURIComponent(task.id) + '/answer';
    let res = { ok: false, error: 'unavailable', detail: 'this page cannot send' };
    try {
      if (U && U.post) res = await U.post(path, { text });
    } catch (_) {
      res = { ok: false, error: 'failed', detail: 'could not send' };
    }
    if (!box.isConnected) return;
    delete box.dataset.busy;
    send.disabled = false;
    if (!U || !U.outcome) return;
    if (res && res.ok) U.outcome(msgs, res, answerOutcome(res));
    else U.outcome(msgs, res);
  }
  // A task that stopped NEEDS_DECISION: why the retry policy stopped it, its attempts against the cap, the ledger of its
  // reviews, and the decision text, which holds the commands to run. forge-ui shows the commands and never runs them.
  const REASON_WORDS = { converging: 'reviews are not converging', split: 'no stronger model left', cap: 'attempt cap reached' };
  // `attempts 9 of 8 allowed`, or `attempts 9` with no cap; null for a task that has made no attempt
  function attemptsText(task) {
    const n = num(task.attempts_total), cap = num(task.attempt_cap);
    if (!n) return null;
    return cap === null ? `attempts ${n}` : `attempts ${n} of ${cap} allowed`;
  }
  function decisionSection(host, ctx, task) {
    const d = task.decision || {};
    const reasons = list(d.reasons).map(r => Object.prototype.hasOwnProperty.call(REASON_WORDS, r) ? REASON_WORDS[r] : r);
    const s = el('section', undefined, 'insp-section');
    // AWAITING: its review asks for a change in a file of a task that is not done yet, and forge looks again once that is in.
    const on = task.status === 'AWAITING' ? list(task.waiting && task.waiting.on).map(String).join(', ') : '';
    s.append(el('h3', on ? 'waiting for the work of ' + on : reasons.length ? reasons.join(', ') : 'waiting for a decision', 'decision-reasons'));
    host.append(s);
    muted(s, on ? `Its last review asks for a change in a file of ${on}. forge reviews it again by itself once that has merged. You can decide before, with one of the commands below.`
      : 'This task stopped for a decision only you can make. Nothing retries it until you run one of the commands below.');
    const attempts = attemptsText(task);
    if (attempts) s.append(el('p', attempts));
    ledgerTable(s, list(task.ledger));
    s.append(el('pre', d.text != null ? d.text : `The decision is not recorded: tasks/${task.id}/decision.md is missing.`));
  }
  // The review ledger as a small table, one row per review. A FAIL verdict or a `fail` gate reads as failed: a gate fail
  // over a PASS verdict keeps the reviewer's word and turns the chip red, with the gate's decision on hover.
  function ledgerTable(parent, rows) {
    if (!rows.length) { muted(parent, 'No review is recorded for this task yet.'); return; }
    const word = v => String(v || '').toLowerCase();
    const wrap = el('div', undefined, 'ledger-wrap'), table = el('table', undefined, 'ledger');
    const findings = el('th', 'Findings'); findings.title = 'confirmed findings';
    const thead = el('thead'), head = el('tr');
    head.append(el('th', 'Attempt'), el('th', 'Verdict'), findings, el('th', 'New'), el('th', 'Worst'));
    thead.append(head);
    const tbody = el('tbody');
    for (const r of rows) {
      const failed = word(r.verdict) === 'fail' || word(r.gate) === 'fail';
      const verdict = el('td'), worst = el('td');
      const v = chip(r.verdict, failed ? 'fail' : word(r.verdict) === 'pass' ? 'pass' : 'unknown');
      if (word(r.gate) === 'fail' && word(r.verdict) !== 'fail') v.title = 'forge gate: FAIL' + (r.verdict ? ` (reviewer said ${r.verdict})` : '');
      verdict.append(v);
      worst.append(r.worst ? sevChip(r.worst, r.worst) : document.createTextNode('—'));
      const tr = el('tr', undefined, failed ? 'failed' : undefined);
      tr.append(el('td', r.attempt, 'num'), verdict, el('td', r.confirmed, 'num'), el('td', r.new, 'num'), worst);
      tbody.append(tr);
    }
    table.append(thead, tbody);
    wrap.append(table);
    parent.append(wrap);
  }
  // What a reviewer said about its own tests (FORGE_TESTS). Reviews that could not run them or only finished partly stand out:
  // their verdict rests on reading or partial checks alone. A reply that says nothing shows nothing.
  const TESTS_WORDS = { ran: 'Reviewer ran tests', partial: 'Reviewer stopped or skipped some tests', not_needed: 'Reviewer needed no tests', could_not_run: 'Reviewer could not run tests', unclear: 'Reviewer\'s word on its tests is unclear' };
  function testsLine(parent, tests) {
    if (!tests || !TESTS_WORDS[tests.status]) return;
    const text = TESTS_WORDS[tests.status] + (tests.reason ? `: ${tests.reason}` : '');
    const warn = tests.status === 'could_not_run' || tests.status === 'partial';
    parent.append(el('p', text, warn ? 'warn tests-line' : 'muted tests-line'));
  }
  // An attempt's chip. A failed attempt is red whatever its words; a send-back says what forge did in its title.
  function attemptChip(word) {
    const c = chip(word, RM.attemptFailed(word) ? 'fail' : undefined), note = RM.attemptNote(word);
    if (note) c.title = note;
    return c;
  }
  // a link into the diff viewer (ctx.diffHash is absent where there is no viewer)
  function diffLink(ctx, text, spec, cls = 'diff-link') { if (!ctx.diffHash) return null; const a = el('a', text, cls); a.href = ctx.diffHash(spec); return a; }
  // a lazy resource: returns cached data, or starts the fetch and re-renders when it lands
  function lazy(ctx, path, fresh) {
    const c = cache.get(path);
    if (c && (c.fresh === fresh || c.pending)) return c;
    const entry = { pending: true, fresh, data: c && c.data || null, error: null };
    cache.set(path, entry);
    ctx.fetchJSON(path).then(data => { entry.data = data; entry.error = null; }, err => { entry.error = err; })
      .finally(() => { entry.pending = false; ctx.rerender(); });
    return entry;
  }
  function loading(parent, entry, what) {
    if (entry.error) {
      parent.append(el('p', entry.error.status === 404 ? `${what} is not available from this server. If forge-ui was started before this version, run \`forge ui open\` again to restart it.` : `Could not load ${what}: ${entry.error.message}`, 'muted'));
      return true;
    }
    if (!entry.data) { parent.append(el('p', `Loading ${what}…`, 'muted')); return true; }
    return false;
  }

  /* ---------- findings: P0–P3, confirmed or plausible, with where and what ---------- */
  // FindingsSummary from a list of Findings (the lazy endpoints) or as given (the summaries)
  function countsOf(f) {
    if (!Array.isArray(f)) return f || null;
    const c = { P0: 0, P1: 0, P2: 0, P3: 0, unlabelled: 0, plausible: 0, decision: 0, confirmed: 0, worst: null };
    for (const x of f) {
      if (x.status === 'PLAUSIBLE') { c.plausible++; continue; }
      if (x.status === 'DECISION') { c.decision++; continue; }
      if (x.status === 'UNSTATED' || !x.severity) { c.unlabelled++; if (x.status === 'CONFIRMED') c.confirmed++; continue; }
      c.confirmed++; c[x.severity]++;
    }
    c.worst = ['P0', 'P1', 'P2', 'P3'].find(k => c[k]) || null;
    return c;
  }
  function findingCounts(parent, f) {
    f = countsOf(f);
    const row = el('div', undefined, 'chips');
    if (!f) { row.append(el('span', 'no findings parsed', 'muted')); parent.append(row); return; }
    let any = false;
    for (const sev of ['P0', 'P1', 'P2', 'P3']) if (f[sev]) { row.append(sevChip(`${sev} × ${f[sev]}`, sev)); any = true; }
    if (f.unlabelled) { row.append(chip(`unlabelled × ${f.unlabelled}`, 'unknown')); any = true; }
    if (f.plausible) { row.append(chip(`plausible × ${f.plausible}`, 'pending')); any = true; }
    if (f.decision) { row.append(chip(`for you to decide × ${f.decision}`, 'pending')); any = true; }
    if (!any) row.append(el('span', 'no confirmed findings', 'muted'));
    parent.append(row);
  }
  /* ---------- fail-first (opt-in --fail-first): did the change's new tests fail without it? ---------- */
  const FAIL_FIRST = { proven: ['fails without the change', 'pass'], passes_without_change: ['passes without the change: proves nothing', 'fail'],
    inconclusive: ['fails even with the change: no evidence', 'unknown'], error: ['could not run', 'unknown'] };
  function failFirst(parent, ff) {
    if (!ff) return;
    const box = el('div', undefined, 'review');
    const h = el('div', undefined, 'attempt-head');
    h.append(el('strong', 'fail-first evidence'));
    const weak = (ff.counts && ff.counts.passes_without_change) || 0;
    if (weak) h.append(chip(`${weak} pass without the change`, 'fail'));
    box.append(h);
    if (ff.status !== 'ran') { muted(box, ff.reason || `Fail-first did not run (${ff.status}).`); parent.append(box); return; }
    if (ff.command) box.append(el('p', ff.command, 'mono muted'));
    const ul = el('ul', undefined, 'findings');
    for (const t of list(ff.tests)) {
      const [label, cls] = FAIL_FIRST[t.result] || [t.result, 'unknown'];
      const li = el('li');
      li.append(el('span', t.path, 'mono'), document.createTextNode(' '), chip(label, cls));
      ul.append(li);
    }
    box.append(ul);
    parent.append(box);
  }
  // forge's own run of the tests the attempt affects, before its review (opt-in plan --pre-review-tests).
  const PRE_REVIEW = { passed: ['passed', 'pass'], flaky: ['flaky: passed when rerun alone', 'unknown'],
    'pre-existing': ['failing already on the task base', 'unknown'], failed: ['failed: sent back without a review', 'fail'],
    skipped: ['skipped', 'unknown'], error: ['could not run', 'unknown'] };
  function preReview(parent, pr) {
    if (!pr) return;
    const box = el('div', undefined, 'review');
    const h = el('div', undefined, 'attempt-head');
    const [label, cls] = PRE_REVIEW[pr.status] || [pr.status, 'unknown'];
    h.append(el('strong', 'forge pre-review tests'), chip(label, cls));
    if (typeof pr.seconds === 'number') h.append(el('span', `${pr.seconds.toFixed(1)}s`, 'muted'));
    box.append(h);
    if (pr.reason) muted(box, pr.reason);
    if (pr.command) box.append(el('p', pr.command, 'mono muted'));
    const ul = el('ul', undefined, 'findings');
    for (const path of list(pr.selected)) {
      const li = el('li');
      li.append(el('span', path, 'mono'));
      if (list(pr.failing).includes(path)) li.append(document.createTextNode(' '), chip('fails', 'fail'));
      else if (list(pr.preexisting).includes(path)) li.append(document.createTextNode(' '), chip('fails on the base too', 'unknown'));
      ul.append(li);
    }
    if (ul.childNodes.length) box.append(ul);
    if (pr.status === 'failed' && pr.tail) box.append(el('pre', pr.tail, 'mono'));
    parent.append(box);
  }
  function findingsList(parent, findings, key) {
    if (findings === null || findings === undefined) { muted(parent, 'Findings could not be parsed (forge-contract.py was not available to the server).'); return; }
    if (!findings.length) { muted(parent, 'The reviewer reported no findings in the expected `- [P1][CONFIRMED] file:line — …` form.'); return; }
    const order = f => (f.severity ? Number(f.severity.slice(1)) : 4) + (f.status === 'CONFIRMED' ? 0 : .5);
    const ul = el('ul', undefined, 'findings');
    findings.slice().sort((a, b) => order(a) - order(b)).forEach((f, i) => {
      const li = el('li', undefined, 'finding' + (f.status === 'CONFIRMED' ? '' : ' plausible'));
      const head = el('div', undefined, 'finding-head');
      head.append(sevChip(f.severity || 'P?', f.severity), el('span', f.status, 'tag'));
      if (f.location) head.append(el('code', f.location));
      li.append(head, el('p', f.summary || ''));
      if (f.text && f.text !== f.summary) { const d = el('details'); d.dataset.keep = `${key}-f${i}`; d.append(el('summary', 'Full finding'), el('pre', f.text)); li.append(d); }
      ul.append(li);
    });
    parent.append(ul);
  }
  const gateChip = decision => decision === 'accept' ? chip('accept', 'pass')
    : decision === 'fail' ? chip('forge: FAIL (reviewer said PASS)', 'fail') : chip(decision || '—', 'unknown');
  function gateLine(parent, gate) {
    if (!gate) return;
    fields(parent, [['Blocking threshold', gate.threshold], ['Gate decision', gateChip(gate.decision)],
      ['Worst confirmed', gate.worst], ['Confirmed / unlabelled / tolerated', `${display(gate.n_confirmed)} / ${display(gate.n_unlabelled)} / ${display(gate.n_below)}`]]);
  }

  /* ---------- timings ---------- */
  function phaseBar(parent, phases, total) {
    const entries = Object.entries(phases || {}).filter(([, v]) => num(v) !== null && v > 0);
    const sum = entries.reduce((a, [, v]) => a + v, 0) || num(total) || 0;
    if (!entries.length || !sum) return;
    const bar = el('div', undefined, 'phase-bar'); bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', entries.map(([k, v]) => `${k} ${RM.fmtDur(v)}`).join(', '));
    const legend = el('div', undefined, 'phase-legend');
    for (const [k, v] of entries) {
      const seg = el('span', undefined, 'phase ph-' + k.replace(/[^a-z]/g, ''));
      seg.style.flexGrow = String(Math.max(.02, v / sum));   // CSSOM, allowed by the page CSP
      seg.title = `${k}: ${RM.fmtDur(v)}`;
      bar.append(seg);
      const item = el('span', undefined, 'phase-key'); item.append(el('i', undefined, 'ph-' + k.replace(/[^a-z]/g, '')), document.createTextNode(`${k} ${RM.fmtDur(v)}`));
      legend.append(item);
    }
    parent.append(bar, legend);
  }
  const tokens = t => t ? `${display(t.input)} in (${display(t.cached)} cached) · ${display(t.output)} out` : '—';
  // A tier row exists only when one was asked. A logged speed that is not that tier sits beside it, with the reason.
  function tierText(m) {
    const asked = m && m.service_tier;
    if (!asked) return undefined;
    const speed = m.speed;
    if (!speed || speed === asked) return String(asked);
    return m.speed_reason ? `${asked} asked · ran ${speed} (${m.speed_reason})` : `${asked} asked · ran ${speed}`;
  }
  function modelFields(m) {
    if (!m) return [['Model', '—']];
    return [['Spec', m.spec ? plate(m.spec) : undefined], ['Harness', m.harness, true], ['Model', m.model, true], ['Effort', m.effort],
      ['Tier', tierText(m)], m.clamped ? ['Clamped', m.clamped] : ['Clamped', undefined]];
  }

  /* ---------- views ---------- */
  // `NAME (level)`, plus the frozen flags when settings.profile lists them. No row when the run froze no profile.
  function profileLine(settings) {
    const profile = settings && settings.profile;
    if (!profile || typeof profile !== 'object') return undefined;
    const line = window.ForgeSettings && window.ForgeSettings.profileRowText && window.ForgeSettings.profileRowText(profile);
    return line || undefined;
  }
  // the Retro section (retro mode only): the report's counts on one line, then the report, collapsed like the other long texts.
  // The report is plain text: forge-ui has no Markdown renderer, and run data never goes in as HTML.
  function retroSection(host, run) {
    const line = RM.retroSummary(run.retro);
    if (!line) return;
    const s = section(host, 'Retro');
    muted(s, line);
    if (run.retro.text != null) details(s, 'Report', run.retro.text, 'run-retro');
  }
  // the Handoff section (forge handoff): which session drives the run, then the notes sessions left, newest first.
  // Notes are plain text, like the retro report.
  function handoffSection(host, run) {
    const h = run.handoff;
    if (!h || typeof h !== 'object') return;
    const s = section(host, 'Handoff');
    muted(s, 'Driver: ' + (RM.handoffDriverLine(h.driver) || 'none recorded'));
    const notes = list(h.notes);
    if (!notes.length) return;
    const ul = el('ul', undefined, 'handoff-notes');
    for (const n of notes) {
      const li = el('li');
      li.append(el('span', time(n.at) + (n.actor ? ' · ' + n.actor : ''), 'muted'), el('div', n.text));
      ul.append(li);
    }
    s.append(ul);
    const total = num(h.notes_total);
    if (total !== null && total > notes.length) muted(s, `${total - notes.length} older notes in handoff.notes.jsonl`);
  }
  // the run's record: what it was asked, how it was set up, and what verification printed (the header names and counts it)
  function runRecord(host, ctx) {
    const run = ctx.run, solo = run.kind === 'solo';
    const s = section(host, 'Settings');
    const repos = list(run.repos).filter(one => one && one.path);
    fields(s, [...(repos.length ? repos.map(one => [`Repo ${one.name}`, midPath(one.path), true]) : [['Repo', midPath(run.repo), true]]), ['Run ID', run.run_id, true], ['Path', midPath(run.path), true], ['Source', run.source],
      ['Decompose', run.decompose_level], ['Updated', time(run.updated)], ['Explore', run.settings && run.settings.explore], ['Shadow rate', run.settings && run.settings.shadow_rate],
      ['Shadow reviewers', run.settings && plates(list(run.settings.shadow_qa))], ['QA threshold', run.settings && run.settings.qa_threshold && run.settings.qa_threshold + (run.settings.qa_threshold_source === 'default' ? ' (default)' : '')],
      ['Max parallel', run.settings && run.settings.max_parallel], ['Final reviewer', run.settings && run.settings.final_qa ? plate(run.settings.final_qa) : undefined],
      ['Timeout (seconds)', run.settings && run.settings.timeout], ['Profile', profileLine(run.settings)],
      ['Verification', chip((run.verification && run.verification.status) || run.verification_status)],
      ['Command', run.verification && run.verification.command, true]]);
    details(host, 'Request', display(run.request), 'run-request');
    retroSection(host, run);
    handoffSection(host, run);
    if (!solo) details(host, 'Waves', list(run.waves).map((ids, i) => `${i + 1}: ${list(ids).join(', ')}`).join('\n') || '—', 'waves');
    if (run.verification && run.verification.log_tail != null) details(host, 'Verification output', run.verification.log_tail, 'verification-output');
  }
  // `after` is the predecessor; `followed_by` the plans that name this run. Run ids read as the
  // other ids on the page (mono). The hash is the other run's page, the same shape app.js uses.
  function chainRows(run) {
    const rows = [];
    // A sub-plan (the subtasks of a split task): the task it belongs to, in the plan above.
    const up = run.parent;
    if (up && typeof up === 'object' && up.key && up.task) {
      rows.push(['Subtasks of', link(`${up.task}${up.run_id ? ' · ' + up.run_id : ''}`, '#/runs/' + encodeURIComponent(up.key) + '/tasks/' + encodeURIComponent(up.task)), true]);
    }
    // The limits a split works within, and how much of the run was split (run.decomposition, when the plan records any).
    const tree = run.decomposition, lim = tree && tree.limits;
    if (lim && typeof lim === 'object') {
      const off = lim.depth === 0 || lim.nodes === 0;
      const text = off ? 'splitting is off for this run' : `depth ${lim.depth} · up to ${lim.children} subtasks per split · ${lim.nodes} subtasks in the run`;
      const used = tree.split ? ` · ${tree.subtasks} subtask${tree.subtasks === 1 ? '' : 's'} in ${tree.split} split task${tree.split === 1 ? '' : 's'}` : '';
      const value = el('span', text + (lim.frozen ? ' (frozen)' : '') + used);
      value.title = 'The limits every split of a task works within: levels of subtasks, subtasks one split may make, and subtasks in the whole run. '
        + (lim.frozen ? 'They were frozen when the plan first ran.' : 'They can still change with plan --split-depth, --split-children and --split-nodes; the first run freezes them.');
      rows.push(['Decomposition', value, true]);
    }
    // A goal larger than one plan: the stage this plan is, and the stages its planner proposed after it.
    const later = run.later;
    if (later && typeof later === 'object') {
      const names = list(later.stages).map(st => st && st.title).filter(Boolean);
      if (num(later.stage) !== null) rows.push(['Stage', `${later.stage} of a larger goal`]);
      if (names.length) rows.push(['Later stages', names.join(' · ')]);
    }
    const prev = run.after;
    if (prev && typeof prev === 'object') {
      const label = prev.run_id || prev.key;
      if (label) rows.push(['After', link(label, '#/runs/' + encodeURIComponent(prev.key)), true]);
    }
    const next = list(run.followed_by).filter(item => item && (item.run_id || item.key));
    if (next.length) {
      const span = el('span');
      next.forEach((item, i) => {
        if (i) span.append(document.createTextNode(', '));
        span.append(link(item.run_id || item.key, '#/runs/' + encodeURIComponent(item.key)));
      });
      rows.push(['Followed by', span, true]);
    }
    return rows;
  }
  function runView(host, ctx) {
    const run = ctx.run, now = ctx.now;
    const tr = RM.timeRange(run, now);
    // An old run of a backend forge no longer has: it reads as any run, and nothing here can run it again.
    if (run.removed) host.append(el('p', `This run was ${run.removed.note}. Start a new run for the work that is left.`, 'warn'));
    const s = section(host, 'Timeline');
    fields(s, [['Started', time(tr && tr.start)], ['Last activity', time(tr && tr.end)], ['Wall time', tr ? RM.fmtDur(tr.end - tr.start) : '—'],
      ['Concurrency limit', run.settings && run.settings.max_parallel != null ? run.settings.max_parallel : (run.kind === 'solo' ? '—' : '3 (default; not recorded)')]]);
    if (C) C.schedulerFields(s, run, now);
    if (run.kind !== 'solo') {
      const cp = RM.criticalPath(run, { now });
      if (cp.ids.length) {
        const p = el('p', undefined, 'crit');
        p.append(document.createTextNode(cp.mode === 'exec' ? 'Critical path (what bounded the wall time): ' : 'Heaviest chain by difficulty: '));
        cp.ids.forEach((id, i) => { if (i) p.append(document.createTextNode(' → ')); p.append(link(id, ctx.hash({ kind: 'task', id }), () => ctx.onSelect({ kind: 'task', id }))); });
        s.append(p);
        for (const w of cp.waits) muted(s, `${w.to} waited ${RM.fmtDur(w.seconds)} after ${w.from} merged.`);
      }
      const c = RM.concurrency(run, { now });
      if (c.series.length) muted(s, `Peak concurrency: ${c.peak} at once (limit ${c.cap}).`);
    }
    const f = section(host, 'Finish');
    const F = RM.finishState(run);
    // A chained plan: the one it starts from, and the ones that start from it. Each links to that
    // run's page. A run in neither chain keeps this block as it was.
    const chain = chainRows(run);
    if (run.kind === 'solo') {
      const soloTask = list(run.tasks)[0];
      const verdict = soloTask ? RM.taskVerdict(soloTask) : { text: null, status: 'unknown' };
      fields(f, [['Verdict', chip(verdict.text, verdict.status)], ...chain]);
    }
    else {
      const finalSel = { kind: 'final' }, openFinal = () => ctx.onSelect(finalSel);
      let finalValue;
      if (F.final.status === 'OUTDATED') {
        finalValue = el('a'); finalValue.href = ctx.hash(finalSel);
        finalValue.addEventListener('click', e => { e.preventDefault(); openFinal(); });
        finalValue.append(chip('OUTDATED'));
      } else finalValue = link(F.final.status === 'NONE' ? 'not requested' : F.final.status, ctx.hash(finalSel), openFinal);
      fields(f, [['Integration', link(`${F.integration.merged}/${F.integration.total} merged`, ctx.hash({ kind: 'integration' }), () => ctx.onSelect({ kind: 'integration' }))],
        ['Verification', link(F.verification.status, ctx.hash({ kind: 'verification' }), () => ctx.onSelect({ kind: 'verification' }))],
        ['Final review', finalValue], ...chain]);
      const attribution = RM.attributionLine(run.attribution);
      if (attribution) f.append(el('p', attribution, 'warn'));
      if (F.final.status === 'OUTDATED') muted(f, RM.reviewSinceLine(F.final));
      if (F.final.findings) findingCounts(f, F.final.findings);
      const sweep = RM.sweepLine(run.sweep);
      if (sweep) {
        fields(f, [['Finding sweep', `${sweep} (${display(run.sweep.severity)} and worse)`]]);
        const left = list(run.sweep.dropped);
        if (left.length) details(f, `Left for forge issues by the sweep (${left.length})`,
          left.map(d => `[${display(d.severity)}] ${display(d.location)} — ${display(d.summary)} (task ${display(d.task)}): ${display(d.reason)}${list(d.merged_since).length ? ' after ' + d.merged_since.join(', ') : ''}`).join('\n'),
          'sweep-left');
      }
    }
    if (list(run.deferrals).length) details(host, `Deferred tasks (${run.deferrals.length})`, run.deferrals.join('\n'), 'deferrals');
    controlsSection(host, ctx);
    runRecord(host, ctx);
    muted(host, 'Select a task, an attempt or a finish node on the map or in the table to see its prompts, models, timings and findings.');
  }

  // A finding sweep's fix task: the findings it took and what its review said of each. A task whose findings a
  // fix task took: which, and where that stands.
  function sweepSection(host, ctx, task) {
    const own = task.sweep && list(task.sweep.findings), took = list(task.swept);
    if (!(own && own.length) && !took.length) return;
    const s = section(host, own && own.length ? 'Finding sweep' : 'Taken by the finding sweep');
    if (own && own.length) muted(s, `A fix task: the open findings of earlier tasks in ${display(task.sweep.file)}, with a narrow review of each.`);
    const ul = el('ul', undefined, 'plain sweep-list');
    for (const f of own && own.length ? own : took) {
      const st = RM.sweepState(f.status), li = el('li', undefined, 'sweep-item');
      const head = el('div', undefined, 'sweep-head');
      head.append(el('i', undefined, 'lamp st-' + st.lamp), sevChip(f.severity || '—', f.severity), el('span', f.location || '—', 'mono sweep-where'));
      li.append(head, el('p', f.summary || '', 'sweep-what'));
      const meta = el('p', undefined, 'sweep-meta');
      meta.append(document.createTextNode(`${f.id} · ${st.text}`));
      const other = own && own.length ? f.task : f.by;
      if (other) { meta.append(document.createTextNode(own && own.length ? ' · from ' : ' · by ')); meta.append(link(other, ctx.hash({ kind: 'task', id: other }), () => ctx.onSelect({ kind: 'task', id: other }))); }
      if (f.note) meta.append(document.createTextNode(' — ' + f.note));
      li.append(meta);
      ul.append(li);
    }
    s.append(ul);
  }

  // Why an attempt ran, in the words the trail shows. Anything else reads as unrecorded.
  const TRAIL_REASONS = {
    first: 'first attempt', review: 'after review findings', prereview: 'after failing tests before review',
    bounce: 'after unaddressed findings', message: 'after an unfinished message', cutoff: 'after it hit its output limit',
    answer: 'after your answer', prompt: 'after its brief changed',
    escalation: 'escalated to a stronger model', manual: 'manual retry', unknown: 'reason not recorded',
  };
  function reasonText(reason) {
    return Object.prototype.hasOwnProperty.call(TRAIL_REASONS, reason) ? TRAIL_REASONS[reason] : TRAIL_REASONS.unknown;
  }
  function findingsText(item) {
    const findings = item && item.findings;
    const has = !!findings && typeof findings === 'object' && !Array.isArray(findings);
    const count = has ? (num(findings.confirmed) === null ? 0 : num(findings.confirmed)) : null;
    const worst = item && item.worst ? String(item.worst) : '';
    if (count === null && !worst) return 'no findings';
    const n = count === null ? 0 : count;
    const noun = n === 1 ? 'finding' : 'findings';
    return worst ? `${n} ${noun} (worst ${worst})` : `${n} ${noun}`;
  }
  // `#2 grok:xhigh · FAIL · 3 findings (worst P1) · after review findings`
  function trailLine(item) {
    const row = item || {};
    const attempt = row.attempt == null || row.attempt === '' ? '—' : row.attempt;
    const dwarf = row.dwarf ? String(row.dwarf) : '—';
    const verdict = row.verdict ? String(row.verdict) : '—';
    return `#${attempt} ${dwarf} · ${verdict} · ${findingsText(row)} · ${reasonText(row.reason)}`;
  }
  // A header link: `#123` or `PR #45` when it has a number, the url itself otherwise.
  // Only an http(s) url is opened; anything else is shown as text.
  function linkModel(link) {
    if (!link || typeof link !== 'object') return { label: 'link', href: null };
    const href = typeof link.url === 'string' && /^https?:\/\//i.test(link.url) ? link.url : null;
    let label = 'link';
    if (link.kind === 'pr' && link.number != null) label = `PR #${link.number}`;
    else if (link.number != null) label = `#${link.number}`;
    else if (href) label = href;
    return { label, href };
  }
  function linkChip(item) {
    const model = linkModel(item);
    if (!model.href) return el('span', model.label, 'task-link-text');
    const a = el('a', model.label, 'chip');
    a.href = model.href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }
  const textMissing = v => v == null || v === '';
  // Prompt and approach come from the lazy task detail once it has landed, and from the task until then.
  // Acceptance criteria is header.criteria, already on the task. A missing text disables its button.
  function knownTexts(task, detail) {
    if (detail && detail.data) {
      const t = detail.data.texts || {};
      return { prompt: t.prompt ?? null, approach: t.approach ?? null, settled: true };
    }
    return { prompt: task.prompt ?? null, approach: task.approach ?? null, settled: false };
  }
  function headerActions(header, texts) {
    const h = header || {}, t = texts || {};
    return [
      { key: 'prompt', label: 'Prompt', disabled: textMissing(t.prompt), text: t.prompt ?? null },
      { key: 'approach', label: 'Approach', disabled: textMissing(t.approach), text: t.approach ?? null },
      { key: 'criteria', label: 'Acceptance criteria', disabled: textMissing(h.criteria), text: h.criteria ?? null },
    ];
  }
  function revealBody(key, detail, action) {
    if (key === 'criteria') return action && action.text != null ? String(action.text) : '';
    if (detail && detail.error) {
      const err = detail.error;
      return err.status === 404 ? 'This text is not available from this server.' : `Could not load it: ${err.message || 'error'}`;
    }
    if (!detail || !detail.data) return 'Loading…';
    return action && action.text != null ? String(action.text) : '';
  }
  function taskHeader(host, ctx, task, detail) {
    const header = task.header || {};
    const texts = knownTexts(task, detail);
    const actions = headerActions(header, texts);
    let open = shownText.get(task.id) || null;
    if (open && actions.some(a => a.key === open && a.disabled && texts.settled)) { shownText.delete(task.id); open = null; }
    const box = el('div', undefined, 'task-header');
    const top = el('div', undefined, 'task-header-top');
    top.append(el('h2', header.title || task.title || 'Untitled task'));
    if (header.goal) top.append(el('p', header.goal, 'task-goal'));
    box.append(top);
    const links = list(header.links);
    if (links.length) {
      const row = el('div', undefined, 'chips task-links');
      for (const item of links) row.append(linkChip(item));
      box.append(row);
    }
    const bank = el('div', undefined, 'seg task-texts');
    bank.setAttribute('role', 'group'); bank.setAttribute('aria-label', 'Task text');
    for (const action of actions) {
      const button = el('button', action.label);
      button.type = 'button'; button.dataset.text = action.key; button.disabled = action.disabled;
      button.setAttribute('aria-pressed', open === action.key ? 'true' : 'false');
      button.addEventListener('click', () => {
        shownText.set(task.id, shownText.get(task.id) === action.key ? null : action.key);
        ctx.rerender();
      });
      bank.append(button);
    }
    box.append(bank);
    if (open) {
      const action = actions.find(a => a.key === open);
      const pre = el('pre', revealBody(open, detail, action), 'task-reveal');
      pre.dataset.scroll = `task-${task.id}-header-text`;
      box.append(pre);
    }
    host.append(box);
  }
  // The links to an attempt's executions, one per execution, labelled by role. The trail and a summary's sources share them.
  function executionLinks(ctx, task, ids) {
    const nav = el('span', undefined, 'trail-nav');
    for (const id of list(ids)) {
      const role = String(id).split('-')[0].toLowerCase();
      const target = { kind: 'execution', task: task.id, id: task.id, exec: id, shadow: false };
      nav.append(link(role, ctx.hash(target), () => ctx.onSelect(target)));
    }
    return nav;
  }
  // One line per attempt. Its executions open the same way the Attempts section opens them.
  function attemptTrail(host, ctx, task) {
    const items = list(task.trail);
    if (!items.length) return;
    const ol = el('ol', undefined, 'attempt-trail');
    for (const item of items) {
      const li = el('li', undefined, 'trail-line');
      li.append(el('span', trailLine(item), 'trail-summary'));
      const steered = list(item && item.steered);
      if (steered.length) {                                // a person's message went into this attempt (#134)
        const tag = el('span', 'steered', 'tag steered');
        const live = steered.filter(m => m.mode === 'live').length;
        tag.title = `${steered.length} message${steered.length === 1 ? '' : 's'} from ${[...new Set(steered.map(m => m.actor || '?'))].join(', ')} `
          + `(forge control steer${live ? `, ${live} sent live while it ran` : ''}); left out of routing and calibration statistics`;
        li.append(tag);
      }
      const nav = executionLinks(ctx, task, item && item.executions);
      if (nav.childElementCount) li.append(nav);
      ol.append(li);
    }
    host.append(ol);
  }

  /* ---------- summaries (#133 B): a task's generated summary, and the switches that turn summaries on or off ---------- */
  // A switch's question, answer and request body are controls.js's (prepare, savedText); the confirm strip and the POST
  // are uikit's. An answer stays on the page for a few seconds, so a poll that draws the section again keeps it in view.
  const ANSWER_MS = 9000;
  const answers = new Map();                                // a section's hold key → {res, text, at}
  const ago = (at, now) => window.ForgeControls ? window.ForgeControls.agoText(at, now) : time(at);
  const findingsId = taskId => `task-${taskId}-findings`;
  // A bank of push keys: the value in force is pressed, and pressing the pressed key does nothing.
  function summaryBank(options, current, pick, label) {
    const seg = el('div', undefined, 'seg sum-bank');
    seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
    for (const [value, text] of options) {
      const b = el('button', text); b.type = 'button'; b.dataset.value = value;
      b.setAttribute('aria-pressed', String(value === current));
      b.addEventListener('click', () => { if (b.getAttribute('aria-pressed') !== 'true') pick(value); });
      seg.append(b);
    }
    return seg;
  }
  // Asks, sends and answers one change to a summaries switch (`forge control set summaries`, or `change.key`
  // summaries-model). `slot` takes the question
  // and the answer. `held` is the section that holds a task's switch (null for the run's): it is kept as it is while the
  // question is open or the answer pends, the way controls.js keeps its own sections.
  function changeSummaries(slot, held, runKey, change, done) {
    const C = window.ForgeControls, U = window.ForgeUI, node = held || slot;
    const plan = C.prepare({ kind: 'set', key: change.key || 'summaries', input: change.input, task: change.task });
    if (!plan.ok) { U.outcome(slot, { ok: false, status: 400, error: 'invalid', detail: plan.error }); return; }
    if (node.dataset.busy) return;
    node.dataset.editing = '1';
    U.confirmInline(slot, plan.confirm).then(async yes => {
      if (!yes) { if (!slot.querySelector('.ui-confirm')) delete node.dataset.editing; return; }   // a newer question took the strip
      node.dataset.busy = '1';
      if (held) held.setAttribute('aria-busy', 'true');
      const res = await U.post(`/api/runs/${encodeURIComponent(runKey)}/controls`, plan.body);
      delete node.dataset.busy; delete node.dataset.editing;
      if (held) held.removeAttribute('aria-busy');
      const text = C.savedText(res.data);
      if (held) answers.set(held.dataset.hold, { res, text, at: Date.now() });
      U.outcome(slot, res, text);
      if (done) done(res);
    });
  }
  // The summary's text as plain text, its model and when it was made, whether the task changed since, the error of a
  // failed try, and where it came from.
  function summaryText(s, ctx, task, sum) {
    s.append(el('p', sum.text, 'sum-text'));
    const by = el('p', undefined, 'muted sum-by');
    by.title = time(sum.generated_at);
    by.append(document.createTextNode('Generated by '), sum.model ? plate(sum.model) : el('span', 'an unrecorded model'),
      document.createTextNode(`, ${ago(sum.generated_at, ctx.now)}`));
    if (sum.stale) by.append(document.createTextNode(' '), chip('Out of date', 'outdated'));
    s.append(by);
    if (sum.error) s.append(el('p', `The last try failed: ${String(sum.error).trim()}`, 'warn sum-error'));
    if (list(sum.sources).length) s.append(sourceList(ctx, task, sum.sources));
  }
  // Where a summary came from: an attempt's executions, as the trail links them; a finding, linked to the review findings
  // section. A source the task no longer has is named, not linked.
  function sourceList(ctx, task, sources) {
    const ul = el('ul', undefined, 'sum-sources');
    for (const src of sources) {
      const li = el('li'), ref = String(src.ref || '');
      if (src.kind === 'attempt') {
        li.append(el('span', `attempt ${ref}`));
        const item = list(task.trail).find(t => t && String(t.attempt) === ref);
        const nav = executionLinks(ctx, task, item && item.executions);
        if (nav.childElementCount) li.append(nav);
      } else {
        const cut = ref.indexOf(':'), attempt = cut > 0 ? ref.slice(0, cut) : null, title = cut > 0 ? ref.slice(cut + 1) : ref;
        const a = el('a', title || 'finding'); a.href = '#' + findingsId(task.id);
        a.addEventListener('click', e => {
          e.preventDefault();
          const node = document.getElementById(findingsId(task.id));
          if (node) node.scrollIntoView({ block: 'nearest' });
        });
        li.append(el('span', 'finding: ', 'muted'), a);
        if (attempt) li.append(el('span', `attempt ${attempt}`, 'muted'));
      }
      ul.append(li);
    }
    return ul;
  }
  // The task's own switch: inherit the run's, or on or off for this task (`forge control set summaries --task`).
  function summaryOverride(s, ctx, task) {
    const key = s.dataset.hold, run = ctx.run, own = task.summaries_override;
    const current = own === 'on' || own === 'off' ? own : 'inherit';
    const runOn = !!run.summaries && run.summaries.mode === 'on';
    // A data-row inside the section's data-hold: controls.js's hold() puts the keyboard back on this key after a redraw.
    const row = el('div', undefined, 'sum-switch'), msgs = el('div', undefined, 'sum-msgs');
    row.dataset.row = 'summary-override';
    const pick = value => changeSummaries(msgs, s, run.key, { input: value, task: task.id }, () => ctx.refresh && ctx.refresh());
    const bank = summaryBank([['inherit', 'Inherit'], ['on', 'On'], ['off', 'Off']], current, pick, 'Summaries for this task');
    row.append(el('p', 'Summaries for this task', 'sum-label'), bank,
      el('p', current === 'inherit' ? `Follows the run: ${runOn ? 'on' : 'off'}.` : `${current === 'on' ? 'On' : 'Off'} for this task, whatever the run sets.`, 'muted sum-note'),
      msgs);
    const answer = answers.get(key);
    if (answer && Date.now() - answer.at < ANSWER_MS && window.ForgeUI) window.ForgeUI.outcome(msgs, answer.res, answer.text, { silent: true });
    return row;
  }
  // The task's summary, after its attempt trail: its text, what it came from, and the switch where this page can change
  // the run. A solo run has none. A task with no summary shows only its switch; where the page cannot write, nothing.
  function summarySection(host, ctx, task) {
    const run = ctx.run, sum = task.summary || null, U = window.ForgeUI;
    if (run.kind === 'solo') return;
    const s = section(host, 'Summary');
    s.classList.add('sum-section');
    s.dataset.hold = `summary:${run.key}:${task.id}`;
    if (sum) summaryText(s, ctx, task, sum); else muted(s, 'No summary yet.');
    const row = summaryOverride(s, ctx, task);
    s.append(row);
    const writable = U && U.controlsEnabled && window.ForgeControls ? U.controlsEnabled() : Promise.resolve(false);
    writable.then(on => { if (!on) { row.remove(); if (!sum) s.remove(); } });
  }

  // Messages for the task's next attempt (#134: `forge control steer`): the ones waiting, and where the page can write,
  // a box that queues one. It starts nothing: the next implementer attempt, whatever starts it, gets them. While the
  // task's implementer runs live (#252, claude and openclaude), Send now gives it the message at its next tool call.
  function steerSection(host, ctx, task) {
    const run = ctx.run, U = window.ForgeUI;
    if (run.kind === 'solo' || task.status === 'MERGED') return;
    const waiting = list(task.steer_waiting), sending = list(task.steer_sending), live = num(task.steer_live);
    const s = section(host, live !== null ? 'Message for the implementer' : 'Message for the next attempt');
    s.classList.add('steer-section');
    s.dataset.hold = `steer:${run.key}:${task.id}`;
    if (waiting.length) {
      const ul = el('ul', undefined, 'steer-waiting');
      for (const m of waiting) {
        const li = el('li');
        li.append(el('p', String(m.text || ''), 'steer-text'), el('p', `queued by ${m.actor || '?'}${num(m.at) !== null ? ', ' + ago(m.at, ctx.now) : ''}`, 'muted'));
        ul.append(li);
      }
      s.append(ul);
    }
    muted(s, waiting.length ? 'Waiting: the task\'s next implementer attempt gets them, beside any review findings.'
      : 'Nothing waiting. A message starts nothing: the task\'s next implementer attempt gets it (a retry, a resume, or the run\'s own next attempt). Steered attempts are marked and left out of routing and calibration statistics.');
    if (sending.length) {
      const ul = el('ul', undefined, 'steer-waiting steer-sending');
      for (const m of sending) {
        const li = el('li');
        li.append(el('p', String(m.text || ''), 'steer-text'), el('p', `sending to the running implementer (from ${m.actor || '?'})`, 'muted'));
        ul.append(li);
      }
      s.append(ul);
    }
    if (live !== null) muted(s, `The implementer of attempt ${live} is running live: Send now gives it a message at its next tool call, without stopping it. Queue message keeps it for the next attempt.`);
    if (!U || !U.controlsEnabled) return;
    const box = el('div', undefined, 'steer-box');
    const field = el('textarea'); field.rows = 3; field.maxLength = 8000; field.autocomplete = 'off';
    field.setAttribute('aria-label', 'Message for the next attempt');
    const send = el('button', 'Queue message'); send.type = 'button';
    const now = live !== null ? el('button', 'Send now') : null;
    if (now) { now.type = 'button'; now.className = 'primary'; now.title = `Give it to the running implementer (attempt ${live}) at its next tool call`; }
    const msgs = el('div', undefined, 'steer-msgs');
    const mark = () => { s.dataset.editing = '1'; };
    field.addEventListener('focus', mark);
    field.addEventListener('input', mark);
    field.addEventListener('blur', () => { if (!s.dataset.busy && !String(field.value || '').trim()) delete s.dataset.editing; });
    const post = async (sendNow) => {
      if (s.dataset.busy) return;
      const text = String(field.value || '').trim();
      if (!text) { U.outcome(msgs, { ok: false, status: 400, error: 'invalid', detail: 'the message is empty' }); return; }
      s.dataset.busy = '1'; send.disabled = true; if (now) now.disabled = true;
      const path = '/api/runs/' + encodeURIComponent(run.key) + '/tasks/' + encodeURIComponent(task.id) + '/steer';
      let res;
      try { res = await U.post(path, sendNow ? { text, now: true } : { text }); } catch (_) { res = { ok: false, error: 'failed', detail: 'could not send' }; }
      delete s.dataset.busy; send.disabled = false; if (now) now.disabled = false;
      if (!s.isConnected) return;
      if (res && res.ok) {
        field.value = ''; delete s.dataset.editing;
        const n = res.data && num(res.data.waiting);
        U.outcome(msgs, res, sendNow ? 'Sent: the running implementer gets it at its next tool call'
          : `Queued for the next attempt${n ? ` (${n} waiting)` : ''}`);
        if (ctx.refresh) ctx.refresh();
      } else U.outcome(msgs, res);
    };
    send.addEventListener('click', () => post(false));
    if (now) now.addEventListener('click', () => post(true));
    box.append(field, ...(now ? [now] : []), send, msgs);
    s.append(box);
    U.controlsEnabled().then(on => { if (!on && box.isConnected) box.remove(); if (!on && !waiting.length && s.isConnected) s.remove(); });
  }

  // the screens the repo's .forge/screenshots captured on the merged commit (#267): seen while the run goes on,
  // so a person can still ask for a change (a follow-up task, or a note for a task that has not started)
  function screenshotsSection(host, ctx, task, detail) {
    const shots = detail.data && detail.data.screenshots;
    if (!shots) return;
    const s = section(host, 'Screenshots');
    const images = list(shots.images), n = images.length;
    const state = shots.status === 'running' ? 'Capturing on the merged commit…'
      : shots.status === 'ok' ? `${n} captured after the merge`
      : `The capture ${shots.status === 'timeout' ? 'timed out' : 'failed'}${shots.reason ? ': ' + shots.reason : ''}${n ? ` (${n} kept)` : ''}. The task stays merged; see screenshots/hook.log in the task dir.`;
    muted(s, `${state}${shots.commit ? ' · commit ' + shots.commit.slice(0, 12) : ''}${num(shots.ended) !== null ? ' · ' + time(shots.ended) : ''}`);
    if (!n) return;
    const grid = el('div', undefined, 'shots');
    for (const img of images) {
      const src = `/api/runs/${encodeURIComponent(ctx.run.key)}/tasks/${encodeURIComponent(task.id)}/screenshots/${encodeURIComponent(img.file)}?v=${encodeURIComponent(String(shots.ended || ''))}`;
      const width = img.width === null || img.width === undefined ? null : typeof img.width === 'number' ? img.width + 'px' : String(img.width);
      const label = [img.title || img.route, img.state, width].filter(Boolean).join(' · ') || img.file;
      const fig = el('figure', undefined, 'shot');
      const a = el('a'); a.href = src; a.target = '_blank'; a.rel = 'noopener noreferrer';
      const pic = el('img'); pic.src = src; pic.alt = label; pic.loading = 'lazy';
      pic.addEventListener('error', () => fig.replaceChildren(el('figcaption', `${label}: the image is not available here`, 'muted')), { once: true });
      a.append(pic); fig.append(a, el('figcaption', label));
      grid.append(fig);
    }
    s.append(grid);
    for (const note of shotNotes(images)) muted(s, note);
  }

  // one figure per captured image; `folder` is where the task dir keeps it (#267, #272)
  function shotGrid(ctx, task, folder, images, version, label) {
    const grid = el('div', undefined, 'shots');
    for (const img of images) {
      const src = `/api/runs/${encodeURIComponent(ctx.run.key)}/tasks/${encodeURIComponent(task.id)}/${folder}/${encodeURIComponent(img.file)}?v=${encodeURIComponent(String(version || ''))}`;
      const text = label(img);
      const fig = el('figure', undefined, 'shot');
      const a = el('a'); a.href = src; a.target = '_blank'; a.rel = 'noopener noreferrer';
      const pic = el('img'); pic.src = src; pic.alt = text; pic.loading = 'lazy';
      pic.addEventListener('error', () => fig.replaceChildren(el('figcaption', `${text}: the image is not available here`, 'muted')), { once: true });
      a.append(pic); fig.append(a, el('figcaption', text));
      grid.append(fig);
    }
    return grid;
  }

  function shotLabel(img) {
    const width = img.width === null || img.width === undefined ? null : typeof img.width === 'number' ? img.width + 'px' : String(img.width);
    return [img.title || img.route, img.state, width].filter(Boolean).join(' · ') || img.file;
  }

  // what stood out in the pictures: each thing once, with the pictures it is in where that is not all of them
  function shotNotes(images) {
    const found = new Map();
    for (const img of images) for (const note of list(img.notes)) found.set(note, [...(found.get(note) || []), shotLabel(img)]);
    return [...found].map(([note, where]) => where.length < images.length ? `${note} (${where.join(', ')})` : note);
  }

  // how the review's look at the page ended, in a sentence; a solo run has no number for its attempt
  function shotState(shots, count) {
    const change = shots.attempt ? `attempt ${shots.attempt}` : 'this change', { status, reason } = shots.after || {};
    if (shots.status === 'running') return `Capturing ${change} for its review…`;
    if (shots.status === 'same') return `The page looks the same with ${change} and without it`;
    if (shots.status === 'unseen') return `Nobody saw the page of ${change}${shots.reason ? ': ' + shots.reason : ''}; it was reviewed from the code`
      + (shots.offer ? `. forge screens on, in the project's folder, lets forge run “${shots.offer}” for its reviews` : '');
    if (count) return `The reviewer of ${change} saw ${count} capture${count === 1 ? '' : 's'}`;
    return `The capture of ${change} ${status === 'timeout' ? 'timed out' : 'failed'}${reason ? ': ' + reason : ''}; it was reviewed from the code. See after.log beside its pictures`;
  }

  // what the reviewer of a change to a page saw (#272): this attempt and its base, captured outside the sandboxes,
  // beside the brief's reference images; and the capture the implementer asked for during its attempt
  function reviewScreensSection(host, ctx, task, detail) {
    const shots = detail.data && detail.data.review_screens, asked = detail.data && detail.data.capture_request;
    if (!shots && !asked) return;
    const s = section(host, 'Screens in review');
    if (shots) {
      const after = shots.after || {}, before = shots.before || {};
      const afterImgs = list(after.images), beforeImgs = list(before.images), refs = list(shots.references);
      muted(s, `${shotState(shots, afterImgs.length)}${shots.commit ? ' · commit ' + shots.commit.slice(0, 12) : ''}${num(shots.ended) !== null ? ' · ' + time(shots.ended) : ''}`);
      const v = shots.ended || shots.started;
      if (afterImgs.length) {
        s.append(el('h4', shots.attempt ? 'After this attempt' : 'After this change'));
        s.append(shotGrid(ctx, task, 'qa-screens/after', afterImgs, v, shotLabel));
        for (const note of shotNotes(afterImgs)) muted(s, note);
      }
      if (beforeImgs.length) { s.append(el('h4', 'Before it (the task\'s base)')); s.append(shotGrid(ctx, task, 'qa-screens/before', beforeImgs, v, shotLabel)); }
      else if (afterImgs.length && before.status && before.status !== 'running') muted(s, `No capture of the base${before.reason ? ': ' + before.reason : ''}.`);
      if (refs.length) { s.append(el('h4', 'Reference (from the brief)')); s.append(shotGrid(ctx, task, 'qa-screens/reference', refs, v, r => r.note || r.path || r.file)); }
      for (const miss of list(shots.missing_references)) muted(s, `Reference ${miss.path || '?'} not shown: ${miss.reason || 'not found'}.`);
    }
    if (asked) {
      const imgs = list(asked.images);
      s.append(el('h4', `The implementer asked to see it (attempt ${asked.attempt || '?'})`));
      muted(s, `${asked.request ? '“' + asked.request + '” · ' : ''}${asked.status === 'ok' ? imgs.length + ' captured' : asked.status === 'running' ? 'capturing…' : 'the capture ' + (asked.status === 'timeout' ? 'timed out' : 'failed') + (asked.reason ? ': ' + asked.reason : '')}`);
      if (imgs.length) s.append(shotGrid(ctx, task, 'capture-request', imgs, asked.ended, shotLabel));
      for (const note of shotNotes(imgs)) muted(s, note);
    }
  }

  function taskView(host, ctx, task) {
    const run = ctx.run, now = ctx.now, solo = run.kind === 'solo';
    const detail = lazy(ctx, `/api/runs/${encodeURIComponent(run.key)}/tasks/${encodeURIComponent(task.id)}`, run.updated);
    taskHeader(host, ctx, task, detail);
    attemptTrail(host, ctx, task);
    summarySection(host, ctx, task);
    if (window.ForgeBrief) window.ForgeBrief.taskSection(host, ctx, task);
    const head = el('div', undefined, 'insp-head');
    head.append(el('h2', solo ? (task.title || 'Solo run') : `${task.id} · ${task.title || 'Untitled task'}`), el('div', solo ? 'solo task' : `task · wave ${display(task.wave)}`, 'insp-kind'));
    const chips = el('div', undefined, 'chips');
    if (RM.taskStatus(task) === 'ACCEPTED') chips.append(acceptedChip(task));
    else {
      chips.append(chip(RM.statusText(task), String(RM.taskStatus(task)).toLowerCase()));
      if (task.accepted === true) chips.append(acceptedChip(task));
      else if (task.verdict) chips.append(chip('review ' + task.verdict, task.verdict.toLowerCase()));
    }
    if (task.group && window.ForgeGroups) {
      const group = window.ForgeGroups.taskChip(task.group, ctx.hash({ kind: 'group', id: task.group }));
      if (group) chips.append(group);
    }
    if (window.ForgeBrief && window.ForgeBrief.affectedBadge) {
      const affected = window.ForgeBrief.affectedBadge(task);
      if (affected) chips.append(affected);
    }
    if (task.explored) chips.append(el('span', '* explored', 'tag'));
    head.append(chips);
    const dl = diffLink(ctx, solo ? 'View the diff →' : 'View its diff, findings pinned to their lines →', { kind: 'task', task: task.id, source: 'current' }); if (dl) head.append(dl);
    host.append(head);
    if (task.external) externalSection(host, ctx, task);
    else if (task.status === 'NEEDS_DECISION' || task.status === 'AWAITING') decisionSection(host, ctx, task);
    else if (RM.isWaiting(task.status)) waitingSection(host, ctx, task);
    if (RM.taskStatus(task) === 'INFRA') infraSection(host, ctx, task);
    if (!solo) screenshotsSection(host, ctx, task, detail);
    reviewScreensSection(host, ctx, task, detail);
    if (!solo) fields(host, [['Difficulty', task.difficulty], ['Depends on', depLinks(task.deps, ctx)], ['Files', list(task.files).join('\n') || '—', true], ['Branch', task.branch, true]]);
    if (C) C.nowSection(host, ctx, task);
    sweepSection(host, ctx, task);
    steerSection(host, ctx, task);

    // the models: who owned it, how it was routed, what it was escalated to
    const ms = section(host, 'Models');
    const attempts = attemptsText(task);
    fields(ms, [['Dwarf', plate(task.dwarf)], ['Reviewer', plate(task.qa)], attempts ? ['Attempts', attempts] : ['Attempt', task.attempt]]);
    const route = list(task.route).slice(-1)[0];
    if (route) fields(ms, [['Routed', `${display(route.chosen)} from ${list(route.candidates).join(', ') || '—'}${route.explored ? ` (exploratory, p=${display(route.propensity)})` : ''}`, true], ['Tier · ε', `${display(route.tier)} · ${display(route.epsilon)}`]]);
    for (const e of list(task.escalations)) {
      const line = el('p', `Escalated after attempt ${display(e.attempt)}: ${display(e.from)} → ${display(e.to)} at ${time(e.at)} `, 'muted');
      line.append(sourcePlate(e.source)); ms.append(line);
    }
    for (const m of list(task.lateral)) {
      const cause = RM.causeLabel(m.cause);
      ms.append(el('p', `moved sideways: ${display(m.role)} ${display(m.from)} → ${display(m.to)}${cause ? ` (${cause})` : ''} · attempt ${display(m.attempt)} · ${time(m.at)}`, 'muted'));
    }
    // its agent per role and its own forced and blocked skills (#239), read-only: the controls change them
    if (!solo && window.ForgeSkillsInfo && detail.data && detail.data.agents) window.ForgeSkillsInfo.taskSection(host, detail.data.agents);
    controlsSection(host, ctx, task);

    // timings
    const tt = RM.taskTimes(task, run, now);
    const ts = section(host, 'Timings');
    fields(ts, [['First start', time(tt.first)], ['Last activity', time(tt.last)], ['Busy', RM.fmtDur(tt.busy)], ['Model time', RM.fmtDur(tt.model)],
      ['Overhead', RM.fmtDur(tt.overhead)], ['Queue wait', tt.wait === null ? '—' : RM.fmtDur(tt.wait)], ['Merged', time(task.merged_at)],
      ['Tokens', tt.tokens.input || tt.tokens.output ? `${tt.tokens.input} in (${tt.tokens.cached} cached) · ${tt.tokens.output} out` : '—']]);

    // attempts, each with its dwarf and its review
    const as = section(host, 'Attempts');
    const tp = RM.taskParts(task), usedEscalations = new Set();
    if (!list(task.executions).length) muted(as, 'No executions recorded yet' + (task.status === 'PENDING' ? ': this task has not started.' : '.'));
    // the checks each agent ran, read once for the whole task
    const checks = C && list(task.executions).length ? C.taskChecks(ctx, task) : null;
    if (checks) C.loadingLine(as, checks);
    for (const z of tp.zones) {
      const box = el('div', undefined, 'attempt');
      const row = list(task.attempts).filter(a => a.attempt === z.attempt).pop();
      const h = el('div', undefined, 'attempt-head'); h.append(el('strong', z.name.toLowerCase())); if (row) h.append(attemptChip(RM.attemptStatus(task, row.attempt, row.status)), el('span', time(row.at), 'muted'));
      box.append(h);
      for (const pid of z.parts) {
        const p = tp.parts.find(x => x.id === pid); if (!p || p.planned) continue;
        const line = el('div', undefined, 'exec-line');
        const e = p.exec && list(task.executions).find(x => x.id === p.exec.id) || null;
        const label = p.label.toLowerCase();
        const target = p.exec && p.exec.id ? { kind: 'execution', task: task.id, id: task.id, exec: p.exec.id, shadow: p.kind === 'shadow' } : null;
        line.append(target ? link(label, ctx.hash(target), () => ctx.onSelect(target)) : el('span', label), plate(p.spec), chip(p.status));
        if (e) line.append(el('span', `${RM.fmtDur(e.duration_s ?? (e.state === 'running' && num(e.started) !== null ? now - e.started : null))}${e.state === 'running' && e.phase ? ' · ' + e.phase : ''}`, 'muted'));
        if (p.kind === 'shadow' && p.shadow) line.append(el('span', p.shadow.agreement === 'disagree' ? 'disagrees with the primary review' : p.shadow.agreement === 'agree' ? 'agrees' : '', p.shadow.agreement === 'disagree' ? 'warn' : 'muted'));
        const fs = (e && e.findings) || (p.shadow && p.shadow.findings);
        if (fs && fs.worst) line.append(sevChip(`${fs.worst}×${fs[fs.worst]}`, fs.worst));
        // what it said and ran, and the diff a review read
        const go = el('span', undefined, 'exec-links');
        if (target && ctx.convoHash) { const a = el('a', 'conversation', 'diff-link small'); a.href = ctx.convoHash(target); go.append(a); }
        if ((p.kind === 'qa' || p.kind === 'shadow') && p.exec && p.exec.id) { const a = diffLink(ctx, 'diff it read', { kind: 'task', task: task.id, source: p.exec.id }, 'diff-link small'); if (a) go.append(a); }
        if (go.childElementCount) line.append(go);
        box.append(line);
        if (checks && (p.kind === 'dwarf' || p.kind === 'qa') && p.exec && p.exec.id) C.underExecution(box, ctx, task, checks, z.attempt, p.exec.id);
      }
      if (checks) C.attemptCriteria(box, checks, z.attempt);
      for (const l of tp.links.filter(l => l.kind === 'escalation' && z.parts.includes(l.to))) {
        const line = el('p', `escalated: ${l.label} `, 'muted');
        const e = list(task.escalations).find(x => !usedEscalations.has(x) && `${x.from || '?'} → ${x.to || '?'}` === l.label);   // the link carries only its label
        if (e) { usedEscalations.add(e); line.append(sourcePlate(e.source)); }
        box.append(line);
      }
      as.append(box);
    }

    decompositionSection(host, ctx, task);

    // reviews and their findings
    const rs = section(host, 'Review findings');
    rs.id = findingsId(task.id);                             // a summary's finding links here
    gateLine(rs, task.gate);
    findingCounts(rs, task.findings);
    failFirst(rs, task.fail_first);
    preReview(rs, task.pre_review);
    if (!loading(rs, detail, 'the full findings')) {
      const reviews = list(detail.data.reviews);
      if (!reviews.length) muted(rs, 'No review has run yet.');
      reviews.forEach((r, i) => {
        const box = el('div', undefined, 'review');
        const h = el('div', undefined, 'attempt-head');
        h.append(el('strong', `${r.kind} review · attempt ${display(r.attempt)}`), plate(r.spec), chip(r.verdict || r.state || 'unknown'));
        box.append(h);
        if (r.state === 'running') muted(box, 'Still reviewing; findings appear when it finishes.');
        else { testsLine(box, r.tests); findingsList(box, r.findings, `task-${task.id}-r${i}`); }
        rs.append(box);
      });
    }
    // the prompts and the final messages
    const ps = section(host, 'Prompts and output');
    if (!detail.data) details(ps, 'Requirements (prompt.md)', task.prompt, `task-${task.id}-prompt`);
    else {
      const t = detail.data.texts || {};
      for (const [title, key] of [['Requirements (prompt.md)', 'prompt'], ['Intended approach', 'approach'], ['Retry findings', 'retry_findings'],
        ['Dwarf prompt as assembled (dwarf.input)', 'dwarf_input'], ['Review prompt as assembled (qa.input)', 'qa_input']]) {
        if (t[key] != null) details(ps, title, t[key], `task-${task.id}-${key}`);
      }
    }
    // Known issues is the text the acceptance chip opens. Accepted by keeps the reason, who, and when.
    const texts = detail.data && detail.data.texts || null;
    if (task.accepted === true || (texts && texts.known_issues != null)) {
      const known = texts ? texts.known_issues : null;
      details(ps, 'Known issues', known != null ? known : (detail.data ? '—' : 'Loading…'), `task-${task.id}-known_issues`);
    }
    const acceptedBy = texts && texts.accepted_by != null ? texts.accepted_by : task.accepted_by;
    if (acceptedBy != null) details(ps, 'Accepted by', acceptedBy, `task-${task.id}-accepted_by`);
    if (task.dwarf_tail != null) details(ps, 'Dwarf final message', task.dwarf_tail, `task-${task.id}-dwarf_tail`);
    if (task.qa_tail != null) details(ps, 'Reviewer final message', task.qa_tail, `task-${task.id}-qa_tail`);
  }

  function execView(host, ctx, task, sel) {
    const run = ctx.run, now = ctx.now;
    const brief = list(task && task.executions).find(e => e.id === sel.exec) || list(run.timeline && run.timeline.verifications).find(e => e.id === sel.exec) || null;
    const entry = lazy(ctx, `/api/runs/${encodeURIComponent(run.key)}/executions/${encodeURIComponent(sel.exec)}`, brief && brief.state === 'done' ? 'done' : run.updated);
    const e = entry.data || brief;
    const head = el('div', undefined, 'insp-head');
    const role = e ? e.role : String(sel.exec).split('-')[0];
    head.append(el('h2', `${task ? task.id + ' · ' : ''}${role === 'qa' ? 'reviewer' : role === 'dwarf' ? 'dwarf' : role}`), el('div', `${sel.shadow ? 'shadow ' : ''}${role === 'qa' ? 'review' : role} · attempt ${display(e && e.attempt)}`, 'insp-kind'));
    const chips = el('div', undefined, 'chips');
    if (e) { chips.append(chip(RM.execStatus(e))); if (e.verdict) chips.append(chip('verdict ' + e.verdict, e.verdict.toLowerCase())); }
    head.append(chips);
    if (task) head.append(link('← task ' + task.id, ctx.hash({ kind: 'task', id: task.id }), () => ctx.onSelect({ kind: 'task', id: task.id })));
    if ((role === 'qa' || role === 'dwarf') && ctx.convoHash) { const a = el('a', 'Its conversation: what it said and ran →', 'diff-link'); a.href = ctx.convoHash(sel); head.append(a); }
    if (task && (role === 'qa' || role === 'dwarf')) { const a = diffLink(ctx, role === 'qa' ? 'The diff this review read →' : 'The diff its review read →', { kind: 'task', task: task.id, source: sel.exec }); if (a) head.append(a); }
    host.append(head);
    if (!e) { loading(host, entry, 'this execution'); return; }
    const ms = section(host, 'Model');
    fields(ms, modelFields(e.model));
    // the agent and skills it ran with (#239): what was given, how, what the harness said it loaded, what was blocked
    if (window.ForgeSkillsInfo && entry.data && entry.data.skills) window.ForgeSkillsInfo.attemptSection(host, entry.data.skills);
    const ts = section(host, 'Timings');
    const running = e.state === 'running';
    fields(ts, [['Started', time(e.started)], ['Ended', running ? 'running' : time(e.ended)], ['Duration', RM.fmtDur(e.duration_s ?? (running && num(e.started) !== null ? now - e.started : null))],
      ['Phase', running ? `${display(e.phase)}${num(e.phase_started) !== null ? ' for ' + RM.fmtDur(now - e.phase_started) : ''}` : e.phase], ['Tokens', tokens(e.tokens)],
      ['Prompt size', e.prompt_bytes != null ? `${e.prompt_bytes} bytes` : '—'], ['Exit', e.exit_code], ['Infra', e.infra_class], ['Timed out', e.timed_out ? 'yes' : undefined]]);
    phaseBar(ts, e.phases, e.duration_s);
    if (role === 'qa') {
      const rs = section(host, 'Findings');
      if (running) muted(rs, 'Still reviewing; findings appear when it finishes.');
      else {
        findingCounts(rs, entry.data ? entry.data.findings : e.findings);
        if (entry.data) findingsList(rs, entry.data.findings, `exec-${sel.exec}`); else loading(rs, entry, 'the findings');
      }
    }
    if (C) C.execSection(host, ctx, task, sel, e);
    const ps = section(host, 'Prompt and output');
    if (loading(ps, entry, 'the prompt')) return;
    const d = entry.data;
    details(ps, 'Prompt that launched it', d.prompt, `exec-${sel.exec}-prompt`, { open: false });
    details(ps, 'Final message', d.last, `exec-${sel.exec}-last`);
    if (d.resolved) details(ps, 'Resolved dispatch settings', Object.entries(d.resolved).map(([k, v]) => `${k}=${v}`).join('\n'), `exec-${sel.exec}-resolved`);
    if (list(d.warnings).length) details(ps, `Reader warnings (${d.warnings.length})`, d.warnings.join('\n'), `exec-${sel.exec}-warn`);
  }

  /* ---------- decomposition: the decision on a task, and the subtasks a split task has ---------- */
  // What a node spent, in tokens (input + output): forge records tokens, never a price.
  const spent = t => t && typeof t === 'object' ? (num(t.input) || 0) + (num(t.output) || 0) : null;
  const tok = v => v === null ? null : (v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(v)) + ' tokens';
  const DECISIONS = { atomic: 'kept whole', split: 'split', bounded: 'kept whole at a limit' };
  // What each word means, shown when the pointer rests on it.
  const DECISION_HELP = {
    atomic: 'Done as one piece. Keeping a task whole is always a valid decision.',
    split: 'Split into subtasks. They run as a plan of their own, merge into this task, and the task is then reviewed on all of their work.',
    bounded: 'A split here would pass a limit of the run (levels, subtasks per split, or subtasks in the whole run), so it runs as one piece.',
  };
  const BY_HELP = {
    planner: 'The planner decided this when it planned.',
    user: 'A person decided this (retry --decide split).',
    auto: 'The run decided this: it was started with --auto-split, so the planner split a task that stopped on split.',
    default: 'Nobody decided: a task is one piece unless someone splits it.',
  };
  // task.decomposition: {decision, reason, by, at, sub: {key, run_id, path} | null, merged, waiting, start, kept,
  // nodes: [{id, parent, run, run_id, task, level, title, status, difficulty, model, qa, decision, reason, by, attempts,
  // tokens, has_diff}]}, the nodes in tree order through every level below the task. Absent on a plan with no record.
  function decompositionSection(host, ctx, task) {
    const D = task.decomposition, nodes = D ? list(D.nodes) : [];
    if (ctx.onSubtasks) ctx.onSubtasks(task.id, nodes.length ? nodes : null);
    if (!D || (!D.decision && !nodes.length)) return;
    // A task nobody decided about is one piece, as every task was before: nothing to say.
    if (D.decision === 'atomic' && D.by === 'default' && !nodes.length) return;
    const ds = section(host, 'Decomposition');
    const chips = el('div', undefined, 'chips');
    if (D.decision) { const c = el('span', DECISIONS[D.decision] || D.decision, 'tag'); c.title = DECISION_HELP[D.decision] || ''; chips.append(c); }
    if (D.by) { const c = el('span', 'decided by ' + D.by, 'plate src-plate'); c.title = BY_HELP[D.by] || ''; chips.append(c); }
    ds.append(chips);
    if (D.reason) ds.append(el('p', D.reason));
    if (!nodes.length) return;
    const total = nodes.reduce((a, n) => a + (spent(n.tokens) || 0), 0), merged = nodes.filter(n => n.status === 'MERGED').length;
    muted(ds, [`${nodes.length} subtask${nodes.length === 1 ? '' : 's'}`, `${merged} merged`, total ? tok(total) : null,
      D.merged ? "their work is on this task's branch, and the task is reviewed on all of it" : 'the task is reviewed on all of their work once every one has merged',
      D.start === 'fresh' ? 'started over from the task\'s base' + (D.kept ? ` (earlier work kept at ${String(D.kept).slice(0, 12)})` : '') : null].filter(Boolean).join(' · '));
    if (list(D.waiting).length) ds.append(el('p', 'Waiting for: ' + list(D.waiting).join(', '), 'muted'));
    if (D.sub && D.sub.key) { const open = el('p', undefined, 'muted'); open.append(link('Open the subtasks as a plan of their own →', '#/runs/' + encodeURIComponent(D.sub.key))); ds.append(open); }
    const T = RM.nodeTree(nodes), ul = el('ul', undefined, 'node-tree');
    for (const n of nodes) {
      const li = el('li', undefined, 'ft-node ft-d' + Math.min(6, (T.pos[n.id] || {}).depth || 0));
      li.append(el('i', undefined, 'led st-' + String(n.status || 'unknown').toLowerCase()));
      const a = el('a', n.task || n.id); a.href = ctx.nodeHash ? ctx.nodeHash(n) : '#'; li.append(a);
      if (n.model) li.append(plate(n.model));
      li.append(el('span', [n.status, n.difficulty, num(n.attempts) > 1 ? `${n.attempts} attempts` : null, tok(spent(n.tokens))].filter(Boolean).join(' · '), 'muted'));
      if (n.decision && n.decision !== 'atomic') { const c = el('span', DECISIONS[n.decision] || n.decision, 'tag'); c.title = DECISION_HELP[n.decision] || ''; li.append(c); }
      if (n.has_diff && ctx.nodeHash) { const d = el('a', 'diff', 'diff-link small'); d.href = ctx.nodeHash(n) + '/diff'; li.append(d); }
      li.title = [n.title, n.reason].filter(Boolean).join('\n');
      ul.append(li);
    }
    ds.append(ul);
  }

  // Commits made outside forge that `adopt` brought in, each reviewed alone: a person's work, so no task row claims them.
  // Each opens its review, its findings and the range's diff (#131).
  function adoptionsList(host, run, ctx) {
    const rows = list(run.adoptions);
    if (!rows.length) return;
    const s = section(host, `Adopted commits (${rows.length})`);
    const ul = el('ul', undefined, 'adoptions');
    for (const a of rows) {
      const li = el('li'), failed = String(a.verdict).toUpperCase() !== 'PASS';
      li.append(el('code', `${String(a.base).slice(0, 12)}..${String(a.tip).slice(0, 12)}`, 'mono'), document.createTextNode(' '),
        chip(a.verdict, failed ? 'fail' : 'pass'));
      if (a.approved) li.append(el('span', 'approved over the review', 'tag'));
      if (a.findings && a.findings.worst) li.append(document.createTextNode(' '), sevChip(`${a.findings.worst}×${a.findings[a.findings.worst]}`, a.findings.worst));
      if (a.reason) li.append(el('p', a.reason, 'muted'));
      if (ctx && a.findings !== undefined && (a.findings !== null || a.diff)) {
        const links = el('p', undefined, 'adoption-links'), sel = { kind: 'adoption', name: a.review };
        links.append(link('Its review and findings →', ctx.hash(sel), () => ctx.onSelect(sel)));
        const d = a.diff && diffLink(ctx, 'The range, findings pinned →', { kind: 'adoption', name: a.review });
        if (d) links.append(document.createTextNode(' '), d);
        li.append(links);
      }
      ul.append(li);
    }
    s.append(ul);
  }

  function adoptionView(host, ctx, sel) {
    const run = ctx.run, a = list(run.adoptions).find(x => x.review === sel.name);
    const head = el('div', undefined, 'insp-head');
    head.append(el('h2', 'Adopted range'), el('div', 'finish · made outside forge, reviewed alone', 'insp-kind'));
    host.append(head);
    const back = { kind: 'final' };
    if (!a) { muted(host, `This run adopted nothing under ${sel.name}.`); host.append(link('← Final review', ctx.hash(back), () => ctx.onSelect(back))); return; }
    const chips = el('div', undefined, 'chips');
    chips.append(chip(a.verdict, String(a.verdict).toUpperCase() === 'PASS' ? 'pass' : 'fail'));
    if (a.approved) chips.append(el('span', 'approved over the review', 'tag'));
    head.append(chips);
    if (a.reason) host.append(el('p', a.reason));
    fields(host, [['Reviewer', plate(a.spec)], ['Range', `${String(a.base).slice(0, 12)}..${String(a.tip).slice(0, 12)}`, true], ['Adopted', time(a.at)]]);
    const d0 = a.diff && diffLink(ctx, 'The range, findings pinned →', { kind: 'adoption', name: a.review });
    if (d0) host.append(d0);
    const fs = section(host, 'Findings');
    findingCounts(fs, a.findings);
    const entry = lazy(ctx, `/api/runs/${encodeURIComponent(run.key)}/adoptions/${encodeURIComponent(a.review)}`, 'adoption:' + a.review);
    if (!loading(fs, entry, 'the review')) {
      const d = entry.data;
      gateLine(fs, d.gate);
      testsLine(fs, d.tests);
      findingsList(fs, d.findings, `adoption-${a.review}`);
      const ps = section(host, 'Report and prompt');
      if (d.known_issues) details(ps, a.approved ? 'Findings kept (known_issues.md)' : 'Known issues', d.known_issues, `adoption-${a.review}-known`);
      details(ps, 'Reviewer report (qa.last)', d.qa_last, `adoption-${a.review}-last`);
      details(ps, 'Prompt (qa.input)', d.qa_input, `adoption-${a.review}-input`);
    }
    host.append(el('p'), link('← Final review', ctx.hash(back), () => ctx.onSelect(back)));
  }

  function finalView(host, ctx, sel) {
    const run = ctx.run, reviews = list(run.final_reviews);
    const head = el('div', undefined, 'insp-head');
    head.append(el('h2', 'Final review'), el('div', 'finish · whole-run review', 'insp-kind'));
    host.append(head);
    adoptionsList(host, run, ctx);
    const pick = sel.name ? reviews.find(r => r.name === sel.name) : reviews[0];
    if (!pick) {
      head.append(chip(run.settings && run.settings.final_qa ? 'pending' : 'not requested', 'none'));
      muted(host, 'No whole-run review has been run for this plan. Per-task reviews only see one slice; the final review reads the combined diff with every task\'s requirements.');
      host.append(el('pre', `bash <forge>/scripts/forge-parallel.sh review ${run.path}${run.settings && run.settings.final_qa ? '' : ' --qa <spec>'}`, 'cmd'));
      return;
    }
    const chips = el('div', undefined, 'chips');
    const status = RM.finalStatus(pick);
    chips.append(chip(status));
    if (pick.published) chips.append(el('span', 'published', 'tag'));
    chips.append(el('span', pick.source === 'integrate' ? 'during integrate' : 'forge review', 'tag'));
    head.append(chips);
    if (status === 'OUTDATED') muted(host, RM.reviewSinceLine(pick));
    fields(host, [['Reviewer', plate(pick.spec)], ['Threshold', pick.threshold], ['Reviewed', pick.base || pick.tip ? `${String(pick.base || '?').slice(0, 10)}..${String(pick.tip || '?').slice(0, 10)}` : '—', true],
      ['Started', time(pick.started ?? pick.at)], ['Ended', time(pick.ended)], ['Duration', RM.fmtDur(pick.duration_s)]]);
    if (pick.execution) { const s = { kind: 'execution', task: null, exec: pick.execution }; host.append(link('Model, timings and exact prompt →', ctx.hash(s), () => ctx.onSelect(s))); }
    { const a = diffLink(ctx, 'The combined diff it read, findings pinned →', { kind: 'final', name: pick.name }); if (a) { host.append(el('br')); host.append(a); } }
    const fs = section(host, 'Findings');
    if (pick.state === 'running') muted(fs, 'The reviewer is still reading the combined diff; its findings appear here when it finishes.');
    gateLine(fs, pick.gate);
    if (pick.state !== 'running') findingCounts(fs, pick.findings);
    const entry = lazy(ctx, `/api/runs/${encodeURIComponent(run.key)}/final-reviews/${encodeURIComponent(pick.name)}`, pick.state === 'done' ? 'done:' + pick.verdict : run.updated);
    if (!loading(fs, entry, 'the review')) {
      const d = entry.data;
      if (pick.state !== 'running') { testsLine(fs, d.tests); findingsList(fs, d.findings, `final-${pick.name}`); }
      const ps = section(host, 'Report and prompt');
      details(ps, 'Reviewer report (qa.last)', d.qa_last, `final-${pick.name}-last`);
      details(ps, 'Prompt (qa.input)', d.qa_input, `final-${pick.name}-input`);
      if (d.tasks_summary) details(ps, 'Tasks it was told about', d.tasks_summary, `final-${pick.name}-tasks`);
      if (d.known_issues) details(ps, 'Known issues', d.known_issues, `final-${pick.name}-known`);
    }
    if (reviews.length > 1) {
      const hs = section(host, `History (${reviews.length})`);
      const ul = el('ul', undefined, 'plain');
      for (const r of reviews) {
        const li = el('li');
        li.append(link(`${time(r.started ?? r.at)} · ${r.verdict || r.state}`, ctx.hash({ kind: 'final', name: r.name }), () => ctx.onSelect({ kind: 'final', name: r.name })));
        if (r.findings && r.findings.worst) li.append(document.createTextNode(' '), sevChip(`${r.findings.worst}×${r.findings[r.findings.worst]}`, r.findings.worst));
        if (r.name === pick.name) li.className = 'current';
        ul.append(li);
      }
      hs.append(ul);
    }
  }

  function verificationView(host, ctx) {
    const run = ctx.run, v = run.verification;
    const head = el('div', undefined, 'insp-head');
    head.append(el('h2', 'Verification'), el('div', 'finish', 'insp-kind'), chip(v && v.status || 'pending'));
    host.append(head);
    const attribution = RM.attributionLine(run.attribution);
    if (attribution) host.append(el('p', attribution, 'warn'));
    if (!v) { muted(host, 'Verification has not run: it runs after every task is merged into the integration branch.'); return; }
    if (window.ForgeVerify) window.ForgeVerify.render(host, ctx);     // live state, lanes and failing tests
    fields(host, [['Command', v.command, true], ['Commit', v.commit, true]]);
    if (list(v.runs).length) {
      const ul = el('ul', undefined, 'plain');
      for (const r of v.runs) ul.append(el('li', `#${display(r.n)} ${display(r.kind)}${r.lane ? ' · ' + r.lane : ''} · exit ${display(r.exit)} · ${RM.fmtDur(r.duration_s)}${r.tree_changed ? ' · changed the tree' : ''}`));
      section(host, 'Runs').append(ul);
    }
    for (const x of list(run.timeline && run.timeline.verifications)) { const s = { kind: 'execution', task: null, exec: x.id }; host.append(el('p'), link(`Timings of the verification started ${time(x.started)} →`, ctx.hash(s), () => ctx.onSelect(s))); }
    if (v.log_tail != null) details(host, 'Output', v.log_tail, 'verification-output');
  }
  function integrationView(host, ctx) {
    const run = ctx.run, ig = run.integration || {};
    const F = RM.finishState(run);
    const head = el('div', undefined, 'insp-head');
    head.append(el('h2', 'Integration'), el('div', 'finish', 'insp-kind'), chip(F.integration.status));
    host.append(head);
    fields(host, [['Merged', `${F.integration.merged} of ${F.integration.total} tasks`], ['Base', ig.base, true], ['Accepted at', ig.accepted, true]]);
    if (list(ig.merged).length) {
      const ul = el('ul', undefined, 'plain');
      for (const m of ig.merged) { const li = el('li'); li.append(link(m.id, ctx.hash({ kind: 'task', id: m.id }), () => ctx.onSelect({ kind: 'task', id: m.id })), document.createTextNode(' · ' + time(m.at))); ul.append(li); }
      section(host, 'Merge order').append(ul);
    }
    if (list(ig.integrations).length) {
      const ul = el('ul', undefined, 'plain');
      for (const i of ig.integrations) ul.append(el('li', `${i.name} · verification ${display(i.verification_status)}${i.final_review ? ' · with final review' : ''}`));
      section(host, 'Integrate attempts').append(ul);
    }
  }
  function depLinks(deps, ctx) {
    const span = el('span', undefined, 'mono');
    list(deps).forEach((id, i) => { if (i) span.append(document.createTextNode(', ')); span.append(link(id, ctx.hash({ kind: 'task', id }), () => ctx.onSelect({ kind: 'task', id }))); });
    if (!span.hasChildNodes()) span.textContent = '—';
    return span;
  }

  function render(host, ctx) {
    host.replaceChildren();
    const run = ctx.run, sel = ctx.sel;
    if (!run) return;
    const close = sel && !(run.kind === 'solo' && sel.kind === 'task') ? link('', ctx.hash(null), () => ctx.onSelect(null)) : null;
    if (close) {
      close.className = 'insp-close button'; close.textContent = '';
      if (window.ForgeIcons) close.append(window.ForgeIcons.icon('close'));
      close.append(document.createTextNode('Close')); close.title = 'Back to the run (Esc on the stage)';
      host.append(close);
    }
    const tid = sel && (sel.kind === 'task' ? sel.id : sel.kind === 'execution' ? sel.task : null);
    const task = tid ? list(run.tasks).find(t => t.id === tid) : run.kind === 'solo' && sel && sel.kind === 'execution' ? list(run.tasks)[0] : null;
    if (!sel) return runView(host, ctx);
    if (sel.kind === 'task') {
      if (!task) { muted(host, `Task ${sel.id} is not in this run.`); return; }
      taskView(host, ctx, task);
      if (run.kind === 'solo') runRecord(host, ctx);      // a solo run is its one task: its record goes below it
      return;
    }
    if (sel.kind === 'execution') return execView(host, ctx, task, sel);
    if (sel.kind === 'final') return finalView(host, ctx, sel);
    if (sel.kind === 'adoption') return adoptionView(host, ctx, sel);
    if (sel.kind === 'verification') return verificationView(host, ctx);
    if (sel.kind === 'integration') return integrationView(host, ctx);
    return runView(host, ctx);
  }
  return { render, cache, trailLine, reasonText, linkModel, headerActions, summaryBank, changeSummaries, answerOutcome,
    decisionSection, decompositionSection, shotState, shotNotes };
})();
if (typeof module === 'object' && module.exports) module.exports = window.ForgePanel;
