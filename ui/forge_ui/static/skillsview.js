/* forge-ui Skills screen (#239): the skills on this machine, which agent harness loads each, and the marketplace
   (window.ForgeSkills, and a CommonJS module under node:test). Routes #/skills (the installed skills: the catalogue
   and its matrix, as `forge skills list` shows them) and #/skills/market (what the marketplace offers, as
   `forge skills search`). With write controls the page rescans, installs, updates and removes skills through
   /api/skills/... (ui/forge_ui/skillsctl.py), each one forge CLI call. An install starts with a dry run that names
   every folder it would write and for which harnesses; nothing is installed, updated or removed before a
   confirmation. Read-only, the page shows the same and changes nothing. Nothing a skill ships is ever run.
   The pure helpers are tested in ui/tests/js/skillsview.test.js. All API values enter the page as text.
   ctx = { tab: 'installed' | 'market', tablePrefs?(id), saveTablePrefs?(id, prefs) }. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ForgeSkills = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const list = v => Array.isArray(v) ? v : [];
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const strings = v => list(v).filter(x => typeof x === 'string' && x);
  // scripts/forge_skills.py HARNESSES: the matrix's columns, in the CLI's order
  const HARNESSES = ['claude', 'openclaude', 'codex', 'opencode', 'antigravity', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe'];
  const SOURCES = ['marketplace', 'extension', 'plugin', 'folder', 'link'];
  // What sits in a folder an install would write (scripts/forge_market.py describe_holder).
  const HOLDER = {
    none: 'new',
    ours: 'replaces the copy installed from the marketplace',
    changed: 'holds a marketplace copy changed since it was installed: left as it is unless you replace it',
    extension: 'holds the skill of an extension of the dashboard app: left as it is unless you replace it',
    hand: 'holds a skill installed by hand: left as it is unless you replace it',
    link: 'is a link: left as it is unless you replace it',
  };

  /* ---------- pure ---------- */
  // A path under the home folder as ~/..., as the CLI's tables show it.
  function short(path, home) {
    const p = typeof path === 'string' ? path : '';
    const h = typeof home === 'string' && home ? home.replace(/[\\/]+$/, '') : '';
    if (!p || !h) return p;
    if (p === h) return '~';
    return p.startsWith(h + '/') || p.startsWith(h + '\\') ? '~' + p.slice(h.length) : p;
  }
  // Where a skill came from, worded as `forge skills list` words it (scripts/forge_skills.py source_text).
  function sourceText(source, home) {
    const s = obj(source);
    if (s.kind === 'marketplace') return `marketplace ${s.source || s.repo || ''} ${s.version || String(s.commit || '').slice(0, 12)}`.replace(/\s+/g, ' ').trim();
    if (s.kind === 'plugin') return `plugin ${s.plugin || ''} ${s.version || ''}`.trim();
    if (s.kind === 'extension') return `extension ${s.extension || ''}`.trim();
    if (s.kind === 'link') return `link -> ${short(s.target, home)}`;
    if (s.kind === 'folder') return `folder ${short(s.path, home)}`;
    return '';
  }
  // One cell of the matrix: {state: yes | skip | none, text, clash, title}, as the CLI's matrix (yes, skip, -), plus a
  // clash: another skill goes by the same name in that harness.
  function cellOf(entry, harness, home) {
    const e = obj(entry), seen = obj(e.harnesses)[harness], skipped = obj(e.skipped)[harness];
    const clash = strings(obj(e.clash_in)[harness]);
    if (seen && typeof seen === 'object') {
      const via = strings(seen.via)[0];
      const title = [`${harness} loads it as ${seen.name || e.name}${seen.kind ? ` (${seen.kind})` : ''}${via ? ' from ' + short(via, home) : ''}`,
        clash.length ? `clash: ${clash.join(', ')} go${clash.length === 1 ? 'es' : ''} by the same name there` : null].filter(Boolean).join('\n');
      return { state: 'yes', text: 'yes', clash: clash.length > 0, title };
    }
    if (typeof skipped === 'string' && skipped) return { state: 'skip', text: 'skip', clash: false, title: `${harness} skips it: ${skipped}` };
    return { state: 'none', text: '-', clash: false, title: `not in a folder ${harness} reads` };
  }
  // Whether a skill clashes anywhere: two skills with one name, or one name in one harness.
  const clashes = entry => strings(obj(entry).clash).length > 0 || Object.keys(obj(obj(entry).clash_in)).length > 0;
  // The marketplace entry an installed copy came from, and the newer version when the index has one:
  // {name, version} or null. A copy's source names the entry (forge skills update NAME takes that name).
  function updateOf(entry, market) {
    const src = obj(obj(entry).source);
    if (src.kind !== 'marketplace' || !src.commit) return null;
    const name = src.name || obj(entry).name;
    const m = list(obj(market).skills).find(x => x && x.name === name);
    if (!m || !m.commit || m.commit === src.commit) return null;
    return { name, version: m.version || String(m.commit).slice(0, 12), from: src.version || String(src.commit).slice(0, 12) };
  }
  // The marketplace name of an installed copy: what remove and update take. Null for a skill from anywhere else.
  const marketName = entry => obj(obj(entry).source).kind === 'marketplace' ? obj(obj(entry).source).name || obj(entry).name : null;
  // filter = {text, harness: '' | one of HARNESSES (only what it loads), source: '' | one of SOURCES}
  function filterSkills(skills, filter) {
    const f = obj(filter), words = String(f.text || '').toLowerCase().split(/\s+/).filter(Boolean);
    return list(skills).filter(e => {
      if (!e || typeof e !== 'object') return false;
      if (f.harness && !obj(e.harnesses)[f.harness]) return false;
      if (f.source && obj(e.source).kind !== f.source) return false;
      const hay = [e.name, e.id, e.description].filter(x => typeof x === 'string').join(' ').toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }
  // The marketplace's entries matching every word (scripts/forge_market.py matches: name, description, tags, repo).
  function filterMarket(entries, text) {
    const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
    return list(entries).filter(e => {
      if (!e || typeof e !== 'object') return false;
      const hay = [e.name, e.description, e.repo, ...strings(e.tags)].filter(x => typeof x === 'string').join(' ').toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }
  // Why the marketplace could not be read: what forge said, without its name and what it was about in front.
  function whyUnread(error) {
    return String(error || '').replace(/^forge skills: (could not read the marketplace index: )?/, '');
  }
  // A marketplace entry here: {state: none | installed | outdated, text}.
  function marketState(entry) {
    const e = obj(entry), copies = list(e.installed).filter(c => c && typeof c === 'object');
    if (!copies.length) return { state: 'none', text: 'not installed' };
    if (copies.every(c => c.commit === e.commit)) return { state: 'installed', text: 'installed' };
    const old = copies.find(c => c.commit !== e.commit);
    return { state: 'outdated', text: `installed ${old.version || String(old.commit || '').slice(0, 12) || ''}, update available`.replace(/\s+,/, ',') };
  }
  function humanBytes(n) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return '—';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0, v = n;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
    return (i === 0 ? String(v) : v.toFixed(v < 10 ? 1 : 0)) + ' ' + units[i];
  }
  // "5 min ago" from an epoch, for the scan's and the index's stamps.
  function ago(at, now) {
    if (typeof at !== 'number' || !Number.isFinite(at)) return null;
    const s = Math.max(0, Math.floor(now - at));
    return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`;
  }
  // The harnesses an install dialog shows ticked: the dry run's (at first the entry's own that are on PATH), else,
  // before any answer or after a refusal, none.
  function startHarnesses(plan) {
    return strings(obj(plan).harnesses).filter(h => HARNESSES.includes(h));
  }
  // The dry run's folders: [{folder, for: [harnesses], readers, holder, text, keep}]. keep: left as it is unless forced.
  function targetLines(plan, home) {
    return list(obj(plan).targets).filter(t => t && typeof t.folder === 'string').map(t => ({
      folder: short(t.folder, home), for: strings(t.for), readers: strings(t.readers), holder: t.holder || 'none',
      text: HOLDER[t.holder] || String(t.holder || ''), keep: ['changed', 'extension', 'hand', 'link'].includes(t.holder) }));
  }
  const needsForce = (plan, home) => targetLines(plan, home).some(t => t.keep);
  // What an install did: one line per folder, {folder, text, ok}.
  function installLines(answer, home) {
    const a = obj(answer);
    return [...strings(a.done).map(f => ({ folder: short(f, home), text: 'installed', ok: true })),
      ...strings(a.current).map(f => ({ folder: short(f, home), text: 'already this version', ok: true })),
      ...list(a.skipped).filter(x => x && typeof x.folder === 'string').map(x => ({ folder: short(x.folder, home), text: String(x.why || 'left as it is'), ok: false }))];
  }
  // What a removal did.
  function removeLines(answer, home) {
    const a = obj(answer);
    const out = [...strings(a.removed).map(f => ({ folder: short(f, home), text: 'removed', ok: true })),
      ...list(a.skipped).filter(x => x && typeof x.folder === 'string').map(x => ({ folder: short(x.folder, home), text: String(x.why || 'left as it is'), ok: false })),
      ...strings(a.hand).map(f => ({ folder: short(f, home), text: 'not installed from the marketplace: left as it is', ok: false }))];
    if (strings(a.lost).length) out.push({ folder: null, text: `${strings(a.lost).join(', ')} read the same folder, so they no longer load it either`, ok: true });
    return out;
  }
  // What an update did, one line per skill.
  function updateLines(answer, home) {
    const said = { current: 'up to date', 'would-update': 'has a newer version', updated: 'updated', partial: 'updated where it was unchanged',
      kept: 'kept as it is', failed: 'not updated' };
    return list(obj(answer).skills).filter(r => r && typeof r.name === 'string').map(r => ({
      name: r.name, ok: r.status === 'updated' || r.status === 'current',
      text: `${r.name} ${r.to ? `${r.from} → ${r.to}` : r.from || ''} ${said[r.status] || r.status}${r.note ? ': ' + r.note : ''}`.replace(/\s+/g, ' ').trim(),
      skipped: list(r.skipped).filter(x => Array.isArray(x)).map(x => `${short(String(x[0]), home)} ${String(x[1] || '')}`) }));
  }
  const confirmInstall = (entry, folders) => `Install ${entry.name}${entry.version ? ' ' + entry.version : ''}${entry.license ? ` (${entry.license})` : ''} into ${folders.join(', ')}? Its files are only copied: nothing it ships is run.`;
  const confirmRemove = (name, folders) => `Remove ${name}${folders.length ? ` (${folders.join(', ')})` : ''}? Every harness that reads ${folders.length === 1 ? 'that folder' : 'those folders'} stops loading it.`;

  /* ---------- the page ---------- */
  function render(host, ctx) {
    const UI = root.ForgeUI, el = (tag, text, cls) => UI.el(tag, text, cls);
    const s = { tab: ctx.tab === 'market' ? 'market' : 'installed', catalogue: null, catError: null, market: null, marketError: null,
      marketLoading: false, catLoading: false, controls: false, busy: false, filter: { text: '', harness: '', source: '' }, marketText: '',
      open: null, plans: new Map(), planSeq: 0 };
    const now = () => Date.now() / 1000;
    const home = () => (s.catalogue && s.catalogue.home) || (s.market && s.market.home) || '';

    const head = el('div', undefined, 'wt-head skills-head');
    head.append(el('h1', 'Skills', 'module-title'));
    const tabs = el('nav', undefined, 'seg skills-tabs');
    tabs.setAttribute('aria-label', 'Skills');
    const tabLink = (label, href, id) => { const a = el('a', label); a.href = href; a.dataset.tab = id; tabs.append(a); return a; };
    tabLink('Installed', '#/skills', 'installed'); tabLink('Marketplace', '#/skills/market', 'market'); tabLink('Agents', '#/agents', 'agents');
    head.append(tabs);
    const lede = el('p', undefined, 'muted wt-lede');
    const outcome = el('div', undefined, 'wt-notes skills-outcome'); outcome.setAttribute('role', 'status');
    const panel = el('div', undefined, 'skills-panel');
    host.replaceChildren(head, lede, outcome, panel);

    // ---------- Installed ----------
    const inst = { bar: el('div', undefined, 'wt-filters skills-bar'), stamp: el('p', undefined, 'muted skills-stamp'), notes: el('div', undefined, 'wt-notes muted'),
      table: el('div', undefined, 'wt-table skills-table'), legend: el('p', 'yes: the harness loads it · skip: in a folder it reads, but it skips it (hover for why) · -: not there · clash: another skill goes by the same name', 'muted skills-legend') };
    const search = el('input'); search.type = 'search'; search.placeholder = 'Filter skills…'; search.setAttribute('aria-label', 'Filter the skills by name or description');
    search.addEventListener('input', () => { s.filter.text = search.value; drawInstalled(); });
    const pickHarness = el('select'); pickHarness.setAttribute('aria-label', 'Only the skills one harness loads');
    for (const [v, t] of [['', 'every harness']].concat(HARNESSES.map(h => [h, `${h} loads`]))) { const o = el('option', t); o.value = v; pickHarness.append(o); }
    pickHarness.addEventListener('change', () => { s.filter.harness = pickHarness.value; drawInstalled(); });
    const pickSource = el('select'); pickSource.setAttribute('aria-label', 'Only the skills from one source');
    for (const [v, t] of [['', 'any source']].concat(SOURCES.map(x => [x, x]))) { const o = el('option', t); o.value = v; pickSource.append(o); }
    pickSource.addEventListener('change', () => { s.filter.source = pickSource.value; drawInstalled(); });
    const rescan = el('button', 'Rescan'); rescan.type = 'button'; rescan.hidden = true;
    rescan.title = 'Read every skills folder again (forge skills scan)';
    rescan.addEventListener('click', () => doRescan());
    const updateAll = el('button', 'Update all', 'primary'); updateAll.type = 'button'; updateAll.hidden = true;
    updateAll.addEventListener('click', () => doUpdate(null));
    inst.bar.append(search, pickHarness, pickSource, rescan, updateAll);

    // ---------- Marketplace ----------
    const mk = { bar: el('div', undefined, 'wt-filters skills-bar'), stamp: el('p', undefined, 'muted skills-stamp'), notes: el('div', undefined, 'wt-notes'), list: el('div', undefined, 'market-list') };
    const msearch = el('input'); msearch.type = 'search'; msearch.placeholder = 'Search the marketplace…'; msearch.setAttribute('aria-label', 'Search the marketplace');
    msearch.addEventListener('input', () => { s.marketText = msearch.value; drawMarket(); });
    const reread = el('button', 'Read the index again'); reread.type = 'button';
    reread.title = 'Fetch the marketplace index now instead of using the copy read in the last hour';
    reread.addEventListener('click', () => loadMarket(true));
    mk.bar.append(msearch, reread);

    function setTab(tab) {
      s.tab = tab === 'market' ? 'market' : 'installed';
      for (const a of tabs.children) if (a.dataset.tab === s.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      lede.textContent = s.tab === 'market'
        ? 'Skills the marketplace offers. An install copies the files, each checked against the index, into the folder each harness you choose reads; nothing it ships is run. forge skills search, install, update and remove do the same.'
        : 'Every skill on this machine, which agent harness loads it, and where it came from: the same catalogue as forge skills list.';
      outcome.replaceChildren();
      if (s.tab === 'market') { panel.replaceChildren(mk.bar, mk.stamp, mk.notes, mk.list); drawMarket(); }
      else { panel.replaceChildren(inst.bar, inst.stamp, inst.notes, inst.table, inst.legend); drawInstalled(); }
    }

    function line(text, cls) { const p = el('p', text, cls); return p; }
    function showLines(title, lines) {
      const box = el('div', undefined, 'skills-result');
      if (title) box.append(el('strong', title));
      const ul = el('ul');
      for (const l of lines) {
        const li = el('li', undefined, l.ok ? '' : 'warn');
        if (l.folder) li.append(el('span', l.folder, 'mono'), el('span', ' ' + l.text)); else li.append(el('span', l.text));
        ul.append(li);
      }
      box.append(ul);
      outcome.replaceChildren(box);
    }
    function showFailure(res, what) {
      const t = res && res.status === 409 && res.error === 'busy' ? 'busy: another skills change is running' : UI.outcomeText(res).text;
      outcome.replaceChildren(line(`${what}: ${t}`, 'warn'));
    }

    // ---------- drawing: Installed ----------
    function drawNotes() {
      const c = s.catalogue, out = [];
      if (s.catError) out.push(line(`Could not read the catalogue (${s.catError}).`, 'warn'));
      if (c) {
        const missing = HARNESSES.filter(h => obj(c.installed)[h] === false);
        if (missing.length) out.push(line(`Not on PATH here: ${missing.join(', ')}.`));
        const docs = HARNESSES.filter(h => obj(c.evidence)[h] === 'docs');
        if (docs.length) out.push(line(`${docs.join(' and ')}: from their docs, not checked against the CLI yet.`));
        if (list(c.broken).length) out.push(line(`${list(c.broken).length} broken link${list(c.broken).length === 1 ? '' : 's'} in skills folders: forge doctor lists them.`));
      }
      inst.notes.replaceChildren(...out);
    }
    function nameCell(e) {
      const box = el('span', undefined, 'skill-name');
      box.append(el('strong', e.name));
      if (clashes(e)) { const c = el('span', 'clash', 'chip skill-clash'); c.title = strings(e.clash).length ? `other skills named ${e.name}: ${strings(e.clash).join(', ')}` : 'another skill goes by the same name in a harness'; box.append(c); }
      if (e.problem) box.append(el('span', String(e.problem), 'warn'));
      if (e.description) box.append(el('span', String(e.description), 'muted skill-desc'));
      box.title = [e.id, ...list(e.installs).map(i => short(i && i.path, home()))].filter(Boolean).join('\n');
      return box;
    }
    function harnessCell(e, h) {
      const c = cellOf(e, h, home()), box = el('span', undefined, 'skill-cell is-' + c.state);
      box.append(el('i', undefined, 'lamp ' + (c.state === 'yes' ? (c.clash ? 'fnd-amber' : 'st-pass') : c.state === 'skip' ? 'st-pending' : 'lamp-off')), el('span', c.text));
      if (c.clash) box.append(el('span', 'clash', 'skill-clash-mark'));
      box.title = c.title;
      return box;
    }
    function actionsCell(e) {
      const box = el('span', undefined, 'skill-actions'), name = marketName(e), up = updateOf(e, s.market);
      if (up && s.controls) {
        const b = el('button', `Update to ${up.version}`, 'primary'); b.type = 'button'; b.disabled = s.busy;
        b.addEventListener('click', () => doUpdate([up.name]));
        box.append(b);
      } else if (up) box.append(el('span', `${up.version} available`, 'tag'));
      if (name && s.controls) {
        const b = el('button', 'Remove', 'ui-danger'); b.type = 'button'; b.disabled = s.busy;
        b.addEventListener('click', () => doRemove(name, list(e.installs).map(i => short(i && i.path, home())).filter(Boolean)));
        box.append(b);
      } else if (!name) box.append(el('span', { plugin: 'from a plugin: its harness manages it', extension: 'from an extension: its page in the dashboard app manages it' }[obj(e.source).kind] || 'not from the marketplace', 'muted'));
      return box;
    }
    const columns = () => [
      { id: 'name', label: 'Skill', hideable: false, value: e => e.name, cell: nameCell },
      ...HARNESSES.map(h => ({ id: 'h-' + h, label: h, cls: 'skill-col', value: e => ({ yes: 2, skip: 1, none: 0 })[cellOf(e, h).state], cell: e => harnessCell(e, h) })),
      { id: 'from', label: 'From', value: e => sourceText(e.source, home()), cell: e => { const n = el('span', sourceText(e.source, home())); n.title = n.textContent; return n; } },
      { id: 'version', label: 'Version', value: e => e.version || obj(e.source).version || null, cell: e => e.version || obj(e.source).version || '—' },
      { id: 'license', label: 'License', value: e => e.license, cell: e => e.license || '—', hidden: true },
      { id: 'actions', label: 'Update or remove', sortable: false, cls: 'wt-command-col', cell: actionsCell },
    ];
    function drawInstalledNow() {
      drawNotes();
      const c = s.catalogue;
      const ups = c ? list(c.skills).map(e => updateOf(e, s.market)).filter(Boolean) : [];
      updateAll.hidden = !s.controls || ups.length < 2;
      updateAll.textContent = `Update all (${ups.length})`;
      updateAll.disabled = s.busy;
      rescan.hidden = !s.controls; rescan.disabled = s.busy || s.catLoading;
      if (!c) { inst.stamp.textContent = s.catLoading ? 'Reading the catalogue… the first read scans every skills folder, so it can take a few seconds.' : ''; inst.table.replaceChildren(); return; }
      const scanned = ago(c.scanned_at, now());
      inst.stamp.textContent = `${list(c.skills).length} skill${list(c.skills).length === 1 ? '' : 's'}${scanned ? ', scanned ' + scanned : ''}`
        + (c.repo ? `, with the project folders of ${short(c.repo, home())}` : '') + (ups.length ? ` · ${ups.length} update${ups.length === 1 ? '' : 's'} available` : '');
      const rows = filterSkills(c.skills, s.filter);
      if (!rows.length) {
        inst.table.replaceChildren(el('p', list(c.skills).length ? 'No skill matches these filters.' : 'No skills found in the folders the harnesses read. The Marketplace tab installs some.', 'muted'));
        return;
      }
      inst.table.replaceChildren();
      root.ForgeTable.render(inst.table, { id: 'skills', label: 'Skills', columns: columns(), rows, className: 'wt-grid skills-grid',
        prefs: ctx.tablePrefs ? ctx.tablePrefs('skills') : null, savePrefs: p => ctx.saveTablePrefs && ctx.saveTablePrefs('skills', p) });
    }
    const drawInstalled = () => { if (s.tab !== 'installed') return; if (UI.guard) UI.guard(inst.table, drawInstalledNow); else drawInstalledNow(); };

    // ---------- drawing: Marketplace ----------
    function harnessBoxes(entry, plan) {
      const box = el('fieldset', undefined, 'market-harnesses');
      box.append(el('legend', 'For'));
      const chosen = new Set(startHarnesses(plan)), listed = strings(entry.harnesses);
      for (const h of HARNESSES) {
        const l = el('label'), c = el('input'); c.type = 'checkbox'; c.value = h; c.checked = chosen.has(h);
        if (listed.length && !listed.includes(h)) l.title = `the index does not list ${h} for ${entry.name}`;
        l.append(c, el('span', ' ' + h));
        box.append(l);
      }
      return box;
    }
    const chosenHarnesses = box => Array.from(box.querySelectorAll('input[type=checkbox]')).filter(c => c.checked).map(c => c.value);
    // The install panel of one entry: its dry run (the folders and what holds them now), the harnesses, Install.
    function installPanel(entry) {
      const box = el('div', undefined, 'market-install'), plan = s.plans.get(entry.name);
      if (!plan) { box.append(el('p', 'Working out where it would go…', 'muted')); return box; }
      const boxes = harnessBoxes(entry, plan.data);
      boxes.addEventListener('change', () => dryRun(entry, chosenHarnesses(boxes)));
      box.append(boxes);
      if (plan.error) { box.append(el('p', plan.error, 'warn'), el('p', 'Tick the harnesses to install it for.', 'muted')); return box; }
      const ul = el('ul', undefined, 'market-targets');
      for (const t of targetLines(plan.data, home())) {
        const li = el('li', undefined, t.keep ? 'warn' : '');
        li.append(el('span', t.folder, 'mono'), el('span', ` for ${t.for.join(', ') || '—'}: ${t.text}`));
        ul.append(li);
      }
      if (!ul.children.length) ul.append(el('li', 'Choose at least one harness.', 'muted'));
      box.append(ul);
      for (const n of strings(plan.data.notes)) box.append(el('p', n, 'muted'));
      let force = null;
      if (needsForce(plan.data, home())) {
        const l = el('label', undefined, 'market-force'); force = el('input'); force.type = 'checkbox';
        l.append(force, el('span', ' Replace those folders too (what is in them now is lost)'));
        box.append(l);
      }
      const keys = el('div', undefined, 'ctl-keys');
      const go = el('button', 'Install', 'primary'); go.type = 'button'; go.disabled = s.busy || !targetLines(plan.data).length;
      const cancel = el('button', 'Cancel'); cancel.type = 'button';
      cancel.addEventListener('click', () => { s.open = null; drawMarket(); });
      go.addEventListener('click', () => doInstall(entry, chosenHarnesses(boxes), !!(force && force.checked), plan.data, box));
      keys.append(go, cancel);
      box.append(keys);
      return box;
    }
    function card(e) {
      const st = marketState(e), box = el('article', undefined, 'market-entry is-' + st.state);
      box.dataset.name = e.name;
      const top = el('div', undefined, 'market-top');
      top.append(el('h3', e.name), el('span', e.version || String(e.commit || '').slice(0, 12) || 'not pinned yet', 'tag'));
      if (e.license) top.append(el('span', e.license, 'muted'));
      top.append(el('span', st.text, 'chip market-state st-' + (st.state === 'installed' ? 'pass' : st.state === 'outdated' ? 'pending' : 'unknown')));
      box.append(top);
      if (e.description) box.append(el('p', String(e.description), 'market-desc'));
      const meta = el('p', undefined, 'muted market-meta');
      const bits = [strings(e.harnesses).length ? 'for ' + strings(e.harnesses).join(', ') : 'for every harness',
        `${e.file_count || 0} file${e.file_count === 1 ? '' : 's'}, ${humanBytes(e.size)}`, strings(e.tags).length ? strings(e.tags).join(', ') : null].filter(Boolean);
      meta.append(el('span', bits.join(' · ')));
      if (typeof e.repo === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(e.repo)) {
        const a = el('a', e.repo); a.href = 'https://github.com/' + e.repo + (e.path ? '/tree/' + encodeURIComponent(e.commit || 'HEAD') + '/' + String(e.path).split('/').map(encodeURIComponent).join('/') : '');
        a.target = '_blank'; a.rel = 'noopener noreferrer';
        meta.append(el('span', ' · '), a);
      }
      box.append(meta);
      for (const c of list(e.installed).filter(x => x && typeof x.folder === 'string')) {
        box.append(el('p', `${short(c.folder, home())}: ${c.version || String(c.commit || '').slice(0, 12)}${strings(c.readers).length ? ' for ' + strings(c.readers).join(', ') : ''}`, 'muted mono market-copy'));
      }
      if (s.controls && e.commit) {
        const keys = el('div', undefined, 'ctl-keys');
        if (s.open !== e.name) {
          const b = el('button', st.state === 'none' ? 'Install…' : 'Install for more harnesses…', st.state === 'none' ? 'primary' : ''); b.type = 'button'; b.disabled = s.busy;
          b.addEventListener('click', () => { s.open = e.name; drawMarket(); dryRun(e, null); });
          keys.append(b);
        }
        if (st.state === 'outdated') {
          const b = el('button', `Update to ${e.version || 'the new version'}`, 'primary'); b.type = 'button'; b.disabled = s.busy;
          b.addEventListener('click', () => doUpdate([e.name]));
          keys.append(b);
        }
        if (st.state !== 'none') {
          const b = el('button', 'Remove', 'ui-danger'); b.type = 'button'; b.disabled = s.busy;
          b.addEventListener('click', () => doRemove(e.name, list(e.installed).map(c => short(c.folder, home()))));
          keys.append(b);
        }
        box.append(keys);
        if (s.open === e.name) box.append(installPanel(e));
      } else if (!e.commit) box.append(el('p', 'Not pinned to a version yet: the marketplace pins new entries within a day.', 'muted'));
      return box;
    }
    function drawMarketNow() {
      const m = s.market, notes = [];
      reread.disabled = s.marketLoading;
      if (s.marketError) notes.push(line(`The marketplace could not be read: ${whyUnread(s.marketError)}`, 'warn'));
      if (!m) { mk.stamp.textContent = s.marketLoading ? 'Reading the marketplace index…' : ''; mk.notes.replaceChildren(...notes); mk.list.replaceChildren(); return; }
      const read = ago(m.fetched, now());
      mk.stamp.textContent = `${list(m.skills).length} skill${list(m.skills).length === 1 ? '' : 's'} in ${String(m.index || 'the index')}${read ? `, read ${read}` : ''}${m.cached ? ' (kept for an hour)' : ''}`;
      if (m.error) notes.push(line(`The index could not be read just now, so this is the copy from ${read || 'earlier'}: ${m.error}`, 'warn'));
      for (const p of strings(m.problems)) notes.push(line('Index: ' + p, 'muted'));
      if (!s.controls) notes.push(line('Read-only: this page installs nothing. forge skills install NAME does it from a terminal.', 'muted'));
      mk.notes.replaceChildren(...notes);
      const rows = filterMarket(m.skills, s.marketText);
      mk.list.replaceChildren(...(rows.length ? rows.map(card) : [el('p', list(m.skills).length ? 'Nothing matches.' : 'The index lists no skills.', 'muted')]));
    }
    const drawMarket = () => { if (s.tab !== 'market') return; if (UI.guard) UI.guard(mk.list, drawMarketNow); else drawMarketNow(); };

    // ---------- loading ----------
    async function loadCatalogue() {
      s.catLoading = true; drawInstalled();
      const res = await UI.get('/api/skills');
      s.catLoading = false;
      if (res.ok) { s.catalogue = res.data; s.catError = null; } else s.catError = res.detail || res.error;
      drawInstalled();
    }
    async function loadMarket(refresh) {
      if (s.marketLoading) return;
      s.marketLoading = true; drawMarket();
      const res = await UI.get('/api/skills/market' + (refresh ? '?refresh=1' : ''));
      s.marketLoading = false;
      if (res.ok) { s.market = res.data; s.marketError = null; } else s.marketError = res.detail || res.error;
      drawMarket(); drawInstalled();
    }

    // ---------- actions: each a dry run or a confirmation first ----------
    async function dryRun(entry, harnesses) {
      const body = { name: entry.name, dry_run: true }, mine = ++s.planSeq;   // the last box ticked wins
      if (harnesses) body.harnesses = harnesses;
      if (harnesses && !harnesses.length) { s.plans.set(entry.name, { data: { harnesses: [], targets: [], notes: [] } }); drawMarket(); return; }
      const res = await UI.post('/api/skills/install', body);
      if (!host.isConnected || mine !== s.planSeq) return;
      s.plans.set(entry.name, res.ok ? { data: res.data } : { error: UI.outcomeText(res).text });
      drawMarket();
    }
    async function doInstall(entry, harnesses, force, plan, panelBox) {
      if (s.busy || !harnesses.length) return;
      const folders = targetLines(plan, home()).filter(t => force || !t.keep).map(t => t.folder);
      if (!folders.length) { outcome.replaceChildren(line('Every folder is left as it is: tick "Replace those folders too" to install anyway.', 'warn')); return; }
      const yes = await UI.confirmInline(panelBox, confirmInstall(entry, folders) + (force ? ' The folders installed by hand or changed are replaced.' : ''), { danger: force });
      if (!yes || !host.isConnected) return;
      s.busy = true; drawMarket();
      outcome.replaceChildren(line(`Installing ${entry.name}… each file is downloaded and checked.`, 'muted'));
      const res = await UI.post('/api/skills/install', { name: entry.name, harnesses, force });
      s.busy = false;
      if (!host.isConnected) return;
      if (!res.ok) showFailure(res, `${entry.name} was not installed`);
      else { showLines(res.data.partial ? `${entry.name}: some folders were left as they were` : `Installed ${entry.name}`, installLines(res.data, home())); s.open = null; s.plans.delete(entry.name); }
      await Promise.all([loadMarket(false), loadCatalogue()]);
    }
    async function doUpdate(names) {
      if (s.busy) return;
      const what = names ? names.join(', ') : 'every skill installed from the marketplace';
      const yes = await UI.confirmInline(outcome, `Update ${what} to the marketplace's version? A copy changed since it was installed is left as it is.`);
      if (!yes || !host.isConnected) return;
      s.busy = true; drawInstalled(); drawMarket();
      outcome.replaceChildren(line(`Updating ${what}…`, 'muted'));
      const res = await UI.post('/api/skills/update', names ? { names } : {});
      s.busy = false;
      if (!host.isConnected) return;
      if (!res.ok) showFailure(res, 'Nothing was updated');
      else {
        const lines = updateLines(res.data, home());
        showLines(lines.length ? 'Update' : 'Nothing to update', lines.flatMap(l => [{ folder: null, text: l.text, ok: l.ok }, ...l.skipped.map(x => ({ folder: null, text: x, ok: false }))]));
      }
      await Promise.all([loadMarket(false), loadCatalogue()]);
    }
    async function doRemove(name, folders) {
      if (s.busy) return;
      const yes = await UI.confirmInline(outcome, confirmRemove(name, folders), { danger: true });
      if (!yes || !host.isConnected) return;
      s.busy = true; drawInstalled(); drawMarket();
      const res = await UI.post('/api/skills/remove', { name });
      s.busy = false;
      if (!host.isConnected) return;
      if (!res.ok) showFailure(res, `${name} was not removed`);
      else showLines(res.data.partial ? `${name}: nothing was removed` : `Removed ${name}`, removeLines(res.data, home()));
      await Promise.all([loadMarket(false), loadCatalogue()]);
    }
    async function doRescan() {
      if (s.busy) return;
      s.busy = true; rescan.textContent = 'Scanning…'; drawInstalled();
      const res = await UI.post('/api/skills/scan', {});
      s.busy = false; rescan.textContent = 'Rescan';
      if (!host.isConnected) return;
      if (res.ok) { s.catalogue = res.data; s.catError = null; outcome.replaceChildren(line(`Scanned: ${list(res.data.skills).length} skills.`, 'muted')); }
      else showFailure(res, 'The scan failed');
      drawInstalled();
    }

    setTab(s.tab);
    loadCatalogue();
    loadMarket(false);
    UI.controlsEnabled().then(on => {
      if (!on || !host.isConnected) return;
      s.controls = true;
      drawInstalled(); drawMarket();
    });
    return {
      go(tab) { if ((tab === 'market' ? 'market' : 'installed') !== s.tab) setTab(tab); },
      reload() { loadCatalogue(); loadMarket(false); },
    };
  }

  return { render, HARNESSES, short, sourceText, cellOf, clashes, updateOf, marketName, filterSkills, filterMarket, whyUnread, marketState, humanBytes, ago,
    startHarnesses, targetLines, needsForce, installLines, removeLines, updateLines, confirmInstall, confirmRemove };
});
