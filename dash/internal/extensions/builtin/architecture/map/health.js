// health.js: what is worth mending in a project's architecture, each with where it is, why it matters and what would
// mend it. A finding is a hint, not a verdict: people can accept one, with a reason, and it is not said again. Tests are
// none of it, also while the map shows them.
import { dirOf } from '../read/resolve.js'
import { cyclesOf } from './cycles.js'
import { gapsBetween, versionsIn } from './joins.js'
import { many } from './names.js'
import { breakWords, brokenRules, layerWords, ruleWords } from './rules.js'
import { hiddenLinks } from './together.js'

const LEVELS = { high: 0, mid: 1, low: 2 }
const BIG = 1000

const usesOf = (links) => links.flatMap((link) => link.after.map(({ from, line, kind, names }) => ({ path: from, line, side: 'after', kind, ...(names && { names }) })))

// A file that others need not name: programs, pages, settings of tools.
const ENTRANCE = /(^|\/)(index|main|app|server|cli|setup|manage|wsgi|asgi|conftest|__init__|__main__|mod|lib|build|gulpfile|gruntfile|rakefile|program|startup|background|worker|sw|service-worker)\.\w+$|\.(config|conf|setup|rc|stories|d)\.\w+$|(^|\/)(pages|routes?|app|scripts?|bin|cmd|tools?|examples?|migrations?|versions|commands|management|plugins?|public|static|assets|docs?|templates?|seeds?|benches|benchmarks?)\//i
const NAMED = new Set(['ts', 'js', 'py', 'vue', 'svelte'])

// findingsOf answers [{id, kind, level, say, why, mend, parts, links, at}], the worst first; a circle also has the
// roads to cut. What somebody accepted is left out.
//   history: what turnsOf made of the last commits, once it was read
export function findingsOf(atlas, history = null) {
  const accepted = atlas.book?.accepted ?? {}
  return atlas.once(history ? 'findings with history' : 'findings', () => allOf(atlas, history).filter((one) => !(one.id in accepted)))
}

// acceptedOf are the findings somebody accepted: [{id, why, one}], one being null when it is no longer there.
export function acceptedOf(atlas, history = null) {
  const all = allOf(atlas, history)
  return Object.entries(atlas.book?.accepted ?? {}).map(([id, why]) => ({ id, why, one: all.find((other) => other.id === id) ?? null }))
}

