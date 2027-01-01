/* forge-ui Agents screen (#239): the named agents forge hands to a task's implementer or reviewer
   (window.ForgeAgents, and a CommonJS module under node:test). Route #/agents (your agents) or #/agents/<project id>
   (a repository's agents as well: one of the same name as yours wins there). An agent is a set of skills from the
   catalogue (the Skills screen), a mode (isolated: only those skills; additive: the harness's own too), the roles it
   is for, and instructions put at the top of the prompt. With write controls the page creates, edits and deletes
   agents through POST /api/agents (`forge agents create --force`, `forge agents remove`); a delete asks first.
   A run takes an agent in its Controls: per task, or for every task of a difficulty that has not started.
   The pure helpers are tested in ui/tests/js/agentsview.test.js. All API values enter the page as text.
   ctx = { project: <8-hex id> | null }. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ForgeAgents = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const list = v => Array.isArray(v) ? v : [];
  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const strings = v => list(v).filter(x => typeof x === 'string' && x);
  const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;                          // scripts/forge_agents.py NAME
  const HARNESSES = ['claude', 'openclaude', 'codex', 'opencode', 'antigravity', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe'];
  const CANNOT_HIDE = ['openclaude', 'antigravity', 'grok'];          // scripts/forge_skillset.py SUPPORT: no hiding
  const MAX_DESCRIPTION = 300, MAX_INSTRUCTIONS = 32000, MAX_SKILLS = 64;   // forge_ui/skillsctl.py
  const ROLE_LABEL = { dwarf: 'implementer', qa: 'reviewer' };
  const PICK_SHOWN = 60;

  /* ---------- pure ---------- */
  // An empty editor, or one holding an agent as GET /api/agents lists it.
  function draftOf(agent) {
    const a = obj(agent);
    return { name: typeof a.name === 'string' ? a.name : '', level: a.level === 'repo' ? 'repo' : 'user', editing: !!a.name,
      description: typeof a.description === 'string' ? a.description : '', mode: a.mode === 'additive' ? 'additive' : 'isolated',
      fallback: a.fallback === 'additive' ? 'additive' : 'refuse', roles: strings(a.roles).filter(r => r === 'dwarf' || r === 'qa'),
      skills: strings(a.skills), instructions: typeof a.instructions === 'string' ? a.instructions : '' };
  }
  // {ok, errors: {field: text}}: what the server would refuse before the CLI is asked (the CLI checks the skills).
  function validate(draft, project) {
    const d = obj(draft), errors = {};
    if (!NAME.test(String(d.name || ''))) errors.name = '1 to 64 lowercase letters, digits, - or _, starting with a letter or digit';
    const desc = String(d.description || '');
    if (desc.length > MAX_DESCRIPTION || /[\u0000-\u001f\u007f]/.test(desc)) errors.description = `one line of at most ${MAX_DESCRIPTION} characters`;
    if (String(d.instructions || '').length > MAX_INSTRUCTIONS) errors.instructions = `at most ${MAX_INSTRUCTIONS} characters`;
    if (String(d.instructions || '').includes('\u0000')) errors.instructions = 'no NUL character';
    if (strings(d.skills).length > MAX_SKILLS) errors.skills = `at most ${MAX_SKILLS} skills`;
    if (d.level === 'repo' && !project) errors.level = 'a repository agent needs a repository: choose one above';
    return { ok: !Object.keys(errors).length, errors };
  }
  // The POST /api/agents body of a save. A new agent is created (refused when one has the name); an edit replaces it.
  function saveBody(draft, project) {
    const d = obj(draft);
    const body = { action: 'save', name: String(d.name || ''), level: d.level === 'repo' ? 'repo' : 'user', create: !d.editing,
      description: String(d.description || '').trim(), skills: Array.from(new Set(strings(d.skills))), mode: d.mode === 'additive' ? 'additive' : 'isolated',
      fallback: d.fallback === 'additive' ? 'additive' : 'refuse', roles: strings(d.roles).filter(r => r === 'dwarf' || r === 'qa'),
      instructions: String(d.instructions || '') };
    if (project) body.project = project;
    return body;
  }
  const removeBody = (agent, project) => Object.assign({ action: 'remove', name: agent.name, level: agent.level === 'repo' ? 'repo' : 'user' }, project ? { project } : {});
  // How the editor names a catalogue skill: its name, or its id when two skills share the name (the CLI asks for one).
  function skillRef(entry, catalogue) {
    const e = obj(entry), same = list(obj(catalogue).skills).filter(x => x && x.name === e.name);
    return same.length > 1 && e.id ? e.id : e.name;
  }
  // The catalogue entry a skill reference means (its id, its name, or a harness's name for it), or null.
  function resolve(ref, catalogue) {
    const skills = list(obj(catalogue).skills).filter(x => x && typeof x === 'object');
    return skills.find(e => e.id === ref) || skills.find(e => e.name === ref)
      || skills.find(e => Object.values(obj(e.harnesses)).some(h => h && h.name === ref)) || null;
  }
  // The skills a picker offers: filter = {text, harness ('' or one that must load it)}; the ones chosen are left out.
  function pickable(catalogue, filter, chosen) {
    const f = obj(filter), words = String(f.text || '').toLowerCase().split(/\s+/).filter(Boolean), have = new Set(strings(chosen));
    return list(obj(catalogue).skills).filter(e => {
      if (!e || typeof e.name !== 'string') return false;
      if (have.has(e.name) || have.has(e.id)) return false;
      if (f.harness && !obj(e.harnesses)[f.harness]) return false;
      const hay = [e.name, e.id, e.description].filter(x => typeof x === 'string').join(' ').toLowerCase();
      return words.every(w => hay.includes(w));
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  // An agent's check in a line: {tone: ok | warn | bad, text, lines}.
  function checkOf(agent) {
    const a = obj(agent);
    if (a.error) return { tone: 'bad', text: 'unreadable', lines: [String(a.error)] };
    const c = obj(a.check), errors = strings(c.errors), warnings = strings(c.warnings);
    if (!a.check) return { tone: 'none', text: '—', lines: [] };
    if (errors.length) return { tone: 'bad', text: `${errors.length} error${errors.length === 1 ? '' : 's'}`, lines: errors.concat(warnings) };
    if (warnings.length) return { tone: 'warn', text: `${warnings.length} note${warnings.length === 1 ? '' : 's'}`, lines: warnings };
    return { tone: 'ok', text: 'ok', lines: [] };
  }
  // Where an agent lives and what it does there, in words.
  function whereText(agent, listing) {
    const a = obj(agent);
    if (a.level === 'repo') return a.shadows ? "this repository's; wins over your agent of the same name" : "this repository's";
    if (a.shadowed_by) return 'yours; hidden here by the repository agent of the same name';
    return obj(listing).repo ? 'yours (every repository)' : 'yours';
  }
  const rolesText = roles => strings(roles).length ? strings(roles).map(r => ROLE_LABEL[r] || r).join(', ') : 'implementer, reviewer';

  /* ---------- the page ---------- */
  function render(host, ctx) {
    const UI = root.ForgeUI, el = (tag, text, cls) => UI.el(tag, text, cls);
    const s = { project: ctx.project || null, projects: null, listing: null, error: null, catalogue: null, controls: false, busy: false,
      draft: null, editOf: null, pick: { text: '', harness: '' }, seq: 0, loading: false };

    const head = el('div', undefined, 'wt-head skills-head');
    head.append(el('h1', 'Agents', 'module-title'));
    const tabs = el('nav', undefined, 'seg skills-tabs');
    tabs.setAttribute('aria-label', 'Skills');
    for (const [label, href, here] of [['Installed', '#/skills', false], ['Marketplace', '#/skills/market', false], ['Agents', '#/agents', true]]) {
      const a = el('a', label); a.href = href; if (here) a.setAttribute('aria-current', 'page'); tabs.append(a);
    }
    head.append(tabs);
    const lede = el('p', 'An agent is a named set of skills, with instructions, that forge hands to the implementer or the reviewer of a task. '
      + "Yours serve every repository; a repository's own live in its .forge/agents and win over yours of the same name. "
      + "A run takes one in its Controls: for one task, or for every task of a difficulty that has not started.", 'muted wt-lede');
    const bar = el('div', undefined, 'wt-filters agents-bar');
    const where = el('label', undefined, 'fnd-field'), pickRepo = el('select');
    pickRepo.setAttribute('aria-label', 'Repository');
    where.append(el('span', 'Repository', 'plate'), pickRepo);
    pickRepo.addEventListener('change', () => { location.hash = pickRepo.value ? '#/agents/' + pickRepo.value : '#/agents'; });
    const fresh = el('button', 'Read again'); fresh.type = 'button';
    fresh.addEventListener('click', () => load());
    const make = el('button', 'New agent', 'primary'); make.type = 'button'; make.hidden = true;
    make.addEventListener('click', () => openEditor(null));
    bar.append(where, fresh, make);
    const notes = el('div', undefined, 'wt-notes');
    const outcome = el('div', undefined, 'wt-notes agents-outcome'); outcome.setAttribute('role', 'status');
    const editorHost = el('div', undefined, 'agents-editor-host');
    const tableHost = el('div', undefined, 'agents-list');
    host.replaceChildren(head, lede, bar, notes, outcome, editorHost, tableHost);

    const line = (text, cls) => el('p', text, cls);
    function drawRepos() {
      const items = [['', 'none: your agents only']];
      for (const p of list(obj(s.projects).projects)) if (p && /^[0-9a-f]{8}$/.test(p.id) && p.exists !== false) items.push([p.id, `${p.name || p.id} (${p.root || ''})`]);
      if (s.project && !items.some(([v]) => v === s.project)) items.push([s.project, s.project]);
      pickRepo.replaceChildren(...items.map(([v, t]) => { const o = el('option', t); o.value = v; return o; }));
      pickRepo.value = s.project || '';
    }
    function skillChip(ref, unknown, onDrop) {
      const c = el('span', undefined, 'skill-chip' + (unknown ? ' is-unknown' : ''));
      c.append(el('span', ref, 'mono'));
      if (unknown) c.title = 'not in the catalogue: rescan on the Skills screen, or remove it';
      if (onDrop) {
        const x = el('button', '×', 'skill-chip-drop'); x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + ref);
        x.addEventListener('click', onDrop);
        c.append(x);
      }
      return c;
    }
    function agentRow(a, shadowed) {
      const tr = el('tr', undefined, 'agent-row' + (shadowed ? ' is-shadowed' : ''));
      tr.dataset.agent = a.name; tr.dataset.level = a.level || 'user';
      const name = el('td'); name.append(el('strong', a.name, 'mono'));
      if (a.description) name.append(el('span', String(a.description), 'muted agent-desc'));
      const place = el('td', whereText(a, s.listing)); if (a.path) place.title = String(a.path);
      const mode = el('td', a.error ? '?' : `${a.mode}${a.mode === 'isolated' && a.fallback === 'additive' ? ' (additive where it cannot hide)' : ''}`);
      const roles = el('td', a.error ? '?' : rolesText(a.roles));
      const skills = el('td', undefined, 'agent-skills');
      for (const ref of strings(a.skills)) skills.append(skillChip(ref, !!s.catalogue && !resolve(ref, s.catalogue)));
      if (!strings(a.skills).length && !a.error) skills.append(el('span', 'none', 'muted'));
      const check = checkOf(a), ck = el('td', undefined, 'agent-check is-' + check.tone);
      ck.append(el('i', undefined, 'lamp ' + (check.tone === 'ok' ? 'st-pass' : check.tone === 'bad' ? 'st-fail' : check.tone === 'warn' ? 'fnd-amber' : 'lamp-off')), el('span', check.text));
      if (check.lines.length) ck.title = check.lines.join('\n');
      const actions = el('td', undefined, 'agent-actions');
      if (s.controls) {
        const edit = el('button', 'Edit'); edit.type = 'button'; edit.disabled = s.busy || !!a.error;
        edit.addEventListener('click', () => openEditor(a));
        const del = el('button', 'Delete', 'ui-danger'); del.type = 'button'; del.disabled = s.busy;
        del.addEventListener('click', () => remove(a, tr));
        actions.append(edit, del);
      }
      tr.append(name, place, mode, roles, skills, ck, actions);
      return tr;
    }
    function drawList() {
      const out = [];
      if (s.error) notes.replaceChildren(line(`Could not read the agents (${s.error}).`, 'warn'));
      else notes.replaceChildren(...(s.controls ? [] : [line('Read-only: this page changes no agent. forge agents create, edit and remove do it from a terminal.', 'muted')]));
      if (!s.listing) { tableHost.replaceChildren(line(s.loading ? 'Reading the agents…' : '', 'muted')); return; }
      const agents = list(s.listing.agents).filter(a => a && a.name), hidden = list(s.listing.shadowed).filter(a => a && a.name);
      if (!agents.length) {
        out.push(line(s.controls ? 'No agents yet. New agent makes one: pick its skills from the catalogue, then choose it for a task in a run\'s Controls.'
          : 'No agents yet.', 'muted agents-empty'));
      } else {
        const table = el('table', undefined, 'agents-table');
        const headRow = el('tr');
        for (const h of ['Agent', 'Where', 'Mode', 'Roles', 'Skills', 'Check', '']) headRow.append(el('th', h));
        const thead = el('thead'); thead.append(headRow);
        const tbody = el('tbody');
        for (const a of agents) tbody.append(agentRow(a, false));
        table.append(thead, tbody);
        out.push(table);
      }
      if (hidden.length) {
        out.push(el('h3', 'Hidden in this repository', 'agents-sub'));
        out.push(line('Your agents of the same name as one of the repository\'s: the repository\'s is the one its runs use.', 'muted'));
        const table = el('table', undefined, 'agents-table'), tbody = el('tbody');
        for (const a of hidden) tbody.append(agentRow(a, true));
        table.append(tbody);
        out.push(table);
      }
      tableHost.replaceChildren(...out);
    }
    const draw = () => { if (UI.guard) UI.guard(tableHost, drawList); else drawList(); };

    // ---------- the editor ----------
    function openEditor(agent) {
      s.draft = draftOf(agent);
      if (!agent && s.project) s.draft.level = 'repo';
      s.editOf = agent ? { name: agent.name, level: agent.level } : null;
      s.pick = { text: '', harness: '' };
      outcome.replaceChildren();
      drawEditor();
      const first = editorHost.querySelector(agent ? 'textarea, input:not(:disabled)' : 'input');
      if (first) first.focus({ preventScroll: false });
    }
    function closeEditor() { s.draft = null; s.editOf = null; editorHost.replaceChildren(); }
    function fieldBox(label, control, help, id) {
      const box = el('div', undefined, 'agent-field');
      const l = el('label', label, 'agent-label'); if (id) { l.htmlFor = id; control.id = id; }
      box.append(l, control);
      if (help) box.append(el('p', help, 'muted agent-help'));
      const err = el('p', undefined, 'warn agent-error'); err.hidden = true; box.append(err);
      return { box, err };
    }
    function bankOf(options, value, pick) {
      const seg = el('div', undefined, 'seg ctl-bank');
      seg.setAttribute('role', 'group');
      for (const [v, t, title] of options) {
        const b = el('button', t); b.type = 'button'; b.dataset.value = v; b.setAttribute('aria-pressed', String(v === value));
        if (title) b.title = title;
        b.addEventListener('click', () => { for (const x of seg.children) x.setAttribute('aria-pressed', String(x === b)); pick(v); });
        seg.append(b);
      }
      return seg;
    }
    function drawEditor() {
      const d = s.draft;
      if (!d) { editorHost.replaceChildren(); return; }
      const form = el('form', undefined, 'agent-editor');
      form.noValidate = true;
      form.append(el('h3', d.editing ? `Edit ${d.name}` : 'New agent'));
      const errs = {};
      // name and where
      const name = el('input'); name.type = 'text'; name.value = d.name; name.autocomplete = 'off'; name.spellcheck = false; name.disabled = d.editing;
      name.placeholder = 'e.g. frontend';
      name.addEventListener('input', () => { d.name = name.value.trim(); });
      const nf = fieldBox('Name', name, d.editing ? 'To rename it, make a new agent and delete this one.' : 'Lowercase letters, digits, - or _. Runs and the CLI name it so.', 'agent-name');
      errs.name = nf.err; form.append(nf.box);
      const lv = bankOf([['user', 'Yours', 'serves every repository'], ['repo', "This repository's", 'kept in the repository\'s .forge/agents; wins there over yours of the same name']], d.level, v => { d.level = v; });
      if (d.editing || !s.project) for (const b of lv.children) b.disabled = d.editing || (b.dataset.value === 'repo' && !s.project);
      const lf = fieldBox('Where', lv, s.project ? null : 'Choose a repository above to keep one in a repository.');
      errs.level = lf.err; form.append(lf.box);
      const desc = el('input'); desc.type = 'text'; desc.value = d.description; desc.maxLength = MAX_DESCRIPTION; desc.placeholder = 'what it is for, in a line';
      desc.addEventListener('input', () => { d.description = desc.value; });
      const df = fieldBox('Description', desc, null, 'agent-description'); errs.description = df.err; form.append(df.box);
      // mode, fallback, roles
      const fallbackBox = el('div');
      const drawFallback = () => {
        fallbackBox.replaceChildren();
        if (d.mode !== 'isolated') return;
        const fb = bankOf([['refuse', 'Refuse', 'plan refuses this agent on such a harness'], ['additive', 'Run additive', 'the harness keeps its own skills there']], d.fallback, v => { d.fallback = v; drawFallback(); });
        const f = fieldBox('Where it cannot hide skills', fb, `${CANNOT_HIDE.join(', ')} cannot hide their own skills: ${d.fallback === 'additive' ? 'it runs additive there.' : 'plan refuses this agent there.'}`);
        fallbackBox.append(f.box);
      };
      const mode = bankOf([['isolated', 'Isolated', 'only its own skills: the harness\'s others are hidden'], ['additive', 'Additive', "the harness's own skills too"]], d.mode, v => { d.mode = v; drawFallback(); });
      form.append(fieldBox('Mode', mode, 'Isolated: the attempt has only these skills. Additive: the harness keeps its own as well.').box, fallbackBox);
      drawFallback();
      const roles = el('div', undefined, 'agent-roles');
      for (const r of ['dwarf', 'qa']) {
        const l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = d.roles.includes(r); c.value = r;
        c.addEventListener('change', () => { d.roles = Array.from(roles.querySelectorAll('input')).filter(x => x.checked).map(x => x.value); });
        l.append(c, el('span', ' ' + ROLE_LABEL[r]));
        roles.append(l);
      }
      form.append(fieldBox('Roles', roles, 'None ticked: both.').box);
      // skills: the chosen ones, then the picker
      const chosen = el('div', undefined, 'agent-chosen');
      const pickList = el('div', undefined, 'agent-pick-list');
      const drawChosen = () => {
        chosen.replaceChildren(...(d.skills.length ? d.skills.map(ref => skillChip(ref, !!s.catalogue && !resolve(ref, s.catalogue), () => { d.skills = d.skills.filter(x => x !== ref); drawChosen(); drawPick(); }))
          : [el('span', 'none yet: add some below', 'muted')]));
      };
      const drawPick = () => {
        if (!s.catalogue) { pickList.replaceChildren(line('Reading the catalogue…', 'muted')); return; }
        const rows = pickable(s.catalogue, s.pick, d.skills);
        const shown = rows.slice(0, PICK_SHOWN).map(e => {
          const row = el('div', undefined, 'agent-pick');
          const add = el('button', 'Add'); add.type = 'button'; add.setAttribute('aria-label', 'Add ' + e.name);
          add.addEventListener('click', () => { d.skills = d.skills.concat([skillRef(e, s.catalogue)]); drawChosen(); drawPick(); });
          const loads = HARNESSES.filter(h => obj(e.harnesses)[h]);
          row.append(add, el('span', skillRef(e, s.catalogue), 'mono'), el('span', loads.length ? loads.join(', ') : 'no harness loads it on its own', 'muted agent-pick-loads'));
          if (e.description) row.append(el('span', String(e.description), 'muted agent-pick-desc'));
          return row;
        });
        if (rows.length > PICK_SHOWN) shown.push(line(`${rows.length - PICK_SHOWN} more: narrow the search.`, 'muted'));
        pickList.replaceChildren(...(shown.length ? shown : [line(list(s.catalogue.skills).length ? 'No other skill matches.' : 'The catalogue holds no skills: install some on the Skills screen.', 'muted')]));
      };
      const pickBar = el('div', undefined, 'agent-pick-bar');
      const ps = el('input'); ps.type = 'search'; ps.placeholder = 'Find a skill…'; ps.setAttribute('aria-label', 'Find a skill to add'); ps.value = s.pick.text;
      ps.addEventListener('input', () => { s.pick.text = ps.value; drawPick(); });
      const ph = el('select'); ph.setAttribute('aria-label', 'Only the skills a harness loads');
      for (const [v, t] of [['', 'any harness']].concat(HARNESSES.map(h => [h, `${h} loads it`]))) { const o = el('option', t); o.value = v; ph.append(o); }
      ph.value = s.pick.harness;
      ph.addEventListener('change', () => { s.pick.harness = ph.value; drawPick(); });
      pickBar.append(ps, ph);
      const skillsBox = el('div'); skillsBox.append(chosen, pickBar, pickList);
      const sf = fieldBox('Skills', skillsBox, 'From the catalogue. A skill no harness loads on its own is handed to each attempt by forge.');
      errs.skills = sf.err; form.append(sf.box);
      drawChosen(); drawPick();
      s.redrawPick = () => { drawChosen(); drawPick(); };   // the catalogue arrived: only the skills part changes
      // instructions
      const text = el('textarea'); text.rows = 8; text.value = d.instructions; text.placeholder = 'Put at the top of the prompt of each attempt this agent runs (optional).';
      text.addEventListener('input', () => { d.instructions = text.value; });
      const tf = fieldBox('Instructions', text, null, 'agent-instructions'); errs.instructions = tf.err; form.append(tf.box);
      // save, cancel
      const keys = el('div', undefined, 'ctl-keys');
      const save = el('button', d.editing ? 'Save' : 'Create', 'primary'); save.type = 'submit'; save.disabled = s.busy;
      const cancel = el('button', 'Cancel'); cancel.type = 'button';
      cancel.addEventListener('click', closeEditor);
      keys.append(save, cancel);
      const said = el('div', undefined, 'agent-said'); said.setAttribute('role', 'status');
      form.append(keys, said);
      form.addEventListener('submit', e => { e.preventDefault(); submit(errs, said); });
      form.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closeEditor(); } });
      editorHost.replaceChildren(form);
    }
    async function submit(errs, said) {
      const d = s.draft;
      if (!d || s.busy) return;
      for (const k of Object.keys(errs)) { errs[k].hidden = true; errs[k].textContent = ''; }
      const v = validate(d, s.project);
      if (!v.ok) {
        for (const [k, t] of Object.entries(v.errors)) if (errs[k]) { errs[k].textContent = t; errs[k].hidden = false; }
        said.replaceChildren(line('Not saved: fix the fields marked above.', 'warn'));
        return;
      }
      s.busy = true; said.replaceChildren(line('Saving… the skills are checked against the catalogue.', 'muted'));
      const res = await UI.post('/api/agents', saveBody(d, s.project));
      s.busy = false;
      if (!host.isConnected) return;
      if (!res.ok) {
        const check = obj(obj(res.result).check);
        const lines = strings(check.errors);
        said.replaceChildren(line(`Not saved: ${lines.length ? '' : UI.outcomeText(res).text}`, 'warn'));
        if (lines.length) { const ul = el('ul', undefined, 'warn'); for (const l of lines) ul.append(el('li', l)); said.append(ul); }
        return;
      }
      const warnings = strings(obj(res.data.check).warnings);
      closeEditor();
      const box = el('div');
      box.append(line(`Saved ${d.name}${d.level === 'repo' ? " as this repository's agent" : ''}. A run takes it in its Controls: per task, or for every task of a difficulty that has not started.`));
      if (res.data.other && res.data.in_use === 'repo' && d.level === 'user') box.append(line('This repository has its own agent of that name: that one is the one its runs use.', 'muted'));
      for (const w of warnings) box.append(line('Note: ' + w, 'muted'));
      outcome.replaceChildren(box);
      await load();
    }
    async function remove(agent, row) {
      if (s.busy) return;
      const cell = row.querySelector('.agent-actions') || outcome;
      const yes = await UI.confirmInline(cell, `Delete agent ${agent.name} (${agent.path || whereText(agent, s.listing)})? Runs already planned keep their own copy of it.`, { danger: true });
      if (!yes || !host.isConnected) return;
      s.busy = true; draw();
      const res = await UI.post('/api/agents', removeBody(agent, s.project));
      s.busy = false;
      if (!host.isConnected) return;
      if (!res.ok) outcome.replaceChildren(line(`${agent.name} was not deleted: ${UI.outcomeText(res).text}`, 'warn'));
      else {
        const left = obj(res.data.in_use);
        outcome.replaceChildren(line(`Deleted ${agent.name}.${left.name ? ` The ${left.level === 'repo' ? "repository's" : 'user'} agent of that name is the one in use now.` : ''}`));
        if (s.editOf && s.editOf.name === agent.name && s.editOf.level === agent.level) closeEditor();
      }
      await load();
    }

    async function load() {
      const mine = ++s.seq;
      s.loading = true; fresh.disabled = true; draw();
      const res = await UI.get('/api/agents' + (s.project ? '?project=' + encodeURIComponent(s.project) : ''));
      if (mine !== s.seq || !host.isConnected) return;
      s.loading = false; fresh.disabled = false;
      if (res.ok) { s.listing = res.data; s.error = null; } else { s.error = res.detail || res.error; }
      draw();
    }
    async function loadCatalogue() {
      const res = await UI.get('/api/skills');
      if (!host.isConnected) return;
      if (res.ok) { s.catalogue = res.data; draw(); if (s.draft && s.redrawPick) s.redrawPick(); }
    }
    async function loadProjects() {
      const res = await UI.get('/api/projects');
      if (!host.isConnected) return;
      if (res.ok) s.projects = res.data;
      drawRepos();
    }

    drawRepos();
    load();
    loadCatalogue();
    loadProjects();
    UI.controlsEnabled().then(on => {
      if (!on || !host.isConnected) return;
      s.controls = true; make.hidden = false;
      draw();
    });
    return {
      go(project) {
        const p = project || null;
        if (p === s.project) return;
        s.project = p; s.listing = null; closeEditor(); outcome.replaceChildren(); drawRepos(); load();
      },
    };
  }

  return { render, NAME, draftOf, validate, saveBody, removeBody, skillRef, resolve, pickable, checkOf, whereText, rolesText };
});
