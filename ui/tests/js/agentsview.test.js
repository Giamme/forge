'use strict';
// node --test: the Agents screen's pure logic (agentsview.js): the editor's draft, what the server would refuse,
// the bodies of a save and a delete, and the skill picker over the catalogue. No browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const A = require(path.join(__dirname, '..', '..', 'forge_ui', 'static', 'agentsview.js'));

// GET /api/skills (`forge skills list --json --as-saved`): two skills share the name pdf
const CATALOGUE = { skills: [
  { id: 'pdf#1a2b3c4d', name: 'pdf', description: 'PDF files', harnesses: { claude: { name: 'pdf' } } },
  { id: 'pdf#5e6f7a8b', name: 'pdf', description: 'Another PDF skill', harnesses: { codex: { name: 'pdf' } } },
  { id: 'lint#00000001', name: 'lint', description: 'House lint rules', harnesses: { claude: { name: 'acme:lint' } } },
  { id: 'docx#00000002', name: 'docx', description: 'Word documents', harnesses: { codex: { name: 'docx' } } },
] };

test('an empty editor, and one holding an agent as GET /api/agents lists it', () => {
  assert.deepEqual(A.draftOf(null), { name: '', level: 'user', editing: false, description: '', mode: 'isolated', fallback: 'refuse', roles: [], skills: [], instructions: '' });
  const d = A.draftOf({ name: 'ui', level: 'repo', description: 'Front-end', mode: 'additive', fallback: 'additive', roles: ['dwarf', 'ops'], skills: ['pdf', 3], instructions: 'Be brief.' });
  assert.deepEqual(d, { name: 'ui', level: 'repo', editing: true, description: 'Front-end', mode: 'additive', fallback: 'additive', roles: ['dwarf'], skills: ['pdf'], instructions: 'Be brief.' });
});

test('a draft the server would refuse is caught on the page, field by field', () => {
  assert.deepEqual(A.validate(A.draftOf({ name: 'ui' }), null), { ok: true, errors: {} });
  const bad = A.validate({ name: 'UI', description: 'two\nlines', instructions: 'x'.repeat(32001), skills: Array.from({ length: 65 }, (_, i) => 's' + i), level: 'repo' }, null);
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['description', 'instructions', 'level', 'name', 'skills']);
  assert.match(bad.errors.level, /needs a repository/);
  assert.equal(A.validate({ name: 'ui', level: 'repo' }, '0a1b2c3d').ok, true);
  assert.equal(A.validate({ name: 'ui', description: 'x'.repeat(301) }).ok, false);
  assert.equal(A.validate({ name: 'ui', instructions: 'a\u0000b' }).errors.instructions, 'no NUL character');
  for (const name of ['', '-ui', 'a b', 'a'.repeat(65), 'ui/x']) assert.equal(A.validate({ name }).ok, false, name);
  for (const name of ['ui', 'a', '0x', 'front_end-2']) assert.equal(A.validate({ name }).ok, true, name);
});

test('a save is a create for a new agent and a replace for an edit; a delete names its level', () => {
  const draft = { name: 'ui', level: 'user', editing: false, description: ' Front-end ', mode: 'isolated', fallback: 'refuse', roles: ['dwarf'],
    skills: ['pdf#1a2b3c4d', 'lint', 'lint'], instructions: 'Keep it small.\n' };
  assert.deepEqual(A.saveBody(draft, null), { action: 'save', name: 'ui', level: 'user', create: true, description: 'Front-end',
    skills: ['pdf#1a2b3c4d', 'lint'], mode: 'isolated', fallback: 'refuse', roles: ['dwarf'], instructions: 'Keep it small.\n' });
  const edit = A.saveBody({ ...draft, editing: true, level: 'repo' }, '0a1b2c3d');
  assert.equal(edit.create, false);
  assert.equal(edit.project, '0a1b2c3d');
  assert.equal(edit.level, 'repo');
  assert.deepEqual(A.removeBody({ name: 'ui', level: 'repo' }, '0a1b2c3d'), { action: 'remove', name: 'ui', level: 'repo', project: '0a1b2c3d' });
  assert.deepEqual(A.removeBody({ name: 'ui', level: 'user' }, null), { action: 'remove', name: 'ui', level: 'user' });
});

test('the picker names a skill by its id only when two share the name, and finds one by any of its names', () => {
  assert.equal(A.skillRef(CATALOGUE.skills[0], CATALOGUE), 'pdf#1a2b3c4d');
  assert.equal(A.skillRef(CATALOGUE.skills[2], CATALOGUE), 'lint');
  assert.equal(A.resolve('pdf#5e6f7a8b', CATALOGUE).description, 'Another PDF skill');
  assert.equal(A.resolve('lint', CATALOGUE).id, 'lint#00000001');
  assert.equal(A.resolve('acme:lint', CATALOGUE).id, 'lint#00000001', "a harness's own name for it");
  assert.equal(A.resolve('nope', CATALOGUE), null);
  assert.equal(A.resolve('pdf', null), null);
});

test('the picker offers what matches, sorted, without what is chosen', () => {
  assert.deepEqual(A.pickable(CATALOGUE, {}, []).map(e => e.id), ['docx#00000002', 'lint#00000001', 'pdf#1a2b3c4d', 'pdf#5e6f7a8b']);
  assert.deepEqual(A.pickable(CATALOGUE, { text: 'pdf another' }, []).map(e => e.id), ['pdf#5e6f7a8b']);
  assert.deepEqual(A.pickable(CATALOGUE, { harness: 'codex' }, []).map(e => e.id), ['docx#00000002', 'pdf#5e6f7a8b']);
  assert.deepEqual(A.pickable(CATALOGUE, {}, ['lint', 'pdf#1a2b3c4d']).map(e => e.id), ['docx#00000002', 'pdf#5e6f7a8b'], 'by name or by id');
  assert.deepEqual(A.pickable(null, {}, []), []);
});

test('an agent\'s check reads ok, its notes, its errors, or unreadable', () => {
  assert.deepEqual(A.checkOf({ check: { errors: [], warnings: [] } }), { tone: 'ok', text: 'ok', lines: [] });
  assert.deepEqual(A.checkOf({ check: { errors: [], warnings: ['codex inlines it'] } }), { tone: 'warn', text: '1 note', lines: ['codex inlines it'] });
  assert.deepEqual(A.checkOf({ check: { errors: ['a', 'b'], warnings: ['c'] } }), { tone: 'bad', text: '2 errors', lines: ['a', 'b', 'c'] });
  assert.deepEqual(A.checkOf({ error: 'not JSON' }), { tone: 'bad', text: 'unreadable', lines: ['not JSON'] });
  assert.deepEqual(A.checkOf({}), { tone: 'none', text: '—', lines: [] });
});

test('where an agent lives and which roles it serves, in words', () => {
  assert.equal(A.whereText({ level: 'repo', shadows: true }), "this repository's; wins over your agent of the same name");
  assert.equal(A.whereText({ level: 'repo' }), "this repository's");
  assert.equal(A.whereText({ level: 'user', shadowed_by: 'repo' }), 'yours; hidden here by the repository agent of the same name');
  assert.equal(A.whereText({ level: 'user' }, { repo: '/r/app' }), 'yours (every repository)');
  assert.equal(A.whereText({ level: 'user' }, {}), 'yours');
  assert.equal(A.rolesText(['qa']), 'reviewer');
  assert.equal(A.rolesText([]), 'implementer, reviewer', 'no roles is both');
});
