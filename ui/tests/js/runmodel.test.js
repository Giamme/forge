'use strict';
// node --test ui/tests/js: the pure run model behind the 3D stage, the 2D views and the inspector.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const RM = require(path.join(__dirname, '..', '..', 'forge_ui', 'static', 'runmodel.js'));

const T0 = 1760600000;
const ex = (id, role, started, dur, extra = {}) => ({ id, role, started, ended: dur === null ? null : started + dur, duration_s: dur, state: dur === null ? 'running' : 'done', exit_code: dur === null ? null : 0, phases: { model: dur ? dur * 0.8 : 0 }, attempt: 1, ...extra });
function run(overrides = {}) {
  const tasks = [
    { id: 'reader', deps: [], files: ['ui/reader.py'], difficulty: 'high', wave: 1, status: 'MERGED', merged_at: T0 + 700, attempt: 2,
      attempts: [{ at: T0 + 300, attempt: 1, status: 'FAIL' }, { at: T0 + 690, attempt: 2, status: 'PASS' }],
      escalations: [{ at: T0 + 310, attempt: 1, from: 'luna', to: 'sol' }],
      executions: [ex('task-1', 'task', T0, 300, { attempt: 1 }), ex('dwarf-1', 'dwarf', T0 + 5, 200, { parent: 'task-1', attempt: 1 }), ex('qa-1', 'qa', T0 + 210, 80, { parent: 'task-1', attempt: 1, verdict: 'FAIL' }),
        ex('task-2', 'task', T0 + 320, 370, { attempt: 2 }), ex('dwarf-2', 'dwarf', T0 + 325, 250, { parent: 'task-2', attempt: 2 }), ex('qa-2', 'qa', T0 + 580, 100, { parent: 'task-2', attempt: 2, verdict: 'PASS' })],
      shadow: [] },
    { id: 'page', deps: [], files: ['ui/static/app.js'], difficulty: 'low', wave: 1, status: 'MERGED', merged_at: T0 + 260, attempt: 1,
      attempts: [{ at: T0 + 250, attempt: 1, status: 'PASS' }], escalations: [],
      executions: [ex('task-3', 'task', T0 + 10, 240), ex('dwarf-3', 'dwarf', T0 + 12, 150, { parent: 'task-3' }), ex('qa-3', 'qa', T0 + 170, 70, { parent: 'task-3', verdict: 'PASS' })],
      shadow: [{ attempt: 1, k: 0, spec: 'opus', verdict: 'FAIL', agreement: 'disagree', status: 'done' }] },
    { id: 'graph', deps: ['page'], files: ['ui/static/graph.js'], difficulty: 'medium', wave: 2, status: 'RUNNING', attempt: 1, attempts: [], escalations: [],
      executions: [ex('task-4', 'task', T0 + 270, null), ex('dwarf-4', 'dwarf', T0 + 272, 100, { parent: 'task-4' }), ex('qa-4', 'qa', T0 + 380, null, { parent: 'task-4', phase: 'model' })], shadow: [] },
    { id: 'server', deps: ['graph', 'reader'], files: ['ui/server.py'], difficulty: 'medium', wave: 3, status: 'PENDING', attempts: [], escalations: [], executions: [], shadow: [] },
    { id: 'docs', deps: ['reader'], files: ['ui/README.md'], difficulty: 'low', wave: null, status: 'PENDING', attempts: [], escalations: [], executions: [], shadow: [] },
  ];
  return { key: 'abc123def456', kind: 'plan', run_id: 'r1', tasks, waves: [['reader', 'page'], ['graph'], ['server']],
    settings: { max_parallel: 2 }, timeline: { started: T0, verifications: [] }, final_reviews: [], final_review: null, verification: null, ...overrides };
}

test('plate keeps archivision layout: districts per layer, blocks inside, plate at least 900 wide', () => {
  const P = RM.planModel(run());
  assert.ok(P.px >= 900);
  assert.deepEqual(P.districts.map(d => d.layer), ['w1', 'w2', 'w3', 'finish']);
  for (const m of P.modules) assert.equal(P.place[m.id].length, 5, m.id);
  const [ax, ay, aw] = P.place['t:reader'], [bx, by] = P.place['t:page'];
  assert.ok(bx >= ax + aw, 'blocks in one district do not overlap');
  assert.equal(by, ay, 'a district is one row');
});

test('plan model: waves as districts, inferred column for a task without a wave, a finish line after them', () => {
  const P = RM.planModel(run());
  const layerOf = id => P.modules.find(m => m.id === id).layer;
  assert.equal(layerOf('t:reader'), 'w1');
  assert.equal(layerOf('t:server'), 'w3');
  assert.equal(layerOf('t:docs'), 'w2', 'docs follows reader, its deepest dependency');
  assert.deepEqual(P.modules.filter(m => m.kind === 'finish').map(m => m.id), ['f:integration', 'f:verification', 'f:final']);
  assert.ok(P.flows.some(f => f.from === 't:graph' && f.to === 't:server'));
  assert.ok(P.flows.some(f => f.from === 't:server' && f.to === 'f:integration'), 'sinks feed integration');
  assert.ok(!P.flows.some(f => f.from === 't:reader' && f.to === 'f:integration'), 'a task others depend on is not a sink');
  assert.equal(P.finish.final.status, 'NONE');
  assert.equal(P.finish.integration.merged, 2);
});

test('solo runs have no finish line', () => {
  const r = run({ kind: 'solo', tasks: [{ ...run().tasks[1], id: 'solo' }] });
  const P = RM.planModel(r);
  assert.equal(P.finish, null);
  assert.ok(!P.modules.some(m => m.kind === 'finish'));
});

test('task parts: one zone per attempt, dwarf → qa, an escalation labelled between attempts, shadow links', () => {
  const tp = RM.taskParts(run().tasks[0]);
  assert.deepEqual(tp.zones.map(z => z.name), ['Attempt 1', 'Attempt 2']);
  assert.ok(tp.links.some(l => l.kind === 'flow' && l.from === 'dwarf-1' && l.to === 'qa-1'));
  const esc = tp.links.find(l => l.kind === 'escalation');
  assert.ok(esc, 'escalation link');
  assert.equal(esc.label, 'luna → sol');
  assert.equal(esc.from, 'qa-1'); assert.equal(esc.to, 'dwarf-2');
  const page = RM.taskParts(run().tasks[1]);
  assert.ok(page.links.some(l => l.kind === 'shadow' && l.agree === 'disagree'));
  const pending = RM.taskParts(run().tasks[3]);
  assert.ok(pending.parts.every(p => p.planned));
});

test('projected schedule respects dependencies, capacity and file overlap', () => {
  const r = run();
  const proj = RM.projectSchedule(r, { now: T0 + 400, maxParallel: 2 });
  assert.ok(proj.graph.running, 'a running task keeps its slot');
  assert.ok(proj.docs.ghost && proj.docs.start >= T0 + 400, 'docs can start now: reader merged');
  assert.ok(proj.server.start >= proj.graph.end - 1e-6, 'server waits for graph');
  const one = RM.projectSchedule(r, { now: T0 + 400, maxParallel: 1 });
  assert.ok(one.docs.start >= one.graph.end - 1e-6, 'one slot: docs waits for the running graph');
  const busyAt = t => Object.values(one).filter(p => p.start !== null && p.start <= t && p.end > t).length;
  for (const p of Object.values(one)) if (p.start !== null) assert.ok(busyAt(p.start + .5) <= 1);
  // overlapping files never run together
  const r2 = run(); r2.tasks[4].files = ['ui/static/graph.js'];
  const p2 = RM.projectSchedule(r2, { now: T0 + 400, maxParallel: 3 });
  assert.ok(p2.docs.start >= p2.graph.end - 1e-6, 'docs waits for graph: same file');
  assert.equal(RM.overlap(['a/b'], ['a']), true);
  assert.equal(RM.overlap(['a/b'], ['a/bc']), false);
  assert.equal(RM.overlap(['.'], ['x']), true);
});

