// The notes fixture: a declared folder of the picked project, listed, followed, read and written.
import { forge } from './~kit/forge-kit.js'

const list = document.getElementById('files')
const none = document.getElementById('none')
const text = document.getElementById('text')
const picture = document.getElementById('picture')

async function draw() {
  const { entries } = await forge.files.list({ folder: 'notes', deep: true })
  const files = entries.filter((e) => !e.dir)
  list.items = files.map((e) => ({ id: e.path, title: e.path, meta: `${e.size} B` }))
  none.hidden = files.length > 0
  const svg = files.find((e) => e.path.endsWith('.svg'))
  picture.hidden = !svg
  if (svg) picture.src = `${svg.href}?${svg.modified}`
  window.notesListed = files.map((e) => e.path).join(',')
}

list.addEventListener('select', async (event) => {
  const file = await forge.files.read({ folder: 'notes', path: event.detail.id })
  text.textContent = file.text ?? `${file.size} bytes`
})

document.getElementById('write').addEventListener('click', async () => {
  await forge.files.write({ folder: 'notes', path: 'from-the-frame.md', text: '# Written by the frame\n' })
})

forge.on('files.changed', () => draw())
await forge.files.watch({ folder: 'notes' })
await draw()
window.notesReady = true
