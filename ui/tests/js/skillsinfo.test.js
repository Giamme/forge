'use strict';
// node --test: an attempt's and a task's agent and skills in the inspector (skillsinfo.js): what each skill row says,
// a blocked skill shown as blocked and not missing, and the fallback from an isolated agent. A small fake document
// stands in for the browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

class Node {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.className = ''; this.children = []; this._text = ''; this.dataset = {}; this.title = ''; this.nodeType = 1; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this._text = v == null ? '' : String(v); this.children = []; }
  append(...nodes) { for (const n of nodes) if (n) this.children.push(n); }
  all(pred) { const out = []; const walk = n => { for (const c of n.children) { if (pred(c)) out.push(c); walk(c); } }; walk(this); return out; }
  byClass(cls) { return this.all(n => n.className.split(/\s+/).includes(cls)); }
}
global.self = globalThis;
global.document = { createElement: tag => new Node(tag) };
const I = require(path.join(__dirname, '..', '..', 'forge_ui', 'static', 'skillsinfo.js'));

// ExecutionDetail.skills (ui/forge_ui/skillsets.py attempt_record) of a claude attempt
const RECORD = {
  agent: 'ui', agent_level: 'user', agent_from: 'task', asked_mode: 'isolated', mode: 'isolated', harness: 'claude',
  skills: [
    { name: 'pdf', id: 'pdf#1a2b3c4d', how: 'staged', as: 'pdf', why: 'agent' },
    { name: 'lint', id: 'lint#00000001', how: 'native', as: 'acme:lint', why: 'forced' },
    { name: 'tdd', how: 'staged', why: 'agent' },
  ],
  forced: ['lint'], blocked: ['docx'], hidden: ['frontend-design', 'xlsx'], notes: ['codex would inline tdd'], instructions: true,
  loaded: ['pdf', 'acme:lint', 'doctor'], unexpected: ['doctor'],
};

test('each skill an attempt was given: how it got there, why, and whether the harness loaded it', () => {
  assert.deepEqual(I.attemptRows(RECORD), [
    { name: 'pdf', as: 'pdf', how: 'staged', howText: 'added', howTitle: 'linked into a skills folder of this attempt alone', why: "the agent's", state: 'loaded' },
    { name: 'lint', as: 'acme:lint', how: 'native', howText: 'its own', howTitle: 'the harness loads it from its own skills folders', why: 'forced for the task', state: 'loaded' },
    { name: 'tdd', as: 'tdd', how: 'staged', howText: 'added', howTitle: 'linked into a skills folder of this attempt alone', why: "the agent's", state: 'missing' },
  ]);
  const quiet = I.attemptRows({ ...RECORD, loaded: null });
  assert.deepEqual(quiet.map(r => r.state), ['given', 'given', 'given'], 'a harness that says nothing about what it loaded');
  assert.equal(I.attemptRows({ skills: [{ name: 'tdd', how: 'inline' }], loaded: [] })[0].state, 'inline', 'in the prompt: no harness lists it');
  assert.deepEqual(I.attemptRows({ skills: [{ how: 'staged' }, null, 'x'] }), []);
  assert.deepEqual(I.attemptRows(null), []);
});

test('the head line says what ran with what, and names the mode asked for when the harness could not run it', () => {
  assert.deepEqual(I.attemptHead(RECORD), { agent: 'ui', level: 'yours', from: 'set for this task', harness: 'claude', mode: 'isolated',
    modeText: 'isolated: only its skills', fallback: null, instructions: true });
  const grok = I.attemptHead({ agent: 'ui', agent_from: 'high', asked_mode: 'isolated', mode: 'additive', harness: 'grok' });
  assert.equal(grok.fallback, 'isolated');
  assert.equal(grok.from, "the plan's agent for high tasks");
  assert.equal(I.attemptHead({}).agent, null);
  assert.equal(I.fromText('role'), "the plan's agent for every task");
  assert.equal(I.fromText(null), null);
});

test('a task\'s role reads its agent and where it comes from', () => {
  const agents = { dwarf: { agent: 'ui', from: 'task', forced: ['pdf'], blocked: [] }, qa: { agent: null, from: 'task', forced: [], blocked: ['docx'] } };
  assert.deepEqual(I.roleLine(agents, 'dwarf'), { agent: 'ui', from: 'set for this task', forced: ['pdf'], blocked: [], text: 'agent ui (set for this task)' });
  assert.equal(I.roleLine(agents, 'qa').text, 'no agent (set for this task)');
  assert.equal(I.roleLine({}, 'qa').text, 'no agent');
});

test('an attempt\'s section lists a blocked skill as blocked, not missing, and what the harness loaded besides', () => {
  const host = new Node('div');
  const s = I.attemptSection(host, RECORD);
  assert.equal(host.children[0], s);
  assert.match(s.textContent, /^Agent and skills/);
  const rows = s.byClass('skills-given-row');
  assert.deepEqual(rows.map(r => r.className), ['skills-given-row is-loaded', 'skills-given-row is-loaded', 'skills-given-row is-missing']);
  assert.match(rows[2].textContent, /not in what the harness said it loaded/);
  const blocked = s.byClass('skill-chip').filter(c => c.className.includes('is-blocked'));
  assert.deepEqual(blocked.map(c => c.textContent), ['docx']);
  assert.match(blocked[0].title, /blocked, not missing/);
  assert.ok(!rows.some(r => r.textContent.includes('docx')), 'a blocked skill is not a row of the given ones');
  assert.deepEqual(s.byClass('is-unexpected').filter(c => c.className.includes('skill-chip')).map(c => c.textContent), ['doctor']);
  assert.match(s.textContent, /Hidden from this attempt: 2/);
  assert.match(s.textContent, /codex would inline tdd/);
  assert.match(s.textContent, /the agent's, at the top of the prompt/);
  assert.equal(s.byClass('skills-fallback').length, 0);
  const fell = I.attemptSection(new Node('div'), { ...RECORD, mode: 'additive', harness: 'grok', loaded: null });
  assert.equal(fell.byClass('skills-fallback').length, 1);
  assert.match(fell.textContent, /asked isolated: grok cannot hide its own skills/);
  assert.equal(I.attemptSection(new Node('div'), null), null, 'nothing for an attempt without a record');
  assert.match(I.attemptSection(new Node('div'), { skills: [] }).textContent, /No skill was given to this attempt/);
});

test('a task\'s section shows each role\'s agent with its mode and skills, and the task\'s forced and blocked skills', () => {
  const agents = {
    dwarf: { agent: 'ui', from: 'high', forced: ['pdf'], blocked: [] }, qa: { agent: null, from: null, forced: [], blocked: ['docx'] },
    skills: ['+pdf', 'qa:-docx'], agents: { ui: { mode: 'isolated', skills: ['pdf', 'lint'] } },
  };
  const s = I.taskSection(new Node('div'), agents);
  assert.match(s.textContent, /Implementerui the plan's agent for high tasks · isolated · pdf, lint/);
  assert.match(s.textContent, /Reviewerno agent/);
  assert.deepEqual(s.byClass('is-forced').filter(c => c.className.includes('skill-chip')).map(c => c.textContent), ['pdf']);
  assert.deepEqual(s.byClass('is-blocked').filter(c => c.className.includes('skill-chip')).map(c => c.textContent), ['docx']);
  const bare = I.taskSection(new Node('div'), { dwarf: { agent: null }, qa: { agent: null }, skills: [] });
  assert.match(bare.textContent, /No agent and no skill of its own/);
  assert.equal(I.taskSection(new Node('div'), null), null);
});
