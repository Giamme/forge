// The page of OpenSpec that runs while nobody has it open. It says on which runs and projects the app's own pages show
// something of it, answers the tools of an AI, the Writer's among them, and has the bell tell of a change that can be
// archived. By itself it never runs openspec: that is for who opens a change or archives one, and for an AI that asks.
import { forge } from './~kit/forge-kit.js'
import { commentsOf } from './ai/comments.js'
import { Desks, has } from './ai/desks.js'
import { Screen } from './ai/screen.js'
import { toolsOf } from './ai/tools.js'
import { writingOf } from './ai/writing.js'
import { isNews, newsIn } from './desk/bell.js'
import { FOLDER } from './desk/folder.js'
import { clip } from './desk/words.js'
import { Writer } from './desk/writer.js'
import { soon } from './view/news.js'

const { settings } = await forge.hello
const desks = new Desks()
forge.tools.handle({ ...toolsOf(desks, new Screen(forge)), ...writingOf(desks), ...commentsOf(desks) })

// What the Writer asked was answered once it goes on in that talk. The page that shows the question hears it too: this is
// for when that is closed by then.
const writer = new Writer(forge)
forge.on('chat.changed', async (news) => {
  const project = await forge.project.get()
  if (project && !project.missing && news.project === project.root) await writer.heard(news).catch(() => {})
})

// ---- what the app's own pages show

// onRuns answers for each run with its change, or null where it is about none.
const onRuns = (say) => async (rows, call) => {
  if (!(await has(call))) return rows.map(() => null)
  return desks.at(call, async (desk) => {
    const out = []
    for (const { run } of rows) {
      const about = await desk.whatFor(run)
      out.push(about?.name ? say(about) : null)
    }
    return out
  })
}
forge.pieces.handle({
  'of-run': onRuns(({ change, name }) => ({ text: 'Its change', title: `Open ${clip(change?.title ?? name, 80)} in OpenSpec` })),
  'run-section': onRuns(() => ({})),
  'project-section': async (rows, call) => {
    const is = await has(call)
    return rows.map(() => (is ? {} : null))
  },
})
const changed = soon(() => forge.pieces.changed({}).catch(() => {}), 500)
forge.on('files.changed', () => {
  desks.stale()
  changed()
})
const follow = () => forge.files.watch({ folder: FOLDER }).catch(() => {}) // no project is picked

// ---- the bell

let { tell } = settings
const told = new Set() // runs whose change was looked at since their work came in
let runs = []
// ring looks at the changes of the project once the work of a run has come in, and not at each step of each run.
async function ring() {
  if (!tell) return
  const project = await forge.project.get()
  const fresh = runs.filter((run) => (run.repo_root ?? run.repo) === project?.root && isNews(run) && !told.has(run.key))
  if (!fresh.length || project.missing || !(await has(forge))) return
  const news = await desks.at(forge, async (desk) => {
    for (const { key } of fresh) await desk.whatFor(key)
    return newsIn(desk)
  })
  for (const { key } of fresh) told.add(key)
  for (const one of news) await forge.ui.notify(one)
}
const ringSoon = soon(() => ring().catch(() => {}), 1500)

forge.on('runs.changed', ({ runs: all }) => {
  if (!all) return
  runs = all
  ringSoon()
})
forge.on('settings.changed', (now) => {
  tell = now.settings.tell
  ringSoon()
})
forge.on('project.changed', () => {
  follow()
  ringSoon()
})
follow()
forge.runs.follow({}).catch(() => {})
runs = (await forge.runs.list().catch(() => ({ runs: [] }))).runs
ringSoon()
