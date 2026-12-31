// systems.js: the tools for a system, several repositories on one map: which ones it is made of and how they hang together,
// and making one. All other tools are asked of a system with system: true (desks.js).
import { Book, SYSTEM } from '../map/book.js'
import { gapsBetween } from '../map/joins.js'
import { many } from '../map/names.js'
import { list } from '../map/words.js'
import { clonesOf, foldersFor, repoOf, SHARED, systemsOf } from '../system.js'
import { ago } from '../view/words.js'
import { cut, nameOfAI, quoted } from './answer.js'
import { atlasAt } from './ask.js'

const ROADS = 60
const GAPS = 20

const standOf = ({ stands }) => (stands ? `at ${stands.name}${stands.now ? ' as it is on the disk' : stands.time ? `, last committed to ${ago(stands.time)}` : ''}` : '')

// standWords says which versions of the repositories an answer is of.
export function standWords(desk, ref = SHARED) {
  const away = desk.members.filter(({ project }) => !project).map(({ id }) => id)
  return `This is the system ${desk.title}: ${ref === 'now' ? 'its repositories as they are on this computer' : 'its repositories as they are shared, on the branch the others of each start from'}. A path begins with the repository it is in.${away.length ? ` Not on this computer, and left out: ${away.join(', ')}.` : ''}`
}

// systemWords tells a system: its repositories, what goes from one to the other, and what does not fit.
function systemWords(desk, atlas) {
  const { about } = desk.book.data
  const out = [`# ${desk.title}\n${about ? `${about}\n` : ''}Kept in docs/architecture/system.json of ${desk.home.name}. Its repositories are read ${desk.members.some(({ stands }) => stands?.now) ? 'as they are on this computer' : 'where they are shared, as of the last git fetch here'}.`]
  out.push(`## Repositories\n${desk.members.map((one) => `- ${one.id} (${one.repo}): ${one.project ? `${standOf(one)}${one.ref ? ', a branch that was chosen' : ''}` : 'not on this computer, so what goes to it is not judged'}`).join('\n')}`)
  const roads = atlas
    .inside('')
    .roads.filter(({ from, to }) => !atlas.get(from).outside && !atlas.get(to).outside)
    .sort((a, b) => b.links.length - a.links.length)
  const how = (links) => [...Map.groupBy(links, ({ kind }) => ({ call: 'call', sent: 'message', name: 'setting with its address', said: 'written link' })[kind] ?? 'import')].map(([kind, all]) => many(all.length, kind, kind === 'setting with its address' ? 'settings with its address' : undefined)).join(', ')
  out.push(`## Between them\n${roads.slice(0, ROADS).map(({ from, to, links }) => `- ${from} → ${to}: ${how(links)}`).join('\n') || 'Nothing joins them that the code shows.'}`)
  const gaps = gapsBetween(atlas)
  out.push(
    `## Calls without an answer\n${gaps.flatMap(({ from, to, gaps: own }) => own.slice(0, GAPS).map((one) => `- ${from} asks ${to} for ${one.asked}, at ${one.from}:${one.line}`)).join('\n') || 'None: all that one asks another for is there.'}`,
  )
  const services = [...atlas.after.wires.systems].filter(([id]) => id.startsWith('service ')).map(([id, { at }]) => `${id.slice(8)} (asked by ${[...new Set(at.map(([path]) => path.split('/')[0]))].join(', ')})`)
  if (services.length) out.push(`## Services that are none of these, as far as their names say\n${services.join(', ')}.\nset_system says which repository one is, or that it is none.`)
  return `${out.join('\n\n')}\n\nThe other tools tell of all of it with system: true, and changes says what the work in one repository does to the others.`
}

