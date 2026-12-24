// The page of Speak that runs while nobody has it open. It answers the AI's tools ("tools" in the manifest), on the same
// scripts and with the same voices as the page, and says aloud what the person wants to hear while they look elsewhere. It
// also says where its pieces show in the app's own pages: on the runs that changed a sound, and on the projects with one.
import { Desk } from './~kit/desk.js'
import { forge } from './~kit/forge-kit.js'
import { changesOf, sameThings } from './~kit/run-files.js'
import { AppPlayers } from './~kit/sound.js'
import { Bench } from './ai/bench.js'
import { toolsOf } from './ai/tools.js'
import { Crier } from './aloud/crier.js'
import { EVENTS } from './aloud/news.js'
import { SOUNDS } from './doc/library.js'
import { Engine } from './engine/engine.js'

const REST = 60_000 // ms after which the voices leave the memory: the page has its own

const engine = new Engine(forge, { rest: REST })
const crier = new Crier(forge, engine, { players: new AppPlayers(forge) })
const desk = new Desk((call, project, before) => (before ?? new Bench(project, engine)).open(call))

forge.tools.handle(toolsOf(desk, { forge, engine, crier }))

const said = (n) => (n ? { text: `${n}` } : null)
forge.pieces.handle({
  changed: (runs, call) => Promise.all(runs.map(async ({ run }) => said((await changesOf(call, { run }, sameThings)).list.length))),
  sounds: async (projects, call) => {
    const { entries } = await call.files.list({ folder: '.', kinds: SOUNDS })
    return projects.map(() => said(entries.length))
  },
})

for (const name of Object.keys(EVENTS)) forge.on(name, ({ data }) => crier.event(name, data).catch(() => {})) // what is not said is in the app's own notes