test('execution model: attempts on time in lanes, a running attempt grows to now, ghosts after', () => {
  const X = RM.execModel(run(), { now: T0 + 400 });
  const real = X.items.filter(i => !i.ghost);
  assert.equal(real.length, 4, 'two reader attempts, page, graph');
  const lanes = new Set(real.map(i => i.lane));
  assert.ok(lanes.size <= 2, 'never more lanes than overlap needs');
  const g = real.find(i => i.task === 'graph');
  assert.equal(g.status, 'RUNNING'); assert.equal(g.end, T0 + 400); assert.equal(g.role, 'qa');
  assert.ok(X.items.some(i => i.ghost && i.task === 'server'));
  const reader2 = real.find(i => i.id === 'task-2');
  assert.equal(reader2.status, 'MERGED');
  assert.deepEqual(reader2.segs.map(s => s.role), ['dwarf', 'qa']);
  for (const a of real) for (const b of real) if (a !== b && a.lane === b.lane) assert.ok(a.end <= b.start + 1 || b.end <= a.start + 1, 'no overlap within a lane');
});

test('critical path follows the dependency that finished last', () => {
  const cp = RM.criticalPath(run(), { now: T0 + 400 });
  assert.equal(cp.mode, 'exec');
  assert.deepEqual(cp.ids, ['reader']);
  const r = run(); r.tasks[3].status = 'MERGED'; r.tasks[3].merged_at = T0 + 1200;
  r.tasks[2].status = 'MERGED'; r.tasks[2].merged_at = T0 + 880;
  r.tasks[2].executions = r.tasks[2].executions.map(e => ({ ...e, state: 'done', exit_code: 0, ended: T0 + 870 }));
  r.tasks[3].executions = [ex('task-9', 'task', T0 + 900, 250)];
  const cp2 = RM.criticalPath(r, { now: T0 + 1300 });
  assert.deepEqual(cp2.ids, ['page', 'graph', 'server'], 'graph (merged at +880) finished after reader (+700)');
});

test('lineage: every task a task waits on and every task that waits on it, through any number of steps', () => {
  const L = id => { const l = RM.lineage(run(), id); return [[...l.ancestors].sort(), [...l.descendants].sort()]; };
  assert.deepEqual(L('graph'), [['page'], ['server']]);
  assert.deepEqual(L('server'), [['graph', 'page', 'reader'], []], 'through graph to page');
  assert.deepEqual(L('reader'), [[], ['docs', 'server']]);
  assert.deepEqual(L('nope'), [[], []]);
  const cyc = { tasks: [{ id: 'a', deps: ['b'] }, { id: 'b', deps: ['a'] }, { id: 'c', deps: ['gone'] }] };
  assert.deepEqual([...RM.lineage(cyc, 'a').ancestors], ['b'], 'a cycle ends the walk');
  assert.deepEqual([...RM.lineage(cyc, 'c').ancestors], [], 'a dependency on no task is not a task');
});

test('stateAt rebuilds statuses at any moment', () => {
  const r = run();
  let s = RM.stateAt(r, T0 + 100);
  assert.equal(s.tasks.reader.status, 'RUNNING'); assert.equal(s.tasks.reader.role, 'dwarf');
  assert.equal(s.tasks.server.status, 'PENDING');
  s = RM.stateAt(r, T0 + 305);
  assert.equal(s.tasks.reader.status, 'FAIL');
  s = RM.stateAt(r, T0 + 800);
  assert.equal(s.tasks.reader.status, 'MERGED'); assert.equal(s.tasks.page.status, 'MERGED');
  assert.equal(s.tasks.graph.status, 'RUNNING');
  assert.equal(s.final, 'NONE');
});

test('concurrency counts attempts and model calls against the limit', () => {
  const c = RM.concurrency(run(), { now: T0 + 400 });
  assert.equal(c.cap, 2);
  assert.equal(c.peak, 2);
  const calls = RM.concurrency({ tasks: [{ id: 'a', executions: [ex('d1', 'dwarf', T0, 100)] }, { id: 'b', executions: [ex('d2', 'dwarf', T0 + 10, 100)] }] });
  assert.equal(calls.peak, 2, 'model calls count without a task record');
  assert.ok(c.series.every(p => p.task >= 0 && p.dwarf >= 0 && p.qa >= 0));
});

test('filters dim but keep: the atlas holds every shown run, flagged by match', () => {
  const now = T0 + 1000;
  const runs = [
    { key: 'a', repo: '/r/one', goal: 'make reader', updated: now - 10, counts: { RUNNING: 1, MERGED: 2 }, kind: 'plan', models: ['sol:xhigh'], task_statuses: [{ id: 'x', status: 'RUNNING' }] },
    { key: 'b', repo: '/r/two', goal: 'docs', updated: now - 20, counts: { MERGED: 3 }, kind: 'plan', models: ['opus'], task_statuses: [] },
    { key: 'c', repo: '/r/one', goal: 'old', updated: now - 40 * 86400, counts: { FAIL: 1 }, kind: 'solo', models: [] },
  ];
  const A = RM.atlasModel(runs, { state: 'live' }, { now, floor: 1 });
  assert.deepEqual(A.modules.map(m => [m.id, m.match]), [['a', true], ['b', false]]);
  assert.equal(A.hidden, 1, 'the old run is hidden by default');
  assert.equal(RM.atlasModel(runs, {}, { now, showAll: true }).modules.length, 3);
  assert.deepEqual(A.layers.map(l => l.name), ['one', 'two']);
  assert.equal(RM.matchRun(runs[1], { model: 'opus' }, now), true);
  assert.equal(RM.matchRun(runs[1], { text: 'READER' }, now), false);
  assert.equal(RM.runState(runs[0]), 'live'); assert.equal(RM.runState(runs[1]), 'done'); assert.equal(RM.runState(runs[2]), 'failed');
});

test('structure key ignores statuses and times', () => {
  const a = run(), b = run();
  b.tasks[2].status = 'MERGED'; b.tasks[2].executions[0].ended = T0 + 999;
  assert.equal(RM.structureKey(a), RM.structureKey(b));
  b.tasks.push({ id: 'new', deps: [] });
  assert.notEqual(RM.structureKey(a), RM.structureKey(b));
});

test('empty and odd runs never throw', () => {
  for (const r of [{}, { tasks: null }, { tasks: [{ id: 'x' }] }, { kind: 'solo', tasks: [] }]) {
    RM.planModel(r); RM.execModel(r, { now: T0 }); RM.criticalPath(r); RM.concurrency(r); RM.stateAt(r, T0); RM.projectSchedule(r, { now: T0 });
    RM.taskParts((r.tasks || [])[0]); RM.timeRange(r, T0);
  }
  assert.equal(RM.fmtDur(3725), '1h02m'); assert.equal(RM.fmtDur(65), '1m05s'); assert.equal(RM.fmtDur(null), '—');
});

