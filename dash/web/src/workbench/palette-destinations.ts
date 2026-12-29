// The palette's places and items (Z27, "palette by destination"): every result here goes to one address. Go to
// holds the areas, the tabs of the run and the project picked, the items of the sidebars, the user's own views on
// the bar and the addresses visited last; Runs, Tasks, Projects, Skills, Agents, Models and Harnesses hold the
// items, and Settings each setting. One name leads to one address (distinct in palette-search.ts tells same-named
// results apart). Terminals, which are in a tile or in the drawer, are shown where they are. The commands are
// Palette.tsx's: they do something rather than go somewhere.
import type { LampState } from '@/components/forge/states'
import type { IconName } from '@/components/icons'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { runTitle } from '@/lib/runview'
import { SECTIONS, settingAddress, settingId, TAB_SETTINGS, type SettingName } from '@/lib/settings'
import { shortPath } from '@/lib/short-path'
import { notIn, RUN_STATES, runLook, runState, runWaitingWord, standingsOf, taskLook } from '@/lib/status'
import { clock } from '@/lib/time'
import { format, parse } from './address'
import { shortcut } from './keys'
import { AREAS, BAR_AREAS, PAGE_BY_ID, pageAddress, resolve, tabsOf, type AreaId } from './pages'
import { distinct, type PaletteItem } from './palette-search'
import { registry } from './registry'

// What the palette does with a result: go to its address, or, on Ctrl Enter, what "beside" means for it.
export interface PaletteNav {
  go(address: string): void
  pickRun(run: string): void // picked, the page stays
  pickTask(task: string, run: string): void
  openPanelBeside(id: string): void
  showTerminal(id: string, beside: boolean): void // where it is, or beside what the page shows
}

// A view the user pinned to the bar (contract 7).
export interface OwnView {
  id: string
  name: string
  icon: IconName
  address: string
}

export interface PaletteData {
  runs: readonly RunSummary[] // newest first
  taskRuns: readonly RunSummary[] // the runs whose tasks are searched, the picked one first
  run?: RunSummary // the run picked, and the project: the tabs of their pages are places too
  project?: { id: string; name: string }
  projects: readonly { id: string; name: string; root: string; lamp: LampState }[]
  workspaces: readonly { id: string; name: string; extension?: string }[]
  terminalViews: readonly { id: string; name: string }[]
  extensions: readonly {
    id: string
    name: string
    off?: string // the word for one that is not on: its page has the key that turns it on
    manage: string
    panels: readonly { id: string; panel: string; title: string; icon: IconName }[]
    app?: { title: string; icon: IconName; address: string; open: string } // one that is an app of its own
  }[]
  ownViews: readonly OwnView[]
  recent: readonly string[] // addresses, the last first
  skills: readonly { id: string; name: string; about?: string | null }[]
  agents: readonly { id: string; name: string; about?: string | null }[]
  models: readonly string[] // aliases
  harnesses: readonly { id: string; lamp: LampState; about: string }[]
  terminals: readonly { id: string; name: string; about: string; lamp: LampState; running: boolean; asks?: string; words: string }[] // in the order to list them
  areaPanels: ReadonlyMap<AreaId, string> // an area whose panel of its name opens beside on Ctrl Enter
  current?: string // the address shown: not offered as a recent one
}

const TASK_NOTES: Record<string, string> = {
  NEEDS_INPUT: 'Needs input',
  NEEDS_DECISION: 'Needs decision',
  EXTERNAL: 'Needs a person',
  SPLITTING: 'Being split',
  AWAITING: 'Waits for another task',
  IMPLEMENTED: 'Needs group review',
}

const RECENT = 6 // recent addresses offered
const BESIDE = 'open beside' // what Ctrl Enter does with a place that has a panel
const PICK = 'pick it and stay here' // with a run or a task
// No results of their own: what a command does too, and forge's version, whose name many a project has.
const LEFT_OUT = new Set(['take-the-tour', 'what-moved', 'quit-the-app', 'forge'])

