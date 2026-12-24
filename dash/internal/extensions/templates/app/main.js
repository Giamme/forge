// __NAME__'s page: the project's notes on the left, the open one beside them. The document itself is
// notes.js; the AI's tools are in background.js.
import { forge } from './~kit/forge-kit.js'
import { history } from './~kit/history.js'
import { html, live, render } from './~kit/html.js'
import { aboutRun, FOLDER, nameOf, notes } from './notes.js'

const page = document.getElementById('app')

let project = null // the picked project, {id, name, root}, when its folder is there
let doc = null // its notes
let readOnly = false // the app was started with --read-only
let list = [] // the notes, the one changed last first
let find = '' // what the search field holds
let open = null // the open note's name
let text = '' // its text as the field holds it
let saved = '' // and as its file does
let reading = false // it shows as a page rather than as a field

// ---- the document

const steps = history({ changed: draw, window: 20_000 })

// keep puts a change that was made into the history, which takes it back and does it again.
const keep = (change, by, join) =>
  steps.do({
    title: change.title,
    by,
    join,
    done: true,
    undo: () => doc.go(change, 'before').then(refresh),
    redo: () => doc.go(change, 'after').then(refresh),
  })

async function change(title, texts, join) {
  const at = project
  const made = await doc.change(title, texts)
  if (at !== project) return made // another one was picked meanwhile, and has its own history
  if (made.notes.length) await keep(made, 'You', join)
  await refresh()
  return made
}

// refresh reads the folder again. What is being typed stays, also when it was typed while the file was read; a note that
// is gone closes.
async function refresh() {
  const at = project
  const there = await doc.list()
  if (at !== project) return // another one was picked meanwhile
  list = there
  const [name, before] = [open, text]
  if (name !== null && before === saved) {
    const now = await doc.read(name)
    if (name === open && before === text) {
      if (now === null) open = null
      else text = saved = now
    }
  }
  draw()
}

let soon = 0
function typed(value) {
  text = value
  clearTimeout(soon)
  soon = setTimeout(() => attempt(save), 600)
  draw()
}

// save writes what was typed, and what is typed while it writes: once it is done, nothing is only in the field. What is
// typed in one go on one note is one step of the history (join).
let saving = Promise.resolve()
function save() {
  clearTimeout(soon)
  saving = saving.catch(() => {}).then(async () => {
    while (open !== null && text !== saved) {
      const [at, name, now, was] = [project, open, text, saved]
      const { notes } = await change(`Edit ${name}`, { [name]: now }, `edit ${name}`)
      if (at !== project) return
      saved = now
      draw()
      // An AI, or another program, wrote it since you began to type. Your words stay, and theirs are one step back.
      if (notes[0] && notes[0].before !== was) forge.ui.toast({ title: `${name} was changed while you typed`, description: 'Your text is in it now. Undo brings the other one back' })
    }
  })
  return saving
}

// show opens a note. What is typed in the one before it, while this one is read, is written first.
async function show(name) {
  let now
  do {
    await save()
    now = await doc.read(name)
  } while (text !== saved)
  if (now === null) return refresh()
  open = nameOf(name)
  text = saved = now
  draw()
}

// ---- what a person does

// attempt runs what a person asked for, and says what went wrong.
async function attempt(work) {
  try {
    await work()
  } catch (error) {
    if (error.kind !== 'cancelled') await forge.ui.toast({ title: error.message, lamp: 'red' })
  }
}

async function make() {
  const { value } = await forge.ui.prompt({ title: 'New note', label: 'Its name', placeholder: 'Release plan', confirm: 'Make it' })
  if (value === null) return
  const name = nameOf(value)
  await change(`New note ${name}`, { [name]: (await doc.read(name)) ?? `# ${name}\n\n` })
  reading = false
  await show(name)
  page.querySelector('textarea')?.focus()
}

async function rename(name, title) {
  const next = nameOf(title)
  if (next === name) return
  await save()
  if ((await doc.read(next)) !== null) throw new Error(`There is a note called ${next} already.`)
  if (open === name) open = next
  await change(`Rename ${name}`, { [next]: await doc.read(name), [name]: null })
}

async function copy(name) {
  await save()
  let next = `${name} copy`
  for (let n = 2; (await doc.read(next)) !== null; n++) next = `${name} copy ${n}`
  await change(`Copy ${name}`, { [next]: await doc.read(name) })
  await show(next)
}

const remove = (name) => change(`Delete ${name}`, { [name]: null })

const menu = ({ detail: { id: name, x, y } }) =>
  forge.menu({ x, y }, [
    { title: 'Rename', icon: 'pencil', keys: 'F2', disabled: readOnly, run: () => page.querySelector('fd-tree').rename(name) },
    { title: 'Make a copy', icon: 'copy', disabled: readOnly, run: () => copy(name) },
    null,
    { title: 'Delete', icon: 'trash', danger: true, disabled: readOnly, run: () => remove(name) },
  ])

// about does what the page was opened for: a new note, for the command "make", or the note about a run, for "Write a
// note about it" on a run's row (the piece "write").
async function about(context) {
  if (context?.make && project && !readOnly) return make()
  if (!context?.run) return
  const name = aboutRun(context)
  if ((await doc.read(name)) === null && !readOnly) {
    await change(`New note ${name}`, { [name]: `# ${context.goal.split('\n')[0]}\n\nThe run is ${context.status}.\n\n` })
  }
  await show(name)
}