test('integration runs only while a task does; a finished run with an unmerged task is blocked', () => {
  const integration = statuses => RM.finishState({ tasks: statuses.map((status, i) => ({ id: 't' + i, status })) }).integration.status;
  assert.equal(integration(['MERGED', 'MERGED', 'FAIL']), 'BLOCKED');
  assert.equal(integration(['MERGED', 'RUNNING']), 'RUNNING');
  assert.equal(integration(['MERGED', 'MERGED']), 'MERGED');
  assert.equal(integration(['MERGED', 'PENDING']), 'PENDING');
  const r = run(); r.tasks[2].status = 'FAIL'; r.tasks[3].status = 'BLOCKED'; r.tasks[4].status = 'MERGED';
  assert.equal(RM.finishState(r).integration.status, 'BLOCKED');
});

test('a shadow review without shadow.status still runs; a timed-out one is not running', () => {
  const shadow = s => RM.taskParts({ shadow: [{ attempt: 1, k: 0, ...s }] }).parts.find(p => p.kind === 'shadow').status;
  assert.equal(shadow({ status: null }), 'RUNNING');
  assert.equal(shadow({ status: 'timeout' }), 'TIMEOUT');
  assert.equal(shadow({ status: 'error' }), 'ERROR');
  assert.equal(shadow({ status: 'done', verdict: 'PASS' }), 'PASS');
});

test('the projection queues BLOCKED and INFRA tasks and merges a saved PASS first, as forge-schedule does', () => {
  const r = run();
  r.tasks[2].status = 'PASS';                            // graph passed and waits to be merged
  r.tasks[2].executions = r.tasks[2].executions.map(e => ({ ...e, state: 'done', exit_code: 0, ended: T0 + 500 }));
  r.tasks[3].status = 'BLOCKED';                         // server: blocked last time, its deps are done now
  r.tasks[4].status = 'INFRA';
  const p = RM.projectSchedule(r, { now: T0 + 600, maxParallel: 3 });
  assert.ok(p.server && p.server.ghost && p.server.start === T0 + 600, 'server starts now');
  assert.ok(p.docs && p.docs.ghost, 'an INFRA stop is dispatched again');
  assert.equal(p.graph, undefined, 'a PASS is merged, not run again');
});

test('a done final review the branch has moved past is OUTDATED, and it keeps its verdict', () => {
  const fr = { state: 'done', verdict: 'FAIL', outdated: true, tip: '3c4d5e6ffff', merged_since: ['page', 'reader'] };
  const F = RM.finishState(run({ final_review: fr, final_reviews: [fr] })).final;
  assert.equal(F.status, 'OUTDATED');
  assert.equal(F.verdict, 'FAIL');
  assert.equal(F.tip, '3c4d5e6ffff');
  assert.deepEqual(F.merged_since, ['page', 'reader']);
  assert.equal(RM.finalStatus(fr), 'OUTDATED');
  const current = { state: 'done', verdict: 'FAIL', outdated: false, tip: 'abc', merged_since: [] };
  assert.equal(RM.finishState(run({ final_review: current })).final.status, 'FAIL');
  const running = { state: 'running', verdict: null, outdated: true, tip: null, merged_since: [] };
  const live = RM.finishState(run({ final_review: running })).final;
  assert.equal(live.status, 'RUNNING');
  assert.equal(live.verdict, null);
  assert.equal(live.tip, null);
  assert.deepEqual(live.merged_since, []);
  assert.equal(RM.reviewSinceLine({ verdict: 'FAIL', tip: '3c4d5e6ffff', merged_since: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }),
    'FAIL at 3c4d5e6; 7 tasks merged since: a, b, c, d, e +2 more');
  assert.equal(RM.reviewSinceLine({ verdict: 'FAIL', tip: 'abc', merged_since: ['page'] }), 'FAIL at abc; 1 task merged since: page');
  assert.equal(RM.reviewSinceLine(fr), 'FAIL at 3c4d5e6; 2 tasks merged since: page, reader');
});

test('replay shows OUTDATED only from the merge that made the review stale, and the present matches finishState', () => {
  const at = T0 + 1000, ended = at + 100, mergeB = at + 400;
  const present = mergeB + 50;
  const fr = { state: 'done', verdict: 'FAIL', outdated: true, at, started: at, ended, tip: 'abcdef123456', merged_since: ['b'] };
  const r = run({ final_review: fr, final_reviews: [fr], integration: { merged: [{ id: 'a', at: at - 20 }, { id: 'b', at: mergeB }] } });
  assert.equal(RM.stateAt(r, ended - 1).final, 'RUNNING');
  assert.equal(RM.stateAt(r, ended).final, 'FAIL');
  assert.equal(RM.stateAt(r, mergeB - 1).final, 'FAIL');
  assert.equal(RM.stateAt(r, mergeB).final, 'OUTDATED');
  assert.equal(RM.stateAt(r, present).final, 'OUTDATED');
  assert.equal(RM.stateAt(r, present).final, RM.finishState(r).final.status);
  const range = RM.timeRange(r, null);
  assert.ok(range.end >= mergeB, 'scrubbing can reach the merge that stales the review');
  assert.equal(RM.stateAt(r, range.end).final, RM.finishState(r).final.status);

  // The only later merge fell inside the review's starting second, so merged_since is empty.
  const frEmpty = { state: 'done', verdict: 'FAIL', outdated: true, at, started: at, ended: at + 0.2, tip: 'abc1234zz', merged_since: [] };
  const rEmpty = run({ final_review: frEmpty, final_reviews: [frEmpty], integration: { merged: [{ id: 'a', at: at + 0.5 }] } });
  assert.equal(RM.stateAt(rEmpty, at + 0.4).final, 'FAIL');
  assert.equal(RM.stateAt(rEmpty, at + 0.5).final, 'OUTDATED');
  assert.equal(RM.stateAt(rEmpty, at + 0.5).final, RM.finishState(rEmpty).final.status);
  const emptyRange = RM.timeRange(rEmpty, null);
  assert.ok(emptyRange.end >= at + 0.5);
  assert.equal(RM.stateAt(rEmpty, emptyRange.end).final, RM.finishState(rEmpty).final.status);

  // No merge time at all: OUTDATED at the review's end. A merge before `at` does not count.
  const frEnd = { state: 'done', verdict: 'FAIL', outdated: true, at, started: at, ended: at + 30, tip: 'abc', merged_since: [] };
  const rEnd = run({ final_review: frEnd, final_reviews: [frEnd], integration: { merged: [{ id: 'old', at: at - 5 }] } });
  assert.equal(RM.stateAt(rEnd, at + 29).final, 'RUNNING');
  assert.equal(RM.stateAt(rEnd, at + 30).final, 'OUTDATED');
  assert.equal(RM.stateAt(rEnd, at + 30).final, RM.finishState(rEnd).final.status);

  for (const outdated of [false, null]) {
    const frCurrent = { state: 'done', verdict: 'FAIL', outdated, at, started: at, ended, tip: 'abc', merged_since: [] };
    const rCurrent = run({ final_review: frCurrent, final_reviews: [frCurrent], integration: { merged: [{ id: 'b', at: mergeB }] } });
    assert.equal(RM.stateAt(rCurrent, mergeB - 1).final, 'FAIL');
    assert.equal(RM.stateAt(rCurrent, present).final, 'FAIL');
    assert.equal(RM.stateAt(rCurrent, present).final, RM.finishState(rCurrent).final.status);
    const currentRange = RM.timeRange(rCurrent, null);
    assert.ok(currentRange.end >= mergeB);
    assert.equal(RM.stateAt(rCurrent, currentRange.end).final, 'FAIL');
  }
});

