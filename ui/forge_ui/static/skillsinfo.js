/* forge-ui: an attempt's agent and skills, and a task's (#239), in the inspector (window.ForgeSkillsInfo, and a
   CommonJS module under node:test). Read-only: it draws what ExecutionDetail.skills and TaskDetail.agents carry
   (ui/docs/api.md), so a read-only page and an exported one show the same. The controls that change a task's agent
   and skills are controls.js's. A blocked skill is listed as blocked: it was kept away on purpose, it is not missing.
   All API values enter the DOM as text. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ForgeSkillsInfo = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const strings = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : [];
  const ROLES = ['dwarf', 'qa'];
  const ROLE_LABEL = { dwarf: 'Implementer', qa: 'Reviewer' };
  // How a skill reached the attempt (scripts/forge_skillset.py prepare): the words and what each means.
  const HOW = {
    native: ['its own', 'the harness loads it from its own skills folders'],
    staged: ['added', 'linked into a skills folder of this attempt alone'],
    inline: ['in the prompt', 'the harness takes no skills folder for one run, so its SKILL.md was put at the top of the prompt'],
  };
  const WHY = { agent: "the agent's", forced: 'forced for the task' };
  const LEVEL = { user: 'yours', repo: 'this repository' };
  const MODE = { isolated: 'isolated: only its skills', additive: "additive: the harness's own skills too" };

  /* ---------- pure ---------- */
  // Where a task's agent comes from (TaskDetail.agents[role].from, the record's agent_from), in words.
  function fromText(from) {
    if (from === 'task') return 'set for this task';
    if (from === 'low' || from === 'medium' || from === 'high') return `the plan's agent for ${from} tasks`;
    if (from === 'role') return "the plan's agent for every task";
    return null;
  }
  // One row per skill the attempt was given: {name, as, how, howText, howTitle, why, state}. state: loaded (the harness
  // said it loaded it), missing (it said what it loaded and this was not among them), inline (in the prompt: no harness
  // lists it), given (the harness says nothing about what it loaded).
  function attemptRows(record) {
    const r = obj(record), loaded = Array.isArray(r.loaded) ? new Set(strings(r.loaded)) : null;
    return (Array.isArray(r.skills) ? r.skills : []).filter(s => s && typeof s.name === 'string' && s.name).map(s => {
      const as = typeof s.as === 'string' && s.as ? s.as : s.name, how = HOW[s.how] || [s.how || '—', ''];
      const state = s.how === 'inline' ? 'inline' : loaded === null ? 'given' : loaded.has(as) || loaded.has(s.name) ? 'loaded' : 'missing';
      return { name: s.name, as, how: s.how || null, howText: how[0], howTitle: how[1], why: WHY[s.why] || (s.why || null), state };
    });
  }
  // The attempt's head line: what ran with what. {agent, mode, fallback} where fallback names the mode asked for when the
  // harness could not run it (an isolated agent on a harness that cannot hide its own skills).
  function attemptHead(record) {
    const r = obj(record);
    const mode = typeof r.mode === 'string' ? r.mode : null, asked = typeof r.asked_mode === 'string' ? r.asked_mode : null;
    return { agent: typeof r.agent === 'string' && r.agent ? r.agent : null, level: LEVEL[r.agent_level] || null,
      from: fromText(r.agent_from), harness: typeof r.harness === 'string' ? r.harness : null, mode,
      modeText: MODE[mode] || mode, fallback: asked && mode && asked !== mode ? asked : null, instructions: r.instructions === true };
  }
  // A role of TaskDetail.agents in one line: "agent ui (set for this task)", "no agent (the plan names none)".
  function roleLine(agents, role) {
    const a = obj(obj(agents)[role]), name = typeof a.agent === 'string' && a.agent ? a.agent : null, from = fromText(a.from);
    return { agent: name, from, forced: strings(a.forced), blocked: strings(a.blocked),
      text: name ? `agent ${name}${from ? ` (${from})` : ''}` : a.from === 'task' ? 'no agent (set for this task)' : 'no agent' };
  }

  /* ---------- drawing ---------- */
  const doc = () => root.document;
  function el(tag, text, cls) {
    const n = doc().createElement(tag);
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (cls) n.className = cls;
    return n;
  }
  function section(host, title) {
    const s = el('section', undefined, 'insp-section skills-info');
    s.append(el('h3', title));
    host.append(s);
    return s;
  }
  function fields(parent, rows) {
    const dl = el('dl', undefined, 'fields');
    for (const [label, value] of rows) {
      if (value === null || value === undefined || value === '') continue;
      dl.append(el('dt', label));
      const dd = el('dd');
      if (typeof value === 'object' && value.nodeType) dd.append(value); else dd.textContent = String(value);
      dl.append(dd);
    }
    parent.append(dl);
  }
  const plate = name => el('span', name, 'plate agent-plate');
  function names(parent, label, items, cls, title) {
    if (!items.length) return;
    const p = el('p', undefined, 'skills-line ' + (cls || ''));
    p.append(el('span', label, 'skills-line-label'));
    for (const n of items) { const c = el('span', n, 'skill-chip ' + (cls || '')); if (title) c.title = title; p.append(c); }
    parent.append(p);
  }

  // ExecutionDetail.skills: the agent and skills one attempt ran with. Nothing is drawn for an attempt without a record
  // (it ran with no agent and no skill of the task's own).
  function attemptSection(host, record) {
    if (!record || typeof record !== 'object') return null;
    const h = attemptHead(record), s = section(host, 'Agent and skills');
    let agent = null;
    if (h.agent) {
      agent = el('span', undefined, 'skills-agent');
      agent.append(plate(h.agent));
      const bits = [h.level, h.from].filter(Boolean).join(', ');
      if (bits) agent.append(el('span', ' ' + bits, 'muted'));
    }
    let mode = h.modeText;
    if (h.fallback) mode = `${h.modeText} (asked ${h.fallback}: ${h.harness || 'this harness'} cannot hide its own skills, and the agent allows additive)`;
    fields(s, [['Agent', agent || 'none'], ['Harness', h.harness], ['Mode', mode], ['Instructions', h.instructions ? "the agent's, at the top of the prompt" : null]]);
    if (h.fallback) s.append(el('p', 'Fell back to additive: the harness also had its own skills.', 'warn skills-fallback'));
    const rows = attemptRows(record);
    if (!rows.length) s.append(el('p', 'No skill was given to this attempt.', 'muted'));
    else {
      const ul = el('ul', undefined, 'skills-given');
      for (const r of rows) {
        const li = el('li', undefined, 'skills-given-row is-' + r.state);
        const lamp = r.state === 'loaded' ? 'st-pass' : r.state === 'missing' ? 'st-fail' : 'st-pending';
        li.append(el('i', undefined, 'lamp ' + lamp), el('span', r.as, 'mono'));
        if (r.as !== r.name) li.append(el('span', `(${r.name})`, 'muted'));
        const how = el('span', r.howText, 'tag');
        if (r.howTitle) how.title = r.howTitle;
        li.append(how);
        if (r.why) li.append(el('span', r.why, 'muted'));
        if (r.state === 'missing') li.append(el('span', 'not in what the harness said it loaded', 'warn'));
        ul.append(li);
      }
      s.append(ul);
    }
    const r = obj(record);
    names(s, 'Blocked', strings(r.blocked), 'is-blocked', 'kept away from this attempt on purpose: blocked, not missing');
    if (strings(r.hidden).length) {
      const d = el('details', undefined, 'skills-hidden'); d.dataset.keep = 'skills-hidden';
      d.append(el('summary', `Hidden from this attempt: ${strings(r.hidden).length}`));
      d.append(el('p', strings(r.hidden).join(', '), 'mono'));
      s.append(d);
    }
    if (Array.isArray(r.loaded)) {
      const extra = strings(r.unexpected);
      names(s, 'Also loaded', extra, 'is-unexpected', 'loaded by the harness although the agent is isolated (a built-in it keeps on)');
      if (!extra.length) s.append(el('p', `The harness said it loaded ${strings(r.loaded).length} skill${strings(r.loaded).length === 1 ? '' : 's'}.`, 'muted'));
    }
    for (const note of strings(r.notes)) s.append(el('p', note, 'muted skills-note'));
    return s;
  }

  // TaskDetail.agents: each role's agent and where it comes from, and the task's own forced and blocked skills.
  function taskSection(host, agents) {
    if (!agents || typeof agents !== 'object') return null;
    const s = section(host, 'Agents and skills'), frozen = obj(agents.agents);
    const rows = [];
    for (const role of ROLES) {
      const line = roleLine(agents, role), box = el('span', undefined, 'skills-role');
      if (line.agent) {
        box.append(plate(line.agent));
        const a = obj(frozen[line.agent]), bits = [line.from, MODE[a.mode] ? a.mode : null, strings(a.skills).length ? strings(a.skills).join(', ') : a.mode ? 'no skills' : null];
        box.append(el('span', ' ' + bits.filter(Boolean).join(' · '), 'muted'));
      } else box.append(el('span', line.text, 'muted'));
      rows.push([ROLE_LABEL[role], box]);
    }
    fields(s, rows);
    for (const role of ROLES) {
      const line = roleLine(agents, role);
      names(s, `${ROLE_LABEL[role]}, forced`, line.forced, 'is-forced', 'loaded at its next attempt, with its agent\'s');
      names(s, `${ROLE_LABEL[role]}, blocked`, line.blocked, 'is-blocked', 'kept away from its next attempt');
    }
    if (!strings(agents.skills).length && !roleLine(agents, 'dwarf').agent && !roleLine(agents, 'qa').agent) {
      s.append(el('p', 'No agent and no skill of its own.', 'muted'));
    }
    return s;
  }

  return { HOW, attemptRows, attemptHead, roleLine, fromText, attemptSection, taskSection };
});
