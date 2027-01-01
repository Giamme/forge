/* forge-ui: the page. It reads the API; a change to a run goes through the write helpers in uikit.js (see controls.js). All API values enter the DOM as text.
   Views: the map of every run (#/), the run cloud (#/cloud, full screen: cloudui.js over cloud3d.js), and a
   run (#/runs/<key>) with its stage (3D, or the 2D graph and chart), the inspector beside it and the task table under it. The stage is one element that moves between views,
   so the 3D scene (and its WebGL context) survives navigation and refreshes. */
window.ForgeApp = (() => {
  'use strict';
  const RM = window.ForgeRunModel;
  // an exported page (forge_ui/export.py): one run and the API responses it needs, no server behind it
  const SNAP = (() => { const n = document.getElementById('forge-snapshot'); if (!n) return null; try { const v = JSON.parse(n.textContent); return v && v.api ? v : null; } catch (_) { return null; } })();
  const store = {
    get(k, d) { try { const v = localStorage.getItem('forge-ui-' + k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } },
    set(k, v) { try { localStorage.setItem('forge-ui-' + k, JSON.stringify(v)); } catch (_) { /* private mode: not remembered */ } },
  };
  const state = { runs: [], listText: null, cache: new Map(), key: null, sel: null, paused: false, errors: new Map(), pending: new Map(),
    mapFilter: Object.assign({ text: '', state: '', repo: '', kind: '', model: '', ageDays: 0, verdict: '' }, store.get('map-filter', {})),
    showAll: false, mode: store.get('mode', 'plan'), dim: store.get('view', '3d'),
    overlay: Object.assign({ height: 'none', color: 'status', critical: false, arcs: true, ghosts: true }, store.get('overlay', {})),
    layers: Object.assign({ cables: true, beads: true, lamps: true, roof: true, labels: true, beacons: true, finish: true, districts: true, halos: true, route: true }, store.get('layers', {})),
    replay: null, playing: null, speed: store.get('speed', 60), stage: null, stageFailed: null, stageLoading: false, timer: null,
    lastStatuses: new Map(), announced: 0, rendered: null, cloud: null, cloudUI: null, cloudPrefs: store.get('cloud', {}),
    settings: false, lastKey: null, settingsRun: null, settingsPickedAt: null, settingsView: null,
    models: false, modelsData: null, modelsText: null, modelsError: null, reviewerOutcomes: null, modelsPrefs: store.get('models', {}),
    files: new Map(), findingsCount: new Map(), filesPrefs: store.get('files', {}), runSort: store.get('run-sort', 'updated'), tablePrefs: store.get('tables', {}),
    findings: new Map(), groupId: null };
  state.stageMode = state.mode === 'exec' ? 'exec' : 'plan';   // the stage's own mode, kept while Files is shown
  if (state.mode === 'files' && !window.ForgeFiles) state.mode = state.stageMode;
  const $ = id => document.getElementById(id);
  const Shell = window.ForgeShell, Table = window.ForgeTable;
  const icon = name => window.ForgeIcons ? window.ForgeIcons.icon(name) : document.createTextNode('');
  const LAMP = { live: 'running', failed: 'fail', done: 'merged', pending: 'pending' };
  const STATE_ORDER = { live: 0, failed: 1, pending: 2, done: 3 };
  // the view on <main> and on <body>: the shell's CSS lays out each view (stage views fill the window)
  function setView(main, view) { main.dataset.view = view; document.body.dataset.view = view; }
  const display = value => value === null || value === undefined || value === '' ? '—' :
    typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
  const list = value => Array.isArray(value) ? value : [];
  const wall = () => Date.now() / 1000;
  const now = () => { const run = state.key && state.cache.get(state.key)?.data; return run ? RM.liveNow(run, Date.now() / 1000) : Date.now() / 1000; };
  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = display(text);
    if (className) node.className = className;
    return node;
  }
  /* ---------- routes ---------- */
  function hashFor(key, sel) {
    if (key == null) return '#/';
    const base = '#/runs/' + encodeURIComponent(key);
    if (!sel) return base;
    const e = encodeURIComponent;
    if (sel.kind === 'task') return `${base}/tasks/${e(sel.id)}`;
    if (sel.kind === 'group') return `${base}/group/${e(sel.id)}`;
    if (sel.kind === 'execution') return sel.task ? `${base}/tasks/${e(sel.task)}/executions/${e(sel.exec)}` : `${base}/executions/${e(sel.exec)}`;
    if (sel.kind === 'final') return `${base}/final-review${sel.name ? '/' + e(sel.name) : ''}`;
    if (sel.kind === 'adoption') return `${base}/adoptions/${e(sel.name)}`;
    if (sel.kind === 'verification') return `${base}/verification`;
    if (sel.kind === 'integration') return `${base}/integration`;
    return base;
  }
  // a diff: {kind: 'task', task, source, file} | {kind: 'final', name, file} | {kind: 'adoption', name, file},
  // opened at a file, or at one finding (its id from /findings)
  function diffHash(key, spec) {
    const e = encodeURIComponent, base = '#/runs/' + e(key), file = spec.finding ? '/finding/' + e(spec.finding) : spec.file ? '/file/' + e(spec.file) : '';
    if (spec.kind === 'final') return `${base}/final-review/${e(spec.name)}/diff${file}`;
    if (spec.kind === 'adoption') return `${base}/adoptions/${e(spec.name)}/diff${file}`;
    return `${base}/tasks/${e(spec.task)}/diff${spec.source && spec.source !== 'current' ? '/' + e(spec.source) : ''}${file}`;
  }
  // an execution's conversation, in the stage's place like a diff; opened at one of its events when given
  const convoHash = (key, sel, event) => hashFor(key, sel) + '/conversation' + (Number.isInteger(event) && event >= 0 ? '/event/' + event : '');
  function cloudHash(sel, focus) {
    if (sel) return '#/cloud/runs/' + encodeURIComponent(sel);
    return focus ? '#/cloud/projects/' + encodeURIComponent(focus) : '#/cloud';
  }
  function parseHash(hash) {
    const c = hash.match(/^#\/cloud(?:\/(runs|projects|models)\/([^/]+))?\/?$/);
    if (c) return { key: null, sel: null, cloud: { sel: c[1] === 'runs' ? decodeURIComponent(c[2]) : null, focus: c[1] === 'projects' ? decodeURIComponent(c[2]) : null, model: c[1] === 'models' ? decodeURIComponent(c[2]) : null } };
    if (/^#\/models\/?$/.test(hash)) return { key: null, sel: null, models: true };
    if (/^#\/settings\/?$/.test(hash)) return { key: null, sel: null, settings: true };
    const pj = hash.match(/^#\/projects(?:\/([0-9a-f]{8})(?:\/(runs|findings|memories))?)?\/?$/);
    if (pj) return { key: null, sel: null, projects: { id: pj[1] || null, tab: pj[2] || 'runs' } };
    if (/^#\/disk\/?$/.test(hash)) return { key: null, sel: null, disk: true };
    const sk = hash.match(/^#\/skills(?:\/(market))?\/?$/);
    if (sk) return { key: null, sel: null, skills: { tab: sk[1] ? 'market' : 'installed' } };
    const ag = hash.match(/^#\/agents(?:\/([0-9a-f]{8}))?\/?$/);
    if (ag) return { key: null, sel: null, agents: { project: ag[1] || null } };
    const w = hash.match(/^#\/worktrees(?:\/(repo|runs)\/([^/]+))?\/?$/);
    if (w) return { key: null, sel: null, worktrees: { repo: w[1] === 'repo' ? decodeURIComponent(w[2]) : '', run: w[1] === 'runs' ? decodeURIComponent(w[2]) : '' } };
    const m = hash.match(/^#\/runs\/([^/]+)(\/.*)?$/);
    if (!m) return { key: null, sel: null };
    const d = decodeURIComponent, rest = m[2] || '';
    if (/^\/findings\/?$/.test(rest)) return { key: d(m[1]), sel: null, findings: true };
    let sel = null, r;
    if ((r = rest.match(/^\/group\/([^/]+)\/?$/))) return { key: d(m[1]), sel: null, group: d(r[1]) };
    if ((r = rest.match(/^\/tasks\/([^/]+)\/diff(?:\/(?!file\/|finding\/)([^/]+))?(?:\/finding\/([^/]+))?(?:\/file\/(.+?))?\/?$/))) return { key: d(m[1]), sel: { kind: 'task', id: d(r[1]) }, diff: { kind: 'task', task: d(r[1]), source: r[2] ? d(r[2]) : 'current', finding: r[3] ? d(r[3]) : null, file: r[4] ? d(r[4]) : null } };
    if ((r = rest.match(/^\/final-review\/([^/]+)\/diff(?:\/finding\/([^/]+))?(?:\/file\/(.+?))?\/?$/))) return { key: d(m[1]), sel: { kind: 'final', name: d(r[1]) }, diff: { kind: 'final', name: d(r[1]), finding: r[2] ? d(r[2]) : null, file: r[3] ? d(r[3]) : null } };
    if ((r = rest.match(/^\/adoptions\/([^/]+)\/diff(?:\/finding\/([^/]+))?(?:\/file\/(.+?))?\/?$/))) return { key: d(m[1]), sel: { kind: 'adoption', name: d(r[1]) }, diff: { kind: 'adoption', name: d(r[1]), finding: r[2] ? d(r[2]) : null, file: r[3] ? d(r[3]) : null } };
    if ((r = rest.match(/^\/(?:tasks\/([^/]+)\/)?executions\/([^/]+)\/conversation(?:\/event\/(\d{1,7}))?\/?$/))) {
      const s = r[1] ? { kind: 'execution', task: d(r[1]), id: d(r[1]), exec: d(r[2]) } : { kind: 'execution', task: null, exec: d(r[2]) };
      const run = s.task && state.cache.get(d(m[1]))?.data, t = run && list(run.tasks).find(x => x.id === s.task);
      if (t && list(t.shadow).some(x => x.execution === s.exec)) s.shadow = true;
      return { key: d(m[1]), sel: s, convo: { task: s.task, exec: s.exec, event: r[3] ? Number(r[3]) : null } };
    }
    if ((r = rest.match(/^\/tasks\/([^/]+)\/executions\/([^/]+)\/?$/))) sel = { kind: 'execution', task: d(r[1]), id: d(r[1]), exec: d(r[2]) };
    if (sel && sel.kind === 'execution' && sel.task) {
      const run = state.cache.get(d(m[1]))?.data, t = run && list(run.tasks).find(x => x.id === sel.task);
      if (t && list(t.shadow).some(x => x.execution === sel.exec)) sel.shadow = true;
    }
    else if ((r = rest.match(/^\/tasks\/([^/]+)\/?$/))) sel = { kind: 'task', id: d(r[1]) };
    else if ((r = rest.match(/^\/executions\/([^/]+)\/?$/))) sel = { kind: 'execution', task: null, exec: d(r[1]) };
    else if ((r = rest.match(/^\/final-review(?:\/([^/]+))?\/?$/))) sel = { kind: 'final', name: r[1] ? d(r[1]) : null };
    else if ((r = rest.match(/^\/adoptions\/([^/]+)\/?$/))) sel = { kind: 'adoption', name: d(r[1]) };
    else if (/^\/verification\/?$/.test(rest)) sel = { kind: 'verification' };
    else if (/^\/integration\/?$/.test(rest)) sel = { kind: 'integration' };
    return { key: d(m[1]), sel };
  }
  const select = sel => { location.hash = hashFor(state.key, sel); };
  function link(text, key, sel) { const a = el('a', text); a.href = hashFor(key, sel); return a; }

  const statuses = new Set(['merged', 'pass', 'running', 'pending', 'fail', 'error', 'infra',
    'timeout', 'unknown', 'invalidated', 'blocked', 'interrupted', 'nochanges', 'conflict', 'accepted', 'outdated', 'needs_input', 'needs_decision', 'external', 'implemented']);
  function chip(value, cls) {
    const status = String(cls || value || 'unknown').toLowerCase();
    return el('span', value || '—', 'chip st-' + (statuses.has(status) ? status : 'unknown'));
  }
  function time(value) {
    if (value == null || !Number.isFinite(Number(value))) return '—';
    const date = new Date(Number(value) * 1000);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  }
  function relative(value) {
    if (value == null || !Number.isFinite(Number(value))) return 'updated —';
    const seconds = Math.max(0, Math.floor(Date.now() / 1000 - Number(value)));
    if (seconds < 60) return 'updated just now';
    if (seconds < 3600) return `updated ${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `updated ${Math.floor(seconds / 3600)}h ago`;
    return `updated ${Math.floor(seconds / 86400)}d ago`;
  }
  function section(parent, title, id) {
    const node = el('section');
    if (id) node.id = id;
    if (title) node.append(el('h2', title));
    parent.append(node);
    return node;
  }
  function details(parent, title, value, key) {
    const node = el('details');
    node.dataset.keep = key;
    const pre = el('pre', value);
    pre.dataset.scroll = key + '-text';
    node.append(el('summary', title), pre);
    parent.append(node);
    return node;
  }
  function table(parent, headers, rows, key) {
    const wrap = el('div', undefined, 'table-scroll');
    wrap.dataset.scroll = key;
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', key);
    const node = el('table');
    const head = el('tr');
    for (const label of headers) { const th = el('th', label); th.scope = 'col'; head.append(th); }
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    for (const cells of rows) {
      const tr = el('tr');
      for (const [index, value] of cells.entries()) {
        const mono = ['ID', 'Dwarf', 'QA', 'Branch'].includes(headers[index]);
        const td = el('td', undefined, mono ? 'mono' : '');
        td.append(value instanceof Node ? value : document.createTextNode(display(value)));
        tr.append(td);
      }
      body.append(tr);
    }
    node.append(thead, body);
    wrap.append(node);
    parent.append(wrap);
    return body;
  }
  // Restore disclosures, internal scroll and keyboard focus after changed data arrives.
  // A live refresh waits for what the user is doing (#115). An export has no uikit.js and never refreshes: it just draws.
  const guard = (region, draw) => { if (window.ForgeUI?.guard) window.ForgeUI.guard(region, draw); else draw(); };
  const keepOpen = (region, draw) => { if (window.ForgeUI?.keepOpen) window.ForgeUI.keepOpen(region, draw); else draw(); };
  const forget = region => { if (window.ForgeUI?.forget) window.ForgeUI.forget(region); };
  function preserve(parent, build, options) { guard(parent, () => preserveNow(parent, build, options)); }
  function preserveNow(parent, build, { restore = true } = {}) {
    const open = new Map(Array.from(parent.querySelectorAll('details[data-keep]'), n => [n.dataset.keep, n.open]));
    const scroll = new Map(Array.from(parent.querySelectorAll('[data-scroll]'), n => [n.dataset.scroll, [n.scrollLeft, n.scrollTop]]));
    const active = parent.contains(document.activeElement) ? document.activeElement : null;
    const focusHref = active?.getAttribute('href');
    const own = [parent.scrollLeft, parent.scrollTop];
    const held = window.ForgeControls ? window.ForgeControls.hold(parent) : null;   // a control being edited rides through the rebuild
    parent.replaceChildren();
    build();
    if (held) held.restore();
    if (!restore) return;
    for (const node of parent.querySelectorAll('details[data-keep]')) if (open.has(node.dataset.keep)) node.open = open.get(node.dataset.keep);
    for (const node of parent.querySelectorAll('[data-scroll]')) {
      const pos = scroll.get(node.dataset.scroll);
      if (pos) { node.scrollLeft = pos[0]; node.scrollTop = pos[1]; }
    }
    parent.scrollLeft = own[0]; parent.scrollTop = own[1];
    if (focusHref) Array.from(parent.querySelectorAll('a')).find(n => n.getAttribute('href') === focusHref)?.focus({ preventScroll: true });
  }
  function scoped(parent, scope) {
    for (const node of parent.querySelectorAll('[data-keep], [data-scroll]')) {
      if (node.dataset.keep && !node.dataset.keep.startsWith(scope)) node.dataset.keep = scope + node.dataset.keep;
      if (node.dataset.scroll && !node.dataset.scroll.startsWith(scope)) node.dataset.scroll = scope + node.dataset.scroll;
    }
  }

  /* ---------- errors and the run list ---------- */
  function currentResource(path) {
    return path === '/api/runs' || (state.models && path === '/api/models') || (state.key != null && path === '/api/runs/' + encodeURIComponent(state.key));
  }
  function renderErrors() {
    for (const path of state.errors.keys()) if (!currentResource(path)) state.errors.delete(path);
    const banner = $('errors');
    banner.textContent = Array.from(state.errors.values()).join(' · ');
    banner.hidden = !state.errors.size;
  }
  function filteredRuns() {
    const runs = state.runs.filter(run => RM.matchRun(run, state.mapFilter, wall())), byTime = (a, b) => (b.updated || 0) - (a.updated || 0);
    if (state.runSort === 'state') return runs.sort((a, b) => STATE_ORDER[RM.runState(a)] - STATE_ORDER[RM.runState(b)] || byTime(a, b));
    if (state.runSort === 'repo') return runs.sort((a, b) => RM.compareRepo(a, b) || byTime(a, b));
    return runs.sort(byTime);
  }
  // The repository's name, and — when the run started in a worktree — that checkout as secondary text.
  // The worktree is "leaf (branch)": the leaf truncates first, the branch keeps its place. The title is the full path
  // and, on a second line, the full branch, since the branch can be truncated on screen.
  // No worktree: the name span alone, as before.
  function appendRepo(parent, run, linked) {
    const named = (text, key) => {
      const href = linked && !SNAP && window.ForgeProjects ? projectHref(key) : null;
      const name = el(href ? 'a' : 'span', text, 'repo');
      if (href) { name.href = href; name.title = 'This repository\'s project: its runs, findings and memories'; name.classList.add('project-link'); }
      return name;
    };
    const several = RM.reposOf(run);      // each one a run works in, where it works in several
    if (several.length) {
      several.forEach((one, i) => parent.append(...(i ? [document.createTextNode(', ')] : []), named(RM.basename(one.root || one.path), one.root || one.path)));
      return;
    }
    const label = RM.repoLabel(run), name = named(label.name, RM.repoKey(run));
    if (!label.worktree) { parent.append(name); return; }
    const line = el('span', undefined, 'repo-line');
    const wt = el('span', undefined, 'muted repo-wt');
    const branch = typeof run.repo_branch === 'string' ? run.repo_branch.trim() : '';
    wt.title = run.repo_worktree + (branch ? `\nbranch ${branch}` : '');
    const at = branch ? label.worktree.length - branch.length - 3 : label.worktree.length;   // " (" and ")" around the branch
    wt.append(el('span', label.worktree.slice(0, at), 'repo-leaf'), el('span', label.worktree.slice(at), 'repo-branch'));
    line.append(name, document.createTextNode(' · '), wt);
    parent.append(line);
  }
  function renderList() {
    const runs = filteredRuns();
    $('run-count').textContent = `${runs.length}/${state.runs.length}`;
    if ($('run-sort').value !== state.runSort) $('run-sort').value = state.runSort;
    if ($('filter').value !== state.mapFilter.text) $('filter').value = state.mapFilter.text;
    preserve($('run-list'), () => {
      if (!runs.length) {
        const empty = el('div', undefined, 'empty');
        empty.append(el('p', state.runs.length ? 'No runs match this filter.' : 'No runs found.'));
        if (!state.runs.length) {
          empty.append(el('p', 'Sources: explicit --plan directories, --root directories (up to two levels deep), and the forge run registry at $XDG_CONFIG_HOME/forge/runs/ (default ~/.config/forge/runs/). Every forge run registers itself there.'));
          empty.append(el('p', 'Open runs kept somewhere else:'), el('pre', 'forge ui open <run-dir>', 'cmd'));
        }
        $('run-list').append(empty);
      }
      for (const run of runs) {
        const item = link(undefined, run.key);
        item.className = 'run-item';
        item.dataset.run = run.key;
        const st = RM.runState(run), lamp = el('i', undefined, 'lamp run-lamp st-' + LAMP[st]);
        lamp.title = { live: 'running', failed: 'has failures', done: 'all done', pending: 'not started' }[st];
        const goal = el('strong', String(run.goal || 'Untitled run').split('\n')[0], 'run-goal');
        goal.title = run.goal || 'Untitled run';
        const solo = run.kind === 'solo';
        const sub = el('span', undefined, 'run-sub');
        const updated = el('span', relative(run.updated).replace(/^updated /, ''), 'updated');
        if (run.updated != null) { updated.dataset.epoch = run.updated; updated.dataset.short = ''; }
        updated.title = time(run.updated);
        appendRepo(sub, run);
        sub.append(el('span', run.run_id, 'mono'), updated);
        item.append(lamp, goal, sub);
        if (solo) item.append(el('span', 'solo', 'tag'));
        const counts = el('div', undefined, 'chips');
        for (const [status, count] of Object.entries(run.counts || {})) {
          const badge = chip(status);
          badge.append(document.createTextNode(' ' + display(count)));
          counts.append(badge);
        }
        item.append(counts);
        if (!solo) {
          const verification = el('span', undefined, 'verification');
          verification.append(document.createTextNode('Verification '), chip(run.verification_status));
          const reviewStatus = RM.runReviewStatus(run);
          if (reviewStatus) verification.append(document.createTextNode(' Review '), chip(reviewStatus));
          item.append(verification);
        }
        $('run-list').append(item);
      }
      markSelection();                                     // inside: a held draw runs later, with new nodes to mark
    });
    markSelection();
  }
  function markSelection() {
    for (const node of $('run-list').querySelectorAll('[data-run]')) {
      const selected = node.dataset.run === state.key;
      node.classList.toggle('selected', selected);
      if (selected) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current');
    }
  }

  /* ---------- the stage: one element, 3D when it can be, else the 2D views ---------- */
  const stageHost = el('div', undefined, 'stage');
  stageHost.id = 'stage-host';
  const stageNote = el('p', undefined, 'muted stage-note');
  const use3d = () => state.dim === '3d' && !state.stageFailed;
  function ensureStage() {
    if (!use3d() || state.stage || state.stageLoading || !window.ForgeMap3D) return;
    state.stageLoading = true;
    window.ForgeMap3D.load().then(mod => mod.createStage(stageHost, {
      onSelect: sel => select(sel),
      onOpenRun: key => { location.hash = hashFor(key, null); },
      onOpenNode: n => { location.hash = hashFor(n.run, { kind: 'task', id: n.task }); },   // a subtask, in its sub-plan's run
      onBack: () => { location.hash = '#/'; },
      onMode: mode => setMode(mode),
      onLayers: L => { state.layers = L; store.set('layers', L); syncLayerKeys(); },   // the stage's I key
      // a finding's mark: the diff that review read, opened at that finding
      onFinding: d => {
        location.hash = d.final ? diffHash(state.key, { kind: 'final', name: d.final, finding: d.finding.id })
          : diffHash(state.key, { kind: 'task', task: d.task, source: d.review && d.review.execution || 'current', finding: d.finding.id });
      },
      cloud: {
        onSelect: key => { location.hash = cloudHash(key, state.cloud && state.cloud.focus); },
        onFocus: pid => { location.hash = cloudHash(null, pid); },
        onOpenRun: key => { location.hash = hashFor(key, null); },
        onMoved: () => state.cloudUI && state.cloudUI.refreshCard(),
        onLayout: name => state.cloudUI && state.cloudUI.setLayout(name),
        onShape: shape => state.cloudUI && state.cloudUI.setShape(shape),
      },
    })).then(stage => {
      state.stage = stage; state.stageLoading = false;
      stage.setOverlay(state.overlay);
      stage.setLayers(state.layers);
      stage.setReplay(state.replay);
      renderMain();
    }, err => {
      state.stageLoading = false;
      if (window.ForgeMap3D.state === 'ready') window.ForgeMap3D.reason = 'stage';
      state.stageFailed = window.ForgeMap3D.reason || 'load';
      if (err && window.console) console.warn('forge-ui: 3D view unavailable', err);
      renderMain();
    });
  }
  function placeStage(slot) {
    if (!slot) return;
    const show = use3d();
    if (stageHost.parentNode !== slot) slot.append(stageHost);
    stageHost.hidden = !show || !state.stage;
    slot.classList.toggle('stage-on', show && !!state.stage);
    slot.classList.toggle('stage-loading', show && !state.stage);
    stageNote.textContent = state.stageFailed && state.dim === '3d' ? window.ForgeMap3D.message() : show && !state.stage ? 'Loading the 3D view…' : '';
    if (stageNote.parentNode !== slot.parentNode) slot.after(stageNote);
  }

  /* ---------- the map of every run ---------- */
  function filterBar(parent) {
    const f = state.mapFilter, opts = RM.filterOptions(state.runs);
    const bar = el('form', undefined, 'filters');
    bar.setAttribute('aria-label', 'Filter the runs on the map');
    bar.addEventListener('submit', e => e.preventDefault());
    const add = (label, control) => { const l = el('label', undefined, 'filter'); l.append(el('span', label), control); bar.append(l); return control; };
    const text = el('input'); text.type = 'search'; text.value = f.text; text.placeholder = 'goal, repo, id, model…'; text.dataset.f = 'text';
    add('Search', text);
    const sel = (key, entries) => {
      const s = el('select'); s.dataset.f = key;
      for (const [v, label] of entries) { const o = el('option', label); o.value = v; if (String(f[key]) === String(v)) o.selected = true; s.append(o); }
      return s;
    };
    add('State', sel('state', [['', 'any'], ['live', 'running now'], ['failed', 'has failures'], ['done', 'all done'], ['pending', 'not started']]));
    add('Repo', sel('repo', [['', 'any'], ...opts.repos.map(r => [r.path, r.name])]));
    add('Kind', sel('kind', [['', 'any'], ['plan', 'plan'], ['solo', 'solo']]));
    add('Model', sel('model', [['', 'any'], ...opts.models.map(m => [m, m])]));
    add('Age', sel('ageDays', [[0, 'any'], [1, 'last day'], [7, 'last week'], [30, 'last month']]));
    add('Review', sel('verdict', [['', 'any'], ['PASS', 'passed'], ['FAIL', 'failed'], ['OUTDATED', 'outdated'], ['none', 'no verdict']]));
    const all = el('input'); all.type = 'checkbox'; all.checked = state.showAll; all.dataset.f = 'showAll';
    const allL = el('label', undefined, 'filter check'); allL.append(all, document.createTextNode(' older runs too')); bar.append(allL);
    const reset = el('button', 'Reset'); reset.type = 'button'; reset.addEventListener('click', () => { Object.assign(state.mapFilter, { text: '', state: '', repo: '', kind: '', model: '', ageDays: 0, verdict: '' }); state.showAll = false; filterChanged(true); });
    bar.append(reset);
    bar.addEventListener('input', e => {
      const k = e.target.dataset.f; if (!k) return;
      if (k === 'showAll') state.showAll = e.target.checked;
      else state.mapFilter[k] = k === 'ageDays' ? Number(e.target.value) : e.target.value;
      filterChanged(false);
    });
    parent.append(bar);
  }
  function filterChanged(rebuildBar) {
    store.set('map-filter', state.mapFilter);
    renderList();
    if (!state.key && !state.cloud) renderMap({ rebuildBar });
  }
  function mapCards(parent) {
    const A = RM.atlasModel(state.runs, state.mapFilter, { now: wall(), showAll: state.showAll });
    const wrap = el('div', undefined, 'map-cards');
    for (const layer of A.layers) {
      const g = el('section', undefined, 'map-repo');
      const h = el('h3'), href = !SNAP && window.ForgeProjects ? projectHref(layer.repo) : null;
      if (href) { const a = el('a', layer.name, 'project-link'); a.href = href; a.title = 'This repository\'s project: its runs, findings and memories'; h.append(a); }
      else h.textContent = layer.name;
      g.append(h);
      const grid = el('div', undefined, 'map-grid');
      for (const m of A.modules.filter(x => x.layer === layer.id)) {
        const r = m.run, card = link(undefined, r.key);
        card.className = `map-card st-${({ live: 'running', failed: 'fail', done: 'merged', pending: 'pending' })[m.state]}${m.match ? '' : ' dim'}`;
        card.append(el('strong', String(r.goal || 'Untitled run').split('\n')[0]), el('span', `${r.run_id || ''}${r.kind === 'solo' ? ' · solo' : ''}`, 'mono muted'));
        const leds = el('span', undefined, 'leds');
        for (const t of m.tasks.slice(0, 60)) {
          const status = RM.taskStatus(t);
          const l = el('i', undefined, 'led st-' + String(status || 'pending').toLowerCase());
          l.title = `${t.id}: ${status}`;
          leds.append(l);
        }
        card.append(leds, el('span', relative(r.updated), 'muted'));
        grid.append(card);
      }
      g.append(grid); wrap.append(g);
    }
    parent.append(wrap);
    return A;
  }
  // No run at all yet (a fresh install, or nothing registered): say how to get one, instead of an empty
  // plate under a filter bar with nothing to filter. The first run that registers replaces it with the map.
  function renderFirstRun() {
    const main = $('main');
    if (main.dataset.view === 'first-run') return;
    setView(main, 'first-run'); delete main.dataset.run;   // the shell lays out each view by <body data-view>
    main.replaceChildren();
    const v = section(main, undefined, 'first-run'); v.className = 'first-run';
    v.append(el('h1', 'No forge runs yet'),
      el('p', 'forge-ui shows what forge records while it works: every solo run, plan and run registers itself here when it starts, with its tasks, diffs, reviews and verdicts.'),
      el('h2', 'Start a run from your agent harness'),
      el('pre', '/forge "<goal>" --dwarf <model>', 'cmd'),
      el('p', 'Inside any agent CLI where forge is installed (forge install links it into each one it finds). The run shows up here as soon as it starts.', 'muted'),
      el('h2', 'Open runs kept somewhere else'),
      el('pre', 'forge ui open <run-dir>', 'cmd'),
      el('p', 'A run dir is a plan or solo directory forge wrote. Runs register under $XDG_CONFIG_HOME/forge/runs/ (default ~/.config/forge/runs/); FORGE_RUN_REGISTRY=off turns that off.', 'muted'));
  }
  function mapCount(info) {
    const counter = $('map-view')?.querySelector('.map-head .map-count');
    if (counter) counter.textContent = `${info.matches} of ${info.shown} shown runs match${info.hidden ? ` · ${info.hidden} older hidden` : ''}`;
  }
  function renderMap({ rebuildBar = true } = {}) {
    const main = $('main');
    if (state.listLoaded && !state.runs.length && !SNAP) { renderFirstRun(); return; }
    if (main.dataset.view !== 'map') {
      setView(main, 'map'); delete main.dataset.run;
      main.replaceChildren();
      const v = section(main, undefined, 'map-view'); v.className = 'map-view';
      const box = el('div', undefined, 'module map-head-module'); box.dataset.overlay = '';
      const head = el('div', undefined, 'map-head');
      const toCloud = el('a', undefined, 'button push'); toCloud.href = '#/cloud'; toCloud.append(icon('cloud'), el('span', 'Run cloud'));
      head.append(el('h1', 'All runs', 'module-title'), el('span', '', 'map-count'), viewToggle(), toCloud);
      const bar = el('div'); bar.id = 'map-filters';
      // on a phone the filters fold behind a key, so the map is the first thing on the screen
      const fk = el('button', undefined, 'filters-key'); fk.type = 'button'; fk.setAttribute('aria-controls', 'map-filters'); fk.setAttribute('aria-expanded', 'false');
      fk.append(icon('filter'), el('span', 'Filters'));
      fk.addEventListener('click', () => { const open = box.dataset.filters !== 'open'; box.dataset.filters = open ? 'open' : 'closed'; fk.setAttribute('aria-expanded', String(open)); });
      head.append(fk);
      box.append(head, bar); v.append(box);
      const slot = el('div', undefined, 'stage-slot map'); slot.id = 'stage-slot'; v.append(slot);
      const cards = el('div', undefined, 'map-cards-host'); cards.id = 'map-cards'; v.append(cards);
      rebuildBar = true;
    }
    if (rebuildBar) preserve($('map-filters'), () => filterBar($('map-filters')));
    syncToggles();
    ensureStage();
    placeStage($('stage-slot'));
    let info;
    if (use3d() && state.stage) {
      info = state.stage.showAtlas(state.runs, state.mapFilter, { showAll: state.showAll });
      $('map-cards').replaceChildren();
    } else {
      // The count is set with the cards, so a held draw brings its own when it runs.
      preserve($('map-cards'), () => { const A = mapCards($('map-cards')); mapCount({ hidden: A.hidden, matches: A.matches, shown: A.modules.length, total: A.total }); });
    }
    if (info) mapCount(info);
  }

  /* ---------- the run cloud: every run in 3D, full screen ---------- */
  function renderCloud() {
    const main = $('main');
    if (main.dataset.view !== 'cloud' || !state.cloudUI) {
      setView(main, 'cloud'); delete main.dataset.run;
      main.replaceChildren();
      const v = el('section', undefined, 'cloud-view'); v.id = 'cloud-view'; v.setAttribute('aria-label', 'Run cloud');
      const slot = el('div', undefined, 'stage-slot cloud'); slot.id = 'stage-slot'; v.append(slot);
      main.append(v);
      state.cloudUI = window.ForgeCloudUI.create(v, {
        prefs: state.cloudPrefs,
        save: p => { state.cloudPrefs = p; store.set('cloud', p); },
        route: ({ sel, focus }) => { location.hash = cloudHash(sel, focus); },
        load3d: () => { state.dim = '3d'; store.set('view', '3d'); state.stageFailed = null; renderMain(); },
        viewToggle,
      });
    }
    ensureStage();
    placeStage($('stage-slot'));
    stageNote.textContent = '';
    const mode = use3d() ? (state.stage ? '3d' : 'loading') : state.stageFailed && state.dim === '3d' ? 'failed' : '2d';
    state.cloudUI.render({ runs: state.runs, sel: state.cloud.sel, focus: state.cloud.focus, mode, stage: mode === '3d' ? state.stage : null,
      note: mode === 'failed' ? window.ForgeMap3D.message() : '' });
    syncToggles();
  }

  /* ---------- the model leaderboard (#/models) ---------- */
  function renderModels() {
    const main = $('main');
    if (main.dataset.view !== 'models') {
      setView(main, 'models'); delete main.dataset.run;
      main.replaceChildren();
      const v = el('section', undefined, 'models-view'); v.id = 'models-view'; main.append(v);
    }
    const host = $('models-view');
    if (!state.modelsData) {
      host.replaceChildren(el('h1', 'Models', 'module-title'), el('p', state.modelsError ? `Could not load the model results (${state.modelsError}).` : 'Reading every run\'s attempts and reviews…', state.modelsError ? 'warn' : 'muted'));
      return;
    }
    guard(host, () => window.ForgeLeaderboard.render(host, state.modelsData, {
      runs: state.runs, prefs: state.modelsPrefs, now: () => Date.now() / 1000,
      savePrefs: p => { state.modelsPrefs = p; store.set('models', p); },
      tablePrefs: id => state.tablePrefs[id], saveTablePrefs: (id, p) => { state.tablePrefs = { ...state.tablePrefs, [id]: p }; store.set('tables', state.tablePrefs); },
      modelHref: alias => '#/cloud/models/' + encodeURIComponent(alias), reviewerOutcomes: state.reviewerOutcomes,
    }));
  }
  // How each reviewer's PASSed work held up (forge dataset reviewers). Advisory and optional: read once per
  // change of the models data, and a failure (an export, no dataset) only leaves the column empty.
  function loadReviewerOutcomes() {
    if (SNAP) return;
    fetchJSON('/api/models/reviewers').then(result => { state.reviewerOutcomes = result.data; },
      () => { state.reviewerOutcomes = null; }).then(() => { if (state.models) renderModels(); });
  }
  function loadModels() {
    return request('/api/models', result => {
      state.modelsError = null;
      if (result.text === state.modelsText) return;
      state.modelsText = result.text; state.modelsData = result.data;
      if (state.models) renderModels();
      loadReviewerOutcomes();
    }, 'Could not refresh the model results', error => { state.modelsError = error.message; if (state.models) renderModels(); });
  }

  /* ---------- the settings (#/settings) ---------- */
  function renderSettings() {
    const main = $('main');
    if (main.dataset.view === 'settings') { state.settingsView?.poll(); return; }   // already drawn: its unsaved edits stay
    setView(main, 'settings'); delete main.dataset.run;
    main.replaceChildren();
    const v = el('section', undefined, 'settings-view'); v.id = 'settings-view'; main.append(v);
    state.settingsView = window.ForgeSettings.render(v, {
      // a pick holds only while the current run is the one it was made from: the default is the current or most recent run
      key: state.settingsRun && state.lastKey === state.settingsPickedAt ? state.settingsRun : state.lastKey,
      runs: () => state.runs, onPick: key => { state.settingsRun = key; state.settingsPickedAt = state.lastKey; },
    });
  }

  /* ---------- every worktree forge created (#/worktrees) ---------- */
  // It reads /api/worktrees itself, when opened and at a slow interval: never on the page's poll.
  function renderWorktrees() {
    const main = $('main');
    if (main.dataset.view === 'worktrees' && state.worktreesView) { state.worktreesView.setFilter(state.worktrees); return; }
    setView(main, 'worktrees'); delete main.dataset.run;
    main.replaceChildren();
    const v = el('section', undefined, 'worktrees-view'); v.id = 'worktrees-view'; main.append(v);
    state.worktreesView = window.ForgeWorktrees.render(v, {
      filter: state.worktrees, runHref: key => '#/runs/' + encodeURIComponent(key),
      tablePrefs: id => state.tablePrefs[id], saveTablePrefs: (id, p) => { state.tablePrefs = { ...state.tablePrefs, [id]: p }; store.set('tables', state.tablePrefs); },
    });
  }

  /* ---------- what forge takes on disk (#/disk) ---------- */
  // It reads /api/storage itself, when opened and while a measurement runs: never on the page's poll.
  function renderDisk() {
    const main = $('main');
    if (main.dataset.view === 'disk' && state.diskView) return;
    setView(main, 'disk'); delete main.dataset.run;
    main.replaceChildren();
    const v = el('section', undefined, 'worktrees-view disk-view'); v.id = 'disk-view'; main.append(v);
    state.diskView = window.ForgeStorage.render(v, {
      runHref: key => '#/runs/' + encodeURIComponent(key),
      tablePrefs: id => state.tablePrefs[id], saveTablePrefs: (id, p) => { state.tablePrefs = { ...state.tablePrefs, [id]: p }; store.set('tables', state.tablePrefs); },
    });
  }

  /* ---------- the skills on this machine and the marketplace (#/skills, #/skills/market) ---------- */
  // It reads /api/skills and /api/skills/market itself, when opened: never on the page's poll.
  function renderSkills() {
    const main = $('main');
    if (main.dataset.view === 'skills' && state.skillsView) { state.skillsView.go(state.skills.tab); return; }
    setView(main, 'skills'); delete main.dataset.run;
    main.replaceChildren();
    const v = el('section', undefined, 'worktrees-view skills-view'); v.id = 'skills-view'; main.append(v);
    state.skillsView = window.ForgeSkills.render(v, {
      tab: state.skills.tab,
      tablePrefs: id => state.tablePrefs[id], saveTablePrefs: (id, p) => { state.tablePrefs = { ...state.tablePrefs, [id]: p }; store.set('tables', state.tablePrefs); },
    });
  }
  /* ---------- the agents (#/agents, #/agents/<project id>) ---------- */
  function renderAgents() {
    const main = $('main');
    if (main.dataset.view === 'agents' && state.agentsView) { state.agentsView.go(state.agents.project); return; }
    setView(main, 'agents'); delete main.dataset.run;
    main.replaceChildren();
    const v = el('section', undefined, 'worktrees-view agents-view'); v.id = 'agents-view'; main.append(v);
    state.agentsView = window.ForgeAgents.render(v, { project: state.agents.project });
  }

  /* ---------- each repository's runs, findings and memories (#/projects) ---------- */
  function renderProjects() {
    const main = $('main'), p = state.projects;
    if (main.dataset.view === 'projects' && state.projectsView) { state.projectsView.go(p.id, p.tab); return; }
    setView(main, 'projects'); delete main.dataset.run;
    main.replaceChildren();
    const v = el('section', undefined, 'projects-view'); v.id = 'projects-view'; main.append(v);
    state.projectsView = window.ForgeProjects.render(v, {
      id: p.id, tab: p.tab, runHref: key => '#/runs/' + encodeURIComponent(key),
      tablePrefs: id => state.tablePrefs[id], saveTablePrefs: (id, pr) => { state.tablePrefs = { ...state.tablePrefs, [id]: pr }; store.set('tables', state.tablePrefs); },
    });
  }
  // a repository's project page: the id is the run cloud's (cloudmodel.js hashId of the repository root)
  const projectHref = repo => window.ForgeCloudModel && repo ? '#/projects/' + window.ForgeCloudModel.hashId(String(repo)) : null;

  /* ---------- a run's open findings (#/runs/<key>/findings) ---------- */
  function renderFindings() {
    const main = $('main');
    if (main.dataset.view === 'findings' && main.dataset.run === state.key) return;   // already drawn: a toggle elsewhere must not reload it
    setView(main, 'findings'); main.dataset.run = state.key;
    main.replaceChildren();
    const v = el('section', undefined, 'findings-view'); v.id = 'findings-view'; main.append(v);
    window.ForgeFindings.render(v, {
      key: state.key, run: state.cache.get(state.key)?.data, back: '#/runs/' + encodeURIComponent(state.key),
      tablePrefs: id => state.tablePrefs[id], saveTablePrefs: (id, p) => { state.tablePrefs = { ...state.tablePrefs, [id]: p }; store.set('tables', state.tablePrefs); },
      onCount: (n, scope) => { if (scope !== 'run') return; state.findingsCount.set(state.key, n); },
    });
  }
  function findingsLink(key) {
    const a = el('a', undefined, 'details-btn findings-link'); a.href = '#/runs/' + encodeURIComponent(key) + '/findings';
    a.title = 'The findings this run left unfixed: dismiss them or file them as issues';
    const n = state.findingsCount.get(key);
    a.append(icon('panel-right'), el('span', 'Open findings'), el('span', n === undefined ? '' : String(n), 'findings-count'));
    return a;
  }

  /* ---------- a run ---------- */
  function viewToggle() {
    const g = el('div', undefined, 'seg'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'Rendering');
    for (const [v, label] of [['3d', '3D'], ['2d', '2D']]) {
      const b = el('button', label); b.type = 'button'; b.dataset.dim = v;
      b.addEventListener('click', () => { state.dim = v; store.set('view', v); if (v === '3d') state.stageFailed = null; renderMain(); });
      g.append(b);
    }
    return g;
  }
  function syncToggles() {
    for (const b of document.querySelectorAll('[data-dim]')) b.setAttribute('aria-pressed', String(b.dataset.dim === state.dim));
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
    syncLayerKeys();
  }
  function setMode(mode) {
    if (mode === state.mode) return;
    state.mode = mode; store.set('mode', mode);
    if (mode !== 'files') { state.stageMode = mode; if (state.stage) state.stage.setMode(mode); }
    syncToggles();
    const run = state.cache.get(state.key)?.data; if (run) renderRunBody(run);
  }
  // the header's last row: the push-button bank that sets what the stage shows, then the replay's time base
  function toolbar(header) {
    const bar = el('div', undefined, 'run-toolbar'); bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Run view');
    const modes = el('div', undefined, 'seg'); modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', 'Plan or execution');
    for (const [m, label, title] of [['plan', 'Plan', 'Planned waves: the tasks in the waves the plan put them in'], ['exec', 'Execution', 'Attempts on wall-clock time, in the lanes they really ran in (e)'],
      ['files', 'Files', 'Which tasks planned, changed, drifted into or conflicted on which files']].filter(([m]) => m !== 'files' || window.ForgeFiles)) {
      const b = el('button', label); b.type = 'button'; b.dataset.mode = m; b.title = title; b.addEventListener('click', () => setMode(m)); modes.append(b);
    }
    bar.append(modes, viewToggle());
    const ov = el('div', undefined, 'overlays popover'); ov.popover = 'auto'; ov.id = 'view-pop'; ov.setAttribute('aria-label', 'What the stage shows');
    ov.append(el('span', 'View', 'plate'));
    const viewBtn = el('button', undefined, 'view-btn'); viewBtn.type = 'button'; viewBtn.popoverTargetElement = ov; viewBtn.setAttribute('aria-haspopup', 'true');
    viewBtn.append(icon('layers'), el('span', 'View'), icon('chevron-up')); viewBtn.title = 'Height, colour, layers and marks';
    ov.addEventListener('toggle', e => { if (e.newState === 'open') { syncLayerKeys(); placePopover(viewBtn, ov); } });
    const sel = (label, key, entries) => {
      const l = el('label', undefined, 'filter'); l.append(el('span', label));
      const s = el('select'); s.dataset.ov = key;
      for (const [v, t] of entries) { const o = el('option', t); o.value = v; if (state.overlay[key] === v) o.selected = true; s.append(o); }
      l.append(s); ov.append(l);
    };
    sel('Height', 'height', [['none', 'difficulty'], ['duration', 'duration'], ['tokens', 'tokens'], ['attempts', 'attempts']]);
    sel('Colour', 'color', [['status', 'status'], ['model', 'model'], ['duration', 'duration'], ['tokens', 'tokens']]);
    // push buttons, one per part of the drawing: its lamp lights while that part is drawn
    const bankOf = (title, rows, attr) => {
      const g = el('div', undefined, 'layer-bank'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', title);
      for (const [key, label, tip] of rows) {
        const b = el('button', label, 'layer-key'); b.type = 'button'; b.dataset[attr] = key; b.title = tip; g.append(b);
      }
      ov.append(el('span', title, 'plate'), g);
      return g;
    };
    bankOf('Layers', [['cables', 'Cables', 'The cables from each task to the tasks that wait on it'], ['beads', 'Flow', 'Beads flowing down the cables into running tasks'],
      ['lamps', 'Lamps', 'The lamps on each block: one per attempt'], ['roof', 'Roof text', 'Task id, title, models and finding counts on each roof'],
      ['labels', 'Readouts', 'The status line on the front of each block'], ['beacons', 'Findings', 'A mark over the block per review finding, shaped by its severity'],
      ['finish', 'Finish line', 'Integration, verification and the final review'], ['districts', 'Districts', 'The wave and repository names on the plate'],
      ['halos', 'Halos', 'The glow under running and chosen blocks'], ['route', 'Route', 'A chosen task keeps its route lit: what it waits on and what waits on it (I)']], 'layer');
    bankOf('Marks', [['critical', 'Critical path', 'The chain of dependencies that bounded the wall time'], ['arcs', 'Review marks', 'Shadow disagreements'],
      ['ghosts', 'Projected', 'Where the tasks that have not started would run, by forge-schedule\'s rules']], 'ov');
    ov.addEventListener('click', e => {
      const b = e.target.closest('.layer-key'); if (!b) return;
      if (b.dataset.layer) {
        const k = b.dataset.layer; state.layers[k] = !state.layers[k]; store.set('layers', state.layers);
        if (state.stage) state.stage.setLayers({ [k]: state.layers[k] });
      } else {
        const k = b.dataset.ov; state.overlay[k] = !state.overlay[k]; store.set('overlay', state.overlay);
        if (state.stage) state.stage.setOverlay({ [k]: state.overlay[k] });
        const run = state.cache.get(state.key)?.data; if (run) renderRunBody(run);
      }
      syncLayerKeys();
    });
    ov.addEventListener('input', e => {
      const k = e.target.dataset.ov; if (!k) return;
      state.overlay[k] = e.target.value;
      store.set('overlay', state.overlay);
      if (state.stage) state.stage.setOverlay({ [k]: state.overlay[k] });
      const run = state.cache.get(state.key)?.data; if (run) renderRunBody(run);
    });
    bar.append(viewBtn, ov);
    const rp = el('div', undefined, 'replay'); rp.id = 'replay';
    const play = el('button', undefined, 'icon-btn'); play.type = 'button'; play.dataset.act = 'play'; play.append(icon('play')); play.setAttribute('aria-label', 'Replay'); play.title = 'Replay the run';
    const range = el('input'); range.type = 'range'; range.min = '0'; range.max = '1000'; range.value = '1000'; range.dataset.act = 'scrub'; range.setAttribute('aria-label', 'Replay time');
    const speed = el('select'); speed.dataset.act = 'speed'; speed.setAttribute('aria-label', 'Replay speed');
    for (const v of [10, 60, 600]) { const o = el('option', `×${v}`); o.value = String(v); if (state.speed === v) o.selected = true; speed.append(o); }
    const live = el('button'); live.type = 'button'; live.dataset.act = 'live'; live.append(icon('live'), el('span', 'Live'));
    const at = el('span', '', 'muted mono'); at.dataset.act = 'at';
    rp.append(play, range, speed, live, at);
    rp.addEventListener('click', e => { const a = e.target.closest('[data-act]')?.dataset.act; if (a === 'play') togglePlay(); if (a === 'live') setReplay(null); });
    rp.addEventListener('input', e => {
      const a = e.target.dataset.act, run = state.cache.get(state.key)?.data; if (!run) return;
      if (a === 'scrub') { stopPlay(); const c = runClock(run); if (c) setReplay(c.time(c.total * Number(e.target.value) / 1000)); }
      if (a === 'speed') { state.speed = Number(e.target.value); store.set('speed', state.speed); }
    });
    // the header's action slot: the run's record opens in the inspector, the export opens its dialog
    const acts = el('div', undefined, 'run-actions');
    const rec = el('button', undefined, 'details-btn'); rec.type = 'button'; rec.title = 'Settings, request, waves and verification output, in the inspector (2)';
    rec.append(icon('panel-right'), el('span', 'Run details'));
    rec.addEventListener('click', () => { Shell.toggle('insp', true); if (state.sel) select(null); });
    acts.append(rec);
    if (!SNAP && window.ForgeFindings) acts.append(findingsLink(state.key));
    if (!SNAP && window.ForgeWorktrees && (state.cache.get(state.key)?.data || {}).kind !== 'solo') {
      const wt = el('a', undefined, 'details-btn worktrees-link'); wt.href = '#/worktrees/runs/' + encodeURIComponent(state.key);
      wt.title = 'This run\'s worktrees: what state each is in, and the command that removes it';
      wt.append(icon('panel-right'), el('span', 'Worktrees'));
      acts.append(wt);
    }
    if (!SNAP) {
      const ex = el('button', undefined, 'export-btn'); ex.type = 'button'; ex.title = 'Download this run as one HTML file to share';
      ex.append(icon('download'), el('span', 'Export…'));
      ex.addEventListener('click', () => { const run = state.cache.get(state.key)?.data; if (run) exportDialog(run); }); acts.append(ex);
    }
    // the delete key stands apart from the routine ones, and only a server that takes writes shows it
    if (!SNAP && window.ForgeRunDelete && window.ForgeUI && window.ForgeUI.controlsEnabled) {
      window.ForgeUI.controlsEnabled().then(on => {
        if (!on || acts.querySelector('.del-key')) return;
        const del = el('button', undefined, 'del-key'); del.type = 'button'; del.title = 'Delete this run, after a dry run and a typed confirmation';
        del.append(el('i', undefined, 'lamp st-fail'), el('span', 'Delete run…'));
        del.addEventListener('click', () => { const run = state.cache.get(state.key)?.data; if (run) window.ForgeRunDelete.open(run, { onDeleted: runDeleted }); });
        acts.append(el('span', undefined, 'del-gap'), del);
      });
    }
    bar.append(rp, acts);
    header.append(bar);
  }
  // after a delete: the run is gone, so the page returns to the run list and drops what it held of the run
  function runDeleted(run) {
    state.cache.delete(run.key);
    if (location.hash !== '#/') location.hash = '#/';
    state.listText = null;
    loadList();
  }
  // the View popover's push buttons: pressed in while their part is drawn; the layers are the 3D stage's own
  function syncLayerKeys() {
    for (const b of document.querySelectorAll('.layer-key')) {
      const on = b.dataset.layer ? !!state.layers[b.dataset.layer] : !!state.overlay[b.dataset.ov];
      b.setAttribute('aria-pressed', String(on));
      if (b.dataset.layer) b.disabled = !use3d();
    }
  }
  // a popover beside the button that opened it: above when the button sits low on the screen
  function placePopover(btn, pop) {
    const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, below = window.innerHeight - r.bottom > h + 16;
    pop.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, r.left))) + 'px';
    pop.style.top = Math.round(below ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
  }
  function syncReplay(run) {
    const rp = $('replay'); if (!rp) return;
    const c = runClock(run);
    rp.hidden = !c;
    if (!c) return;
    const range = rp.querySelector('[data-act=scrub]'), at = rp.querySelector('[data-act=at]');
    range.value = String(state.replay === null ? 1000 : Math.round(c.at(state.replay) / Math.max(1, c.total) * 1000));
    at.textContent = state.replay === null ? '' : `+${RM.fmtDur(state.replay - c.start)} · ${new Date(state.replay * 1000).toLocaleTimeString()}`;   // live: the Live key's lamp says it
    const playBtn = rp.querySelector('[data-act=play]');
    if (playBtn.dataset.on !== String(!!state.playing)) { playBtn.dataset.on = String(!!state.playing); playBtn.replaceChildren(icon(state.playing ? 'pause' : 'play')); playBtn.setAttribute('aria-label', state.playing ? 'Pause' : 'Replay'); playBtn.title = state.playing ? 'Pause the replay' : 'Replay the run'; }
    rp.querySelector('[data-act=live]').disabled = state.replay === null;
  }
  function setReplay(t) {
    state.replay = t === null ? null : t;
    if (t === null) stopPlay();
    if (state.stage) state.stage.setReplay(state.replay);
    const run = state.cache.get(state.key)?.data; if (run) { renderRunBody(run); }
  }
  function stopPlay() { if (state.playing) { cancelAnimationFrame(state.playing); state.playing = null; } }
  // The replay goes by the run's clock, which passes over the hours in which nothing ran.
  const runClock = run => RM.runClock(run, { now: now() });
  // the replay runs on the display's frames: the stage moves every frame, the panels around it four times a second
  function togglePlay() {
    const run = state.cache.get(state.key)?.data; if (!run) return;
    if (state.playing) { stopPlay(); syncReplay(run); return; }
    const c = runClock(run); if (!c) return;
    if (state.replay === null || state.replay >= c.end) state.replay = c.start;
    let last = performance.now(), painted = 0;
    const step = t0 => {
      const run2 = state.cache.get(state.key)?.data, c2 = run2 && runClock(run2);
      if (!c2) { stopPlay(); return; }
      const t = Math.min(c2.end, c2.time(c2.at(state.replay) + state.speed * Math.min(.25, (t0 - last) / 1000))); last = t0;
      state.replay = t;
      if (state.stage && use3d()) state.stage.setReplay(t);
      if (t0 - painted > 250 || t >= c2.end || !use3d()) { painted = t0; renderRunBody(run2); } else syncReplay(run2);
      if (t >= c2.end) { state.playing = null; syncReplay(run2); return; }
      state.playing = requestAnimationFrame(step);
    };
    state.playing = requestAnimationFrame(step);
    syncReplay(run);
  }
  // A copy of the run whose statuses are what they were at time t (for the 2D views during a replay).
  function atReplay(run) {
    if (state.replay === null) return run;
    const s = RM.stateAt(run, state.replay);
    return { ...run, tasks: list(run.tasks).map(t => ({ ...t, status: s.tasks[t.id] ? s.tasks[t.id].status : t.status })) };
  }
  function renderHeader(run) {
    const head = $('run-head').querySelector('.run-head-body');
    preserve(head, () => {
      const solo = run.kind === 'solo';
      // one line: the run's lamp, its goal, where it ran, and the describer
      const row = el('div', undefined, 'run-title-row');
      const lamp = el('i', undefined, 'lamp st-' + LAMP[RM.runState(run)]);
      const title = el('h2', String(run.goal || 'Untitled run').split('\n')[0]); title.title = run.goal || '';
      const where = el('span', undefined, 'run-where'); where.title = `${RM.reposOf(run).map(one => one.path).join('\n') || run.repo || ''}\n${run.run_id || ''}`;
      appendRepo(where, run, true);
      where.append(el('span', run.run_id, 'mono'));
      if (solo) where.append(document.createTextNode(' · solo run'));
      // the describer: each state's count, the wall time so far, and how long since anything moved
      const desc = el('span', undefined, 'describer');
      for (const [s, n] of Object.entries(run.counts || {})) { const d = el('span', undefined, 'desc-count'); d.append(el('i', undefined, 'lamp st-' + String(s).toLowerCase()), document.createTextNode(` ${RM.statusLabel(s)} ${n}`)); desc.append(d); }
      const r = RM.timeRange(run, now());
      if (r) desc.append(el('span', `WALL ${RM.fmtDur(r.end - r.start)}`, 'dim'));
      const upd = el('span', relative(run.updated).replace(/^updated /, ''), 'dim updated'); upd.title = 'Last activity ' + time(run.updated);
      if (run.updated != null) { upd.dataset.epoch = run.updated; upd.dataset.short = ''; }
      desc.append(upd);
      row.append(lamp, title, where, desc); head.append(row);
      // an environment problem several tasks met, read lazily
      if (window.ForgeChecks && !solo) window.ForgeChecks.banner(head, { run, fetchJSON: path => fetchJSON(path).then(r => r.data),
        rerender: () => { const cur = state.cache.get(state.key)?.data; if (cur && cur.key === run.key) renderHeader(cur); },
        hash: s => hashFor(run.key, s), convoHash: (s, event) => convoHash(run.key, s, event) });
      if (list(run.warnings).length) details(head, `Reader warnings (${run.warnings.length})`, run.warnings.join('\n'), 'warnings');
      if (list(run.truncated).length) details(head, 'Truncated fields', run.truncated.join('\n'), 'truncated');
      scoped(head, run.key + ':');
    });
  }
  const SEV_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 };
  const DIFF_RANK = { low: 0, medium: 1, high: 2 };
  function taskColumns(run) {
    const sev = f => f && f.worst ? `${f.worst} ×${f[f.worst]}` : f && f.plausible ? `~${f.plausible}` : '—';
    const busy = task => RM.taskTimes(task, null, now()).busy || null;
    return [
      { id: 'id', label: 'ID', mono: true, value: t => t.id, cell: t => link(t.id, run.key, { kind: 'task', id: t.id }) },
      { id: 'title', label: 'Title', value: t => t.title },
      // the task's group, only while this run has groups: a run without groups.tsv keeps the columns it had
      ...(list(run.groups).length && window.ForgeGroups ? [{ id: 'group', label: 'Group', value: t => t.group || null,
        cell: t => t.group ? window.ForgeGroups.taskChip(t.group, hashFor(run.key, { kind: 'group', id: t.group })) : '—' }] : []),
      // the one-sentence summary, only while the run's summaries are on (#133 B): the column is not there otherwise
      ...(summariesOn(run) ? [{ id: 'summary', label: 'Summary', title: 'The one-sentence summary of each task (summaries are on for this run)', cls: 'sum-col',
        value: t => t.summary && t.summary.sentence || null, cell: t => t.summary && t.summary.sentence || '—' }] : []),
      { id: 'difficulty', label: 'Difficulty', value: t => DIFF_RANK[t.difficulty] ?? null, cell: t => display(t.difficulty) },
      { id: 'wave', label: 'Wave', value: t => Number.isFinite(Number(t.wave)) && t.wave !== null && t.wave !== '' ? Number(t.wave) : null, cell: t => display(t.wave) },
      { id: 'status', label: 'Status', value: t => RM.taskStatus(t), cell: t => {
        const mark = window.ForgeBrief && window.ForgeBrief.affectedBadge && window.ForgeBrief.affectedBadge(t);
        if (!mark) return chip(RM.statusText(t), RM.taskStatus(t));
        const row = el('span', undefined, 'brief-affected-row');
        row.append(chip(RM.statusText(t), RM.taskStatus(t)), mark);
        return row;
      } },
      ...(window.ForgeChecks ? [{ id: 'now', label: 'Now', title: 'What a running task is doing, or why one that is not running waits',
        value: t => window.ForgeChecks.nowRank(t), cell: t => window.ForgeChecks.cell(t, now(), { hash: s => hashFor(run.key, s) }) }] : []),
      { id: 'dwarf', label: 'Dwarf', value: t => t.dwarf, cell: t => window.ForgeIcons.modelPlate(t.dwarf) },
      { id: 'qa', label: 'QA', value: t => t.qa, cell: t => window.ForgeIcons.modelPlate(t.qa) },
      { id: 'attempt', label: 'Attempt', value: t => Number(t.attempt) || null, cell: t => display(t.attempt) },
      { id: 'verdict', label: 'Verdict', value: t => RM.taskVerdict(t).text, cell: t => { const v = RM.taskVerdict(t); return chip(v.text, v.status); } },
      { id: 'findings', label: 'Findings', title: 'The worst confirmed severity and how many; ~n plausible only',
        value: t => t.findings && t.findings.worst ? SEV_RANK[t.findings.worst] * 1000 - (t.findings[t.findings.worst] || 0) : t.findings && t.findings.plausible ? 4000 : null,
        cell: t => { const f = t.findings, v = sev(f); if (!f || !f.worst) return v; const n = el('span', v, 'sev-chip sev-' + f.worst); return n; } },
      { id: 'busy', label: 'Busy', value: busy, cell: t => RM.fmtDur(busy(t)) },
      { id: 'explored', label: '* Explored / propensity', hidden: true, title: 'Tasks whose model forge drew at random, with the pick\'s propensity',
        value: t => t.explored ? 1 : null,
        cell: t => { const picks = list(t.route).filter(r => r.explored); return t.explored ? '* ' + (picks.length ? picks.map(r => `${display(r.chosen)} p=${display(r.propensity)}`).join('; ') : 'p=—') : '—'; } },
      { id: 'deps', label: 'Deps', hidden: true, value: t => list(t.deps).length || null,
        cell: t => { const deps = el('span', undefined, 'mono'); list(t.deps).forEach((id, i) => { if (i) deps.append(document.createTextNode(', ')); deps.append(link(id, run.key, { kind: 'task', id })); }); if (!deps.hasChildNodes()) deps.textContent = '—'; return deps; } },
      { id: 'branch', label: 'Branch', mono: true, hidden: true, value: t => t.branch },
    ];
  }
  function renderTable(run) {
    const host = $('run-tasks'); if (!host) return;
    const box = host.closest('.tasks-module'), count = box && box.querySelector('.module-count');
    if (count) count.textContent = run.kind === 'solo' ? '' : String(list(run.tasks).length);
    const tools = box && box.querySelector('.module-tools');
    let slot = tools && tools.querySelector('.dt-tools');
    if (tools && !slot) { slot = el('span', undefined, 'dt-tools'); tools.prepend(slot); }
    // The table's column button lives in `slot`, outside `host`, and a redraw replaces it: both count as in use.
    guard(slot || host, () => preserve(host, () => {
      if (run.kind === 'solo') { if (slot) slot.replaceChildren(); return; }
      if (!list(run.tasks).length) { if (slot) slot.replaceChildren(); host.append(el('p', 'This run has no tasks yet.', 'empty')); return; }
      Table.render(host, {
        id: 'tasks', label: 'Tasks', columns: taskColumns(run), rows: list(run.tasks), tools: slot, scrollKey: 'Tasks',
        prefs: state.tablePrefs.tasks, savePrefs: p => { state.tablePrefs = { ...state.tablePrefs, tasks: p }; store.set('tables', state.tablePrefs); },
        rowClass: t => state.sel && (state.sel.id === t.id || state.sel.task === t.id) ? 'selected' : '',
        onRow: (t, tr) => tr.addEventListener('click', event => {
          if (!event.target.closest('a, button') && !window.getSelection()?.toString()) select({ kind: 'task', id: t.id });
        }),
      });
      scoped(host, run.key + ':');
    }));
  }
  // The run's summary switch above its tasks (#133 B): `forge control set summaries on|off`, asked in controls.js's words
  // and sent through the page's write path, with the model shown when on. A page that cannot write shows the state alone.
  // Built once per run and per writability, then updated in place, so a poll never takes the keyboard off its keys.
  const summariesOn = run => !!run.summaries && run.summaries.mode === 'on';
  let summaryWritable = false;
  function askWritable() {
    if (SNAP || !window.ForgeUI || !window.ForgeUI.controlsEnabled) return;
    window.ForgeUI.controlsEnabled().then(on => {
      if (!!on === summaryWritable) return;
      summaryWritable = !!on;
      const cur = state.cache.get(state.key)?.data;
      if (cur) renderSummarySwitch(cur);
    });
  }
  function renderSummarySwitch(run) {
    const host = $('run-summaries'); if (!host) return;
    host.hidden = run.kind === 'solo' || !window.ForgePanel;      // a solo run has one task and no switch
    if (host.hidden) return;
    askWritable();
    const mode = summariesOn(run) ? 'on' : 'off', key = run.key;
    const shape = `${key}|${summaryWritable ? 'write' : 'read'}`;
    if (host.dataset.shape !== shape) {
      host.dataset.shape = shape;
      const kids = [el('span', 'Summaries:', 'plate')];
      if (summaryWritable) {
        kids.push(window.ForgePanel.summaryBank([['off', 'Off'], ['on', 'On']], mode,
          value => window.ForgePanel.changeSummaries(host.querySelector('.sum-msgs'), null, key, { input: value }, () => loadRun(key)),
          'Summaries for this run'));
      } else kids.push(el('span', undefined, 'sum-state'));
      kids.push(el('span', undefined, 'sum-model'));
      // The model they use (#163): a planned run never reads `forge config set summaries.model` again, so this sets
      // the run's own (`forge control set summaries-model`); the CLI refuses `on` while the run has none.
      if (summaryWritable) kids.push(summaryModelForm(host, key));
      kids.push(el('div', undefined, 'sum-msgs'));
      host.replaceChildren(...kids);
    }
    for (const b of host.querySelectorAll('.sum-bank button')) b.setAttribute('aria-pressed', String(b.dataset.value === mode));
    const word = host.querySelector('.sum-state');
    if (word) word.textContent = mode;
    const model = run.summaries && run.summaries.model;
    host.querySelector('.sum-model').replaceChildren(...(model ? [window.ForgeIcons.modelPlate(model)]
      : mode === 'on' ? [] : [el('span', 'no model set', 'muted')]));
    const field = host.querySelector('.sum-model-form input');
    if (field && document.activeElement !== field) field.placeholder = model ? 'change model' : 'model, e.g. haiku:low';
  }
  function summaryModelForm(host, key) {
    const form = el('form', undefined, 'sum-model-form');
    const field = el('input'); field.type = 'text'; field.spellcheck = false; field.autocomplete = 'off';
    field.setAttribute('aria-label', 'Summaries model for this run (a model spec)');
    const go = el('button', 'Set model'); go.type = 'submit';
    form.append(field, go);
    form.addEventListener('submit', e => {
      e.preventDefault();
      window.ForgePanel.changeSummaries(host.querySelector('.sum-msgs'), null, key, { key: 'summaries-model', input: field.value },
        res => { if (res && res.ok) field.value = ''; loadRun(key); });
    });
    return form;
  }
  function renderInspector(run) {
    const host = $('inspector'); if (!host || !window.ForgePanel) return;
    const sel = state.sel || (run.kind === 'solo' ? { kind: 'task', id: list(run.tasks)[0]?.id } : null);
    preserve(host, () => {
      window.ForgePanel.render(host, {
        run, sel, now: now(),
        fetchJSON: path => fetchJSON(path).then(r => r.data),
        rerender: () => { const r = state.cache.get(state.key)?.data; if (r) renderInspector(r); },
        refresh: () => loadRun(run.key),                    // a change made here shows at once, not at the next poll
        hash: s => hashFor(run.key, s), onSelect: s => select(s), diffHash: spec => diffHash(run.key, spec),
        convoHash: (s, event) => convoHash(run.key, s, event),
        // a split task's subtasks, drawn over it on the map; a node opens its own task in the sub-plan's run
        onSubtasks: (id, nodes) => { if (state.stage && state.stage.setSubtasks) state.stage.setSubtasks(id, nodes); },
        nodeHash: n => hashFor(n.run, { kind: 'task', id: n.task }),
      });
      scoped(host, run.key + ':');
    });
  }
  function render2d(run) {
    const host = $('graph2d'); if (!host) return;
    const show2d = !use3d() || !state.stage;
    host.hidden = !show2d;
    if (!show2d) { host.replaceChildren(); return; }
    preserve(host, () => {
      const r = atReplay(run);
      try {
        if (state.stageMode === 'exec') window.ForgeGantt.render(host, run, { now: now(), onSelect: select, sel: state.sel, replay: state.replay, critical: state.overlay.critical ? RM.criticalPath(run, { now: now() }) : null, ghosts: state.overlay.ghosts });
        else window.ForgeGraph.render(host, r, { selected: state.sel && (state.sel.task || state.sel.id), onSelect: id => select({ kind: 'task', id }) });
      } catch (_) { host.replaceChildren(el('p', 'Graph unavailable. Select tasks in the table below.', 'muted')); }
    });
  }
  function renderStrip(run) {
    const host = $('strip'); if (!host) return;
    const show = state.mode === 'exec' && run.kind !== 'solo';
    host.hidden = !show;
    guard(host, () => { if (show) window.ForgeGantt.strip(host, run, { now: now(), replay: state.replay }); else host.replaceChildren(); });
  }
  // Files: which task touched which file, in the stage's place (the inspector stays beside it)
  function renderFiles(run) {
    const host = $('files-view'), view = $('run-view'); if (!host || !view) return;
    const open = state.mode === 'files' && !!window.ForgeFiles;
    view.classList.toggle('files-open', open); host.hidden = !open;
    if (!open) { host.filesSig = ''; forget(host); return; }
    const c = state.files.get(run.key);
    if (!c || c.updated !== run.updated) loadFiles(run);
    if (!c || !c.data) {
      host.filesSig = '';
      host.replaceChildren(el('p', c && c.error ? `Could not load the files (${c.error}).` : 'Reading which files each task touched…', c && c.error ? 'warn' : 'muted'));
      return;
    }
    const sig = JSON.stringify([c.at, state.sel]);
    if (host.filesSig === sig) return;                     // a poll that changed nothing here redraws nothing
    host.filesSig = sig;
    guard(host, () => keepOpen(host, () => window.ForgeFiles.render(host, c.data, { run, sel: state.sel, onSelectTask: id => select({ kind: 'task', id }),
      diffHref: (task, path) => diffHash(run.key, { kind: 'task', task, source: 'current', file: path }),
      prefs: state.filesPrefs, savePrefs: p => { state.filesPrefs = p; store.set('files', p); } })));
  }
  // every review's findings of the run, for the stage's marks: read again when the run changes
  function syncFindings(run) {
    const key = run.key, c = state.findings.get(key) || {};
    if (c.data && state.stage) state.stage.setFindings(c.data);
    if (c.updated === run.updated || c.pending === run.updated) return;
    c.pending = run.updated; state.findings.set(key, c);
    fetchJSON(`/api/runs/${encodeURIComponent(key)}/findings`).then(r => { c.data = r.data; }, () => {})
      .finally(() => { c.updated = c.pending; c.pending = null; if (state.key === key && state.stage && c.data) state.stage.setFindings(c.data); });
  }
  function loadFiles(run) {
    const key = run.key, updated = run.updated, c = state.files.get(key) || {};
    if (c.pending === updated) return;
    c.pending = updated; state.files.set(key, c);
    fetchJSON(`/api/runs/${encodeURIComponent(key)}/files`).then(r => { c.data = r.data; c.error = null; c.at = Date.now(); }, e => { c.error = e.message; })
      .finally(() => { c.updated = updated; c.pending = null; const cur = state.cache.get(state.key)?.data; if (cur && cur.key === key) renderFiles(cur); });
  }
  // the diff viewer, or an execution's conversation, takes the stage's place while it is open
  function renderDiff(run) {
    const host = $('diff-view'), view = $('run-view'); if (!host || !view) return;
    const kind = state.convo && window.ForgeConvo ? 'convo' : state.diff && window.ForgeDiff ? 'diff' : null;
    view.classList.toggle('diff-open', !!kind); host.hidden = !kind;
    // What was held for the view being left would draw it over what replaced it.
    if (host.dataset.kind !== (kind || '')) { forget(host); host.replaceChildren(); host.diffSig = ''; host.convoFrame = null; host.dataset.kind = kind || ''; }
    if (!kind) return;
    const rerender = () => { const r = state.cache.get(state.key)?.data; if (r) renderDiff(r); };
    if (kind === 'convo') {
      const sel = state.sel, task = sel.task ? list(run.tasks).find(t => t.id === sel.task) : run.kind === 'solo' ? list(run.tasks)[0] : null;
      const brief = list(task && task.executions).find(e => e.id === state.convo.exec) || null;
      window.ForgeConvo.render(host, { run, spec: { task: task ? task.id : null, exec: state.convo.exec }, brief, live: !SNAP, focus: state.convo.event,
        fetchJSON: path => fetchJSON(path).then(r => r.data), rerender, diffHash: spec => diffHash(run.key, spec), closeHref: hashFor(run.key, state.sel) });
      return;
    }
    const spec = state.diff;                               // this draw's, whenever a hold lets it run
    guard(host, () => keepOpen(host, () => window.ForgeDiff.render(host, { run, spec, fetchJSON: path => fetchJSON(path).then(r => r.data), rerender,
      href: spec => diffHash(run.key, spec), closeHref: hashFor(run.key, state.sel) })));
  }
  function renderRunBody(run) {
    renderDiff(run);
    syncToggles();
    syncReplay(run);
    placeStage($('stage-slot'));
    if (use3d() && state.stage) { state.stage.showRun(run, { mode: state.stageMode, sel: state.sel }); syncFindings(run); }
    render2d(run);
    renderStrip(run);
    renderFiles(run);
    renderInspector(run);
  }
  function renderRun(run) {
    const main = $('main');
    if (main.dataset.view !== 'run' || main.dataset.run !== run.key) {
      stopPlay(); state.replay = null;
      if (state.stage) state.stage.setReplay(null);
      setView(main, 'run'); main.dataset.run = run.key;
      main.replaceChildren();
      const view = el('section', undefined, 'run-view'); view.id = 'run-view'; main.append(view);
      const head = el('section', undefined, 'run-header'); head.id = 'run-head'; head.dataset.overlay = '';
      head.append(el('div', undefined, 'run-head-body')); view.append(head);
      toolbar(head);
      // what floats below the header (the 2D views) starts under it, however many rows it wraps to
      if (window.ResizeObserver) new ResizeObserver(() => document.body.style.setProperty('--head-h', head.offsetHeight + 'px')).observe(head);
      const row = el('div', undefined, 'stage-row');
      const col = el('div', undefined, 'stage-col');
      const slot = el('div', undefined, 'stage-slot'); slot.id = 'stage-slot';
      const g2 = el('div', undefined, 'graph'); g2.id = 'graph2d'; g2.dataset.scroll = 'graph';
      const files = el('div', undefined, 'files-view'); files.id = 'files-view'; files.hidden = true;
      col.append(slot, g2, files);
      const module = el('aside', undefined, 'module insp-module'); module.setAttribute('aria-label', 'Inspector'); module.dataset.overlay = '';
      const insp = el('div', undefined, 'inspector'); insp.id = 'inspector'; insp.tabIndex = -1;
      module.append(Shell.head('insp', 'Inspector'), insp, Shell.splitter('insp'));
      row.append(col, module); view.append(row);
      const strip = el('div', undefined, 'strip-wrap'); strip.id = 'strip'; view.append(strip);
      const diff = el('section', undefined, 'diff-view'); diff.id = 'diff-view'; diff.hidden = true; diff.tabIndex = -1; view.append(diff);
      const box = el('section', undefined, 'module tasks-module'); box.setAttribute('aria-label', 'Tasks'); box.dataset.overlay = '';
      const questions = el('div', undefined, 'run-questions'); questions.id = 'run-questions'; questions.hidden = true;   // open brief questions (#135)
      questions.setAttribute('aria-label', 'Open questions');
      const switchRow = el('div', undefined, 'tasks-switch'); switchRow.id = 'run-summaries'; switchRow.hidden = true;   // the summaries switch (#133 B)
      const tasks = el('div', undefined, 'run-tasks'); tasks.id = 'run-tasks';
      box.append(Shell.head('tasks', 'Tasks', ''), questions, switchRow, tasks, Shell.splitter('tasks'));
      view.append(box);
      // After the tasks module. Hidden until the run has groups, so a run without them lays out as before.
      const groups = el('section', undefined, 'module groups-module');
      groups.id = 'run-groups'; groups.hidden = true; groups.setAttribute('aria-label', 'Groups');
      view.append(groups);
      view.style.setProperty('--groups-h', '0px');
      // A width change (the side panels, the window) can rewrap the rows; republish the height then.
      if (window.ResizeObserver) new ResizeObserver(() => syncGroupsHeight(groups, view)).observe(groups);
    }
    document.body.classList.toggle('no-tasks', run.kind === 'solo');
    ensureStage();
    renderHeader(run);
    renderRunBody(run);
    renderSummarySwitch(run);
    renderQuestions(run);
    renderTable(run);
    renderGroups(run);
    announce(run);
  }
  // The groups block. Nothing in the host, and the run grid unchanged, when summary() returns null.
  // --groups-h is the block's border box, so the immersive strip and stage padding sit above it.
  function syncGroupsHeight(host, view) {
    if (!host || !view) return;
    const shown = !host.hidden && host.getClientRects().length > 0;
    const next = (shown ? host.getBoundingClientRect().height : 0) + 'px';
    if (view.style.getPropertyValue('--groups-h') !== next) view.style.setProperty('--groups-h', next);
  }
  function renderGroups(run) {
    const host = $('run-groups'), view = $('run-view');
    if (!host || !view) return;
    const block = window.ForgeGroups && window.ForgeGroups.summary(run, {
      groupHref: id => hashFor(run.key, { kind: 'group', id }),
      taskHref: id => hashFor(run.key, { kind: 'task', id }),
    });
    host.hidden = !block;
    view.classList.toggle('has-groups', !!block);
    if (!block) { host.replaceChildren(); syncGroupsHeight(host, view); return; }
    preserve(host, () => { host.append(block); syncGroupsHeight(host, view); });
  }
  // #/runs/<key>/group/<gid>. The run stays cached; the group payload is fetched by the view.
  function renderGroup() {
    const main = $('main'), gid = state.groupId, run = state.cache.get(state.key)?.data;
    if (main.dataset.view !== 'group' || main.dataset.run !== state.key || main.dataset.group !== gid) {
      setView(main, 'group'); main.dataset.run = state.key; main.dataset.group = gid;
      main.replaceChildren();
      const view = el('section', undefined, 'group-view'); view.id = 'group-view'; main.append(view);
    }
    const host = $('group-view');
    if (!window.ForgeGroups) { host.replaceChildren(el('p', 'Groups are not available in this page.', 'empty')); return; }
    if (run) { host.dataset.run = state.key; host.dataset.group = gid; }
    window.ForgeGroups.render(host, {
      key: state.key, gid, run, plan: run && run.path, back: '#/runs/' + encodeURIComponent(state.key),
      taskHref: id => hashFor(state.key, { kind: 'task', id }),
      transcriptHref: execution => execution && execution.id ? convoHash(state.key, { kind: 'execution', exec: execution.id }) : null,
      fetchJSON: path => fetchJSON(path).then(r => r.data),
    });
  }
  // Open brief questions (#135), flagged first and then by the schedule projection, plus proposals (#136).
  // Hidden with the tasks module when that panel is folded, and hidden entirely when brief is off or there
  // is nothing to show. A proposal keeps the host open after every question is answered.
  function renderQuestions(run) {
    const host = $('run-questions');
    if (!host) return;
    const show = run.kind !== 'solo' && run.brief && window.ForgeBrief;
    const open = show ? window.ForgeBrief.openQuestions(run) : [];
    const proposals = show ? list(run.proposals).filter(item => item && typeof item === 'object') : [];
    if (!open.length && !proposals.length) {
      host.hidden = true;
      host.replaceChildren();
      delete host.dataset.proposals;
      return;
    }
    host.hidden = false;
    host.setAttribute('aria-label', proposals.length ? 'Questions and proposals' : 'Open questions');
    const clock = now();
    const projections = RM.projectSchedule(run, { now: clock });
    preserve(host, () => window.ForgeBrief.renderList(host, {
      run, projections, now: clock,
      href: id => hashFor(run.key, { kind: 'task', id }),
      refresh: () => loadRun(run.key),
    }));
  }
  function renderMain() {
    document.body.classList.toggle('cloud-mode', !!state.cloud);
    if (!state.key) document.body.classList.remove('no-tasks');
    if (state.cloud) { renderCloud(); return; }
    if (state.models) { renderModels(); return; }
    if (state.settings) { renderSettings(); return; }
    if (state.worktrees) { renderWorktrees(); return; }
    if (state.disk) { renderDisk(); return; }
    if (state.skills) { renderSkills(); return; }
    if (state.agents) { renderAgents(); return; }
    if (state.projects) { renderProjects(); return; }
    if (state.key && state.findingsPage) { renderFindings(); return; }
    if (state.key && state.groupId) { renderGroup(); return; }
    if (!state.key) { renderMap(); return; }
    const cached = state.cache.get(state.key);
    if (cached) renderRun(cached.data);
  }
  // A polite summary of what changed since the last poll, for screen readers.
  function announce(run) {
    const prev = state.lastStatuses.get(run.key), cur = new Map(list(run.tasks).map(t => [t.id, t.status]));
    state.lastStatuses.set(run.key, cur);
    if (!prev || Date.now() - state.announced < 10000) return;
    const word = s => { const label = RM.statusLabel(s); return label === String(s) ? String(s).toLowerCase() : label; };
    const changes = [...cur].filter(([id, s]) => prev.has(id) && prev.get(id) !== s).map(([id, s]) => `${id} ${word(prev.get(id))} → ${word(s)}`);
    if (!changes.length) return;
    state.announced = Date.now();
    $('live').textContent = changes.slice(0, 5).join('; ');
  }

  /* ---------- data ---------- */
  async function fetchJSON(path) {
    if (SNAP) {
      const data = SNAP.api[path];
      if (data === undefined) { const error = new Error('not in this export'); error.status = 404; error.snapshot = true; throw error; }
      return { text: JSON.stringify(data), data };
    }
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    const text = await response.text();
    return { text, data: JSON.parse(text) };
  }
  // Coalesce polling and navigation requests for the same resource.
  function request(path, consume, label, onError) {
    if (state.pending.has(path)) return state.pending.get(path);
    const pending = fetchJSON(path).then(result => {
      consume(result);
      state.errors.delete(path);
    }).catch(error => {
      if (currentResource(path)) {
        state.errors.set(path, `${label}: ${error.message}. Any last good data is kept. Refresh retries while enabled and this tab is visible.`);
        onError?.(error);
      }
    }).finally(() => { state.pending.delete(path); renderErrors(); });
    state.pending.set(path, pending);
    return pending;
  }
  function loadList() {
    return request('/api/runs', result => {
      if (result.text === state.listText) return;
      state.runs = list(result.data.runs);
      state.listText = result.text; state.listLoaded = true;
      if (window.ForgeNotify) window.ForgeNotify.observe(state.runs);
      renderList();
      if (state.cloud) renderCloud();
      else if (state.settings) state.settingsView?.poll();       // the picker follows the run list; the page stays
      else if (state.projects) state.projectsView?.poll();
      else if (!state.key && !state.models && !state.worktrees && !state.disk && !state.skills && !state.agents) renderMap({ rebuildBar: $('map-filters') ? !$('map-filters').contains(document.activeElement) : true });
    }, 'Could not refresh runs');
  }
  function loadRun(key) {
    return request('/api/runs/' + encodeURIComponent(key), result => {
      const changed = state.cache.get(key)?.text !== result.text;
      state.cache.set(key, result);
      if (state.key === key && changed && !state.findingsPage) {
        if (state.groupId) renderGroup(); else renderRun(result.data);
      }
    }, 'Could not refresh run', error => {
      if (state.key !== key || state.cache.has(key) || state.findingsPage) return;
      if (state.groupId) {
        if (error.status === 404) state.errors.delete('/api/runs/' + encodeURIComponent(key));
        const host = $('group-view');
        if (host) host.replaceChildren(el('p', error.status === 404
          ? 'Waiting for this run to appear… checking again while this tab is visible. If its directory was removed, pick another run.'
          : 'Could not load this run. Select another run, or leave refresh enabled to retry.', 'empty'));
        return;
      }
      if (error.status === 404) state.errors.delete('/api/runs/' + encodeURIComponent(key));
      setView($('main'), 'waiting');
      $('main').replaceChildren(el('p', error.status === 404 ?
        'Waiting for this run to appear… checking again while this tab is visible. If its directory was removed, pick another run.' :
        'Could not load this run. Select another run, or leave refresh enabled to retry.', 'empty'));
    });
  }
  function navigate() {
    let parsed = { key: null, sel: null };
    try { parsed = parseHash(location.hash); } catch (_) { /* invalid escapes fall back to the map */ }
    if (SNAP && parsed.key !== SNAP.meta.key) {               // an export shows its one run
      history.replaceState(null, '', '#/runs/' + encodeURIComponent(SNAP.meta.key));
      parsed = parseHash(location.hash);
    }
    const leavingGroup = !!state.groupId && state.groupId !== (parsed.group || null);
    const keyChanged = parsed.key !== state.key || (!!state.findingsPage && !parsed.findings) || leavingGroup;   // findings and the group page replace the run's DOM
    state.key = parsed.key;
    const selWas = JSON.stringify(state.sel || null);
    state.sel = parsed.sel;
    // a selection is read in the inspector, so choosing one opens it
    if (state.sel && JSON.stringify(state.sel) !== selWas && document.body.dataset.insp !== 'open') Shell.toggle('insp', true);
    const diffWas = JSON.stringify(state.diff || null), convoWas = JSON.stringify(state.convo || null);
    state.diff = parsed.diff || null;
    state.convo = parsed.convo || null;
    state.cloud = parsed.cloud || null;
    state.models = !!parsed.models;
    state.settings = !!parsed.settings && !!window.ForgeSettings && !SNAP;
    state.worktrees = parsed.worktrees && window.ForgeWorktrees && !SNAP ? parsed.worktrees : null;
    state.disk = !!parsed.disk && !!window.ForgeStorage && !SNAP;
    state.skills = parsed.skills && window.ForgeSkills && !SNAP ? parsed.skills : null;
    state.agents = parsed.agents && window.ForgeAgents && !SNAP ? parsed.agents : null;
    state.projects = parsed.projects && window.ForgeProjects && !SNAP ? parsed.projects : null;
    if (parsed.key) state.lastKey = parsed.key;
    state.findingsPage = !!parsed.findings && !!window.ForgeFindings;
    state.groupId = parsed.group && window.ForgeGroups ? parsed.group : null;
    if (state.cloud && state.cloud.model) {                  // a model's runs: the cloud, filtered to it
      cloudFilter({ models: { aliases: [state.cloud.model], role: 'any' } });
      history.replaceState(null, '', '#/cloud'); state.cloud.model = null;
    }
    document.body.classList.toggle('cloud-mode', !!state.cloud);
    if (!state.key) document.body.classList.remove('no-tasks');
    for (const a of document.querySelectorAll('.topbar .top-link')) {
      const here = a.getAttribute('href') === (state.cloud ? '#/cloud' : state.models ? '#/models' : state.settings ? '#/settings' : state.worktrees ? '#/worktrees' : state.disk ? '#/disk' : state.skills ? '#/skills' : state.agents ? '#/agents' : state.projects ? '#/projects' : !state.key ? '#/' : null);
      if (here) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    renderErrors();
    markSelection();
    if (state.cloud) { renderCloud(); return; }
    if (state.models) { renderModels(); loadModels(); return; }
    if (state.settings) { renderSettings(); return; }
    if (state.worktrees) { renderWorktrees(); return; }
    if (state.disk) { renderDisk(); return; }
    if (state.skills) { renderSkills(); return; }
    if (state.agents) { renderAgents(); return; }
    if (state.projects) { renderProjects(); return; }
    if (state.key && state.findingsPage) { renderFindings(); return; }
    if (state.key && state.groupId) { renderGroup(); loadRun(state.key); return; }
    if (!state.key) { renderMap(); return; }
    const cached = state.cache.get(state.key);
    if (cached) {
      if (keyChanged) renderRun(cached.data);
      else { renderRunBody(cached.data); renderTable(cached.data); }
    } else { setView($('main'), 'loading'); $('main').replaceChildren(el('p', 'Loading run…', 'empty')); }
    loadRun(state.key);
    // a selection made on the stage keeps the keyboard there (← → walk the tasks); one made elsewhere moves it to the inspector
    if (state.diff || state.convo) {
      const opened = state.convo ? convoWas !== JSON.stringify(state.convo) :
        diffWas === 'null' || JSON.stringify({ ...JSON.parse(diffWas), file: null }) !== JSON.stringify({ ...state.diff, file: null });
      if (opened && $('diff-view')) { $('run-view').scrollIntoView({ block: 'start' }); $('diff-view').focus({ preventScroll: true }); }
    } else if (state.sel && !keyChanged && !stageHost.contains(document.activeElement)) $('inspector')?.focus({ preventScroll: true });
  }
  function busy() {
    if (state.key) {
      const run = state.cache.get(state.key)?.data;
      return !!run && (list(run.tasks).some(t => t.status === 'RUNNING') || (run.final_review && run.final_review.state === 'running')
        || (run.verification && run.verification.state === 'running'));
    }
    return state.runs.some(r => r.counts && r.counts.RUNNING);
  }
  const background = () => document.visibilityState !== 'visible' && !!window.ForgeNotify && window.ForgeNotify.background();
  function refresh() {
    if (state.paused || SNAP) return;
    if (document.visibilityState !== 'visible') { if (background()) loadList(); return; }   // only to notify
    loadList();
    if (state.key) loadRun(state.key);
    if (state.models) loadModels();
    if (state.settings) state.settingsView?.poll();
    for (const node of document.querySelectorAll('[data-epoch]')) { const t = relative(node.dataset.epoch); node.textContent = node.dataset.short !== undefined ? t.replace(/^updated /, '') : t; }
    if (window.ForgeChecks) window.ForgeChecks.tick(document, now());
  }
  // Poll faster while something runs, slower otherwise; never with refresh off, and a hidden tab only to notify.
  function schedule() {
    clearTimeout(state.timer);
    if (SNAP) return;                                       // an export never changes
    state.timer = setTimeout(() => { refresh(); schedule(); }, background() ? 30000 : busy() ? 2000 : 5000);
  }
  // the quick jump's commands: what the page can do from anywhere
  function commands() {
    const run = state.key && state.cache.get(state.key)?.data;
    const out = [
      { id: 'cmd:cloud', label: 'Open the run cloud', sub: 'every run in 3D, grouped by project', ids: ['cloud'], href: '#/cloud' },
      { id: 'cmd:map', label: 'Open the map of all runs', sub: 'the front page', ids: ['map', 'home'], href: '#/' },
      { id: 'cmd:models', label: 'Open the model leaderboard', sub: 'pass rates, retries, time and tokens per model', ids: ['models', 'leaderboard'], href: '#/models' },
      ...(window.ForgeProjects ? [{ id: 'cmd:projects', label: 'Open the projects', sub: 'each repository\'s runs, findings and memories', ids: ['projects', 'repos', 'memory', 'findings'], href: '#/projects' }] : []),
      ...(window.ForgeWorktrees ? [{ id: 'cmd:worktrees', label: 'Open the worktrees', sub: 'every worktree forge created, its state and the command that removes it', ids: ['worktrees', 'cleanup'], href: '#/worktrees' }] : []),
      ...(window.ForgeStorage ? [{ id: 'cmd:disk', label: 'Open the disk report', sub: 'what forge takes on disk and the command that takes each part back', ids: ['disk', 'space', 'du', 'compact', 'cleanup'], href: '#/disk' }] : []),
      ...(window.ForgeSkills ? [{ id: 'cmd:skills', label: 'Open the skills', sub: 'which agent harness loads each skill, updates, and the marketplace', ids: ['skills', 'marketplace', 'install'], href: '#/skills' }] : []),
      ...(window.ForgeAgents ? [{ id: 'cmd:agents', label: 'Open the agents', sub: 'the named sets of skills a task can run with', ids: ['agents', 'agent'], href: '#/agents' }] : []),
      ...(window.ForgeSettings ? [{ id: 'cmd:settings', label: 'Open the settings', sub: 'model registry, Jev, and the .forge files of a repository', ids: ['settings', 'config', 'verify', 'jev'], href: '#/settings' }] : []),
      { id: 'cmd:notify', label: 'Notifications', sub: 'what finished or failed, and browser notifications', ids: ['alerts', 'bell'], action: () => window.ForgeNotify && window.ForgeNotify.open() },
      { id: 'cmd:dim', label: state.dim === '3d' ? 'Switch to 2D' : 'Switch to 3D', sub: state.dim === '3d' ? 'graphs and charts, no WebGL' : 'loads three.js from cdn.jsdelivr.net', ids: ['2d', '3d'],
        action: () => { state.dim = state.dim === '3d' ? '2d' : '3d'; store.set('view', state.dim); if (state.dim === '3d') state.stageFailed = null; renderMain(); } },
      { id: 'cmd:refresh', label: state.paused ? 'Resume live refresh' : 'Pause live refresh', sub: 'polling of the runs', ids: ['refresh', 'pause'],
        action: () => { $('refresh').checked = state.paused; state.paused = !state.paused; refresh(); } },
    ];
    if (state.key && !SNAP && window.ForgeFindings) out.push({ id: 'cmd:findings', label: 'Open findings of this run…', sub: 'dismiss them or file them as GitHub issues', ids: ['findings', 'issues', 'dismiss'], href: '#/runs/' + encodeURIComponent(state.key) + '/findings' });
    if (run && !SNAP) out.push({ id: 'cmd:export', label: 'Export this run as one HTML file…', sub: 'to share; opens without forge-ui', ids: ['export', 'share'], action: () => exportDialog(run) });
    if (SNAP) return out.filter(c => c.id === 'cmd:dim').concat(run ? [{ id: 'cmd:mode', label: state.mode === 'plan' ? 'Show the execution' : 'Show the planned waves', sub: '', ids: ['exec', 'plan'], action: () => setMode(state.mode === 'plan' ? 'exec' : 'plan') }] : []);
    if (run && window.ForgeFiles) out.push({ id: 'cmd:files', label: 'Show which tasks touched which files', sub: 'the Files view of this run', ids: ['files', 'heatmap'], action: () => setMode('files') });
    if (run) out.push({ id: 'cmd:mode', label: state.mode === 'plan' ? 'Show the execution' : 'Show the planned waves', sub: run.goal ? String(run.goal).split('\n')[0] : '', ids: ['exec', 'plan'], action: () => setMode(state.mode === 'plan' ? 'exec' : 'plan') });
    return out;
  }
  function cloudFilter(filter) {
    const f = window.ForgeCloudModel.normFilter(filter);
    state.cloudPrefs = { ...state.cloudPrefs, filter: f }; store.set('cloud', state.cloudPrefs);
    if (state.cloud && state.cloudUI) state.cloudUI.setFilter(f);
    if (!state.cloud) location.hash = '#/cloud';
  }
  // what an export holds: chosen each time, private texts and paths off by default
  let exportDlg = null;
  function exportDialog(run) {
    if (!exportDlg) {
      exportDlg = el('dialog', undefined, 'export-dialog'); exportDlg.setAttribute('aria-label', 'Export this run');
      document.body.append(exportDlg);
      exportDlg.addEventListener('click', e => { if (e.target === exportDlg) exportDlg.close(); });
    }
    const d = exportDlg; d.replaceChildren();
    d.append(el('h2', 'Export this run as one HTML file'),
      el('p', 'The file opens in any browser without forge-ui: the run in 2D, and in 3D when it can reach cdn.jsdelivr.net. It holds the goal, task titles, statuses, models, timings, and each finding\'s headline.', 'muted'));
    const opt = (label, help, checked) => { const l = el('label', undefined, 'export-opt'), c = el('input'); c.type = 'checkbox'; c.checked = checked; const t = el('span'); t.append(el('strong', label), el('span', help, 'muted')); l.append(c, t); d.append(l); return c; };
    const texts = opt('Include prompts, diffs and reports', 'Prompts, reviewer reports, logs, finding details and diffs can contain code, secrets and private notes.', false);
    const hide = opt('Hide local paths', 'Paths on this machine are reduced to their last folder or file name.', true);
    const note = el('p', '', 'warn export-note');
    const go = el('a', 'Download', 'button primary'); go.setAttribute('download', '');
    const sync = () => {
      go.href = `/api/runs/${encodeURIComponent(run.key)}/export?texts=${texts.checked ? 1 : 0}&paths=${hide.checked ? 0 : 1}`;
      note.textContent = texts.checked ? 'Share this file only with people who may read this repository\'s code.' : '';
    };
    texts.addEventListener('change', sync); hide.addEventListener('change', sync); sync();
    const cancel = el('button', 'Cancel'); cancel.type = 'button'; cancel.addEventListener('click', () => d.close());
    go.addEventListener('click', () => setTimeout(() => d.close(), 300));
    const row = el('div', undefined, 'export-actions'); row.append(cancel, go);
    d.append(note, row);
    d.showModal(); go.focus();
  }
  function snapshotBanner() {
    const m = SNAP.meta, b = el('div', undefined, 'snapshot-banner'); b.setAttribute('role', 'note');
    const when = Number.isFinite(m.generated) ? new Date(m.generated * 1000).toLocaleString() : 'an unknown date';
    b.append(el('strong', 'Exported run'), document.createTextNode(` · from forge-ui ${m.app || ''} on ${when} · ${m.texts ? 'prompts, diffs and reports included' : 'prompts, diffs and reports left out'} · ${m.paths ? 'local paths shown' : 'local paths hidden'}${(m.omitted || []).length ? ` · ${m.omitted.length} large item${m.omitted.length === 1 ? '' : 's'} left out` : ''}`));
    document.querySelector('.topbar').after(b);
  }
  function init() {
    if (SNAP) { document.body.classList.add('snapshot'); snapshotBanner(); $('refresh').checked = false; }
    if (window.ForgeSearch) window.ForgeSearch.init({ runs: () => state.runs, commands, go: href => { location.hash = href; }, cloudFilter });
    if (window.ForgeNotify) window.ForgeNotify.init({ go: href => { location.hash = href; } });
    $('filter').addEventListener('input', event => { state.mapFilter.text = event.target.value; filterChanged(true); });
    $('run-sort').addEventListener('change', event => { state.runSort = event.target.value; store.set('run-sort', state.runSort); renderList(); });
    $('refresh').addEventListener('change', event => { state.paused = !event.target.checked; refresh(); });
    window.addEventListener('hashchange', navigate);
    if (Shell) Shell.onChange(() => { if (state.stage && !state.cloud) requestAnimationFrame(() => state.stage.reframe && state.stage.reframe()); });
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('resize', () => { const run = !state.cloud && state.cache.get(state.key)?.data; if (run && (!use3d() || !state.stage || state.stageMode === 'exec')) { render2d(run); renderStrip(run); } });
    loadList();
    navigate();
    schedule();
  }
  init();
  return { refresh, state };
})();
// window.ForgeUI is uikit.js's shared helpers; the page's own handles (state, refresh) join it, where the browser
// tests and ui/tools/readme_media.py read them.
window.ForgeUI = Object.assign(window.ForgeUI || {}, window.ForgeApp);
// #113: the version of the server answering, beside the logo. An export has no server, so no label; nor when it is unknown.
(function brandVersion() {
  const label = document.getElementById('brand-version');
  if (!label || !window.ForgeUI.get || document.getElementById('forge-snapshot')) return;
  window.ForgeUI.get('/api/health').then(res => {
    const version = res.ok && typeof res.data.version === 'string' ? res.data.version : '';
    if (!version) return;
    label.textContent = 'v' + version;
    label.title = typeof res.data.build === 'string' ? 'forge ' + version + ', build ' + res.data.build.slice(0, 12) : 'forge ' + version;
    label.hidden = false;
  });
})();