test('the replay range reaches a merge that lands after the last execution', () => {
  // Review ends at 1100, the last execution at 1399, the merge that stales the review at 1400.
  // The slider used to stop at 1399, still FAIL, while the current view is OUTDATED.
  const reviewEnd = 1100, execEnded = 1399, mergeAt = 1400;
  const fr = { state: 'done', verdict: 'FAIL', outdated: true, at: 1000, started: 1000, ended: reviewEnd, tip: 'abcdef1', merged_since: ['b'] };
  const task = { id: 'b', status: 'MERGED', merged_at: mergeAt, deps: [], executions: [
    { id: 'task-b', role: 'task', started: 1200, ended: execEnded, state: 'done', attempt: 1 }] };
  const r = { tasks: [task], final_review: fr, final_reviews: [fr], integration: { merged: [{ id: 'b', at: mergeAt }] } };
  const range = RM.timeRange(r, null);
  assert.ok(range && range.end >= mergeAt);
  assert.equal(RM.stateAt(r, execEnded).final, 'FAIL');
  assert.equal(RM.stateAt(r, range.end).final, 'OUTDATED');
  assert.equal(RM.stateAt(r, range.end).final, RM.finishState(r).final.status);
  // Either record of the marker is enough. outdatedMoment reads integration.merged.
  const markerOnly = { ...r, tasks: [{ ...task, merged_at: null }] };
  const markerRange = RM.timeRange(markerOnly, null);
  assert.ok(markerRange.end >= mergeAt);
  assert.equal(RM.stateAt(markerOnly, execEnded).final, 'FAIL');
  assert.equal(RM.stateAt(markerOnly, markerRange.end).final, 'OUTDATED');
  const taskOnly = { ...r, integration: null };
  assert.ok(RM.timeRange(taskOnly, null).end >= mergeAt);
});

test('a merged task a human accepted displays as ACCEPTED; any other status stays itself', () => {
  assert.equal(RM.taskStatus({ status: 'MERGED', accepted: true }), 'ACCEPTED');
  assert.equal(RM.taskStatus({ status: 'MERGED', accepted: false }), 'MERGED');
  assert.equal(RM.taskStatus({ status: 'MERGED' }), 'MERGED');
  assert.equal(RM.taskStatus({ status: 'FAIL', accepted: true }), 'FAIL');
  assert.equal(RM.taskStatus({ status: 'RUNNING', accepted: true }), 'RUNNING');
  assert.equal(RM.taskStatus({ status: 'PENDING' }), 'PENDING');
});

test('the verdict column names what an acceptance was over and the graph draws no failure mark', () => {
  const over = (accepted_over, verdict) => RM.taskVerdict({ status: 'MERGED', accepted: true, accepted_over, verdict });
  assert.deepEqual(over('FAIL', 'FAIL'), { text: 'FAIL · accepted', status: 'accepted', mark: null });
  assert.deepEqual(over('UNKNOWN', 'FAIL'), { text: 'UNKNOWN · accepted', status: 'accepted', mark: null });
  assert.deepEqual(over(null, 'FAIL'), { text: 'accepted', status: 'accepted', mark: null });
  // a review that was not accepted still fails, and the 2D graph still draws its cross or tick
  assert.deepEqual(RM.taskVerdict({ status: 'MERGED', accepted: false, verdict: 'FAIL' }), { text: 'FAIL', status: 'fail', mark: 'FAIL' });
  assert.deepEqual(RM.taskVerdict({ status: 'MERGED', verdict: 'PASS' }), { text: 'PASS', status: 'pass', mark: 'PASS' });
  assert.deepEqual(RM.taskVerdict({ status: 'RUNNING', verdict: null }), { text: null, status: 'unknown', mark: null });
});

test('only the accepted attempt is ACCEPTED; earlier failures and the reviewer verdict stay', () => {
  const r = run();
  const reader = r.tasks[0];
  reader.accepted = true;
  reader.accepted_attempt = 2;
  reader.accepted_over = 'FAIL';
  reader.verdict = 'FAIL';
  reader.attempts[1].status = 'FAIL';
  reader.executions.find(e => e.id === 'qa-2').verdict = 'FAIL';
  const items = RM.execModel(r, { now: T0 + 800 }).items.filter(i => i.task === 'reader');
  assert.equal(items.find(i => i.attempt === 1).status, 'FAIL');
  assert.equal(items.find(i => i.attempt === 2).status, 'ACCEPTED');
  assert.equal(items.find(i => i.attempt === 2).segs.find(s => s.role === 'qa').status, 'FAIL');
  assert.equal(items.find(i => i.attempt === 2).segs.find(s => s.role === 'dwarf').status, 'PASS');
  const parts = RM.taskParts(reader);
  assert.equal(parts.parts.find(p => p.id === 'qa-1').status, 'FAIL');
  assert.equal(parts.parts.find(p => p.id === 'qa-2').status, 'FAIL');
  // no attempt number on the acceptance: the history is not relabelled
  const plain = run();
  plain.tasks[0].accepted = true;
  plain.tasks[0].accepted_attempt = null;
  assert.equal(RM.execModel(plain, { now: T0 + 800 }).items.find(i => i.id === 'task-2').status, 'MERGED');
  assert.equal(RM.attemptStatus({ status: 'FAIL', accepted: true, accepted_attempt: 1 }, 1, 'FAIL'), 'FAIL');
  // acceptance does not change the run's counts: reader is still one of the two MERGED tasks
  const before = RM.finishState(run());
  assert.equal(RM.finishState(r).integration.merged, before.integration.merged);
  assert.equal(RM.finishState(r).integration.status, before.integration.status);
});

test('an outdated review matches the OUTDATED filter, not its verdict', () => {
  const stale = { final_review: 'FAIL', final_review_outdated: true, verification_status: 'PASS' };
  assert.equal(RM.runReviewStatus(stale), 'OUTDATED');
  assert.equal(RM.matchRun(stale, { verdict: 'OUTDATED' }, T0), true);
  assert.equal(RM.matchRun(stale, { verdict: 'FAIL' }, T0), false);
  assert.equal(RM.matchRun(stale, { verdict: 'none' }, T0), false);
  const fresh = { final_review: 'FAIL', final_review_outdated: false };
  assert.equal(RM.runReviewStatus(fresh), 'FAIL');
  assert.equal(RM.matchRun(fresh, { verdict: 'FAIL' }, T0), true);
  assert.equal(RM.matchRun(fresh, { verdict: 'OUTDATED' }, T0), false);
  const verifyOnly = { final_review: null, final_review_outdated: null, verification_status: 'PASS' };
  assert.equal(RM.matchRun(verifyOnly, { verdict: 'PASS' }, T0), true);
  assert.equal(RM.matchRun(verifyOnly, { verdict: 'OUTDATED' }, T0), false);
});