function runMeta(run: RunSummary): string {
  const merged = (run.counts.MERGED ?? 0) + (run.counts.PASS ?? 0)
  const state = RUN_STATES[runState(run)].word.toLowerCase()
  return [repoName(repoOf(run)), merged ? `${merged} merged` : state].join(' · ')
}

// runAddress is where a run's result goes: its page (in the tab in front there), or, for a run being
// planned, New run's plan, as the Runs sidebar does.
export function runAddress(run: RunSummary): string {
  if (runState(run) === 'planned') return `#/new/plan?plan=${encodeURIComponent(run.key)}`
  return format(pageAddress(PAGE_BY_ID['runs/run'], { run: run.key }))
}

export function destinations(data: PaletteData, nav: PaletteNav): PaletteItem[] {
  const items: PaletteItem[] = []
  const place = (item: Omit<PaletteItem, 'group' | 'act' | 'beside'> & { address: string; panel?: string }): PaletteItem => {
    const { panel, ...rest } = item
    if (!panel) return { group: 'Go to', ...rest, act: () => nav.go(item.address) }
    return { group: 'Go to', ...rest, beside: BESIDE, act: (beside) => (beside ? nav.openPanelBeside(panel) : nav.go(item.address)) }
  }

  // The areas, with their keys. New run is a command, Start a new run.
  for (const def of AREAS) {
    if (def.id === 'new') continue
    const index = BAR_AREAS.indexOf(def)
    items.push(
      place({
        id: `area:${def.id}`,
        title: def.title,
        icon: def.icon,
        address: def.root,
        keys: index >= 0 ? shortcut({ kind: 'area', index }) : def.id === 'settings' ? shortcut({ kind: 'settings' }) : undefined,
        words: 'go to area',
        offer: index >= 0 ? index : undefined,
        panel: data.areaPanels.get(def.id),
      }),
    )
  }

  // The extensions that are apps of their own, as on the bar.
  for (const { id, app } of data.extensions) {
    if (!app) continue
    items.push(
      place({ id: `app:${id}`, title: app.title, icon: app.icon, address: app.address, qualifier: 'app', words: 'app extension go to', panel: app.open }),
    )
  }

  // The user's own views, Ctrl 8 and 9 for the first two.
  data.ownViews.forEach((view, index) =>
    items.push(
      place({
        id: `view:${view.id}`,
        title: view.name,
        icon: view.icon,
        address: view.address,
        qualifier: 'your view',
        keys: index < 2 ? shortcut({ kind: 'view', index }) : undefined,
        words: 'view bar pinned',
      }),
    ),
  )

  // The tabs of the run picked and of the project picked, the extensions' too: "Verification", "Findings".
  const tabs = (page: string, params: Record<string, string>, name: string, which: string) => {
    for (const tab of tabsOf(PAGE_BY_ID[page], params)) {
      items.push(
        place({
          id: `tab:${page}:${tab.id}`,
          title: tab.title,
          meta: name,
          icon: registry.get(tab.panel)?.icon ?? 'arrow',
          address: format(pageAddress(PAGE_BY_ID[page], params, tab.id)),
          qualifier: which,
          byName: true,
          panel: tab.panel,
        }),
      )
    }
  }
  if (data.run && runState(data.run) !== 'planned') tabs('runs/run', { run: data.run.key }, runTitle(data.run), 'this run')
  if (data.project) tabs('projects/project', { project: data.project.id }, data.project.name, 'this project')

  // The sidebars' items: New run's ways in, All runs, the Library's lists, the Terminals views, the
  // extensions and their panels, the workspaces, the settings sections.
  items.push(
    place({ id: 'new:describe', title: 'A new goal', icon: 'plus', address: '#/new/describe', words: 'new run describe start' }),
    place({ id: 'new:chat', title: 'Talk it over first', icon: 'chat', address: '#/new/chat', words: 'new run chat plan' }),
    place({ id: 'runs:all', title: 'All runs', icon: 'list', address: '#/runs/all', words: 'every run table' }),
    place({ id: 'runs:cloud', title: 'All runs · Cloud', icon: 'pulse', address: '#/runs/all/cloud', words: 'run cloud' }),
  )
  for (const id of ['library/models', 'library/skills', 'library/agents', 'library/harnesses']) {
    const page = PAGE_BY_ID[id]
    page.tabs.forEach((tab, i) =>
      items.push(
        place({
          id: `library:${id}:${tab.id}`,
          title: i === 0 ? page.title : `${page.title} · ${tab.title}`,
          icon: 'layers',
          address: format(pageAddress(page, {}, i === 0 ? null : tab.id)),
          words: `library ${tab.title}`,
        }),
      ),
    )
  }
  for (const view of data.terminalViews) {
    items.push(place({ id: `terminals:${view.id}`, title: view.name, icon: 'term', address: `#/terminals/${encodeURIComponent(view.id)}`, qualifier: 'Terminals', words: 'terminals view' }))
  }
  items.push(
    place({ id: 'extensions:manage', title: 'Manage extensions', icon: 'blocks', address: '#/extensions/manage', words: 'extensions installed' }),
    place({ id: 'extensions:index', title: 'Extensions from the index', icon: 'search', address: '#/extensions/manage?get=index', words: 'install get' }),
    place({ id: 'extensions:from', title: 'Extension from a repository', icon: 'branch', address: '#/extensions/manage?get=from', words: 'install get add folder github' }),
    place({ id: 'extensions:new', title: 'New extension', icon: 'plus', address: '#/extensions/manage?get=new', words: 'make build' }),
  )
  for (const e of data.extensions) {
    const meta = e.off ? `extension · ${e.off}` : 'extension'
    items.push(place({ id: `extension:${e.id}`, title: e.name, icon: 'blocks', address: e.manage, qualifier: 'extension', meta, words: `extension settings permissions${e.off ? ' turn on' : ''}` }))
    for (const p of e.panels) {
      if (p.id === e.app?.open) continue // the app itself, above
      items.push(
        place({
          id: `extension-panel:${p.id}`,
          title: p.title,
          icon: p.icon,
          address: `#/extensions/${encodeURIComponent(e.id)}/${encodeURIComponent(p.panel)}`,
          qualifier: e.name,
          meta: e.name,
          words: 'open the panel extension',
          panel: p.id,
        }),
      )
    }
  }
  for (const w of data.workspaces) {
    items.push(
      place({
        id: `workspace:${w.id}`,
        title: w.name,
        icon: w.extension ? 'blocks' : 'layout',
        address: `#/workspaces/${encodeURIComponent(w.id)}`,
        qualifier: 'workspace',
        meta: w.extension ? `workspace · ${w.extension}` : 'workspace',
        words: 'workspace layout',
      }),
    )
  }
  const settings = (page: { id: string; title: string }, all: readonly SettingName[] = []) => {
    const address = `#/settings/${page.id}`
    items.push(place({ id: `settings:${page.id}`, title: page.title, icon: 'sliders', address, qualifier: 'Settings', meta: 'settings', words: 'settings' }))
    for (const { name, also } of all) {
      const id = settingId(name)
      if (LEFT_OUT.has(id)) continue
      const at = settingAddress(page.id, name)
      items.push({ id: `setting:${page.id}:${id}`, group: 'Settings', title: name, meta: page.title, icon: 'sliders', words: 'settings', also, byName: true, address: at, qualifier: page.title, act: () => nav.go(at) })
    }
  }
  for (const section of SECTIONS) settings(section, section.settings)
  for (const tab of PAGE_BY_ID.settings.tabs.slice(1)) settings(tab, TAB_SETTINGS[tab.id])

  data.terminals.forEach((terminal, index) =>
    items.push({
      id: `terminal:${terminal.id}`,
      group: 'Terminals',
      title: terminal.name,
      meta: terminal.about,
      lamp: terminal.lamp,
      note: terminal.asks ? { text: terminal.asks, alert: true } : undefined,
      words: `terminal session ${terminal.words}`,
      offer: terminal.running ? index : undefined, // one that ended is found by typing
      beside: BESIDE,
      act: (beside) => nav.showTerminal(terminal.id, beside),
    }),
  )

  // Runs, newest first. Two of one goal are told apart by when they started, and so are their tasks.
  const titles = new Map<string, number>()
  for (const run of data.runs) titles.set(runTitle(run), (titles.get(runTitle(run)) ?? 0) + 1)
  const startOf = (run: RunSummary) => (run.created ? clock(run.created) : run.key)
  const runName = (run: RunSummary) => ((titles.get(runTitle(run)) ?? 0) > 1 ? `${runTitle(run)} · ${startOf(run)}` : runTitle(run))
  for (const run of data.runs) {
    const waiting = runWaitingWord(run)
    const out = notIn(run)
    items.push({
      id: `run:${run.key}`,
      group: 'Runs',
      title: runTitle(run),
      meta: runMeta(run),
      lamp: runLook(run).lamp,
      note: waiting ? { text: waiting, alert: true } : out ? { text: out.word, alert: out.lamp === 'red' } : undefined,
      words: `${run.run_id ?? ''} ${run.key} ${run.repo_branch ?? ''}`,
      address: runAddress(run),
      qualifier: startOf(run),
      beside: PICK,
      act: (beside) => (beside ? nav.pickRun(run.key) : nav.go(runAddress(run))),
    })
  }

  // Tasks: the picked run's first, then the newest runs'.
  for (const run of data.taskRuns) {
    for (const task of standingsOf(run)) {
      const note = TASK_NOTES[task.status]
      const address = format(pageAddress(PAGE_BY_ID['runs/run'], { run: run.key }, 'tasks', { task: task.id }))
      items.push({
        id: `task:${run.key}:${task.id}`,
        group: 'Tasks',
        title: task.id,
        meta: task.title,
        lamp: taskLook(task).lamp,
        note: note ? { text: note, alert: true } : undefined,
        words: `${runTitle(run)} ${run.repo ?? ''} ${taskLook(task).word}`,
        address,
        qualifier: runName(run),
        beside: PICK,
        act: (beside) => (beside ? nav.pickTask(task.id, run.key) : nav.go(address)),
      })
    }
  }

  for (const project of data.projects) {
    const address = format(pageAddress(PAGE_BY_ID['projects/project'], { project: project.id }))
    items.push({
      id: `project:${project.id}`,
      group: 'Projects',
      title: project.name,
      meta: shortPath(project.root),
      lamp: project.lamp,
      address,
      qualifier: project.root,
      act: () => nav.go(address),
    })
  }

  for (const skill of data.skills) {
    const address = format(pageAddress(PAGE_BY_ID['library/skills'], {}, 'installed', { skill: skill.id }))
    items.push({ id: `skill:${skill.id}`, group: 'Skills', title: skill.name, meta: skill.about ?? undefined, icon: 'layers', address, qualifier: skill.id, words: 'skill', act: () => nav.go(address) })
  }

  for (const agent of data.agents) {
    const address = format(pageAddress(PAGE_BY_ID['library/agents'], {}, 'list', { agent: agent.id }))
    items.push({ id: `agent:${agent.id}`, group: 'Agents', title: agent.name, meta: agent.about ?? undefined, icon: 'person', address, qualifier: agent.id.split(':')[0], words: 'agent', act: () => nav.go(address) })
  }

  for (const alias of data.models) {
    const address = format(pageAddress(PAGE_BY_ID['library/models'], {}, 'registry', { model: alias }))
    items.push({
      id: `model:${alias}`,
      group: 'Models',
      title: alias,
      icon: 'layers',
      address,
      qualifier: 'model',
      words: 'model',
      act: () => nav.go(address),
    })
  }

  for (const harness of data.harnesses) {
    const address = format(pageAddress(PAGE_BY_ID['library/harnesses'], {}, 'installed', { harness: harness.id }))
    items.push({ id: `harness:${harness.id}`, group: 'Harnesses', title: harness.id, meta: harness.about, lamp: harness.lamp, address, qualifier: 'harness', words: 'harness cli', act: () => nav.go(address) })
  }

  return distinct(withRecent(items, data, nav))
}

