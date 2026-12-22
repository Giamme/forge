// The page that runs while no panel is open. It answers the AI's tools ("tools" in the manifest) and says
// what the mark on a run's row shows ("noted" in "pieces").
import { forge } from './~kit/forge-kit.js'
import { aboutRun, FOLDER, nameOf, notes } from './notes.js'

// A handler is given the tool's input, which the app checked against its schema, and the bridge for the
// project the AI works in. The AI reads what it answers, or the message of an error it throws: say what to
// do next.
const gone = (name) => new Error(`There is no note "${name}". The tool list gives the names.`)

forge.tools.handle({
  list: async (_input, call) => {
    const all = await notes(call).list()
    if (!all.length) return 'There are no notes yet. The tool write makes one.'
    return all.map(({ name, size, modified }) => ({ name, characters: size, changed: new Date(modified).toISOString() }))
  },
  read: async ({ name }, call) => {
    const text = await notes(call).read(name)
    if (text === null) throw gone(name)
    return text
  },
  write: async ({ name, text }, call) => {
    const made = await change(call, `Write ${nameOf(name)}`, { [name]: text })
    return made.notes.length ? `"${nameOf(name)}" is written.` : `"${nameOf(name)}" had this text already.`
  },
  remove: async ({ name }, call) => {
    const made = await change(call, `Delete ${nameOf(name)}`, { [name]: null })
    if (!made.notes.length) throw gone(name)
    return `"${nameOf(name)}" is deleted.`
  },
})

// change changes the notes and tells the page, whose history takes it as one step.
async function change(call, title, texts) {
  const made = await notes(call).change(title, texts)
  const { root } = await call.project.get()
  if (made.notes.length) await forge.bus.send({ topic: 'change', data: { change: made, by: call.by, root } })
  return made
}

// The rows are runs of one project: a run with a note says so.
forge.pieces.handle('noted', async (rows, call) => {
  const there = new Set((await notes(call).list()).map((note) => note.name))
  return rows.map((row) => (there.has(aboutRun(row)) ? { text: 'note', title: 'It has a note' } : null))
})

// The app keeps what the mark says until it hears of a change.
forge.on('files.changed', () => forge.pieces.changed({ piece: 'noted' }))
const watch = (project) => project && !project.missing && forge.files.watch({ folder: FOLDER })
forge.on('project.changed', watch)
await watch(await forge.project.get())