test('a live execution model keeps its time axis while every block still fits', () => {
  const X1 = RM.execModel(run(), { now: T0 + 400 });
  const X2 = RM.execModel(run(), { now: T0 + 600, scale: { t0: X1.t0, t1: X1.t1 } });     // unscaled, this poll's axis would be longer
  assert.equal(X2.t1, X1.t1); assert.equal(X2.k, X1.k);
  const X3 = RM.execModel(run(), { now: X1.t1 + 10, scale: { t0: X1.t0, t1: X1.t1 } });
  assert.ok(X3.t1 > X1.t1, 'a block past the axis rescales it');
});

// the hours in which nothing ran
const H = 3600;
// a run of two tasks whose second ran the next day, after a night of nothing, and was merged by hand an hour later
function overnight() {
  const second = { id: 'later', deps: ['first'], status: 'MERGED', merged_at: T0 + 25 * H, attempt: 1, attempts: [], escalations: [], shadow: [], executions: [ex('task-2', 'task', T0 + 23 * H, 600)] };
  const first = { id: 'first', deps: [], status: 'MERGED', merged_at: T0 + 905, attempt: 1, attempts: [], escalations: [], shadow: [], executions: [ex('task-1', 'task', T0, 900), ex('dwarf-1', 'dwarf', T0 + 5, 700, { parent: 'task-1' })] };
  return run({ tasks: [first, second] });
}

test('the run clock runs as time does while anything ran, and folds a long stretch of nothing', () => {
  const c = RM.runClock(overnight());
  assert.deepEqual([c.start, c.end], [T0, T0 + 25 * H]);
  assert.equal(c.fold, 60, '4% of 1500 seconds worked');
  assert.deepEqual(c.folds.map(f => [f.from - T0, f.to - T0]), [[905, 23 * H], [23 * H + 600, 25 * H]]);
  assert.equal(c.total, 905 + 60 + 600 + 60);
  assert.deepEqual([0, 900, 905, 23 * H, 23 * H + 600, 25 * H].map(t => c.at(T0 + t)), [0, 900, 905, 965, 1565, 1625]);
  assert.equal(c.at(T0 + (905 + 23 * H) / 2), 935, 'the middle of a night is the middle of its fold');
  for (const at of [-30, 0, 400, 905, 930, 965, 1200, 1565, 1600, 1625, 1700]) assert.ok(Math.abs(c.at(c.time(at)) - at) < 1e-6, `there and back at ${at}`);
  assert.equal(c.time(1700), c.end + 75, 'after the last end it goes on as time does');
});

test('a pause is folded only when it is long, on its own and beside the work', () => {
  const two = gap => RM.clockOf([[T0, T0 + 600], [T0 + 600 + gap, T0 + 1200 + gap]]);
  assert.equal(two(300).folds.length, 0, 'five minutes are the pace of a run');
  assert.equal(two(301).folds.length, 1);
  const small = gap => RM.clockOf([[T0, T0 + 50], [T0 + 50 + gap, T0 + 100 + gap]]).folds.length;
  assert.deepEqual([small(60), small(92)], [0, 1], 'beside 100 seconds of work a minute and a half are half the chart');
  const days = RM.clockOf([[T0, T0 + 10 * H], [T0 + 10 * H + 40 * 60, T0 + 20 * H]]);
  assert.equal(days.folds.length, 0, '40 minutes in 20 hours of work are drawn as they are');
  assert.equal(days.total, 20 * H);
  assert.equal(RM.clockOf([]), null);
  assert.equal(RM.runClock({ tasks: [] }), null, 'nothing has started');
  assert.equal(RM.clockOf([[T0, T0 + 10], [T0 + 2, T0 + 5], [T0 + 400, T0 + 400]]).total, 11, 'one within another, and a moment alone');
});

test('a ruler names round times and the first moment after a fold', () => {
  const c = RM.runClock(overnight());
  const named = c.ticks(300, c.total).map(t => RM.fmtDur(t - T0));
  assert.deepEqual(named, ['0s', '5m00s', '10m00s', '23h00m', '23h05m', '25h00m'], 'no tick that touches the next fold (15m00s, 23h10m)');
  const plain = RM.clockOf([[T0, T0 + 1000]]);
  assert.deepEqual(plain.ticks(300, 1300).map(t => t - T0), [0, 300, 600, 900, 1200], 'the axis can go on after the last end');
  const short = RM.clockOf([[T0, T0 + 60], [T0 + 4500, T0 + 4600]]);
  assert.deepEqual(short.ticks(30, short.total).map(t => RM.fmtDur(t - T0)), ['0s', '30s', '1h15m', '1h16m'], 'no moment is named twice: after an hour there are no half minutes');
  assert.deepEqual(short.ticks(30, short.total, s => String(s)).map(t => t - T0), [0, 30, 4500, 4530, 4560, 4590]);
  const twice = RM.clockOf([[T0, T0 + 600], [T0 + 2 * H, T0 + 2 * H + 5], [T0 + 9 * H, T0 + 9 * H + 600]]);
  assert.deepEqual(twice.ticks(300, twice.total).map(t => RM.fmtDur(t - T0)), ['0s', '5m00s', '9h00m', '9h05m', '9h10m'], 'five seconds between two pauses have no room for a name');
});

test('the execution model folds a night, and keeps its axis while a run that was taken up again grows', () => {
  const r = overnight();
  const X = RM.execModel(r, { now: T0 + 30 * H });
  const [a, b] = X.items;
  assert.ok(Math.abs(b.x - (a.x + a.w) - 60 * X.k) < 1e-6, 'what ran the next day stands beside what ran before');
  assert.equal(X.folds.length, 1); assert.equal(X.folds[0].label, '22h45m'); assert.ok(Math.abs(X.folds[0].x + X.folds[0].w - b.x) < 1e-6);
  assert.ok(X.items.every(i => Math.abs(i.w - (i.end - i.start) * X.k) < 1e-6), 'work is as long as it took');
  assert.equal(X.t1, T0 + 23 * H + 600);
  assert.equal(X.span, X.at(X.t1));
  r.tasks[1] = { ...r.tasks[1], status: 'RUNNING', merged_at: null, executions: [ex('task-2', 'task', T0 + 23 * H, null)] };
  const L1 = RM.execModel(r, { now: T0 + 23 * H + 60 });
  const L2 = RM.execModel(r, { now: T0 + 23 * H + 300, scale: L1 });
  assert.deepEqual([L2.t1, L2.k, L2.fold, L2.folds], [L1.t1, L1.k, L1.fold, L1.folds]);
  assert.equal(L2.items.find(i => i.task === 'later').x, L1.items.find(i => i.task === 'later').x, 'nothing moves while it grows');
  assert.ok(L2.nowX > L1.nowX && L2.nowX <= L2.px);
});

test('a final review or a verification that runs now reaches to now', () => {
  const tasks = [{ id: 'a', deps: [], status: 'MERGED', merged_at: T0 + 100, executions: [ex('task-1', 'task', T0, 90)] }];
  const going = { name: 'final', state: 'running', at: T0 + 120, started: T0 + 120, ended: null, verdict: null };
  assert.equal(RM.timeRange(run({ tasks, final_reviews: [going] }), T0 + 400).end, T0 + 400);
  assert.equal(RM.runClock(run({ tasks, final_reviews: [going] }), { now: T0 + 400 }).total, 400);
  const checks = { started: T0, verifications: [ex('verification-1', 'verification', T0 + 120, null)] };
  assert.equal(RM.timeRange(run({ tasks, timeline: checks }), T0 + 300).end, T0 + 300);
});