// withRecent puts the addresses visited last at the head of Go to: a result already at that address
// moves there, any other address gets a result named after what it shows.
function withRecent(items: PaletteItem[], data: PaletteData, nav: PaletteNav): PaletteItem[] {
  const recent: PaletteItem[] = []
  const taken = new Set<string>()
  for (const address of data.recent) {
    if (recent.length >= RECENT) break
    if (address === data.current || taken.has(address)) continue
    taken.add(address)
    const found = items.find((item) => item.address === address)
    if (found) {
      if (found.group === 'Go to') recent.push({ ...found, words: `${found.words ?? ''} recent` })
      continue
    }
    const title = nameOf(address, data)
    if (title) recent.push({ id: `recent:${address}`, group: 'Go to', title, ...markOf(address, data), address, words: 'recent', act: () => nav.go(address) })
  }
  const moved = new Set(recent.map((item) => item.id))
  return [...recent, ...items.filter((item) => !moved.has(item.id))]
}

// markOf is what stands before an address that has no result of its own: the lamp of the run or the project it is
// about, else its area's picture.
function markOf(address: string, data: PaletteData): Pick<PaletteItem, 'lamp' | 'icon'> {
  const a = parse(address)
  const r = a && resolve(a)
  const run = data.runs.find((x) => x.key === r?.params.run)
  if (run) return { lamp: runLook(run).lamp }
  const project = data.projects.find((x) => x.id === r?.params.project)
  if (project) return { lamp: project.lamp }
  return { icon: AREAS.find((area) => area.id === r?.page.area)?.icon ?? 'arrow' }
}

