// specs.js: what a project says it is to do, in the way of OpenSpec: openspec/specs/<capability>/spec.md with its
// requirements and their scenarios, and openspec/changes/<change> with a proposal, a design, tasks and the requirements it
// adds, changes or takes away. They are files like the others, so they are read as any version has them, and nothing of
// OpenSpec itself is needed.
const SPEC = /(?:^|\/)openspec\/specs\/(.+)\/spec\.md$/
const CHANGE = /(?:^|\/)openspec\/changes\/(?!archive\/)([^/]+)\/(.+)$/
const PAST = /(?:^|\/)openspec\/changes\/archive\/([^/]+)\//
const LIST = /(?:^|\/)openspec\/(?!changes\/).+\.json$/
const LARGE = 3_000_000
// A name that a scenario goes by, such as SHOP-ORD-001, which a test may name too.
const CODE = /\b([A-Z][A-Z0-9]*(?:-[A-Z][A-Z0-9]*)*)-(\d+)\b/

// papersIn are the files of a state that say it: those to read, and the changes that are done, by their names alone.
export function papersIn(paths, sizeOf = () => 0) {
  const read = []
  const past = new Set()
  for (const path of paths) {
    if (!path.includes('openspec/')) continue
    const [, done] = PAST.exec(path) ?? []
    if (done) past.add(done)
    else if (SPEC.test(path) || (CHANGE.test(path) && path.endsWith('.md')) || (LIST.test(path) && sizeOf(path) < LARGE)) read.push(path)
  }
  return { read: read.sort(), past: [...past].sort().reverse() }
}

