/* forge-ui controls: the run and task panels that change a live forge run (window.ForgeControls, and a CommonJS
   module under node:test). panel.js mounts them in the inspector; every change goes through ForgeUI (uikit.js) to
   POST /api/runs/<key>/controls, which only ever calls `forge control` (ui/docs/api.md, "Controls (write endpoints)").
   The first half is pure: what a control shows (effective), whether it can change (canEdit), the request a draft
   becomes (prepare, bodyFor), and whether a rebuilt inspector takes a half-edited section back (keepEditing).
   The second half draws the keys and fields; all API values enter the DOM as text. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ForgeControls = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const LEVELS = ['P0', 'P1', 'P2', 'P3'];
  const DEFAULT_LEVEL = 'P2';   // scripts/forge-contract.py DEFAULT_THRESHOLD
  const EFFORTS = ['default', 'low', 'medium', 'high', 'xhigh', 'max'];
  const MAX_FIELD = 256;                                     // control.py: a body string is at most this long
  const LIVE_ONLY = 'only while a run is in progress';
  const PIN_APPLIES = 'at the next full retry, not a QA-only resume';
  // The CLI's keys (scripts/forge-control.py KEYS): the label, when a change applies, and where it can be set.
  const KEYS = {
    'qa-threshold': { label: 'QA threshold', run: "at each task's next attempt", task: 'at its next attempt' },
    'timeout': { label: 'Timeout', run: "at each task's next attempt", planOnly: true },
    'escalate-after': { label: 'Escalate after', run: 'at the next retry decision', planOnly: true },
    'verify-retries': { label: 'Verify retries', run: 'at the next verification', planOnly: true },
    'retry-budget': { label: 'Retry budget', run: 'at the next retry decision', task: 'at the next retry decision', live: true },
    'infra-retries': { label: 'Infra retries', run: 'at the next retry decision', planOnly: true, live: true },
    'max-parallel': { label: 'Max parallel', run: 'at the next dispatch', planOnly: true, live: true },
    'infra-backoff': { label: 'Infra backoff', run: 'at the next infrastructure wait', planOnly: true },
    'escalate-effort': { label: 'Effort step', run: 'at the next retry decision', planOnly: true },
    'summaries': { label: 'Summaries', run: "at each task's next change", task: 'at its next change' },
    'summaries-model': { label: 'Summaries model', run: "at each task's next change", planOnly: true },
    'brief-model': { label: 'Brief model', run: 'at the next brief change proposal', planOnly: true },
  };
  const BACKOFF_FORMS = 'exp:<base>[,<cap>], linear:<start>,<step>[,<cap>] or list:<a>,<b>,… (seconds)';
  // A task status after which "Retry now" applies (or the policy stopped it).
  const RETRYABLE = ['FAIL', 'UNKNOWN', 'TIMEOUT', 'ERROR', 'INTERRUPTED', 'BLOCKED', 'INVALIDATED'];   // scripts/forge-schedule.py RETRYABLE
  // A task waiting for the user is not retried from forge-ui. NEEDS_INPUT needs an answer (retry --answer);
  // NEEDS_DECISION is resumed with the CLI commands the decision text lists.
  // EXTERNAL (#227) is marked done by its owner (forge control done), never retried.
  const WAITING = new Set(['NEEDS_INPUT', 'NEEDS_DECISION', 'EXTERNAL']);

  const obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const num = v => typeof v === 'number' && Number.isFinite(v) ? v : null;
  const bad = error => ({ ok: false, error });

  /* ---------- pure: values, specs, requests ---------- */

  // The model spec alias[:effort[:harness]] from its three parts. The alias is required, the effort one of EFFORTS
  // ('default' leaves it out), the harness optional; whitespace or ':' inside a part is refused, and a leading '-'
  // (control.py takes none: the CLI would read it as an option).
  function specOf(parts) {
    const p = parts || {};
    const alias = String(p.alias === undefined || p.alias === null ? '' : p.alias).trim();
    const effort = String(p.effort === undefined || p.effort === null ? '' : p.effort).trim();
    const harness = String(p.harness === undefined || p.harness === null ? '' : p.harness).trim();
    const unsafe = s => /[\s:\u0000-\u001f\u007f]/.test(s);
    if (!alias) return bad('a model alias is required');
    if (unsafe(alias)) return bad('the alias cannot hold spaces or ":"');
    if (alias.startsWith('-')) return bad('the alias cannot start with "-"');
    if (effort && !EFFORTS.includes(effort)) return bad('the effort is one of ' + EFFORTS.join(', '));
    if (unsafe(harness)) return bad('the harness cannot hold spaces or ":"');
    const e = effort === 'default' ? '' : effort;
    const spec = harness ? `${alias}:${e}:${harness}` : e ? `${alias}:${e}` : alias;
    if (spec.length > MAX_FIELD) return bad(`the spec is longer than ${MAX_FIELD} characters`);
    return { ok: true, spec };
  }

  // What a spec runs (#169, #187): {model, harness, known} from the registry `forge control show` carries
  // ({alias: [[harness, model], ...]}, the first row the default), resolved as forge-dispatch.sh does; an unknown
  // alias with a harness is a literal model id; null when it cannot be resolved (or is a pool).
  function resolveSpec(registry, spec) {
    const text = String(spec === undefined || spec === null ? '' : spec).trim();
    if (!text || text.includes(',') || text === 'script' || text === 'external' || text === '-') return null;
    const parts = text.split(':'), alias = parts[0], harness = parts.slice(2).join(':');
    const rows = Array.isArray(obj(registry)[alias]) ? registry[alias] : [];
    const row = rows.find(r => Array.isArray(r) && (!harness || r[0] === harness));
    if (row) return { model: String(row[1]), harness: String(row[0]), known: true };
    return harness ? { model: alias, harness, known: false } : null;
  }
  // "gpt-6.2-sol on codex" for a spec: the label the CLI gave (controls.models), else resolved from the registry.
  function modelLabel(controls, spec) {
    const c = obj(controls), given = obj(c.models)[spec];
    if (typeof given === 'string' && given) return given;
    const r = resolveSpec(c.registry, spec);
    if (!r) return 'not a known model';
    return `${r.model} on ${r.harness}${r.known ? '' : ' (literal id, not in the registry)'}`;
  }
  // One spec or a comma-separated pool, as `forge control models` takes it: {ok, specs, text} or {ok: false, error}.
  function poolOf(input) {
    const text = String(input === undefined || input === null ? '' : input).trim();
    if (!text) return { ok: true, specs: [], text: '' };
    const specs = text.split(',').map(x => x.trim());
    if (specs.some(x => !x)) return bad('a pool is specs separated by commas, such as haiku:xhigh,sonnet');
    for (const x of specs) {
      if (/[\s\u0000-\u001f\u007f]/.test(x)) return bad('a spec cannot hold spaces');
      if (x.startsWith('-')) return bad('a spec cannot start with "-"');
    }
    const joined = specs.join(',');
    return joined.length > MAX_FIELD ? bad(`the specs are longer than ${MAX_FIELD} characters`) : { ok: true, specs, text: joined };
  }
  const TIERS = ['low', 'medium', 'high'];
  // The tiers block of `forge control show` for one tier: {tasks, pending, dwarf: [specs], qa: [specs]}.
  function tierValues(controls, tier) {
    const t = obj(obj(obj(controls).tiers)[tier]);
    const list = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : [];
    return { tier, tasks: num(t.tasks) || 0, pending: num(t.pending) || 0, dwarf: list(t.dwarf), qa: list(t.qa) };
  }

  /* ---------- pure: agents and skills (#239) ---------- */
  // A task's agent per role and its forced and blocked skills come from `forge control show`'s `agents`
  // (scripts/forge_skillset.py plan_view; null for a plan that names none); a tier's from `tiers[t].agents`.
  const ROLES = ['dwarf', 'qa'];
  const ROLE_LABEL = { dwarf: 'implementer', qa: 'reviewer' };
  const AGENT_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;                        // scripts/forge-control.py AGENT_NAME
  const SKILL_REF = /^[A-Za-z0-9_.][A-Za-z0-9_.:@-]{0,127}(#[0-9a-f]{8})?$/;  // control.py _SKILL_REF
  const MAX_SKILL_ITEMS = 32;
  const strings = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x) : [];
  // A line of a task's skills file: `+pdf`, `-docx`, `qa:+lint` → {role, sign, name, text}; null for anything else.
  function skillLine(text) {
    const t = String(text === undefined || text === null ? '' : text).trim();
    const m = t.match(/^(?:(dwarf|qa):)?([+-])(.+)$/);
    return m && m[3].trim() ? { role: m[1] || null, sign: m[2], name: m[3].trim(), text: t } : null;
  }
  // The agent a role takes from the plan, without the task's own: the tier's, else the role's (`-` is none).
  function planAgent(controls, id, role) {
    const c = obj(controls), roles = obj(obj(obj(c.agents).roles)[role]), tier = obj(obj(c.tasks)[id]).difficulty;
    const name = TIERS.includes(tier) && typeof roles[tier] === 'string' && roles[tier] ? roles[tier] : roles.any;
    return typeof name === 'string' && name && name !== '-' ? name : null;
  }
  // {known, dwarf: {agent, from, forced, blocked, plan}, qa: {...}, lines: [skillLine], agents: {name: frozen}}.
  // from: task (its own), low | medium | high (the plan's for that tier), role (the plan's for every task) or null.
  function agentState(controls, id) {
    const c = obj(controls), view = obj(c.agents), t = obj(obj(view.tasks)[id]);
    const role = r => {
      const x = obj(t[r]);
      return { agent: typeof x.agent === 'string' && x.agent ? x.agent : null, from: typeof x.from === 'string' ? x.from : null,
        ...(typeof x.kept === 'string' ? { kept: x.kept } : {}), forced: strings(x.forced), blocked: strings(x.blocked), plan: planAgent(c, id, r) };
    };
    return { known: !!c.agents && typeof c.agents === 'object', dwarf: role('dwarf'), qa: role('qa'),
      lines: strings(t.skills).map(skillLine).filter(Boolean), agents: obj(view.agents) };
  }
  // Where a role's agent comes from, in words.
  function fromText(from) {
    if (from === 'task') return 'set for this task';
    if (TIERS.includes(from)) return `the plan's agent for ${from} tasks`;
    if (from === 'role') return "the plan's agent for every task";
    return 'the plan names none';
  }
  // The select's value for a role as it stands: the task's own (an agent or none), else inherit.
  const agentChoice = st => st.from === 'task' ? st.agent || 'none' : 'inherit';
  // The agents GET /api/agents lists that a role can take: {name, label, ok, why}. An agent with errors is listed, not
  // offered (freezing it would fail); one meant for the other role only is left out.
  function agentOptions(listing, role) {
    const out = [];
    for (const a of Array.isArray(obj(listing).agents) ? listing.agents : []) {
      if (!a || typeof a.name !== 'string' || !AGENT_NAME.test(a.name)) continue;
      const roles = strings(a.roles);
      if (roles.length && !roles.includes(role)) continue;
      const errors = a.error ? [String(a.error)] : strings(obj(a.check).errors);
      const where = a.level === 'repo' ? 'this repository' : 'yours';
      out.push({ name: a.name, ok: !errors.length, why: errors.length ? errors[0] : null,
        label: `${a.name} (${a.mode === 'additive' ? 'additive' : 'isolated'}, ${where})${errors.length ? ' · has errors' : ''}` });
    }
    return out;
  }
  // A tier's agents: what its not-started tasks run with, per role (`none` for a task without one).
  function tierAgents(controls, tier) {
    const a = obj(obj(obj(obj(controls).tiers)[tier]).agents);
    return { dwarf: strings(a.dwarf), qa: strings(a.qa) };
  }
  // The skill names the catalogue (GET /api/skills) holds, for a picker's suggestions.
  function skillNamesOf(catalogue) {
    const out = new Set();
    for (const e of Array.isArray(obj(catalogue).skills) ? catalogue.skills : []) if (e && typeof e.name === 'string' && e.name) out.add(e.name);
    return Array.from(out).sort();
  }
  const agentWords = v => v === 'inherit' ? "the plan's agent" : v === 'none' ? 'no agent' : `agent \`${v}\``;
  const skillWords = items => items.map(x => `\`${x}\``).join(', ');

  // A count the CLI takes: 1 to 9 digits (control.py `_int`).
  function countOf(text) {
    const t = String(text === undefined || text === null ? '' : text).trim();
    return /^[0-9]{1,9}$/.test(t) ? { ok: true, value: String(Number(t)) } : bad('needs a whole number, 0 to 999999999');
  }
  // Minutes in the UI, whole seconds to the CLI. 0 turns the dispatch watchdog off (forge-dispatch.sh --timeout 0).
  function secondsOf(text) {
    const t = String(text === undefined || text === null ? '' : text).trim();
    if (!/^[0-9]+(\.[0-9]+)?$/.test(t)) return bad('needs minutes, such as 45 or 7.5');
    const s = Math.round(Number(t) * 60);
    return s <= 999999999 ? { ok: true, value: String(s) } : bad('that is too many minutes');
  }
  const minutesOf = seconds => {
    const s = num(seconds);
    return s === null ? null : String(Math.round(s / 60 * 100) / 100);
  };

  // What the user typed (or pressed) for a key, as the CLI takes it. `task` is set for a task-level change.
  function valueFor(key, input, task) {
    const info = KEYS[key];
    if (!info) return bad('unknown control');
    if (task && info.planOnly) return bad(`${info.label} applies to the whole run, not a task`);
    const text = String(input === undefined || input === null ? '' : input).trim();
    if (key === 'qa-threshold') {
      return LEVELS.includes(text) || text === 'none' || (task ? text === 'inherit' : text === 'default') ? { ok: true, value: text }
        : bad(task ? 'P0, P1, P2, P3, none or inherit' : 'P0, P1, P2, P3, none or default');
    }
    if (task && key === 'retry-budget' && text === 'inherit') return { ok: true, value: 'inherit' };
    if (key === 'max-parallel') {
      return /^[0-9]{1,2}$/.test(text) && Number(text) >= 1 && Number(text) <= 64 ? { ok: true, value: String(Number(text)) } : bad('a whole number, 1 to 64');
    }
    if (key === 'summaries') {
      return text === 'on' || text === 'off' || (task && text === 'inherit') ? { ok: true, value: text }
        : bad(task ? 'on, off or inherit' : 'on or off');
    }
    if (key === 'summaries-model' || key === 'brief-model') {
      // One spec as forge-control.py `_summaries_model` takes it (the doctor checks the rest), or default.
      return text && !/[\s,\u0000-\u001f\u007f]/.test(text) && !text.startsWith('-') && text.length <= MAX_FIELD
        ? { ok: true, value: text } : bad('one model spec such as haiku:low, or default');
    }
    if (key === 'escalate-effort') return text === 'on' || text === 'off' ? { ok: true, value: text } : bad('on or off');
    if (key === 'infra-backoff') {
      // The shape itself is the CLI's to check; here only what can never be one. "default" drops the setting.
      if (text === 'default' || text === 'none') return { ok: true, value: 'none' };
      return text && !/[\s\u0000-\u001f\u007f]/.test(text) && !text.startsWith('-') && text.length <= MAX_FIELD
        ? { ok: true, value: text } : bad('a backoff shape: ' + BACKOFF_FORMS);
    }
    return key === 'timeout' ? secondsOf(text) : countOf(text);
  }

  // The JSON body of POST /api/runs/<key>/controls (ui/docs/api.md). `value` is always a string.
  function bodyFor(action, a) {
    if (action === 'set') {
      const body = { action: 'set', key: a.key, value: String(a.value) };
      if (a.task) body.task = a.task;
      return body;
    }
    if (action === 'pin') return { action: 'pin', task: a.task, spec: a.spec };
    if (action === 'unpin') return { action: 'unpin', task: a.task };
    if (action === 'models') {
      const body = { action: 'models', tier: a.tier };
      if (a.dwarf) body.dwarf = a.dwarf;
      if (a.qa) body.qa = a.qa;
      return body;
    }
    if (action === 'drain' || action === 'resume') return { action };
    if (action === 'stop') return a && a.now ? { action: 'stop', now: true } : { action: 'stop' };
    if (action === 'retry') return a.dwarf ? { action: 'retry', task: a.task, dwarf: a.dwarf } : { action: 'retry', task: a.task };
    if (action === 'agent') return a.role ? { action: 'agent', task: a.task, agent: a.agent, role: a.role } : { action: 'agent', task: a.task, agent: a.agent };
    if (action === 'agents') {
      const body = { action: 'agents', tier: a.tier };
      if (a.dwarf) body.dwarf = a.dwarf;
      if (a.qa) body.qa = a.qa;
      return body;
    }
    if (action === 'skills') {
      const body = { action: 'skills', task: a.task };
      for (const k of ['force', 'block', 'drop']) if (Array.isArray(a[k]) && a[k].length) body[k] = a[k].slice();
      if (a.role) body.role = a.role;
      if (a.clear) body.clear = true;
      return body;
    }
    throw new Error('unknown action ' + action);
  }

  const shown = (key, value, task) => key === 'timeout' ? `${minutesOf(Number(value))} min`
    : key === 'qa-threshold' && value === 'none' ? (task ? 'P3 for this task' : 'P3 (nothing tolerated)')
    : key === 'qa-threshold' && value === 'default' ? 'the default (P2)'
    : key === 'infra-backoff' && value === 'none' ? 'the default (exp:60)'
    : (key === 'summaries-model' || key === 'brief-model') && value === 'default' ? 'the default (the plan drops its own)' : value;
  const inTask = task => task ? ` for task \`${task}\`` : '';

  // A draft change → {ok, body, confirm} or {ok: false, error}. change: {kind: 'set', key, input, task?} |
  // {kind: 'pin', task, alias, effort, harness} | {kind: 'unpin', task}.
  function prepare(change) {
    const c = change || {};
    if (c.kind === 'set') {
      const v = valueFor(c.key, c.input, c.task);
      if (!v.ok) return v;
      const info = KEYS[c.key], when = c.task ? info.task || info.run : info.run;
      return { ok: true, body: bodyFor('set', { key: c.key, value: v.value, task: c.task }),
        confirm: `Set ${info.label}${inTask(c.task)} to ${shown(c.key, v.value, c.task)}? Takes effect ${when}` };
    }
    if (c.kind === 'pin') {
      if (!c.task) return bad('no task');
      const s = specOf(c);
      return s.ok ? { ok: true, body: bodyFor('pin', { task: c.task, spec: s.spec }),
        confirm: `Pin task \`${c.task}\`'s next retry to \`${s.spec}\`${c.controls ? ` (${modelLabel(c.controls, s.spec)})` : ''}? Takes effect ${PIN_APPLIES}` } : s;
    }
    if (c.kind === 'unpin') {
      return c.task ? { ok: true, body: bodyFor('unpin', { task: c.task }),
        confirm: `Remove the pin on task \`${c.task}\`? Its next retry goes back to the escalation policy` } : bad('no task');
    }
    if (c.kind === 'models') {
      if (!TIERS.includes(c.tier)) return bad('the tier is low, medium or high');
      const d = poolOf(c.dwarf), q = poolOf(c.qa);
      if (!d.ok) return bad('implementer: ' + d.error);
      if (!q.ok) return bad('reviewer: ' + q.error);
      if (!d.text && !q.text) return bad('name an implementer, a reviewer or both');
      const said = p => p.specs.map(x => `\`${x}\` (${modelLabel(c.controls, x)})`).join(', ');
      const n = num(c.pending), tasks = n === null ? `the ${c.tier} tasks` : `the ${n} ${c.tier} task${n === 1 ? '' : 's'}`;
      const roles = [d.text ? `implementer ${said(d)}` : null, q.text ? `reviewer ${said(q)}` : null].filter(Boolean).join(' and ');
      return { ok: true, body: bodyFor('models', { tier: c.tier, dwarf: d.text, qa: q.text }),
        confirm: `Use ${roles} for ${tasks} that ${n === 1 ? 'has' : 'have'} not started? ${d.specs.length > 1 || q.specs.length > 1 ? 'A pool is handed out in task order. ' : ''}Takes effect when each task starts; started tasks keep their model` };
    }
    if (c.kind === 'drain') return { ok: true, body: bodyFor('drain'), confirm: 'Drain the run? Running tasks finish; nothing new starts until you resume' };
    if (c.kind === 'resume') return { ok: true, body: bodyFor('resume'), confirm: 'Resume the run? The scheduler starts tasks again' };
    if (c.kind === 'stop') {
      return { ok: true, body: bodyFor('stop', { now: !!c.now }), confirm: c.now
        ? 'Stop the run now? Running tasks are interrupted, as Ctrl-C does; the run ends with no verification'
        : 'Stop the run once its running tasks finish? Nothing new starts, and the run ends with no verification (unless every task has merged by then)' };
    }
    if (c.kind === 'retry') {
      if (!c.task) return bad('no task');
      const named = String(c.alias === undefined || c.alias === null ? '' : c.alias).trim();
      const s = named ? specOf(c) : { ok: true, spec: null };
      if (!s.ok) return s;
      return { ok: true, body: bodyFor('retry', { task: c.task, dwarf: s.spec }),
        confirm: `Retry task \`${c.task}\` now${s.spec ? ` on \`${s.spec}\`` : ''}? It is queued into the live run` };
    }
    if (c.kind === 'agent') {
      if (!c.task) return bad('no task');
      if (!ROLES.includes(c.role)) return bad('the role is the implementer (dwarf) or the reviewer (qa)');
      const name = String(c.agent === undefined || c.agent === null ? '' : c.agent).trim();
      if (name !== 'inherit' && name !== 'none' && !AGENT_NAME.test(name)) return bad('an agent name is 1-64 lowercase letters, digits, - or _');
      const who = `task \`${c.task}\`'s ${ROLE_LABEL[c.role]}`;
      const said = name === 'inherit' ? `Drop ${who}'s own agent? It takes ${c.plan ? `the plan's (\`${c.plan}\`)` : "the plan's (none)"}.`
        : name === 'none' ? `Run ${who} without an agent?` : `Run ${who} with agent \`${name}\`?`;
      return { ok: true, body: bodyFor('agent', { task: c.task, role: c.role, agent: name }), confirm: `${said} Takes effect at its next attempt` };
    }
    if (c.kind === 'agents') {
      if (!TIERS.includes(c.tier)) return bad('the tier is low, medium or high');
      const pick = v => String(v === undefined || v === null ? '' : v).trim();
      const d = pick(c.dwarf), q = pick(c.qa);
      for (const [label, v] of [['implementer', d], ['reviewer', q]]) {
        if (v && v !== 'inherit' && v !== 'none' && !AGENT_NAME.test(v)) return bad(`${label}: an agent name is 1-64 lowercase letters, digits, - or _`);
      }
      if (!d && !q) return bad('choose an agent for the implementer, the reviewer or both');
      const n = num(c.pending), tasks = n === null ? `the ${c.tier} tasks` : `the ${n} ${c.tier} task${n === 1 ? '' : 's'}`;
      const roles = [d ? `${agentWords(d)} for the implementer` : null, q ? `${agentWords(q)} for the reviewer` : null].filter(Boolean).join(' and ');
      return { ok: true, body: bodyFor('agents', { tier: c.tier, dwarf: d, qa: q }),
        confirm: `Use ${roles} in ${tasks} that ${n === 1 ? 'has' : 'have'} not started? Each gets it as its own; takes effect when each task starts, and started tasks keep theirs` };
    }
    if (c.kind === 'skills') {
      if (!c.task) return bad('no task');
      if (c.role && !ROLES.includes(c.role)) return bad('the role is the implementer (dwarf) or the reviewer (qa)');
      const lists = {};
      for (const k of ['force', 'block', 'drop']) {
        const items = Array.from(new Set((Array.isArray(c[k]) ? c[k] : []).map(x => String(x === undefined || x === null ? '' : x).trim()).filter(Boolean)));
        if (items.length > MAX_SKILL_ITEMS) return bad(`at most ${MAX_SKILL_ITEMS} skills at once`);
        const wrong = items.find(x => !SKILL_REF.test(x));
        if (wrong !== undefined) return bad(`${wrong.length > 40 ? wrong.slice(0, 40) + '…' : wrong} is not a skill name (a name, plugin:name, or name#id)`);
        if (items.length) lists[k] = items;
      }
      if (!lists.force && !lists.block && !lists.drop && !c.clear) return bad('name a skill to force or block');
      const who = c.role ? `task \`${c.task}\`'s ${ROLE_LABEL[c.role]}` : `task \`${c.task}\``;
      const parts = [c.clear ? `clear its ${c.role ? ROLE_LABEL[c.role] + ' ' : ''}lines` : null, lists.force ? `force ${skillWords(lists.force)}` : null,
        lists.block ? `block ${skillWords(lists.block)}` : null, lists.drop ? `drop the line for ${skillWords(lists.drop)}` : null].filter(Boolean);
      return { ok: true, body: bodyFor('skills', { task: c.task, role: c.role || null, force: lists.force, block: lists.block, drop: lists.drop, clear: !!c.clear }),
        confirm: `For ${who}: ${parts.join(', ')}? Takes effect at its next attempt${lists.force ? '; a block beats a force' : ''}` };
    }
    return bad('unknown change');
  }

  // The sentence after a change went through, from the CLI's answer ({changed, applies}).
  function savedText(data) {
    const d = obj(data), rec = obj(d.changed);
    if (d.changed && String(rec.previous === undefined || rec.previous === null ? '' : rec.previous) === String(rec.value === undefined || rec.value === null ? '' : rec.value)) {
      return 'Nothing changed: it was already so.';
    }
    if (d.queued === true) return 'Queued: the scheduler applies or refuses it at its next turn.';
    if (rec.action === 'agents' && Array.isArray(d.tasks) && !d.tasks.length) return 'Nothing changed: every task of the tier that has not started already had it.';
    return typeof d.applies === 'string' && d.applies ? `Saved. Applies ${d.applies}.` : 'Saved.';
  }

  // The run's controls as they stand (`forge control show`'s `run`): what each shows.
  function runValues(controls) {
    const c = obj(controls), run = obj(c.run);
    return { live: c.live === true,
      qa: LEVELS.includes(run.qa_threshold) ? run.qa_threshold : run.qa_threshold === 'none' ? 'P3' : DEFAULT_LEVEL,
      qaSource: run.qa_threshold_source === 'set' ? 'set' : 'default',
      qaText: `${LEVELS.includes(run.qa_threshold) ? run.qa_threshold : run.qa_threshold === 'none' ? 'P3' : DEFAULT_LEVEL} (${run.qa_threshold_source === 'set' ? 'set' : 'default'})`,
      timeout: num(run.timeout), timeoutMin: minutesOf(run.timeout),
      escalateAfter: num(run.escalate_after), verifyRetries: num(run.verify_retries),
      retryBudget: num(run.retry_budget), infraBudget: num(run.infra_budget),
      maxParallel: num(run.max_parallel), infraBackoff: typeof run.infra_backoff === 'string' ? run.infra_backoff : null,
      escalateEffort: run.escalate_effort === 'on' ? 'on' : 'off', drained: run.drained === true,
      stopping: run.stopping === 'graceful' || run.stopping === 'now' ? run.stopping : null,
      pauses: Array.isArray(run.infra_paused) ? run.infra_paused.filter(x => x && typeof x === 'object') : [] };
  }
  // "3m05s" to a moment, from `now` (epoch seconds); "now" once it has come.
  function countdown(until, now) {
    const s = num(until) === null || num(now) === null ? null : Math.ceil(until - now);
    if (s === null) return null;
    if (s <= 0) return 'now';
    return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}m`;
  }
  // One line per infrastructure pause (`run.infra_paused`): what is paused, why, its tasks, the wait, and the time to
  // its end, or "budget used up" once its retries are spent.
  function pauseLines(controls, now) {
    return runValues(controls).pauses.map(x => {
      const scope = String(x.scope || '');
      const what = scope === 'all' ? 'every task' : scope.startsWith('model:') ? `model ${x.model || scope.slice(6)}${x.harness ? ' on ' + x.harness : ''}`
        : scope.startsWith('harness:') ? `harness ${x.harness || scope.slice(8)}` : scope || 'a scope';
      const tasks = Array.isArray(x.tasks) && x.tasks.length ? x.tasks.map(String).join(', ') : null;
      const left = x.exhausted === true ? 'budget used up' : countdown(x.until, now);
      return { scope, exhausted: x.exhausted === true, text: [what, x.class ? String(x.class) : null, tasks ? 'tasks ' + tasks : null,
        num(x.cycle) !== null ? `wait ${x.cycle}` : null, left === null ? null : left === 'budget used up' ? left : left === 'now' ? 'resuming' : `resumes in ${left}`]
        .filter(Boolean).join(' · ') };
    });
  }
  // Where a queued retry stands: {state: 'queued'} until the scheduler's line with the same request id is in the log,
  // then {state: 'applied'} or {state: 'refused', reason}. Only the request id matches a line.
  function requestState(request, log) {
    const line = (Array.isArray(log) ? log : []).find(e => e && e.actor === 'scheduler' && e.request === request);
    if (!request || !line) return { state: 'queued' };
    return line.outcome === 'applied' ? { state: 'applied' } : { state: 'refused', reason: typeof line.reason === 'string' ? line.reason : null };
  }
  const requestText = st => st.state === 'refused' ? `refused${st.reason ? ': ' + st.reason : ''}` : st.state;
  // Whether "Retry now" shows for a task: live only, after it ended without passing or once the policy stopped it.
  // Never while it waits for the user: an answer is retry --answer, a decision is the CLI commands in the decision text.
  const canRetry = (controls, id) => {
    const c = obj(controls), v = taskValues(c, id);
    return c.live === true && v.known && v.status !== 'MERGED' && !WAITING.has(v.status) && (RETRYABLE.includes(v.status) || v.stop);
  };
  // A task's controls with the effective value of each: an override wins, else the run's value is inherited.
  function taskValues(controls, id) {
    const c = obj(controls), t = obj(obj(c.tasks)[id]), run = runValues(c);
    const level = t.qa_threshold;
    const threshold = LEVELS.includes(level) ? { mode: level, effective: level, from: 'task' }
      : level === 'none' ? { mode: 'none', effective: 'P3', from: 'task' }
      : { mode: 'inherit', effective: run.qa, from: 'run' };
    const own = num(t.retry_budget), eff = own !== null ? own : run.retryBudget;
    return { id, known: !!c.tasks && id in c.tasks, status: typeof t.status === 'string' ? t.status : 'PENDING',
      dwarf: t.dwarf || null, qa: t.qa || null, threshold,
      retry: { mode: own !== null ? 'set' : 'inherit', own, effective: eff, used: num(t.retries_used) || 0, from: own !== null ? 'task' : eff !== null ? 'run' : null },
      pin: t.pin || null, next: t.escalation_next || null, stop: t.escalation_stop === true, run };
  }
  const effective = (controls, id) => id === undefined ? runValues(controls) : taskValues(controls, id);

  // Whether a control can be changed now: {enabled, why, hidden}. Retry and infra budgets only while a scheduler is
  // live; a merged task has nothing left to change.
  function canEdit(controls, key, id) {
    const c = obj(controls), info = KEYS[key];
    if (key === 'pin') {
      if (id !== undefined && taskValues(c, id).status === 'MERGED') return { enabled: false, hidden: false, why: 'merged: nothing left to change' };
      return { enabled: true, hidden: false, why: null };
    }
    if (!info) return { enabled: false, hidden: false, why: 'unknown control' };
    if (id !== undefined && taskValues(c, id).status === 'MERGED') return { enabled: false, hidden: false, why: 'merged: nothing left to change' };
    if (info.live && c.live !== true) return { enabled: false, hidden: false, why: LIVE_ONLY };
    return { enabled: true, hidden: false, why: null };
  }

  // One line of the change log (`control.log`): who, what, previous → new, when.
  function logLine(entry) {
    const e = obj(entry), key = typeof e.key === 'string' ? e.key : '';
    const agent = e.action === 'agent' || key.startsWith('agent.');
    const label = e.action === 'pin' || e.action === 'unpin' || key === 'pin' ? 'Pin' : e.action === 'models' ? `Models · ${key}`
      : e.action === 'agents' ? `Agents · ${key}` : agent ? `Agent · ${ROLE_LABEL[key.slice(6)] || key.slice(6) || '?'}`
      : e.action === 'skills' || key === 'skills' ? 'Skills' : KEYS[key] ? KEYS[key].label : key || String(e.action || '?');
    const empty = key === 'pin' ? 'no pin' : agent ? "plan's" : key === 'skills' ? 'none' : 'unset';
    const show = v => v === null || v === undefined || v === '' ? empty : agent && v === '-' ? 'none'
      : key === 'timeout' && minutesOf(Number(v)) !== null ? `${minutesOf(Number(v))} min` : String(v);
    return { who: String(e.actor || '?'), what: e.task ? `${label} · ${e.task}` : label, from: show(e.previous), to: show(e.value), at: num(e.at) };
  }
  function agoText(at, now) {
    const s = num(at) === null ? null : Math.max(0, Math.floor(now - at));
    if (s === null) return '—';
    return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`;
  }

  // The implementer aliases seen in runs (GET /api/models), for the pin's suggestions.
  function aliasesOf(models) {
    const out = new Set();
    for (const t of Array.isArray(obj(models).tasks) ? models.tasks : []) {
      for (const a of Array.isArray(obj(t).attempts) ? t.attempts : []) if (a && typeof a.alias === 'string' && a.alias) out.add(a.alias);
    }
    return Array.from(out).sort();
  }

  /* ---------- pure: an edit in progress survives a rebuild of the inspector ---------- */

  // Every section is one run (and task): `ctl:<run>:run` or `ctl:<run>:task:<id>`.
  const scopeOf = (runKey, taskId) => `ctl:${runKey}:${taskId ? 'task:' + taskId : 'run'}`;
  // A text field has the focus: typing is under way. A key (button) with the focus is not an edit: nothing is half typed.
  const typing = tag => /^(input|textarea|select)$/i.test(String(tag || ''));
  // A section is being edited while a text field has focus, holds an unsaved value, a confirm is open or a request is out.
  const isEditing = s => !!(s && (s.focus || s.dirty || s.confirm || s.busy));
  // Whether the rebuilt tree takes back the section that was being edited: only for the same run and task. Choosing
  // another run or task builds another scope, so what was half typed goes with it.
  const keepEditing = (held, next) => !!(held && next && held.editing && held.scope && held.scope === next.scope);
  // Controls that arrived while a section was being edited were held back: they are drawn once the edit is over and
  // the keyboard has left the section (a redraw under a pressed key would swallow its click).
  const redrawDue = (drawn, latest, editing, inside) => !!drawn && !!latest && drawn !== latest && !editing && !inside;

  /* ---------- the page: drawing ---------- */

  // requests: `<run key>|<task>` → the id of the retry this page queued, until the scheduler's line answers it
  // agents: `<run key>` → {data, error, pending, at}, what GET /api/agents?run= lists for the agent pickers;
  // skillNames: the catalogue's skill names for the force/block field (asked again a minute after a failure)
  const store = { enabled: null, runs: new Map(), models: null, modelsAsked: false, lists: new Set(), recent: new Map(), requests: new Map(),
    agents: new Map(), skillNames: null, skillsAskedAt: 0, skillLists: new Set() };
  const LISTS_STALE_MS = 60000;
  const RECENT_MS = 9000;                                    // how long a result line stays after the section is rebuilt
  const STALE_MS = 20000;
  let seq = 0;
  const ui = () => root.ForgeUI;
  const doc = () => root.document;
  const path = key => `/api/runs/${encodeURIComponent(key)}/controls`;
  const plateOf = spec => root.ForgeIcons ? root.ForgeIcons.modelPlate(spec) : ui().el('span', spec, 'mono');
  const textNode = t => doc().createTextNode(t);

  function sync(view) {
    const s = view.section;
    const at = doc().activeElement;
    const on = isEditing({ focus: !!at && s.contains(at) && typing(at.tagName), dirty: Object.keys(view.draft).length > 0,
      confirm: !!s.querySelector('.ui-confirm'), busy: view.inflight });
    if (on) s.dataset.editing = '1'; else delete s.dataset.editing;
    const e = store.runs.get(view.run.key);
    if (s.isConnected && redrawDue(view.drawn, e && e.data, on, !!at && s.contains(at))) show(view);
  }
  // A draft value: the field's text while it differs from what the run holds.
  function touch(view, field, value) {
    if (value === view.base[field]) delete view.draft[field]; else view.draft[field] = value;
    sync(view);
  }
  const field = (view, name, base) => {
    view.base[name] = base;
    if (view.draft[name] === base) delete view.draft[name];
    return name in view.draft ? view.draft[name] : base;
  };

  function note(view, text) {
    view.drawn = null;
    view.section.replaceChildren(ui().el('h3', 'Controls'), ui().el('p', text, 'muted ctl-note'));
    sync(view);
  }

  // A row: its label, the control, notes, and slots for the confirm strip and the result line.
  function shell(view, key, label, forInput) {
    const u = ui(), id = 'ctl-' + (++seq), r = { key, id };
    r.box = u.el('div', undefined, 'ctl-row');
    r.box.dataset.row = key;
    r.name = u.el(forInput ? 'label' : 'span', label, 'ctl-label');
    r.name.id = id;
    if (forInput) r.name.htmlFor = id + '-in';
    r.status = u.el('div', undefined, 'ctl-status');
    r.control = u.el('div', undefined, 'ctl-control');
    r.notes = u.el('div', undefined, 'ctl-notes');
    r.confirm = u.el('div', undefined, 'ctl-confirm');
    r.out = u.el('div', undefined, 'ctl-out');
    r.box.append(r.name, r.status, r.control, r.notes, r.confirm, r.out);
    const recent = store.recent.get(view.section.dataset.hold + '|' + key);
    if (recent && Date.now() - recent.at < RECENT_MS) u.outcome(r.out, recent.res, recent.okText, { silent: true });
    return r;
  }
  const help = (r, text, cls) => r.notes.append(ui().el('p', text, 'ctl-help' + (cls ? ' ' + cls : '')));
  const why = (r, text) => { if (text) r.notes.append(ui().el('p', text, 'ctl-why')); };

  // A bank of push keys (design: a push-button bank whose lamp lights on the pressed key).
  function bank(r, options, current, enabled, pick) {
    const seg = ui().el('div', undefined, 'seg ctl-bank');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-labelledby', r.id);
    for (const o of options) {
      const b = ui().el('button', o.label);
      b.type = 'button'; b.dataset.value = o.value; b.disabled = !enabled;
      b.setAttribute('aria-pressed', String(o.value === current));
      if (o.title) b.title = o.title;
      b.addEventListener('click', () => pick(o.value, b));
      seg.append(b);
    }
    return seg;
  }

  // Ask, send, show the answer. A success redraws every row from the controls the answer carries; `done` gets a
  // success's answer (a queued retry keeps its request id).
  async function commit(view, r, change, fields, button, done) {
    const u = ui();
    if (view.inflight) { u.outcome(r.out, { ok: false, status: 409, error: 'busy' }); return; }
    clearOutcome(view, r);
    const plan = prepare(change);
    if (!plan.ok) { remember(view, r, { ok: false, status: 400, error: 'invalid', detail: plan.error }); return; }
    if (button) button.classList.add('is-draft');
    const yes = await u.confirmInline(r.confirm, plan.confirm);
    if (button) button.classList.remove('is-draft');
    if (!yes) { sync(view); return; }
    view.inflight = true; view.section.setAttribute('aria-busy', 'true'); sync(view);
    const res = await u.post(path(view.run.key), plan.body);
    view.inflight = false; view.section.removeAttribute('aria-busy');
    remember(view, r, res, savedText(res.data));
    // sent: the fields are no longer an edit, also when the answer (a queued request) carries no controls
    if (res.ok) for (const f of fields) delete view.draft[f];
    if (res.ok && done) done(res.data);
    if (res.ok && obj(res.data).controls && res.data.controls.run) {
      accept(view.run.key, res.data.controls, view.run.updated);
      draw(view, res.data.controls);
    } else sync(view);
  }
  // Where the keyboard is inside a section, as something that survives the rows being drawn again.
  function focusMark(section) {
    const at = doc().activeElement;
    if (!at || !section.contains(at) || !at.closest) return null;
    const row = at.closest('[data-row]');
    return row ? { row: row.dataset.row, tag: at.tagName, value: at.dataset.value, text: at.tagName === 'BUTTON' ? at.textContent : null } : null;
  }
  // The rows are drawn again (after a change, or a poll): the keyboard goes back to the same key, else to the row's field.
  function refocus(section, mark) {
    const row = mark && Array.from(section.querySelectorAll('[data-row]')).find(n => n.dataset.row === mark.row);
    if (!row) return;
    const live = Array.from(row.querySelectorAll('button:not(:disabled), input:not(:disabled)'));
    const target = live.find(n => n.tagName === mark.tag && n.dataset.value === mark.value && (mark.text === null || n.textContent === mark.text))
      || live.find(n => n.tagName === 'INPUT') || live[0];
    if (target) target.focus({ preventScroll: true });
  }
  // A result line belongs to the edit it answered: a new edit clears it.
  function clearOutcome(view, r) {
    store.recent.delete(view.section.dataset.hold + '|' + r.key);
    Array.from(r.out.children).forEach(c => { if (c.classList.contains('ui-outcome')) c.remove(); });
  }
  function remember(view, r, res, okText) {
    store.recent.set(view.section.dataset.hold + '|' + r.key, { res, okText, at: Date.now() });
    ui().outcome(r.out, res, okText);
  }

  function liveLamp(view, c) {
    const u = ui(), live = c.live === true, box = u.el('p', undefined, 'ctl-live'), v = runValues(c);
    box.append(u.el('i', undefined, 'lamp ' + (live ? 'st-running' : 'st-pending')),
      u.el('span', live ? 'live' : 'not running', 'plate'));
    if (live && v.stopping) box.append(u.el('span', v.stopping === 'now' ? 'stopping now' : 'stopping', 'tag ctl-state ctl-stopping'));
    else if (live && v.drained) box.append(u.el('span', 'drained', 'tag ctl-state ctl-drained'));
    box.append(u.el('span', !live ? 'no scheduler is running this plan' : v.stopping ? 'the run ends once its running tasks are done'
      : v.drained ? 'running tasks finish; nothing new starts until resumed' : 'a scheduler is running this plan', 'muted'));
    return box;
  }

  // Drain or Resume, Stop and Stop now: live only, each asked first.
  function runKeys(view, c) {
    const u = ui(), v = runValues(c), r = shell(view, 'run', 'Run', false);
    const keys = u.el('div', undefined, 'ctl-keys');
    const key = (label, change, title, cls) => {
      const b = u.el('button', label, cls); b.type = 'button'; b.title = title;
      b.addEventListener('click', () => commit(view, r, change, [], b));
      keys.append(b);
    };
    if (v.drained) key('Resume', { kind: 'resume' }, 'Start tasks again');
    else key('Drain', { kind: 'drain' }, 'Start nothing new; running tasks finish and the run waits');
    if (!v.stopping) {
      key('Stop', { kind: 'stop' }, 'Let running tasks finish, then end the run (no verification, unless every task merged)');
      key('Stop now', { kind: 'stop', now: true }, 'Interrupt running tasks and end the run', 'ui-danger');
    }
    r.control.append(keys);
    help(r, v.stopping ? 'Stopping: nothing more to ask of the run.' : 'Stop lets running tasks finish; Stop now interrupts them.');
    return r.box;
  }

  // One line per infrastructure pause; its countdown ticks from the page's clock between polls.
  function pauseBox(view, c) {
    const u = ui(), box = u.el('div', undefined, 'ctl-pauses');
    box.append(u.el('span', 'Paused on infrastructure', 'ctl-label'));
    const ul = u.el('ul', undefined, 'ctl-pause-list');
    const paint = () => {
      const lines = pauseLines(c, Date.now() / 1000);
      ul.replaceChildren(...lines.map(l => {
        const li = u.el('li', undefined, 'ctl-pause' + (l.exhausted ? ' ctl-exhausted' : ''));
        li.append(u.el('i', undefined, 'lamp ' + (l.exhausted ? 'st-fail' : 'st-running')), u.el('span', l.text, 'ctl-pause-text'));
        return li;
      }));
    };
    paint();
    if (view.ticker) clearInterval(view.ticker);
    view.ticker = setInterval(() => { if (box.isConnected) paint(); else { clearInterval(view.ticker); view.ticker = null; } }, 1000);
    box.append(ul);
    return box;
  }

  // An on/off setting as a two-key bank.
  function switchRow(view, c, o) {
    const r = shell(view, o.key, o.label, false), perm = o.perm;
    r.control.append(bank(r, [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }], o.current, perm.enabled, (value, button) => {
      if (value !== o.current) commit(view, r, { kind: 'set', key: o.key, input: value }, [], button);
    }));
    help(r, o.help);
    if (!perm.enabled) why(r, perm.why);
    return r.box;
  }

  // An integer or minutes setting: a field and a Set key; Enter sets.
  function countRow(view, c, o) {
    const u = ui(), r = shell(view, o.key, o.label, true), perm = o.perm;
    const form = u.el('form', undefined, 'ctl-set');
    form.noValidate = true;
    const input = u.el('input');
    input.type = 'text'; input.inputMode = o.text ? 'text' : o.decimal ? 'decimal' : 'numeric'; input.autocomplete = 'off'; input.spellcheck = false;
    input.id = r.id + '-in'; input.placeholder = o.placeholder || ''; input.disabled = !perm.enabled;
    const name = o.key + (o.task ? '@' + o.task : '');
    input.value = field(view, name, o.value === null ? '' : String(o.value));
    const set = u.el('button', 'Set'); set.type = 'submit';
    const settle = () => { set.disabled = !perm.enabled || input.value === view.base[name]; };
    settle();
    input.addEventListener('input', () => { touch(view, name, input.value); settle(); clearOutcome(view, r); });
    form.append(input);
    if (o.unit) form.append(u.el('span', o.unit, 'ctl-unit'));
    if (o.inherit) {
      const inh = u.el('button', 'Inherit'); inh.type = 'button'; inh.disabled = !perm.enabled || o.inherit === 'pressed';
      inh.setAttribute('aria-pressed', String(o.inherit === 'pressed')); inh.title = "Drop this task's own value and use the run's";
      inh.addEventListener('click', () => commit(view, r, { kind: 'set', key: o.key, input: 'inherit', task: o.task }, [name], inh));
      form.append(set, inh);
    } else form.append(set);
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!set.disabled) commit(view, r, { kind: 'set', key: o.key, input: input.value, task: o.task }, [name], set);
    });
    r.control.append(form);
    if (o.help) help(r, o.help);
    if (!perm.enabled) why(r, perm.why);
    return r.box;
  }

  function levelRow(view, c, o) {
    const r = shell(view, o.key, o.label, false), perm = o.perm;
    const options = (o.inherit ? [{ value: 'inherit', label: 'Inherit', title: "Use the run's threshold" }]
      : [{ value: 'default', label: 'Default', title: 'Remove the setting: the default (P2) applies' }])
      .concat(LEVELS.map(l => ({ value: l, label: l })), [{ value: 'none', label: 'None', title: o.noneTitle }]);
    r.control.append(bank(r, options, o.current, perm.enabled, (value, button) => {
      if (value !== o.current) commit(view, r, { kind: 'set', key: 'qa-threshold', input: value, task: o.task }, [], button);
    }));
    help(r, o.help);
    if (!perm.enabled) why(r, perm.why);
    return r.box;
  }

  // A spec with what it runs: its plate and, muted, the model id and harness.
  function specWithModel(c, spec) {
    const u = ui(), box = u.el('span', undefined, 'ctl-spec');
    box.append(plateOf(spec), u.el('span', modelLabel(c, spec), 'muted ctl-model'));
    return box;
  }
  // What a typed spec (or pool) runs, redrawn as it is typed.
  function resolvedLine(c, text) {
    const p = poolOf(text);
    if (!p.ok) return p.error;
    return p.specs.map(x => `${x} → ${modelLabel(c, x)}`).join('; ');
  }

  // Models per difficulty (#169): the implementer and reviewer of the tier's tasks that have not started yet.
  function tierRow(view, c, tier) {
    const u = ui(), t = tierValues(c, tier), r = shell(view, 'tier-' + tier, tier, false);
    const line = u.el('div', undefined, 'ctl-tier-now');
    line.append(u.el('span', `${t.pending} of ${t.tasks} not started`, t.pending ? 'tag' : 'muted'));
    for (const [role, specs] of [['dwarf', t.dwarf], ['qa', t.qa]]) {
      if (!specs.length) continue;
      line.append(u.el('span', role, 'ctl-role'));
      for (const x of specs) line.append(specWithModel(c, x));
    }
    r.status.append(line);
    if (!t.pending) { help(r, t.tasks ? 'Every task of this tier has started: a pin or a retry changes its model.' : 'No task of this tier.'); return r.box; }
    const form = u.el('form', undefined, 'ctl-pin ctl-tier');
    form.noValidate = true;
    const input = (name, caption, placeholder) => {
      const i = u.el('input'); i.type = 'text'; i.autocomplete = 'off'; i.spellcheck = false; i.placeholder = placeholder;
      const key = `tier.${tier}.${name}`;
      i.value = field(view, key, '');
      i.addEventListener('input', () => { touch(view, key, i.value); paint(); clearOutcome(view, r); });
      const l = u.el('label', undefined, 'filter ctl-alias'); l.append(u.el('span', caption), i);
      return { i, l, key };
    };
    const d = input('dwarf', 'Implementer', t.dwarf.join(',') || 'e.g. haiku:xhigh'), q = input('qa', 'Reviewer', t.qa.join(',') || 'e.g. opus');
    const hint = u.el('p', undefined, 'ctl-help ctl-resolved');
    const paint = () => {
      const lines = [d.i.value.trim() ? 'implementer: ' + resolvedLine(c, d.i.value) : null, q.i.value.trim() ? 'reviewer: ' + resolvedLine(c, q.i.value) : null].filter(Boolean);
      hint.textContent = lines.length ? lines.join(' · ') : 'One spec, or a pool separated by commas.';
    };
    paint();
    const go = u.el('button', 'Apply', 'primary'); go.type = 'submit';
    form.append(d.l, q.l, go);
    form.addEventListener('submit', e => {
      e.preventDefault();
      commit(view, r, { kind: 'models', tier, dwarf: d.i.value, qa: q.i.value, pending: t.pending, controls: c }, [d.key, q.key], go);
    });
    r.control.append(form, hint);
    return r.box;
  }
  function tierBox(view, c) {
    const u = ui(), box = u.el('div', undefined, 'ctl-tiers');
    box.append(u.el('span', 'Models per difficulty', 'ctl-label'));
    box.append(u.el('p', 'The implementer and reviewer of the tasks that have not started yet, by difficulty.', 'ctl-help'));
    for (const tier of TIERS) box.append(tierRow(view, c, tier));
    return box;
  }

  /* ---------- agents and skills (#239) ---------- */
  // The agents a run's pickers offer: asked once a minute at most. The answer redraws the run's sections that are not
  // being edited (one being edited takes it at its next draw).
  function loadAgents(key) {
    let e = store.agents.get(key);
    if (e && (e.pending || Date.now() - e.at < LISTS_STALE_MS)) return e;
    if (!e) store.agents.set(key, e = { data: null, error: null, pending: false, at: 0 });
    e.pending = true;
    ui().get('/api/agents?run=' + encodeURIComponent(key)).then(res => {
      e.pending = false; e.at = Date.now();
      if (res.ok) { e.data = res.data; e.error = null; } else e.error = res.detail || res.error;
      const run = store.runs.get(key);
      if (run && run.data) arrive(run);
    });
    return e;
  }
  function fillNames(list) {
    list.replaceChildren();
    for (const n of store.skillNames || []) { const o = ui().el('option'); o.value = n; list.append(o); }
  }
  function trackNames(list) {
    for (const l of Array.from(store.skillLists)) if (!l.isConnected) store.skillLists.delete(l);
    store.skillLists.add(list);
  }
  function loadSkillNames() {
    if (store.skillNames || Date.now() - store.skillsAskedAt < LISTS_STALE_MS) return;
    store.skillsAskedAt = Date.now();
    ui().get('/api/skills').then(res => {
      if (!res.ok) return;
      store.skillNames = skillNamesOf(res.data);
      for (const l of store.skillLists) if (l.isConnected) fillNames(l);
      store.skillLists.clear();
    });
  }
  const agentPlate = name => ui().el('span', name, 'plate agent-plate');
  // A select of agents for one role: the fixed choices first, then each agent (one with errors is shown, not offered).
  function agentSelect(listing, role, fixed) {
    const u = ui(), sel = u.el('select');
    const add = (value, label, disabled, title) => {
      const o = u.el('option', label); o.value = value; o.disabled = !!disabled;
      if (title) o.title = title;
      sel.append(o);
    };
    for (const [value, label] of fixed) add(value, label);
    const options = agentOptions(listing && listing.data, role);
    for (const o of options) add(o.name, o.label, !o.ok, o.why);
    return { sel, add, options };
  }

  // The agent of one role of a task: what it runs with and where that comes from; the picker sets the task's own.
  function agentRow(view, c, id, role) {
    const u = ui(), st = agentState(c, id), cur = st[role], key = 'agent-' + role;
    const r = shell(view, key, role === 'dwarf' ? 'Implementer agent' : 'Reviewer agent', true);
    const now = u.el('div', undefined, 'ctl-agent-now');
    now.append(cur.agent ? agentPlate(cur.agent) : u.el('span', 'no agent', 'muted'), u.el('span', fromText(cur.from), 'muted'));
    const frozen = cur.agent ? obj(st.agents[cur.kept || cur.agent]) : null;
    if (frozen && frozen.mode) {
      const skills = strings(frozen.skills);
      now.append(u.el('span', `${frozen.mode} · ${skills.length ? skills.join(', ') : 'no skills'}`, 'muted ctl-model'));
    }
    r.status.append(now);
    const listing = loadAgents(view.run.key);
    const form = u.el('form', undefined, 'ctl-set ctl-agent');
    form.noValidate = true;
    const pick = agentSelect(listing, role, [['inherit', `inherit: the plan's (${cur.plan || 'none'})`], ['none', 'none: no agent']]);
    const sel = pick.sel;
    sel.id = r.id + '-in';
    const base = agentChoice(cur);
    if (base !== 'inherit' && base !== 'none' && !pick.options.some(o => o.name === base)) pick.add(base, `${base} (kept in the plan; not on this machine now)`);
    const name = `${key}@${id}`;
    sel.value = field(view, name, base);
    const set = u.el('button', 'Apply'); set.type = 'submit';
    const settle = () => { set.disabled = sel.value === view.base[name]; };
    settle();
    sel.addEventListener('change', () => { touch(view, name, sel.value); settle(); clearOutcome(view, r); });
    form.append(sel, set);
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!set.disabled) commit(view, r, { kind: 'agent', task: id, role, agent: sel.value, plan: cur.plan }, [name], set);
    });
    r.control.append(form);
    if (listing.error) why(r, `The agents could not be listed: ${listing.error}`);
    else if (listing.data && !pick.options.length) help(r, 'No agent for this role yet: make one on the Agents screen.');
    return r.box;
  }

  // A task's own forced and blocked skills: a chip per line (its × drops it), and a field to force or block one more.
  function skillsRow(view, c, id) {
    const u = ui(), st = agentState(c, id), r = shell(view, 'skills', 'Skills for this task', true);
    const chips = u.el('div', undefined, 'ctl-chips');
    for (const line of st.lines) {
      const chip = u.el('span', undefined, 'skill-chip ' + (line.sign === '+' ? 'is-forced' : 'is-blocked'));
      chip.append(u.el('span', line.sign === '+' ? 'force' : 'block', 'skill-chip-sign'), u.el('span', line.name, 'mono'));
      if (line.role) chip.append(u.el('span', ROLE_LABEL[line.role], 'skill-chip-role'));
      const drop = u.el('button', '×', 'skill-chip-drop'); drop.type = 'button';
      drop.title = 'Drop this line: ' + line.text;
      drop.setAttribute('aria-label', 'Drop ' + line.text);
      drop.dataset.value = line.text;
      drop.addEventListener('click', () => commit(view, r, { kind: 'skills', task: id, role: line.role, drop: [line.name] }, [], drop));
      chip.append(drop);
      chips.append(chip);
    }
    if (!st.lines.length) chips.append(u.el('span', "none: each role loads its agent's skills as they are", 'muted'));
    r.status.append(chips);
    for (const role of ROLES) {
      const x = st[role];
      if (!x.forced.length && !x.blocked.length) continue;
      const parts = [x.forced.length ? 'forced ' + x.forced.join(', ') : null, x.blocked.length ? 'blocked ' + x.blocked.join(', ') : null];
      r.status.append(u.el('p', `${ROLE_LABEL[role]}: ${parts.filter(Boolean).join(' · ')}`, 'ctl-help ctl-effective'));
    }
    const form = u.el('form', undefined, 'ctl-pin ctl-skills');
    form.noValidate = true;
    const input = u.el('input');
    input.type = 'text'; input.autocomplete = 'off'; input.spellcheck = false; input.id = r.id + '-in'; input.placeholder = 'e.g. pdf';
    const list = u.el('datalist'); list.id = r.id + '-skills'; input.setAttribute('list', list.id);
    fillNames(list);
    if (!store.skillNames) trackNames(list);
    const nameKey = `skills.name@${id}`, roleKey = `skills.role@${id}`;
    input.value = field(view, nameKey, '');
    input.addEventListener('input', () => { touch(view, nameKey, input.value); clearOutcome(view, r); });
    const roleSel = u.el('select');
    for (const [v, t] of [['', 'both roles'], ['dwarf', 'the implementer'], ['qa', 'the reviewer']]) { const o = u.el('option', t); o.value = v; roleSel.append(o); }
    roleSel.value = field(view, roleKey, '');
    roleSel.addEventListener('change', () => touch(view, roleKey, roleSel.value));
    const force = u.el('button', 'Force', 'primary'); force.type = 'submit';
    force.title = "Load this skill in the task's next attempt, with its agent's";
    const block = u.el('button', 'Block'); block.type = 'button';
    block.title = 'Keep this skill away from the task, even where its harness loads it on its own';
    const send = (what, button) => commit(view, r, { kind: 'skills', task: id, role: roleSel.value || null, [what]: [input.value] }, [nameKey, roleKey], button);
    form.addEventListener('submit', e => { e.preventDefault(); send('force', force); });
    block.addEventListener('click', () => send('block', block));
    const named = u.el('label', undefined, 'filter ctl-alias'); named.append(u.el('span', 'Skill'), input);
    const forRole = u.el('label', undefined, 'filter ctl-for'); forRole.append(u.el('span', 'For'), roleSel);
    form.append(named, list, forRole, force, block);
    r.control.append(form);
    loadSkillNames();
    help(r, 'A block beats a force, and hides the skill even where the harness loads it on its own. Applies at its next attempt.');
    return r.box;
  }
  function agentBox(view, c, id) {
    const u = ui(), box = u.el('div', undefined, 'ctl-agents');
    box.append(u.el('span', 'Agents and skills', 'ctl-label'));
    box.append(agentRow(view, c, id, 'dwarf'), agentRow(view, c, id, 'qa'), skillsRow(view, c, id));
    return box;
  }

  // Agents per difficulty: the agent of a tier's tasks that have not started yet, written into each as its own.
  function agentTierRow(view, c, tier) {
    const u = ui(), t = tierValues(c, tier), names = tierAgents(c, tier), r = shell(view, 'agents-' + tier, tier, false);
    const line = u.el('div', undefined, 'ctl-tier-now');
    line.append(u.el('span', `${t.pending} of ${t.tasks} not started`, t.pending ? 'tag' : 'muted'));
    if (t.pending) {
      for (const role of ROLES) {
        if (!names[role].length) continue;
        line.append(u.el('span', ROLE_LABEL[role], 'ctl-role'));
        for (const n of names[role]) line.append(n === 'none' ? u.el('span', 'no agent', 'muted') : agentPlate(n));
      }
    }
    r.status.append(line);
    if (!t.pending) { help(r, t.tasks ? 'Every task of this tier has started: choose an agent per task instead.' : 'No task of this tier.'); return r.box; }
    const listing = loadAgents(view.run.key);
    const form = u.el('form', undefined, 'ctl-pin ctl-tier');
    form.noValidate = true;
    const picker = (role, caption) => {
      const key = `agents.${tier}.${role}`;
      const sel = agentSelect(listing, role, [['', 'leave as it is'], ['inherit', "inherit: the plan's"], ['none', 'none: no agent']]).sel;
      sel.value = field(view, key, '');
      sel.addEventListener('change', () => { touch(view, key, sel.value); clearOutcome(view, r); });
      const l = u.el('label', undefined, 'filter ctl-alias'); l.append(u.el('span', caption), sel);
      return { sel, l, key };
    };
    const d = picker('dwarf', 'Implementer'), q = picker('qa', 'Reviewer');
    const go = u.el('button', 'Apply', 'primary'); go.type = 'submit';
    form.append(d.l, q.l, go);
    form.addEventListener('submit', e => {
      e.preventDefault();
      commit(view, r, { kind: 'agents', tier, dwarf: d.sel.value, qa: q.sel.value, pending: t.pending }, [d.key, q.key], go);
    });
    r.control.append(form);
    return r.box;
  }
  function agentTierBox(view, c) {
    const u = ui(), box = u.el('div', undefined, 'ctl-tiers ctl-agent-tiers');
    box.append(u.el('span', 'Agents per difficulty', 'ctl-label'));
    const p = u.el('p', 'The agent of the tasks that have not started yet, by difficulty: each such task gets it as its own. Make agents on the ', 'ctl-help');
    const a = u.el('a', 'Agents screen'); a.href = '#/agents';
    p.append(a, textNode('.'));
    box.append(p);
    const listing = loadAgents(view.run.key);
    if (listing.error) box.append(u.el('p', `The agents could not be listed: ${listing.error}`, 'ctl-why'));
    for (const tier of TIERS) box.append(agentTierRow(view, c, tier));
    return box;
  }

  function changeLog(c) {
    const u = ui(), log = Array.isArray(c.log) ? c.log : [];
    const box = u.el('div', undefined, 'ctl-log');
    box.append(u.el('span', 'Last changes', 'ctl-label'));
    if (!log.length) { box.append(u.el('p', 'none yet', 'muted ctl-help')); return box; }
    const ul = u.el('ul', undefined, 'ctl-changes'), now = Date.now() / 1000;
    for (const entry of log.slice(0, 5)) {
      const l = logLine(entry), li = u.el('li');
      const when = u.el('span', agoText(l.at, now), 'muted');
      if (l.at !== null) when.title = new Date(l.at * 1000).toLocaleString();
      li.append(u.el('span', l.who, 'tag'), u.el('span', l.what, 'ctl-what'), u.el('span', `${l.from} → ${l.to}`, 'mono'), when);
      ul.append(li);
    }
    box.append(ul);
    return box;
  }

  function drawRun(view, c) {
    const v = runValues(c), body = ui().el('div', undefined, 'ctl-body');
    const perm = key => canEdit(c, key);
    body.append(liveLamp(view, c));
    if (c.live === true) {
      body.append(runKeys(view, c));
      if (v.pauses.length) body.append(pauseBox(view, c));
    }
    body.append(levelRow(view, c, { key: 'qa-threshold', label: 'QA threshold', current: v.qaSource === 'set' ? v.qa : 'default', perm: perm('qa-threshold'),
      help: `The least severe finding that still blocks: ${v.qaText} (${LEVELS.slice(0, LEVELS.indexOf(v.qa) + 1).join(', ')} block).`,
      noneTitle: 'P3: nothing is tolerated' }));
    body.append(countRow(view, c, { key: 'timeout', label: 'Timeout', unit: 'minutes', decimal: true, value: v.timeoutMin, placeholder: 'default', perm: perm('timeout'),
      help: v.timeoutMin === null ? "Not set: each model's own limit applies. 0 turns the limit off." : `Each model call stops after ${v.timeoutMin} min. 0 turns the limit off.` }));
    body.append(countRow(view, c, { key: 'escalate-after', label: 'Escalate after', unit: 'failures', value: v.escalateAfter, perm: perm('escalate-after'),
      help: 'Failed attempts before the policy moves a task to a stronger model. 0 turns escalation off.' }));
    body.append(countRow(view, c, { key: 'verify-retries', label: 'Verify retries', unit: 'retries', value: v.verifyRetries, perm: perm('verify-retries'),
      help: 'Times verification is retried after it fails.' }));
    body.append(countRow(view, c, { key: 'retry-budget', label: 'Retry budget', unit: 'retries', value: v.retryBudget, placeholder: 'not set', perm: perm('retry-budget'),
      help: 'Retries a task may use, run-wide.' }));
    body.append(countRow(view, c, { key: 'infra-retries', label: 'Infra retries', unit: 'retries', value: v.infraBudget, placeholder: 'not set', perm: perm('infra-retries'),
      help: 'Retries for infrastructure failures (auth, quota, network), run-wide.' }));
    body.append(countRow(view, c, { key: 'max-parallel', label: 'Max parallel', unit: 'tasks', value: v.maxParallel, placeholder: 'as started', perm: perm('max-parallel'),
      help: 'Tasks running at once, 1 to 64. A lower limit lets running tasks finish; it never stops one.' }));
    body.append(countRow(view, c, { key: 'infra-backoff', label: 'Infra backoff', text: true, value: v.infraBackoff, placeholder: 'exp:60', perm: perm('infra-backoff'),
      help: `The wait between infrastructure retries: ${BACKOFF_FORMS}. "default" goes back to exp:60.` }));
    body.append(switchRow(view, c, { key: 'escalate-effort', label: 'Effort step', current: v.escalateEffort, perm: perm('escalate-effort'),
      help: v.escalateEffort === 'on' ? 'On: at the top tier, a task is retried once more at the next effort its model accepts before it stops.'
        : 'Off: at the top tier, a task that used up its escalation stops with a split suggestion.' }));
    body.append(tierBox(view, c));
    body.append(agentTierBox(view, c));
    body.append(changeLog(c));
    return body;
  }

  function drawTask(view, c, id) {
    const u = ui(), v = taskValues(c, id), body = u.el('div', undefined, 'ctl-body');
    body.append(liveLamp(view, c));
    if (!v.known) { body.append(u.el('p', 'This task is not in the plan\'s controls yet.', 'muted ctl-note')); return body; }
    if (v.status === 'MERGED') { body.append(u.el('p', 'Merged: there is nothing left to change for this task.', 'muted ctl-note')); return body; }
    const th = v.threshold, task = id;
    body.append(levelRow(view, c, { key: 'qa-threshold', label: 'Threshold override', inherit: true, task, current: th.mode, perm: canEdit(c, 'qa-threshold', id),
      noneTitle: 'P3 for this task: nothing is tolerated',
      help: th.mode === 'inherit' ? `Inherits ${v.run.qa} from the run.`
        : th.mode === 'none' ? 'P3 for this task, whatever the run sets.' : `${th.mode} for this task, whatever the run sets.` }));
    const rb = v.retry, used = rb.effective === null ? `used ${rb.used}` : `used ${rb.used} of ${rb.effective}`;
    body.append(countRow(view, c, { key: 'retry-budget', label: 'Retry budget', unit: 'retries', task, value: rb.own, placeholder: rb.effective === null ? 'inherit' : String(rb.effective),
      inherit: rb.mode === 'inherit' ? 'pressed' : 'ready', perm: canEdit(c, 'retry-budget', id),
      help: `${rb.mode === 'inherit' ? (rb.effective === null ? 'Inherits the run\'s budget.' : `Inherits ${rb.effective} from the run.`) : `${rb.own} for this task.`} ${used}.` }));
    if (!canEdit(c, 'pin', id).hidden) body.append(pinRow(view, c, v));
    if (canRetry(c, id) || store.requests.has(view.run.key + '|' + id)) body.append(retryRow(view, c, v));
    body.append(agentBox(view, c, id));
    return body;
  }

  // The implementer picker the pin and Retry now share: alias (suggestions from the models seen in runs, free text too),
  // effort, optional harness. Drafts live under `<prefix>.alias|effort|harness`; read() gives the change's parts.
  function modelFields(view, r, prefix) {
    const u = ui(), alias = u.el('input'), harness = u.el('input'), list = u.el('datalist');
    alias.type = 'text'; harness.type = 'text';
    for (const i of [alias, harness]) { i.autocomplete = 'off'; i.spellcheck = false; }
    alias.setAttribute('list', r.id + '-models');
    list.id = r.id + '-models'; fillList(list);
    if (!store.models) trackList(list);
    alias.value = field(view, prefix + '.alias', ''); harness.value = field(view, prefix + '.harness', '');
    alias.addEventListener('input', () => touch(view, prefix + '.alias', alias.value));
    harness.addEventListener('input', () => touch(view, prefix + '.harness', harness.value));
    const captioned = (caption, control, cls) => { const l = u.el('label', undefined, 'filter ' + cls); l.append(u.el('span', caption), control); return l; };
    const effortCaption = u.el('span', 'Effort'), effortBox = u.el('div', undefined, 'filter ctl-effort');
    effortCaption.id = r.id + '-effort';
    const effortBank = bank(r, EFFORTS.map(e => ({ value: e, label: e })), field(view, prefix + '.effort', 'default'), true, value => {
      touch(view, prefix + '.effort', value);
      for (const b of effortBank.children) b.setAttribute('aria-pressed', String(b.dataset.value === value));
    });
    effortBank.setAttribute('aria-labelledby', effortCaption.id);
    effortBox.append(effortCaption, effortBank);
    loadModels();
    return { nodes: [captioned('Model alias', alias, 'ctl-alias'), list, captioned('Harness (optional)', harness, 'ctl-harness'), effortBox],
      read: () => ({ alias: alias.value, effort: view.draft[prefix + '.effort'] || 'default', harness: harness.value }),
      fields: [prefix + '.alias', prefix + '.effort', prefix + '.harness'] };
  }

  // Retry now: queue a retry of a failed or stopped task into the live run, on its policy's model or one named here.
  function retryRow(view, c, v) {
    const u = ui(), r = shell(view, 'retry', 'Retry now', false), id = v.id, hold = view.run.key + '|' + id;
    const request = store.requests.get(hold);
    if (request) {
      const st = requestState(request, c.log);
      const line = u.el('p', undefined, 'ctl-request ctl-request-' + st.state);
      line.append(u.el('i', undefined, 'lamp ' + (st.state === 'applied' ? 'st-pass' : st.state === 'refused' ? 'st-fail' : 'st-running')),
        u.el('span', requestText(st)));
      r.status.append(line);
    }
    if (!canRetry(c, id)) return r.box;
    const form = u.el('form', undefined, 'ctl-pin ctl-retry');
    form.noValidate = true;
    const picker = modelFields(view, r, 'retry');
    const go = u.el('button', 'Retry now', 'primary'); go.type = 'submit';
    form.append(...picker.nodes, go);
    form.addEventListener('submit', e => {
      e.preventDefault();
      commit(view, r, Object.assign({ kind: 'retry', task: id }, picker.read()), picker.fields, go, data => {
        if (data && data.queued === true && typeof data.request === 'string') store.requests.set(hold, data.request);
        show(view);
      });
    });
    r.control.append(form);
    help(r, 'Leave the model empty for the escalation policy\'s choice.');
    return r.box;
  }

  function pinRow(view, c, v) {
    const u = ui(), r = shell(view, 'pin', 'Pin next retry to', false), id = v.id;
    const now = u.el('div', undefined, 'ctl-pin-now');
    if (v.pin) {
      const un = u.el('button', 'Unpin'); un.type = 'button';
      un.title = 'Drop the pin: the next retry goes back to the escalation policy';
      un.addEventListener('click', () => commit(view, r, { kind: 'unpin', task: id }, ['pin.alias', 'pin.effort', 'pin.harness'], un));
      now.append(u.el('span', 'pinned', 'tag'), specWithModel(c, v.pin), un);
    } else now.append(u.el('span', 'no pin', 'muted'));
    r.status.append(now);
    if (v.next) {
      const next = u.el('p', undefined, 'ctl-help');
      next.append(textNode('the policy picked '), specWithModel(c, v.next), textNode(' for the next retry'));
      r.status.append(next);
    }
    if (v.stop) {
      const stop = u.el('p', undefined, 'ctl-stop');
      // "Retry now" is only offered while the run is live
      stop.append(u.el('i', undefined, 'lamp st-fail'), u.el('span', canRetry(c, id) ? 'policy stopped: split, pin a model, or Retry now' : 'policy stopped: split or pin a model'));
      r.status.append(stop);
    }
    const form = u.el('form', undefined, 'ctl-pin');
    form.noValidate = true;
    const picker = modelFields(view, r, 'pin');
    const go = u.el('button', 'Pin', 'primary'); go.type = 'submit';
    form.append(...picker.nodes, go);
    form.addEventListener('submit', e => {
      e.preventDefault();
      commit(view, r, Object.assign({ kind: 'pin', task: id, controls: c }, picker.read()), picker.fields, go);
    });
    // What the typed spec runs, before it is applied: a pin never changes the model generation silently (#180).
    const hint = u.el('p', undefined, 'ctl-help ctl-resolved');
    const paint = () => {
      const s = specOf(picker.read());
      hint.textContent = s.ok ? `${s.spec} runs ${modelLabel(c, s.spec)}` : '';
    };
    form.addEventListener('input', paint);
    form.addEventListener('click', () => setTimeout(paint, 0));
    paint();
    r.control.append(form, hint);
    help(r, 'Applies at the next full retry, not a QA-only resume.');
    return r.box;
  }
  function fillList(list) {
    list.replaceChildren();
    for (const a of store.models || []) { const o = ui().el('option'); o.value = a; list.append(o); }
  }
  // Only lists drawn while the aliases are still on their way wait for them (and only while attached: a
  // detached one would keep its whole old section alive); once loaded, fillList reads store.models itself.
  function trackList(list) {
    for (const l of Array.from(store.lists)) if (!l.isConnected) store.lists.delete(l);
    store.lists.add(list);
  }
  function loadModels() {
    if (store.modelsAsked) return;
    store.modelsAsked = true;
    ui().get('/api/models').then(res => {
      if (!res.ok) { store.modelsAsked = false; return; }
      store.models = aliasesOf(res.data);
      for (const l of store.lists) if (l.isConnected) fillList(l);
      store.lists.clear();
    });
  }

  // Draw a section from `forge control show`.
  function draw(view, c) {
    const s = view.section, mark = focusMark(s);
    view.base = {}; view.drawn = c;
    s.replaceChildren(ui().el('h3', 'Controls'), view.task ? drawTask(view, c, view.task) : drawRun(view, c));
    refocus(s, mark);
    for (const f of Object.keys(view.draft)) if (!(f in view.base)) delete view.draft[f];   // its row is gone: so is the draft
    sync(view);
  }

  // What the section shows from what is known now: no fetch.
  function show(view) {
    if (!store.enabled) { note(view, 'Read-only: this page cannot change the run.'); return; }
    const e = store.runs.get(view.run.key);
    if (e && e.data) draw(view, e.data);
    else note(view, e && e.error ? `Controls are unavailable: ${e.error}` : 'Loading controls…');
  }
  // New data for a run reaches every section of it that is not being edited.
  function arrive(e) {
    for (const view of Array.from(e.views)) {
      if (!view.section.isConnected) e.views.delete(view);
      else if (!view.section.dataset.editing) show(view);
    }
  }
  function accept(key, controls, fresh) {
    const e = store.runs.get(key);
    if (!e) return;
    e.data = controls; e.text = JSON.stringify(controls); e.error = null; e.at = Date.now(); e.fresh = fresh;
    arrive(e);
  }
  function fetchControls(view) {
    const key = view.run.key, run = view.run;
    let e = store.runs.get(key);
    if (!e) store.runs.set(key, e = { views: new Set(), data: null, text: null, error: null, at: 0, fresh: undefined, pending: false });
    if (e.views.size > 20) for (const v of Array.from(e.views)) if (!v.section.isConnected) e.views.delete(v);
    e.views.add(view);
    if (e.pending || (e.fresh === run.updated && Date.now() - e.at < STALE_MS)) return;
    e.pending = true; e.fresh = run.updated;
    ui().get(path(key)).then(res => {
      e.pending = false; e.at = Date.now();
      if (res.ok) {
        const text = JSON.stringify(res.data);
        if (text === e.text && !e.error) return;               // nothing moved: no redraw
        e.data = res.data; e.text = text; e.error = null;
      } else {
        e.error = res.status === 404 ? 'this server has no controls for the run. If forge-ui was started before this version, run `forge ui open` again to restart it.' : res.detail || res.error;
        if (e.data) return;                                    // keep the last good data on screen
      }
      arrive(e);
    });
  }

  // Mount the Controls section of a run (task undefined) or of one task into `host`.
  function mount(host, ctx, task) {
    const u = ui(), run = ctx.run;
    const section = u.el('section', undefined, 'insp-section ctl');
    section.dataset.hold = scopeOf(run.key, task && task.id);
    section.append(u.el('h3', 'Controls'));
    host.append(section);
    const view = { section, run, task: task ? task.id : null, draft: {}, base: {}, inflight: false, drawn: null };
    section.addEventListener('focusin', () => sync(view));
    section.addEventListener('focusout', () => setTimeout(() => sync(view), 0));
    if (store.enabled === null) {
      note(view, 'Checking whether this page can change the run…');
      u.controlsEnabled().then(on => {
        store.enabled = on || !u.token() ? on : null;           // a token but no answer: ask again at the next mount
        if (on) fetchControls(view);
        if (section.isConnected && !section.dataset.editing) show(view);
      });
      return section;
    }
    if (store.enabled) fetchControls(view);
    show(view);
    return section;
  }
  const mountRun = (host, ctx) => mount(host, ctx);
  const mountTask = (host, ctx, task) => mount(host, ctx, task);

  // Before the inspector is rebuilt: the sections of `parent` being edited, to be put back after. Their focus and
  // caret come back with them (a node taken out of the page loses its focus). A key that only has the keyboard is not an
  // edit: its section is drawn again from the new data, and the keyboard is put back on the same key.
  function hold(parent) {
    const held = Array.from(parent.querySelectorAll('[data-hold][data-editing]'));
    const active = doc().activeElement;
    const sec = active && active.closest ? active.closest('[data-hold]') : null;
    const key = sec && parent.contains(sec) && !held.includes(sec) ? { scope: sec.dataset.hold, mark: focusMark(sec) } : null;
    if (!held.length && !(key && key.mark)) return null;
    const focus = held.some(n => n.contains(active)) ? { node: active, from: active.selectionStart, to: active.selectionEnd, dir: active.selectionDirection } : null;
    const fresh = scope => Array.from(parent.querySelectorAll('[data-hold]')).find(n => keepEditing({ scope, editing: true }, { scope: n.dataset.hold }));
    return { restore() {
      for (const node of held) {
        const next = fresh(node.dataset.hold);
        if (next) next.replaceWith(node);
      }
      if (focus && focus.node.isConnected) {
        focus.node.focus({ preventScroll: true });
        try { if (focus.from !== null && focus.from !== undefined) focus.node.setSelectionRange(focus.from, focus.to, focus.dir || 'none'); } catch (_) { /* not a text field */ }
      }
      const next = key && key.mark ? fresh(key.scope) : null;
      if (next) refocus(next, key.mark);
    } };
  }

  return { LEVELS, EFFORTS, KEYS, TIERS, ROLES, skillLine, planAgent, agentState, fromText, agentChoice, agentOptions, tierAgents, skillNamesOf, resolveSpec, modelLabel, poolOf, tierValues, specOf, countOf, secondsOf, minutesOf, valueFor, bodyFor, prepare, savedText, effective, canEdit, logLine, agoText,
    aliasesOf, scopeOf, typing, isEditing, keepEditing, redrawDue, countdown, pauseLines, requestState, requestText, canRetry,
    mountRun, mountTask, hold };
});