export function systemsFor(desks) {
  const others = async (call, taken = []) => {
    const all = [...(await clonesOf(desks.bridge(call)))].filter(([repo]) => !taken.includes(repo))
    return all.length ? `The app also has ${list(all.map(([repo, [{ name }]]) => `${name} (${repo})`), 40)}.` : 'The app has no other projects: add their folders there first.'
  }

  return {
    system: ({ ref }, call) =>
      call.project.get().then(async (project) => {
        const systems = project ? await systemsOf(desks.bridge(call), project) : []
        if (!systems.length) return `This project belongs to no system yet. A system is several repositories on one map, with what goes from one to the other; set_system makes one, kept in this project. ${await others(call)}`
        return desks.at(call, async (desk, own) => cut(`${systemWords(desk, await atlasAt(desk, own, ref))}\n\n${await others(call, desk.members.map(({ repo }) => repo))}`, 'Ask overview with system for a part of it.'), { system: true })
      }),

    set_system: async ({ title, about, add = [], remove = [], services = {} }, call) => {
      const project = await call.project.get()
      if (!project) throw new Error('No project is picked: pick one in the app first.')
      const bridge = desks.bridge(call)
      const [found] = await systemsOf(bridge, project)
      if (found && !found.own && !title) throw new Error(`The system ${found.title} is kept in ${found.home.name}, and only that project can write it: work in ${found.home.root}. With a title this makes another one, kept here.`)
      const book = new Book(call, { file: SYSTEM })
      await book.read()
      const { members } = book.data
      if (!members.length && !title) throw new Error('A new system has a title.')
      const clones = await clonesOf(bridge)
      const own = [...clones].find(([, all]) => all.some(({ root }) => root === project.root))?.[0]
      const wrong = remove.filter((id) => !members.some((one) => one.id === id))
      if (wrong.length) throw new Error(`The system has no ${wrong.join(', no ')}: it has ${members.map(({ id }) => id).join(', ') || 'none yet'}.`)
      const kept = members.filter(({ id }) => !remove.includes(id))
      // A new one begins with the project it is kept in.
      const wanted = [...(members.length || !own || add.some((one) => one.repository === project.name) ? [] : [{ repository: own }]), ...add]
      const news = wanted.map(({ repository, name, branch }) => {
        const asked = repository.trim()
        const known = kept.find((one) => one.id === asked || one.repo === asked)
        const repo = known?.repo ?? [...clones].find(([one, all]) => one === asked.toLowerCase() || all.some((other) => other.root === asked || other.name === asked))?.[0] ?? repoOf(/:|^[\w-]+\.[\w.-]+\//.test(asked) ? asked : '')
        if (!repo) throw new Error(`No project of the app is called ${asked}. Name one of its projects, or give the address it is cloned from, such as github.com/tea/shop.`)
        return { repo, name, branch, known }
      })
      const fresh = news.filter(({ known, name }) => !known && !name)
      const ids = foldersFor(fresh.map(({ repo }) => repo), [...kept.map(({ id }) => id), ...news.map(({ name }) => name).filter(Boolean)])
      const next = [...kept]
      for (const one of news) {
        const place = next.findIndex(({ repo }) => repo === one.repo)
        const old = next[place]
        const made = { ...old, id: one.name ?? old?.id ?? ids[fresh.indexOf(one)], repo: one.repo, ...(one.branch !== undefined && { ref: one.branch || undefined }) }
        if (next.some(({ id }, i) => id === made.id && i !== place)) throw new Error(`Two repositories can’t both be called ${made.id}.`)
        place < 0 ? next.push(made) : (next[place] = made)
      }
      const lost = Object.entries(services).filter(([, id]) => id && !next.some((one) => one.id === id))
      if (lost.length) throw new Error(`The system has no ${lost.map(([, id]) => id).join(', no ')}: it has ${next.map(({ id }) => id).join(', ')}.`)
      const edits = [
        ...(title ? [[['title'], title]] : []),
        ...(about !== undefined ? [[['about'], about]] : []),
        ...(add.length || remove.length || !members.length ? [[['members'], next]] : []),
        ...Object.entries(services).map(([service, id]) => [['names', service.toLowerCase()], id]),
      ]
      if (!edits.length) throw new Error('Say what to change: title, about, add, remove or services.')
      const by = nameOfAI(call)
      const did = members.length ? 'Change the system' : `Make the system ${title}`
      if (!(await book.change({ title: did, by, edits }))) return 'Nothing changed: the system was like this already.'
      call.bus.send({ topic: 'done', data: { project: project.id, by, title: members.length ? 'changed the system' : `made the system ${quoted(title)}`, where: { system: true } } }).catch(() => {}) // no page is open
      return desks.at(call, async (desk, all) => cut(systemWords(desk, await atlasAt(desk, all)), 'Ask overview with system.'), { system: true })
    },
  }
}
