// The starter's section on a run: what the app says the run is, a line for each, as high as they are.
import { forge } from './~kit/forge-kit.js'

const note = document.getElementById('note')
const show = (context) => {
  note.items = ['run', 'status', 'goal'].map((name) => ({ title: context[name], meta: name }))
}
const hello = await forge.hello
show(hello.context)
forge.on('context.changed', ({ context }) => show(context))
window.noteReady = hello.context