// nameOf names what an address shows: the area or page, the item, the tab, the selection, as the
// breadcrumb does ("add auth · Changes · T3"). Null for an address the app does not know.
export function nameOf(address: string, data: Pick<PaletteData, 'runs' | 'projects' | 'workspaces' | 'terminalViews' | 'extensions'>): string | null {
  const a = parse(address)
  const r = a && resolve(a)
  if (!a || !r) return null
  const parts: string[] = []
  const p = r.params
  const run = p.run ? data.runs.find((x) => x.key === p.run) : undefined
  const plan = a.query.plan ? data.runs.find((x) => x.key === a.query.plan) : undefined
  switch (r.page.id) {
    case 'runs/run':
      parts.push(run ? runTitle(run) : p.run ? p.run : 'Runs')
      break
    case 'projects/project':
      parts.push(data.projects.find((x) => x.id === p.project)?.name ?? (p.project || 'Projects'))
      break
    case 'workspaces':
      parts.push(data.workspaces.find((x) => x.id === p.workspace)?.name ?? (p.workspace || 'Workspaces'))
      break
    case 'terminals':
      parts.push(data.terminalViews.find((x) => x.id === p.view)?.name ?? 'Terminals')
      break
    case 'extensions/extension':
      parts.push(data.extensions.find((x) => x.manage === `#/extensions/manage/${encodeURIComponent(p.extension)}`)?.name ?? p.extension)
      break
    case 'extensions/panel': {
      const e = data.extensions.find((x) => x.id === p.extension)
      const title = e?.panels.find((x) => x.panel === p.panel)?.title ?? p.panel
      if (r.app) parts.push(r.app.title, ...(r.tab && r.tabs.length > 1 ? [title] : []))
      else parts.push(...(p.panel ? [title] : []), e?.name ?? p.extension)
      break
    }
    case 'new':
      parts.push(plan ? runTitle(plan) : 'New run')
      break
    case 'settings': {
      // A section of the app's own settings names itself, not the tab that shows it.
      const section = SECTIONS.find((x) => x.id === p.section)
      if (section) return `Settings · ${section.title}`
      parts.push(r.page.title)
      break
    }
    default:
      parts.push(r.page.title)
  }
  if (r.tab && r.tabs.length > 1 && r.page.id !== 'extensions/panel') parts.push(r.tab.title)
  for (const key of ['task', 'model', 'skill', 'finding', 'file', 'harness']) if (a.query[key]) parts.push(a.query[key])
  if (a.query.agent) parts.push(a.query.agent.replace(/^(user|repo):/, ''))
  return parts.join(' · ')
}