// verification lanes and runs on the finish rows (#33)
const VEXEC = (started, dur, extra = {}) => ({ id: 'verification-1', role: 'verification', started, ended: dur === null ? null : started + dur,
  state: dur === null ? 'running' : 'done', exit_code: dur === null ? null : 1, ...extra });
const vlane = (name, state, runs, extra = {}) => ({ name, state, group: null, first: false, runs: runs.map(([kind, s, e, exit], i) =>
  ({ k: i + 1, kind, started: s === null ? null : T0 + s, ended: e === null ? null : T0 + e, exit })), ...extra });
function lanesRun(state, lanes) {
  return run({ timeline: { started: T0, verifications: [VEXEC(T0 + 800, state === 'running' ? null : 200)] },
    verification: { status: 'PASS', state, mode: 'lanes', runs: [], lanes } });
}

test('lanes mode: a finish row per lane, an item per run at its time, a running lane grows to now', () => {
  const r = lanesRun('running', [
    vlane('unit', 'flaky', [['initial', 810, 840, 1], ['rerun', 850, 870, 0]], { group: 'db', first: true }),
    vlane('e2e', 'running', [['initial', 810, null, null]])]);
  const X = RM.execModel(r, { now: T0 + 900 });
  assert.deepEqual(X.finishLanes.map(f => f.label), ['verify · unit', 'verify · e2e']);
  const v = X.extra.filter(e => e.kind === 'verification');
  assert.deepEqual(v.map(e => [e.id, e.lane, e.start - T0, e.end - T0, e.status, !!e.rerun]),
    [['vlane:unit:1', 'f0', 810, 840, 'FAIL', false], ['vlane:unit:2', 'f0', 850, 870, 'FLAKY', true],
     ['vlane:e2e:1', 'f1', 810, 900, 'RUNNING', false]]);
  assert.equal(v[0].title, 'verify · unit · run 1 · group db · runs first');
  assert.equal(v[1].title, 'verify · unit · rerun 1 · group db · runs first');
  assert.ok(!X.extra.some(e => e.id === 'verification-1'), 'the lanes stand for their execution');
});

test('single mode: runs back to back from the execution start, approximate; no runs is one box', () => {
  const runs = [{ n: 1, kind: 'initial', exit: 1, duration_s: 60, tree_changed: false }, { n: 2, kind: 'rerun', exit: 0, duration_s: 45, tree_changed: false }];
  const r = run({ timeline: { started: T0, verifications: [VEXEC(T0 + 800, 120, { exit_code: 0 })] },
    verification: { status: 'PASS', state: 'done', mode: 'single', runs, lanes: null } });
  const X = RM.execModel(r, { now: T0 + 1000 });
  assert.deepEqual(X.finishLanes.map(f => f.name), ['VERIFY']);
  assert.deepEqual(X.extra.map(e => [e.start - T0, e.end - T0, e.status, e.approx, !!e.rerun]), [[800, 860, 'FAIL', true, false], [860, 905, 'PASS', true, true]]);
  assert.match(X.extra[1].title, /approximate placement/);
  const box = RM.execModel(run({ timeline: { started: T0, verifications: [VEXEC(T0 + 800, 120, { exit_code: 0 })] },
    verification: { status: 'PASS', state: 'done', mode: 'single', runs: [], lanes: null } }), { now: T0 + 1000 }).extra;
  assert.deepEqual(box.map(e => [e.id, e.start - T0, e.end - T0, e.status, !!e.approx]), [['verification-1', 800, 920, 'PASS', false]]);
});

test('a run with no exit is UNKNOWN once ended and RUNNING while it runs, never FAIL', () => {
  const ended = lanesRun('done', [vlane('unit', 'interrupted', [['initial', 810, 830, null]])]);
  assert.equal(RM.execModel(ended, { now: T0 + 2000 }).extra[0].status, 'UNKNOWN');
  const going = lanesRun('running', [vlane('unit', 'running', [['initial', 810, null, null]])]);
  assert.equal(RM.execModel(going, { now: T0 + 900 }).extra[0].status, 'RUNNING');
  const single = run({ timeline: { started: T0, verifications: [VEXEC(T0 + 800, 100, { exit_code: null })] },
    verification: { status: null, state: 'done', mode: 'single', runs: [{ n: 1, kind: 'initial', exit: null, duration_s: 90 }], lanes: null } });
  assert.equal(RM.execModel(single, { now: T0 + 2000 }).extra[0].status, 'UNKNOWN');
  assert.deepEqual(RM.verifyLeds(single), ['UNKNOWN']);
  assert.equal(RM.stateAt(single, T0 + 950).verification, 'UNKNOWN');
});

test('finishState reads RUNNING while the verification runs, whatever a stale status says', () => {
  const r = lanesRun('running', [vlane('unit', 'running', [['initial', 810, null, null]])]);
  assert.equal(r.verification.status, 'PASS');
  const V = RM.finishState(r).verification;
  assert.deepEqual([V.status, V.mode, V.lanes, V.reruns], ['RUNNING', 'lanes', [{ name: 'unit', state: 'running' }], 0]);
  assert.equal(RM.finishState(lanesRun('done', [vlane('unit', 'pass', [['initial', 810, 830, 0]])])).verification.status, 'PASS');
});

test('replay: a lane is pending before its run, running during it, its own state after', () => {
  const r = lanesRun('done', [vlane('unit', 'flaky', [['initial', 810, 840, 1], ['rerun', 850, 870, 0]]), vlane('e2e', 'fail', [['initial', 815, 860, 2]])]);
  const at = t => RM.stateAt(r, T0 + t).lanes.map(l => l.status);
  assert.deepEqual(at(805), ['PENDING', 'PENDING']);
  assert.deepEqual(at(820), ['RUNNING', 'RUNNING']);
  assert.deepEqual(at(845), ['FAIL', 'RUNNING']);
  assert.deepEqual(at(880), ['FLAKY', 'FAIL']);
  assert.deepEqual(RM.verifyLeds(r, RM.stateAt(r, T0 + 820)), ['RUNNING', 'RUNNING']);
  assert.deepEqual(RM.verifyLeds(r, RM.stateAt(r, T0 + 805)), [null, null]);
  assert.deepEqual(RM.verifyLeds(r), ['FLAKY', 'FAIL']);
  assert.equal(RM.stateAt(run(), T0).lanes, null);
});

test('the finding sweep reads as one line, and each swept finding as a lamp', () => {
  const sweep = { tasks: ['sweep-1', 'sweep-2'], findings: 3, fixed: 2, dropped: [{}, {}] };
  assert.equal(RM.sweepLine(sweep), '2 fix tasks · 2 of 3 findings fixed · 3 left for forge issues');
  assert.equal(RM.sweepLine({ tasks: ['sweep-1'], findings: 1, fixed: 1, dropped: [] }), '1 fix task · 1 of 1 finding fixed · 0 left for forge issues');
  assert.equal(RM.sweepLine({ tasks: [], findings: 0, fixed: 0, dropped: [{}] }), 'nothing to fix; 1 left for forge issues');
  assert.equal(RM.sweepLine(null), null);
  assert.deepEqual(['fixed', 'not-fixed', 'unreported', null].map(s => RM.sweepState(s).lamp), ['pass', 'fail', 'unknown', 'pending']);
});

