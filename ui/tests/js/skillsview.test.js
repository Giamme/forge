'use strict';
// node --test: the Skills screen's pure logic (skillsview.js): the matrix as `forge skills list` draws it, where a
// skill came from, updates from the marketplace, the filters, and an install's dry run and outcome. No browser.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const S = require(path.join(__dirname, '..', '..', 'forge_ui', 'static', 'skillsview.js'));

const HOME = '/home/ada';
// One entry of `forge skills list --json --as-saved` (scripts/forge_skills.py catalogue)
const entry = (over = {}) => ({
  id: 'pdf#1a2b3c4d', name: 'pdf', description: 'Read and write PDF files', path: HOME + '/.claude/skills/pdf',
  harnesses: { claude: { name: 'pdf', via: [HOME + '/.claude/skills/pdf'], kind: 'folder' },
    opencode: { name: 'pdf', via: [HOME + '/.claude/skills/pdf'], kind: 'folder' } },
  skipped: { codex: 'not a folder codex reads' }, clash: [], clash_in: {},
  source: { kind: 'marketplace', name: 'pdf', market: 'Giamme/forge-skills', source: 'anthropics/skills', commit: 'abcdef0123456789', version: '1.2.0' },
  ...over,
});

test('a path under the home folder reads as ~, as the CLI prints it', () => {
  assert.equal(S.short(HOME + '/.claude/skills/pdf', HOME), '~/.claude/skills/pdf');
  assert.equal(S.short(HOME, HOME + '/'), '~');
  assert.equal(S.short('/home/adam/x', HOME), '/home/adam/x', 'another folder that starts the same');
  assert.equal(S.short('C:\\Users\\ada\\.codex', 'C:\\Users\\ada'), '~\\.codex');
  assert.equal(S.short('/x', null), '/x');
  assert.equal(S.short(null, HOME), '');
});

test('where a skill came from is worded as forge skills list words it', () => {
  assert.equal(S.sourceText(entry().source, HOME), 'marketplace anthropics/skills 1.2.0');
  assert.equal(S.sourceText({ kind: 'marketplace', repo: 'acme/skills', commit: 'abcdef0123456789' }), 'marketplace acme/skills abcdef012345');
  assert.equal(S.sourceText({ kind: 'plugin', plugin: 'acme@market', version: '2.0' }), 'plugin acme@market 2.0');
  assert.equal(S.sourceText({ kind: 'extension', extension: 'design' }), 'extension design');
  assert.equal(S.sourceText({ kind: 'link', target: HOME + '/src/pdf' }, HOME), 'link -> ~/src/pdf');
  assert.equal(S.sourceText({ kind: 'folder', path: HOME + '/.codex/skills/pdf' }, HOME), 'folder ~/.codex/skills/pdf');
  assert.equal(S.sourceText(null), '');
});