// ---- the page

const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })

function draw() {
  const shown = list.filter((note) => note.name.toLowerCase().includes(find.toLowerCase()))
  render(
    html`
      <aside class="fd-pane" aria-label="Notes">
        <div class="fd-pane-head"><h2>Notes</h2><span class="fd-caption">${list.length}</span></div>
        <div class="find">
          <fd-search placeholder="Find a note" @input=${({ detail }) => ((find = detail.value), draw())}></fd-search>
        </div>
        <fd-tree
          label="Notes"
          ?renames=${!readOnly}
          .rows=${shown.map((note) => ({ id: note.name, title: note.name, icon: 'file-text', note: day.format(note.modified) }))}
          .selected=${[open]}
          @select=${({ detail }) => attempt(() => show(detail.id))}
          @rename=${({ detail }) => attempt(() => rename(detail.id, detail.title))}
          @menu=${(event) => attempt(() => menu(event))}
        ></fd-tree>
      </aside>
      <fd-handle for="left" size="240" min="180" max="420" label="Resize the list"></fd-handle>
      <main>${open === null ? nothingOpen() : note()}</main>
    `,
    page,
  )
  tell()
}

const note = () => html`
  ${reading
    ? html`<div class="sheet" tabindex="0"><fd-markdown .text=${text}></fd-markdown></div>`
    : html`<textarea
        class="text"
        aria-label=${`The text of ${open}`}
        .value=${live(text)}
        ?readonly=${readOnly}
        @input=${(event) => typed(event.target.value)}
        @blur=${() => attempt(save)}
      ></textarea>`}
  <footer class="fd-status">
    <span>${text.split(/\s+/).filter(Boolean).length} words</span>
    <span>${text === saved ? 'saved' : 'not saved yet'}</span>
  </footer>
`

function nothingOpen() {
  if (!project) return html`<fd-empty heading="No project to write in" description="Pick one in Projects: its notes show here."></fd-empty>`
  if (list.length) return html`<fd-empty heading="No note is open" description="Pick one on the left."></fd-empty>`
  return html`
    <fd-empty heading="No notes yet" description="Write the first one, or ask the AI beside this page for it.">
      <button class="fd-key" data-variant="primary" ?disabled=${readOnly} @click=${() => attempt(make)}>New note</button>
    </fd-empty>
  `
}

// ---- what the app draws for the page: its title, the keys in its header, the chat's chips

let told = ''
function tell() {
  const field = page.querySelector('textarea')
  const picked = field ? field.value.slice(field.selectionStart, field.selectionEnd).slice(0, 4000) : ''
  const last = steps.steps[steps.at - 1]
  const next = steps.steps[steps.at]
  const now = JSON.stringify([open, text === saved, reading, picked, last?.title, next?.title, list.length])
  if (now === told) return
  told = now
  forge.panel.set({ title: open, dirty: text !== saved })
  forge.panel.actions({
    actions: [
      { id: 'make', title: 'New note', icon: 'plus', disabled: readOnly || !project },
      { id: 'undo', title: last ? `Undo: ${last.title}` : 'Undo', icon: 'undo', disabled: !last },
      { id: 'redo', title: next ? `Redo: ${next.title}` : 'Redo', icon: 'redo', disabled: !next },
      { id: 'read', title: 'Show it as a page', icon: 'book-open', on: reading, disabled: open === null },
    ],
  })
  forge.chat.context({
    chat: 'writer',
    items: [
      open !== null && { id: 'open', title: open, icon: 'file-text', text: `The note "${open}" is open.` },
      picked && { id: 'picked', title: 'The selected text', icon: 'text-cursor', text: picked },
    ].filter(Boolean),
  })
}

const KEYS = {
  make,
  undo: () => save().then(steps.undo),
  redo: () => save().then(steps.redo),
  read: async () => {
    await save()
    reading = !reading
    draw()
  },
}
forge.on('panel.action', ({ id }) => attempt(KEYS[id]))

// What is selected in the text goes to the AI with the next message.
document.addEventListener('selectionchange', tell)

window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return
  const key = event.key.toLowerCase()
  if (key === 's') attempt(save)
  // In a field, undo is the browser's own, letter by letter.
  else if (key === 'z' && !event.target.closest('textarea, input')) attempt(event.shiftKey ? KEYS.redo : KEYS.undo)
  else return
  event.preventDefault()
})

// ---- what happens elsewhere

forge.on('opened', ({ context }) => attempt(() => about(context)))
forge.on('files.changed', () => attempt(refresh))
forge.on('project.changed', (now) => attempt(() => begin(now)))
// The AI's tools change the notes in the background page, which says so here: its changes are steps too.
forge.on('bus.message', ({ topic, data }) => {
  if (topic === 'change' && data.root === project?.root) attempt(() => keep(data.change, data.by))
})

// begin shows a project's notes. What was typed and is not written yet still goes to the project it was typed in.
async function begin(now) {
  if (text !== saved) attempt(() => doc.change(`Edit ${open}`, { [open]: text }))
  project = now && !now.missing ? now : null
  doc = notes(forge.for(project))
  open = null
  text = saved = ''
  list = []
  steps.clear()
  if (!project) return draw()
  await forge.files.watch({ folder: FOLDER })
  await refresh()
}

const hello = await forge.hello
readOnly = hello.read_only
await attempt(async () => {
  await begin(await forge.project.get())
  await about(hello.context)
})