test('the retro section reads as one line of counts; unsure notes appear only when there are some; no record, no line', () => {
  const counts = { notes: 5, user: 3, forge: 2, unsure: 0, verified: 4, claimed: 1, blocking: 1, text: '# Retro\n' };
  assert.equal(RM.retroSummary(counts), '5 notes: 3 you can fix, 2 for forge · 4 verified, 1 claimed · 1 blocking');
  assert.equal(RM.retroSummary({ ...counts, notes: 6, unsure: 1, blocking: 0 }), '6 notes: 3 you can fix, 2 for forge, 1 not sure who · 4 verified, 1 claimed · 0 blocking');
  assert.equal(RM.retroSummary({ ...counts, notes: 1, user: 1, forge: 0, verified: 0, claimed: 1, blocking: 0 }), '1 note: 1 you can fix, 0 for forge · 0 verified, 1 claimed · 0 blocking');
  assert.equal(RM.retroSummary({ text: null, notes: 0, user: 0, forge: 0, unsure: 0, verified: 0, claimed: 0, blocking: 0 }), '0 notes');
  assert.equal(RM.retroSummary(null), null);
  assert.equal(RM.retroSummary(undefined), null);
});

test('an external step (#227) waits on a person like NEEDS_INPUT, and says so', () => {
  assert.equal(RM.isWaiting('EXTERNAL'), true);
  assert.equal(RM.statusText({ status: 'EXTERNAL' }), 'waiting on a person');
  assert.equal(RM.runState({ counts: { EXTERNAL: 1, MERGED: 2 } }), 'pending');
  assert.equal(RM.finishState({ tasks: [{ id: 'a', status: 'MERGED' }, { id: 'g', status: 'EXTERNAL' }] }).integration.status, 'WAITING');
});

test('NEEDS_INPUT and NEEDS_DECISION wait for the user: neither done nor failed, and no failure notification', () => {
  assert.equal(RM.isWaiting('FAIL'), false);
  // only the user is missing: the integration waits; a failed task still blocks it; work still pending stays pending
  const integration = statuses => RM.finishState({ tasks: statuses.map((status, i) => ({ id: 't' + i, status })) }).integration.status;
  // stopping for the user notifies nothing; a later failure does
  const task = (status) => ({ key: 'k', run_id: 'r', goal: 'g', repo: '/r', updated: T0, counts: { [status]: 1 }, task_statuses: [{ id: 'a', status, title: 'A' }] });
  for (const status of ['NEEDS_INPUT', 'NEEDS_DECISION']) {
    assert.equal(RM.isWaiting(status), true, status);
    assert.equal(RM.runState({ counts: { [status]: 1, MERGED: 2 } }), 'pending', status);
    assert.equal(RM.runState({ counts: { [status]: 1, FAIL: 1 } }), 'failed', status);
    assert.equal(RM.runState({ counts: { [status]: 1 } }), 'pending', status);
    assert.equal(integration(['MERGED', status]), 'WAITING', status);
    assert.equal(integration(['MERGED', status, 'FAIL']), 'BLOCKED', status);
    assert.equal(integration([status, 'PENDING']), 'PENDING', status);
    assert.deepEqual(RM.statusEvents([task('RUNNING')], [task(status)], { now: T0 }), [], status);
    const failed = RM.statusEvents([task(status)], [task('FAIL')], { now: T0 });
    assert.deepEqual(failed.map(e => e.kind), ['task-failed'], status);
  }
  // both waiting statuses together still wait: a run whose unmerged tasks all wait reads the same
  assert.equal(integration(['MERGED', 'NEEDS_INPUT', 'NEEDS_DECISION']), 'WAITING');
  // one that is reviewed again once another task's change is in is work to come
  assert.equal(integration(['MERGED', 'AWAITING']), 'PENDING');
  assert.deepEqual(RM.statusEvents([task('RUNNING')], [task('AWAITING')], { now: T0 }), []);
});

test('BOUNCED and INCOMPLETE are failed attempts, each with a note of its own; other attempts have none', () => {
  assert.equal(RM.attemptFailed('BOUNCED'), true);
  assert.equal(RM.attemptFailed('INCOMPLETE'), true);
  assert.equal(RM.attemptFailed('FAIL'), true);
  assert.equal(RM.attemptFailed('PASS'), false);
  assert.equal(RM.attemptFailed('UNKNOWN'), false);
  assert.match(RM.attemptNote('BOUNCED'), /review/);
  assert.match(RM.attemptNote('INCOMPLETE'), /did not finish/);
  assert.notEqual(RM.attemptNote('BOUNCED'), RM.attemptNote('INCOMPLETE'));
  assert.equal(RM.attemptNote('FAIL'), null);
  assert.equal(RM.attemptNote('constructor'), null);
});

test('the attribution line names the culprit, the failing base, or the inconclusive reason, with its runs', () => {
  assert.equal(RM.attributionLine({ culprit: 'page', base_fails: false, inconclusive: null, verification_runs: 4 }),
    'integration failure: merge page breaks verification (4 verification runs)');
  assert.equal(RM.attributionLine({ culprit: null, base_fails: true, inconclusive: null, verification_runs: 2 }),
    'the base already fails verification (2 runs)');
  assert.equal(RM.attributionLine({ culprit: null, base_fails: false, inconclusive: 'no prefix verified', verification_runs: 1 }),
    'attribution inconclusive: no prefix verified (1 run)');
  assert.equal(RM.attributionLine({ culprit: null, base_fails: false, inconclusive: null, verification_runs: 3 }), null);
  assert.equal(RM.attributionLine(null), null);
});

test('a run in several repositories names each of them, and is found by each', () => {
  const both = run({ goal: 'Both sides', repo: '/shop/web', repo_root: '/shop/web', repo_branch: 'main', repo_worktree: null, repos: [
    { name: 'web', path: '/shop/web', root: '/shop/web' }, { name: 'api', path: '/tmp/api-wt', root: '/shop/api' }] });
  assert.deepEqual(RM.repoLabel(both), { name: 'web, api', worktree: null });
  for (const [repo, found] of [['/shop/web', true], ['/shop/api', true], ['/tmp/api-wt', true], ['/shop/docs', false]]) assert.equal(RM.matchRun(both, { repo }, T0), found, repo);
  assert.equal(RM.matchRun(both, { text: 'api-wt' }, T0), true);
  assert.deepEqual(RM.filterOptions([both]).repos.map(r => r.name), ['web', 'api']);
  const index = RM.searchIndex([both]);
  assert.match(index[0].sub, /^web, api · r1/);
  assert.equal(RM.searchRank(index.filter(e => e.kind === 'run'), 'api').length, 1);
  assert.equal(RM.repoNames(run({ repo: '/w/one' })), 'one');
});

test('repoLabel: a known branch, an unknown branch, the main checkout, and a summary without the three fields', () => {
  const known = { repo: '/dev/forge-c2', repo_root: '/dev/forge', repo_worktree: '/dev/forge-c2', repo_branch: 'fix/milestone-c2' };
  assert.deepEqual(RM.repoLabel(known), { name: 'forge', worktree: 'forge-c2 (fix/milestone-c2)' });
  assert.deepEqual(RM.repoLabel({ ...known, repo_branch: null }), { name: 'forge', worktree: 'forge-c2' }, 'unknown branch');
  assert.deepEqual(RM.repoLabel({ repo: '/dev/forge', repo_root: '/dev/forge', repo_worktree: null, repo_branch: 'main' }),
    { name: 'forge', worktree: null }, 'the main checkout names the repository and nothing after it');
  assert.deepEqual(RM.repoLabel({ repo: '/old/tool' }), { name: 'tool', worktree: null },
    'no repo_root, repo_worktree or repo_branch: basename(repo), no worktree part');
});