function allOf(atlas, history) {
  return atlas.once(history ? 'all findings with history' : 'all findings', () => {
    const { after } = atlas
    const out = []
    const add = (kind, id, level, more) => out.push({ id, kind, level, parts: [], links: [], at: [], ...more })

    for (const one of brokenRules(atlas)) {
      const links = one.links.map(({ link }) => link).filter(Boolean)
      const at = one.links.flatMap(({ uses }) => uses.map((use) => ({ path: use.from, line: use.line, side: 'after', kind: use.kind })))
      const { parts } = breakWords(atlas, one, one.links)
      add('rule', one.id, 'high', {
        say: one.rule ? [...ruleWords(atlas, one.rule), `, but ${many(at.length, 'line')} ${at.length === 1 ? 'does' : 'do'}`] : [`Against the layers: ${layerWords(...one.layers)}, ${many(at.length, 'time')}`],
        why: one.rule?.why || (one.layers ? 'A layer that uses one over it can no longer be changed, tested or taken elsewhere without it.' : 'The project decided against it.'),
        mend: one.layers ? 'Move what they share down a layer, or hand it in from above.' : 'Go through the part the rule names, or change the rule.',
        parts,
        links,
        at,
      })
    }

    // What one repository of a system asks of another that has no answer to it.
    for (const { from, to, gaps } of gapsBetween(atlas)) {
      add('gap', `gap ${from} ${to}`, 'high', {
        say: [{ part: from }, ' asks ', { part: to }, ` for ${many(gaps.length, 'address', 'addresses')} that nothing there answers: `, ...gaps.slice(0, 3).flatMap(({ asked }, i) => [...(i ? [', '] : []), { name: asked }]), ...(gaps.length > 3 ? [` and ${gaps.length - 3} more`] : [])],
        why: 'The call fails when it is made. Neither repository shows it by itself: each builds, and passes its tests.',
        mend: ['Have ', { part: to }, ' answer it, or ask for the address that it has. Where another branch has the answer already, that one goes out first.'],
        parts: [from, to],
        links: atlas.between(from, to).filter((link) => gaps.some((gap) => link.after.some((use) => use.from === gap.from && use.line === gap.line))),
        at: gaps.map(({ from: path, line, text }) => ({ path, line, side: 'after', text })),
        size: gaps.length,
      })
    }

    for (const cycle of cyclesOf(atlas)) {
      const folders = cycle.parts.filter((id) => atlas.get(id).kind === 'folder').length
      const wide = new Map(cycle.cut.map((road) => [road, usesOf(road.links).length]))
      const cut = [...cycle.cut].sort((a, b) => wide.get(a) - wide.get(b))
      const lines = usesOf(cut.flatMap((road) => road.links))
      const [first] = cut
      add('cycle', cycle.id, folders >= 2 ? (cycle.over === '' || atlas.get(cycle.over).deep <= 2 ? 'high' : 'mid') : 'low', {
        cycle,
        say: cycle.parts.length === 2 ? [{ part: cycle.way[0] }, ' and ', { part: cycle.way[1] }, ' need each other'] : cycle.parts.length === cycle.way.length ? [...cycle.way.flatMap((part, i) => [...(i ? [' → '] : []), { part }]), ' → ', { part: cycle.way[0] }] : [`${cycle.parts.length} parts need each other, such as `, { part: cycle.way[0] }, ' and ', { part: cycle.way[1] }],
        why: 'None of them can be understood, tested or moved without the others.',
        mend: cut.length === 1 ? ['Cut ', { part: first.from }, ' → ', { part: first.to }, `: ${many(lines.length, 'line')}. Move what they share into a part of its own, or hand it in.`] : [`Cutting ${many(cut.length, 'link')} would do, ${many(lines.length, 'line')} in all; the lightest is `, { part: first.from }, ' → ', { part: first.to }, '.'],
        parts: cycle.parts,
        cut,
        links: cycle.roads.flatMap((road) => road.links),
        at: lines,
      })
    }

    // One package that goes into another by the back door: past what it offers.
    const packs = new Set([...after.manifests].filter(([path, said]) => said.kind === 'npm' && said.name && dirOf(path)).map(([path]) => dirOf(path)))
    const homes = new Map([['', null]]) // the package each folder is in
    const packOf = (folder) => homes.get(folder) ?? (homes.has(folder) ? null : homes.set(folder, packs.has(folder) ? folder : packOf(dirOf(folder))).get(folder))
    const doors = new Map()
    for (const { from, to } of packs.size > 1 ? after.links : []) {
      const [one, two] = [packOf(dirOf(from)), packOf(dirOf(to))]
      if (!one || !two || one === two || after.files.get(from)?.test || atlas.at(from) === null) continue
      const uses = after.facts.get(from).uses.filter(([, spec]) => /^\.\.?\//.test(spec))
      const link = uses.length ? atlas.from.get(from)?.find((other) => other.to === to) : null
      if (!link || !uses.some(([line]) => link.after.some((use) => use.line === line))) continue
      const name = `${one}\n${two}`
      doors.get(name)?.push(link) ?? doors.set(name, [link])
    }
    for (const [name, links] of doors) {
      const [from, to] = name.split('\n')
      add('door', `door ${from} ${to}`, 'mid', {
        say: [{ part: atlas.at(from) ?? '' }, ' reaches into the files of ', { part: atlas.at(to) ?? '' }, `, ${many(links.length, 'time')}`],
        why: 'A package is changed freely behind what it exports; who goes past that breaks without a word.',
        mend: 'Import it by its name, and have it export what is needed.',
        parts: [atlas.at(from), atlas.at(to)].filter(Boolean),
        links,
        at: usesOf(links),
      })
    }

    // Hubs: much depends on it, and it depends on much, so every change goes through it.
    const files = [...atlas.files.keys()].filter((path) => atlas.files.get(path).after && !atlas.isTest(path))
    const wide = Math.max(12, Math.round(files.length * 0.06))
    for (const path of files) {
      const [uses, used] = [atlas.from.get(path)?.filter((link) => link.after.length) ?? [], atlas.to.get(path)?.filter((link) => link.after.length && !atlas.isTest(link.from)) ?? []]
      if (used.length < wide || uses.length < 10) continue
      add('hub', `hub ${path}`, used.length > wide * 2 ? 'mid' : 'low', {
        say: [{ part: path }, ` is used by ${many(used.length, 'file')} and uses ${many(uses.length, 'other', 'others')}`],
        why: 'Whatever changes, changes here too, and a change here can reach all of them.',
        mend: 'See which of its users need the same few things of it, and split it along those lines.',
        parts: [path],
        links: [...used, ...uses],
        at: [{ path, line: 1, side: 'after' }],
        size: used.length + uses.length,
      })
    }

    // Very long files, and worse when they change often.
    const often = history ? [...history.turns.values()].sort((a, b) => b - a)[Math.floor(history.turns.size * 0.05)] ?? 0 : 0
    const long = files.map((path) => ({ path, lines: atlas.files.get(path).after.lines, turns: history?.turns.get(path) ?? 0 })).filter(({ lines, path }) => lines >= BIG && !atlas.files.get(path).after.unread && !/\.(css|scss|sql|json|html)$/.test(path))
    for (const { path, lines, turns } of long) {
      const busy = history && turns >= Math.max(8, often)
      add('long', `long ${path}`, busy ? 'mid' : 'low', {
        say: [{ part: path }, ` has ${many(lines, 'line')}`, ...(busy ? [` and changed in ${turns} of the last ${history.commits} commits`] : [])],
        why: busy ? 'Everybody works in it at once, and nobody holds all of it in mind.' : 'It is hard to hold in mind, and easy to add to.',
        mend: 'Look for what in it changes for different reasons, and give each a file.',
        parts: [path],
        at: [{ path, line: 1, side: 'after' }],
        size: lines + turns * 100,
      })
    }

    for (const { from, to, times, of } of hiddenLinks(atlas, history).slice(0, 12)) {
      add('together', `together ${from} ${to}`, times >= 12 ? 'mid' : 'low', {
        say: [{ part: from }, ' and ', { part: to }, ` changed together ${times} of ${of} times, and nothing joins them`],
        why: 'One of them knows something of the other that the code does not say, so it is forgotten at times.',
        mend: 'Bring what they share into one place, or write the link down on the map.',
        parts: [from, to],
        pair: [from, to],
        at: [{ path: from, line: 1, side: 'after' }, { path: to, line: 1, side: 'after' }],
      })
    }

    // Files nothing uses, in languages where a use shows. Where not every file was read, one of those may use them.
    const shown = new Set(after.wires.calls.flatMap(({ from, to }) => [from, to]))
    const named = new Set([...after.manifests].flatMap(([path, said]) => [...(said.bins ?? []), said.entry, ...Object.values(said.exports ?? {}).flat()].filter(Boolean).map((one) => `${dirOf(path) ? `${dirOf(path)}/` : ''}${one.replace(/^\.\//, '')}`)))
    // A file that only tests use is counted: the links hold those too, whatever the map shows.
    const used = new Set(after.links.map(({ to }) => to))
    const alone = after.unread ? [] : files.filter((path) => {
      const said = atlas.files.get(path).after
      return NAMED.has(languageKind(path)) && !used.has(path) && !shown.has(path) && !named.has(path) && !ENTRANCE.test(path) && !said.said.starts && said.lines >= 12 && (said.said.names.length > 0 || said.said.uses.length > 0) && dirOf(path)
    })
    if (alone.length && alone.length < files.length * 0.25) {
      add('alone', 'alone files', 'low', {
        say: alone.length === 1 ? ['Nothing uses ', { part: alone[0] }] : [`Nothing uses ${many(alone.length, 'file')}, such as `, { part: alone[0] }],
        why: 'It may be left over, or something runs it that the code does not show.',
        mend: 'Ask who runs it before it goes. If something does, write that link down on the map.',
        parts: alone,
        at: alone.map((path) => ({ path, line: 1, side: 'after' })),
      })
    }

    // Packages the code imports and no manifest asks for.
    const listed = new Set([...after.manifests.values()].flatMap((said) => (said.kind === 'npm' ? [...Object.keys(said.needs), ...said.dev, said.name] : [])))
    const strange = [...after.outside.values()].filter((one) => one.kind === 'npm' && listed.size && !listed.has(one.name) && !listed.has(`@types/${one.name.replace(/^@([^/]+)\//, '$1__')}`) && one.at.some(([path]) => !after.files.get(path)?.test))
    if (strange.length) {
      add('unlisted', 'unlisted packages', 'low', {
        say: [`${many(strange.length, 'package')} ${strange.length === 1 ? 'is' : 'are'} imported and in no package.json: `, ...strange.slice(0, 3).flatMap((one, i) => [...(i ? [', '] : []), { name: one.name }]), ...(strange.length > 3 ? [` and ${strange.length - 3} more`] : [])],
        why: 'It works as long as another package brings it along, or a bundler knows another way.',
        mend: 'List it, or say where the name leads under Imports that lead elsewhere.',
        at: strange.flatMap((one) => one.at.map(([path, line]) => ({ path, line, side: 'after' }))),
      })
    }
    for (const { name, home, all } of versionsIn(after)) {
      const said = [...all].sort((a, b) => b[1].length - a[1].length)
      add('apart', `apart ${name}`, 'low', {
        say: [{ name }, ` is asked for in ${said.length} large versions: `, ...said.slice(0, 4).flatMap(([version, by], i) => [...(i ? [', '] : []), `${version} by `, ...by.slice(0, 3).flatMap(({ id }, k) => [...(k ? [' and '] : []), { part: id }]), ...(by.length > 3 ? [` and ${by.length - 3} more`] : [])])],
        why: 'What changed between them has to work for all of these at once.',
        mend: 'Bring those that are behind to the newest one.',
        parts: [home, ...said.flatMap(([, by]) => by.map(({ id }) => id))].filter((id) => atlas.at(id) !== null),
        at: said.flatMap(([, by]) => by.map(({ path }) => ({ path, line: 1, side: 'after' }))),
      })
    }
    const lost = after.lost.filter(([path]) => atlas.at(path) !== null && !after.files.get(path)?.test)
    if (lost.length) {
      const starts = new Map()
      for (const one of lost) {
        const start = /^(?:\.{1,2}\/)*([^/]+\/)?/.exec(one[2])?.[1] ?? one[2]
        starts.set(start, (starts.get(start) ?? 0) + 1)
      }
      const [most, count] = [...starts].sort((a, b) => b[1] - a[1])[0]
      add('lost', 'lost imports', 'low', {
        say: [`${many(lost.length, 'import')} ${lost.length === 1 ? 'leads' : 'lead'} nowhere the scan can see`, ...(count > 2 ? [`, ${count} of them to `, { name: most }] : [])],
        why: 'The links they make are missing on the map.',
        mend: 'When a server or a bundler gives a name another place, say which folder it stands for.',
        start: count > 2 ? most : '',
        at: lost.map(([path, line, spec]) => ({ path, line, side: 'after', text: spec })),
      })
    }

    // What the map says of parts that are no longer there. What somebody left off the map may come back, with its words.
    const { parts = {}, links = [], flows = [], layers = [] } = atlas.book ?? {}
    const there = (path) => path === '' || after.paths.has(path) || atlas.at(path) !== null || atlas.hides(path) || /^(system|package|person):/.test(path)
    const stale = [...Object.keys(parts), ...links.flatMap(({ from, to }) => [from, to]), ...flows.flatMap(({ steps = [] }) => steps.flatMap(({ from, to }) => [from, to]))].filter((path) => path && !there(path))
    if (stale.length) {
      add('stale', 'stale words', 'low', {
        say: [`The map still speaks of ${many(new Set(stale).size, 'part')} that ${new Set(stale).size === 1 ? 'is' : 'are'} gone: `, ...[...new Set(stale)].slice(0, 3).flatMap((name, i) => [...(i ? [', '] : []), { name }])],
        why: 'Who reads the map looks for them.',
        mend: 'Take them off, or give them their new place.',
        gone: [...new Set(stale)],
        at: [],
      })
    }
    if (layers.length) {
      // Of what has no layer the highest is named; a folder whose parts have theirs needs none.
      const bare = []
      const look = (id) => {
        for (const child of atlas.get(id).parts) {
          const part = atlas.get(child)
          if (part.kind !== 'folder' || part.outside || atlas.said(child).layer || atlas.isTest(child)) continue
          if (atlas.within(child).some((one) => atlas.said(one).layer)) look(child)
          else bare.push(child)
        }
      }
      look('')
      if (bare.length && [...atlas.parts.keys()].some((id) => atlas.said(id).layer)) add('layer', 'layer none', 'low', { say: [`${many(bare.length, 'part')} ${bare.length === 1 ? 'is' : 'are'} in no layer: `, ...bare.slice(0, 3).flatMap((part, i) => [...(i ? [', '] : []), { part }]), ...(bare.length > 3 ? [` and ${bare.length - 3} more`] : [])], why: 'What it uses is not held against the layers.', mend: 'Put it in one, or leave it out on purpose and accept this.', parts: bare, at: [] })
    }

    // Of a system it is told what lies between its repositories: the rest is the affair of each, and on its own map.
    if (atlas.repos.size) {
      const repoOf = (path) => path.slice(0, `${path}/`.indexOf('/'))
      const between = ({ kind, parts, at }) => ACROSS.has(kind) || (kind !== 'alone' && kind !== 'lost' && kind !== 'unlisted' && new Set([...parts.filter((id) => !atlas.get(id)?.outside), ...at.map(({ path }) => path)].map(repoOf)).size > 1)
      out.splice(0, out.length, ...out.filter(between))
    }

    return out.sort((a, b) => LEVELS[a.level] - LEVELS[b.level] || (b.size ?? 0) - (a.size ?? 0) || KIND.indexOf(a.kind) - KIND.indexOf(b.kind))
  })
}
const KIND = ['rule', 'gap', 'cycle', 'door', 'together', 'hub', 'long', 'alone', 'unlisted', 'apart', 'lost', 'layer', 'stale']
const ACROSS = new Set(['rule', 'gap', 'apart', 'layer', 'stale'])
const languageKind = (path) => ({ ts: 'ts', tsx: 'ts', mts: 'ts', js: 'js', jsx: 'js', mjs: 'js', py: 'py', vue: 'vue', svelte: 'svelte' })[path.slice(path.lastIndexOf('.') + 1)]

export const LEVEL_TITLES = { high: 'Mend these first', mid: 'Worth a look', low: 'Good to know' }
export const KIND_TITLES = { rule: 'Broken rules', gap: 'Calls without an answer', cycle: 'Circles', door: 'Back doors', together: 'Hidden links', hub: 'Hubs', long: 'Long files', alone: 'Used by nothing', unlisted: 'Packages not listed', apart: 'Versions apart', lost: 'Imports that lead nowhere', layer: 'Without a layer', stale: 'Old words on the map' }