// headed cuts a paper at its headings: [{depth, title, line, end, text}], without those in a block of code.
function headed(text) {
  const rows = text.replace(/\r\n?/g, '\n').split('\n')
  const out = []
  let code = ''
  rows.forEach((row, i) => {
    const [, fence] = /^\s*(```+|~~~+)/.exec(row) ?? []
    if (fence) code = code ? (row.trim().startsWith(code) ? '' : code) : fence
    const [, marks, title] = (!code && /^(#{1,6})\s+(.+?)\s*#*$/.exec(row)) || []
    if (marks) out.push({ depth: marks.length, title, line: i + 1, end: rows.length, rows: [] })
    else out.at(-1)?.rows.push(row)
  })
  out.forEach((one, i) => {
    if (out[i + 1]) one.end = out[i + 1].line - 1
    one.text = one.rows.join('\n').trim()
    delete one.rows
  })
  return out
}
const under = (parts, i) => parts.slice(i + 1, parts.findIndex((one, j) => j > i && one.depth <= parts[i].depth) >>> 0)
const titled = (parts, title) => parts.find((one) => title.test(one.title))?.text ?? ''

// requirementsIn are the requirements a paper holds: [{name, line, end, text, delta, scenarios: [{name, code, line, text}]}].
// delta says of one in a change what becomes of it: added, modified, removed or renamed, '' in a spec.
function requirementsIn(parts) {
  const out = []
  let delta = ''
  parts.forEach((one, i) => {
    if (one.depth <= 2) {
      delta = /^(added|modified|removed|renamed)\s+requirements/i.exec(one.title)?.[1].toLowerCase() ?? ''
      if (delta === 'renamed') for (const [, name] of one.text.matchAll(/^[-*\s]*TO:\s*`?(?:#+\s*)?(?:Requirement:\s*)?([^`\n]+?)`?\s*$/gim)) out.push({ name, line: one.line, end: one.end, text: '', delta, scenarios: [] })
    }
    const [, name] = /^Requirement:\s*(.+)$/i.exec(one.title) ?? []
    if (!name) return
    const inner = under(parts, i)
    out.push({
      name,
      line: one.line,
      end: inner.at(-1)?.end ?? one.end,
      text: one.text,
      delta,
      scenarios: inner.flatMap(({ title, line, text }) => {
        const [, called] = /^Scenario:\s*(.+)$/i.exec(title) ?? []
        const [code = ''] = CODE.exec(called ?? '') ?? []
        return called ? [{ name: called.replace(code, '').replace(/^[\s·:–—-]+/, '').trim() || called, code, line, text }] : []
      }),
    })
  })
  return out
}

// namedIn are the paths that a paper names, in marks or bare.
const namedIn = (text) => [...new Set([...text.matchAll(/`([^`\n]+)`|(?<![\w/.])((?:[\w@.()[\]-]+\/)+[\w@.()[\]-]+)/g)].map(([, marked, bare]) => (marked ?? bare).trim().replace(/^\.\//, '').replace(/[.,:;)]+$|(?::\d+)+$/g, '')).filter((path) => /^[\w@()[\].-]+(\/[\w@()[\]. -]+)+$/.test(path) && !path.startsWith('openspec/')))]

// specsOf reads the papers, Map(path -> text): {caps, changes, past, lists}, null where the project has none.
//   caps     [{id, path, purpose, requirements: [{id, cap, path, ...}]}]    id is '<capability>/<requirement>'
//   changes  [{id, path, title, why, what, tasks: [{text, done, line}], deltas: [{id, cap, delta, ...}], names, papers}]
//   lists    what a file of the project's own says of which code a requirement is about: [[requirement, kind, [ref]]]
export function specsOf(texts, past = []) {
  const caps = []
  const changes = new Map()
  const lists = []
  for (const [path, text] of texts) {
    const [, cap] = SPEC.exec(path) ?? []
    const [, id, paper] = CHANGE.exec(path) ?? []
    if (id) {
      const change = changes.get(id) ?? changes.set(id, { id, path: path.slice(0, -paper.length - 1), title: id, why: '', what: '', tasks: [], deltas: [], names: [], papers: [] }).get(id)
      const parts = headed(text)
      change.papers.push(path)
      const [, of] = /^specs\/(.+)\/spec\.md$/.exec(paper) ?? []
      if (of) change.deltas.push(...requirementsIn(parts).map((one) => ({ ...one, id: `${of}/${one.name}`, cap: of, path })))
      else change.names.push(...namedIn(text))
      if (paper === 'proposal.md') Object.assign(change, { title: parts.find(({ depth }) => depth === 1)?.title.replace(/^(Change|Proposal):\s*/i, '') || id, why: titled(parts, /^why$/i), what: titled(parts, /^what changes$/i) })
      if (paper === 'tasks.md') change.tasks = text.split('\n').flatMap((row, i) => { const [, mark, words] = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(row) ?? []; return words ? [{ text: words.replace(/^\d+(\.\d+)*\.?\s+/, ''), done: mark !== ' ', line: i + 1, path }] : [] })
    } else if (cap) {
      const parts = headed(text)
      caps.push({ id: cap, path, purpose: titled(parts, /^purpose$/i), requirements: requirementsIn(parts).map((one) => ({ ...one, id: `${cap}/${one.name}`, cap, path })) })
    } else lists.push(...rowsIn(text))
  }
  for (const one of changes.values()) one.names = [...new Set(one.names)]
  return caps.length || changes.size || past.length ? { caps, changes: [...changes.values()], past, lists } : null
}

// rowsIn takes a project's own index of its requirements: rows of a requirement, a kind and what it is about, or an object
// from the one to the other. Any other file says nothing.
function rowsIn(text) {
  try {
    const said = JSON.parse(text)
    const refs = (value) => (Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [])
    if (Array.isArray(said)) return said.flatMap((row) => (Array.isArray(row) && typeof row[0] === 'string' && row[0].includes('/') && Array.isArray(row.at(-1)) ? [[row[0], typeof row[1] === 'string' ? row[1] : '', refs(row.at(-1))]] : [])).filter(([, , all]) => all.length)
    return said && typeof said === 'object' ? Object.entries(said).filter(([id, value]) => id.includes('/') && refs(value).length).map(([id, value]) => [id, '', refs(value)]) : []
  } catch {
    return []
  }
}

// codesOf are the first words of the names that scenarios go by, SHOP of SHOP-ORD-001: what to look for in the code. With all
// that stands before the numbers git would take seconds for it.
export const codesOf = ({ caps, changes }) => [...new Set([...caps.flatMap(({ requirements }) => requirements), ...changes.flatMap(({ deltas }) => deltas)].flatMap(({ scenarios }) => scenarios.map(({ code }) => code.split('-')[0])).filter(Boolean))].slice(0, 30)