test('repo grouping: a run from a worktree joins its repository root; without repo_root it is grouped by repo', () => {
  const runs = [
    { key: 'a', repo: '/dev/forge', repo_root: '/dev/forge', goal: 'root run', updated: T0 - 1, counts: { MERGED: 1 } },
    { key: 'b', repo: '/dev/forge-c2', repo_root: '/dev/forge', repo_worktree: '/dev/forge-c2', goal: 'worktree run', updated: T0 - 2, counts: { MERGED: 1 } },
    { key: 'c', repo: '/dev/forge-c3', repo_root: '/dev/forge', goal: 'other worktree', updated: T0 - 3, counts: { FAIL: 1 } },
    { key: 'd', repo: '/old/tool', goal: 'older server', updated: T0 - 4, counts: { MERGED: 1 } },
  ];
  assert.equal(RM.repoKey(runs[1]), '/dev/forge');
  assert.equal(RM.repoKey(runs[3]), '/old/tool');
  assert.equal(RM.repoKey(null), null);
  assert.deepEqual(RM.filterOptions(runs).repos, [{ path: '/dev/forge', name: 'forge' }, { path: '/old/tool', name: 'tool' }]);
  const A = RM.atlasModel(runs, {}, { showAll: true });
  assert.deepEqual(A.layers.map(l => [l.id, l.name, l.repo]), [['repo:/dev/forge', 'forge', '/dev/forge'], ['repo:/old/tool', 'tool', '/old/tool']]);
  assert.deepEqual(A.modules.map(m => m.layer), ['repo:/dev/forge', 'repo:/dev/forge', 'repo:/dev/forge', 'repo:/old/tool']);
});

test('repo filter: a root matches all its checkouts; a saved worktree path still matches the runs that started there', () => {
  const runs = [
    { key: 'a', repo: '/dev/forge', repo_root: '/dev/forge', updated: T0 },
    { key: 'b', repo: '/dev/forge-c2', repo_root: '/dev/forge', updated: T0 },
    { key: 'd', repo: '/old/tool', updated: T0 },
  ];
  const picked = repo => runs.filter(r => RM.matchRun(r, { repo }, T0)).map(r => r.key);
  assert.deepEqual(picked('/dev/forge'), ['a', 'b']);
  assert.deepEqual(picked('/dev/forge-c2'), ['b'], 'a worktree path names only the runs that started there');
  assert.deepEqual(picked('/old/tool'), ['d']);
  assert.deepEqual(picked('/gone'), []);
  assert.deepEqual(picked(''), ['a', 'b', 'd'], 'no repo filter');
});

test('repo grouping: two roots with one folder name stay two groups', () => {
  const runs = [
    { key: 'x', repo: '/work/forge', repo_root: '/work/forge', updated: T0 - 1 },
    { key: 'y', repo: '/home/forge', repo_root: '/home/forge', updated: T0 - 2 },
  ];
  assert.deepEqual(RM.filterOptions(runs).repos.map(r => r.path), ['/work/forge', '/home/forge']);
  assert.deepEqual(RM.atlasModel(runs, {}, { showAll: true }).layers.map(l => l.id), ['repo:/work/forge', 'repo:/home/forge']);
});

test('"by repo" orders runs by the name of their repository root, not of the checkout they started in', () => {
  const runs = [
    { key: 'x', repo: '/x/alpha-wt', repo_root: '/x/zeta', updated: T0 },
    { key: 'y', repo: '/y/beta', repo_root: '/y/beta', updated: T0 },
    { key: 'z', repo: '/z/alpha', updated: T0 },
  ];
  assert.deepEqual(runs.slice().sort(RM.compareRepo).map(r => r.key), ['z', 'y', 'x']);
});

test('an infrastructure cause reads as its label, an unknown one as written, and a reset as a clock, a day or a date', () => {
  const at = (day, h, m, month = 9) => new Date(2026, month, day, h, m).getTime() / 1000;      // local time; month 9 is October, 30 Oct 2026 a Friday
  const now = at(30, 12, 0);
  const cases = [
    [RM.causeLabel('capacity'), 'at capacity'], [RM.causeLabel('rate_limit'), 'rate limited'], [RM.causeLabel('usage_limit'), 'usage limit'],
    [RM.causeLabel('budget'), 'out of budget'], [RM.causeLabel('auth'), 'login needed'], [RM.causeLabel('network'), 'network down'],
    [RM.causeLabel('provider_down'), 'provider down'], [RM.causeLabel('empty'), 'empty answer'], [RM.causeLabel('cancelled'), 'cancelled'],
    [RM.causeLabel('quota'), 'quota'], [RM.causeLabel('constructor'), 'constructor'], [RM.causeLabel(null), null],
    [RM.resetText(at(30, 14, 5), now), 'resets 14:05'], [RM.resetText(at(31, 9, 0), now), 'resets Sat 09:00'],
    [RM.resetText(at(3, 9, 0, 10), now), 'resets Tue 09:00'], [RM.resetText(at(6, 9, 0, 10), now), 'resets Nov 6 09:00'], [RM.resetText(null, now), null], [RM.resetText(at(30, 14, 5), null), null],
  ];
  for (const [got, want] of cases) assert.equal(got, want, `want ${want}`);
});

test('a task in INFRA reads with its cause; without a cause it reads INFRA, and other statuses are unchanged', () => {
  assert.equal(RM.statusText({ status: 'INFRA', infra: { cause: 'budget' } }), 'INFRA · out of budget');
  assert.equal(RM.statusText({ status: 'INFRA', infra: { cause: 'quota' } }), 'INFRA · quota');
  assert.equal(RM.statusText({ status: 'INFRA', infra: null }), 'INFRA');
  assert.equal(RM.statusText({ status: 'FAIL', infra: { cause: 'budget' } }), 'FAIL');
  assert.equal(RM.statusText({ status: 'MERGED', accepted: true }), 'ACCEPTED');
  assert.equal(RM.statusText(null), 'PENDING');
});

test('the handoff driver reads as one line; a long session id is cut; a stale driver says so; no driver, no line', () => {
  const d = { harness: 'claude-code', session: '1da3e1ef-0d0c-4240-a4b3-5a7abc56c62d', since: 1000, last_seen: 7000, stale: false };
  assert.equal(RM.handoffDriverLine(d, 7250), 'claude-code · session 1da3e1ef… · since 1h44m · seen 4m10s ago');
  assert.equal(RM.handoffDriverLine({ ...d, session: 'short' }, 7250), 'claude-code · session short · since 1h44m · seen 4m10s ago');
  assert.equal(RM.handoffDriverLine({ ...d, session: null, stale: true }, 7250),
    'claude-code · since 1h44m · seen 4m10s ago (stale: another session can claim the run)');
  assert.equal(RM.handoffDriverLine(null, 0), null);
  assert.equal(RM.handoffDriverLine({ harness: '' }, 0), null);
});