test('a cell of the matrix is yes, skip or -, as the CLI\'s matrix, with what the harness does with it', () => {
  const e = entry({ clash_in: { opencode: ['pdf#99999999'] } });
  assert.deepEqual(S.cellOf(e, 'claude', HOME), { state: 'yes', text: 'yes', clash: false, title: 'claude loads it as pdf (folder) from ~/.claude/skills/pdf' });
  const clash = S.cellOf(e, 'opencode', HOME);
  assert.equal(clash.clash, true);
  assert.match(clash.title, /clash: pdf#99999999 goes by the same name there/);
  assert.deepEqual(S.cellOf(e, 'codex', HOME), { state: 'skip', text: 'skip', clash: false, title: 'codex skips it: not a folder codex reads' });
  assert.deepEqual(S.cellOf(e, 'grok', HOME), { state: 'none', text: '-', clash: false, title: 'not in a folder grok reads' });
  assert.equal(S.cellOf({ name: 'x', harnesses: { codex: { name: 'acme:x', kind: 'plugin' } } }, 'codex').title, 'codex loads it as acme:x (plugin)');
  assert.equal(S.clashes(e), true);
  assert.equal(S.clashes(entry({ clash: ['pdf#2'] })), true);
  assert.equal(S.clashes(entry()), false);
  assert.deepEqual(S.HARNESSES, ['claude', 'openclaude', 'codex', 'opencode', 'antigravity', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe']);
});

test('an installed copy has an update when the marketplace pins another commit for its name', () => {
  const market = { skills: [{ name: 'pdf', commit: 'fedcba9876543210', version: '1.3.0' }, { name: 'docx', commit: 'c0ffee' }] };
  assert.deepEqual(S.updateOf(entry(), market), { name: 'pdf', version: '1.3.0', from: '1.2.0' });
  assert.equal(S.updateOf(entry(), { skills: [{ name: 'pdf', commit: 'abcdef0123456789' }] }), null, 'the same commit');
  assert.equal(S.updateOf(entry({ source: { kind: 'folder', path: '/x' } }), market), null, 'not from the marketplace');
  assert.equal(S.updateOf(entry(), { skills: [] }), null, 'no longer in the index');
  assert.equal(S.updateOf(entry(), null), null);
  const renamed = entry({ name: 'pdf-tools', source: { ...entry().source, name: 'pdf', version: null } });
  assert.deepEqual(S.updateOf(renamed, market), { name: 'pdf', version: '1.3.0', from: 'abcdef012345' }, "the source's name, not the folder's");
  assert.equal(S.marketName(renamed), 'pdf');
  assert.equal(S.marketName(entry({ source: { kind: 'plugin' } })), null);
});

test('the filters keep what matches every word, a harness that loads it, and a source', () => {
  const skills = [entry(), entry({ id: 'docx#1', name: 'docx', description: 'Word files', harnesses: { codex: { name: 'docx' } }, source: { kind: 'folder' } }), null];
  assert.deepEqual(S.filterSkills(skills, { text: 'PDF read' }).map(e => e.name), ['pdf']);
  assert.deepEqual(S.filterSkills(skills, { harness: 'codex' }).map(e => e.name), ['docx'], 'skipped is not loaded');
  assert.deepEqual(S.filterSkills(skills, { source: 'marketplace' }).map(e => e.name), ['pdf']);
  assert.deepEqual(S.filterSkills(skills, {}).map(e => e.name), ['pdf', 'docx']);
  const market = [{ name: 'pdf', description: 'PDF', tags: ['documents'], repo: 'anthropics/skills' }, { name: 'tdd', description: 'Tests first', tags: [] }];
  assert.deepEqual(S.filterMarket(market, 'documents').map(e => e.name), ['pdf'], 'tags count');
  assert.deepEqual(S.filterMarket(market, 'anthropics').map(e => e.name), ['pdf'], 'the repo counts');
  assert.deepEqual(S.filterMarket(market, '').map(e => e.name), ['pdf', 'tdd']);
});

test('why the marketplace could not be read, without what stands in front of it', () => {
  const why = 'GitHub cannot be reached. This computer seems to be offline, or GitHub is down (no such host)';
  assert.equal(S.whyUnread(`forge skills: could not read the marketplace index: ${why}`), why);
  assert.equal(S.whyUnread('forge skills: the index is version 2; this forge reads version 1'), 'the index is version 2; this forge reads version 1');
  assert.equal(S.whyUnread(why), why);
  assert.equal(S.whyUnread(null), '');
});

test('a marketplace entry reads not installed, installed, or installed with an update', () => {
  const e = { name: 'pdf', commit: 'new', version: '1.3.0' };
  assert.deepEqual(S.marketState(e), { state: 'none', text: 'not installed' });
  assert.deepEqual(S.marketState({ ...e, installed: [{ folder: '/a', commit: 'new' }] }), { state: 'installed', text: 'installed' });
  assert.deepEqual(S.marketState({ ...e, installed: [{ folder: '/a', commit: 'new' }, { folder: '/b', commit: 'old', version: '1.2.0' }] }),
    { state: 'outdated', text: 'installed 1.2.0, update available' });
  assert.equal(S.marketState({ ...e, installed: [{ folder: '/b', commit: '0123456789abcdef' }] }).text, 'installed 0123456789ab, update available');
});

test('sizes and ages read short', () => {
  assert.equal(S.humanBytes(0), '0 B');
  assert.equal(S.humanBytes(2560), '2.5 KB');
  assert.equal(S.humanBytes(null), '—');
  assert.equal(S.ago(100, 130), 'just now');
  assert.equal(S.ago(0, 600), '10 min ago');
  assert.equal(S.ago(0, 7200), '2 h ago');
  assert.equal(S.ago(0, 3 * 86400), '3 d ago');
  assert.equal(S.ago(null, 5), null);
});

// `forge skills install NAME --dry-run --json --as-saved` (scripts/forge_market.py plan_json)
const PLAN = {
  name: 'pdf', version: '1.3.0', commit: 'fedcba9876543210', license: 'Apache-2.0', repo: 'anthropics/skills', file_count: 3, size: 4096,
  harnesses: ['claude', 'codex', 'nope'],
  targets: [
    { folder: HOME + '/.claude/skills/pdf', for: ['claude'], readers: ['claude', 'opencode', 'grok'], holder: 'none' },
    { folder: HOME + '/.codex/skills/pdf', for: ['codex'], readers: ['codex'], holder: 'hand' },
  ],
};

test('an install dialog ticks the dry run\'s harnesses and lists every folder it would write', () => {
  assert.deepEqual(S.startHarnesses(PLAN), ['claude', 'codex'], 'only harnesses forge knows');
  assert.deepEqual(S.startHarnesses(null), [], 'nothing before an answer or after a refusal');
  const lines = S.targetLines(PLAN, HOME);
  assert.deepEqual(lines[0], { folder: '~/.claude/skills/pdf', for: ['claude'], readers: ['claude', 'opencode', 'grok'], holder: 'none', text: 'new', keep: false });
  assert.equal(lines[1].keep, true);
  assert.match(lines[1].text, /installed by hand: left as it is unless you replace it/);
  assert.equal(S.needsForce(PLAN, HOME), true);
  assert.equal(S.needsForce({ targets: [PLAN.targets[0]] }, HOME), false);
  assert.equal(S.confirmInstall(PLAN, ['~/.claude/skills/pdf']),
    'Install pdf 1.3.0 (Apache-2.0) into ~/.claude/skills/pdf? Its files are only copied: nothing it ships is run.');
});

test('what an install, a removal and an update did, folder by folder', () => {
  assert.deepEqual(S.installLines({ done: [HOME + '/.claude/skills/pdf'], current: ['/srv/pdf'], skipped: [{ folder: HOME + '/.codex/skills/pdf', why: 'installed by hand' }] }, HOME), [
    { folder: '~/.claude/skills/pdf', text: 'installed', ok: true },
    { folder: '/srv/pdf', text: 'already this version', ok: true },
    { folder: '~/.codex/skills/pdf', text: 'installed by hand', ok: false },
  ]);
  const removed = S.removeLines({ removed: [HOME + '/.claude/skills/pdf'], skipped: [], hand: [HOME + '/.codex/skills/pdf'], lost: ['opencode', 'grok'] }, HOME);
  assert.deepEqual(removed.map(l => l.text), ['removed', 'not installed from the marketplace: left as it is',
    'opencode, grok read the same folder, so they no longer load it either']);
  assert.equal(removed[2].folder, null);
  assert.deepEqual(S.updateLines({ skills: [
    { name: 'pdf', from: '1.2.0', to: '1.3.0', status: 'updated' },
    { name: 'docx', from: '0.1', status: 'current' },
    { name: 'tdd', from: 'abc', to: 'def', status: 'partial', skipped: [[HOME + '/.codex/skills/tdd', 'changed since it was installed']] },
    { name: 'x', status: 'failed', note: 'the download failed' }, null,
  ] }, HOME), [
    { name: 'pdf', ok: true, text: 'pdf 1.2.0 → 1.3.0 updated', skipped: [] },
    { name: 'docx', ok: true, text: 'docx 0.1 up to date', skipped: [] },
    { name: 'tdd', ok: false, text: 'tdd abc → def updated where it was unchanged', skipped: ['~/.codex/skills/tdd changed since it was installed'] },
    { name: 'x', ok: false, text: 'x not updated: the download failed', skipped: [] },
  ]);
  assert.equal(S.confirmRemove('pdf', ['~/.claude/skills/pdf']), 'Remove pdf (~/.claude/skills/pdf)? Every harness that reads that folder stops loading it.');
  assert.match(S.confirmRemove('pdf', ['a', 'b']), /reads those folders/);
});
