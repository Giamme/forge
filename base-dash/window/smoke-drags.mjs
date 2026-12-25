// A page of its own for smoke.sh, in place of the app's: two things to drag, and below them a ground that takes whatever is
// dropped on it. The first writes the address of a file into its drag, as any page can, the second that of a web page. FOLDER
// has the page's link (link) and, one a line, what was dropped (dropped), an address or a file with what is in it, and how
// the page's own drags ended (ended).
//
//   node smoke-drags.mjs FOLDER
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [folder] = process.argv.slice(2)
mkdirSync(folder, { recursive: true })
const dropped = join(folder, 'dropped')
for (const told of ['dropped', 'ended']) writeFileSync(join(folder, told), '')
const drops = readFileSync(new URL('../internal/extensions/kit/drops.js', import.meta.url)) // as every page of the app has it

const page = `<!doctype html><title>Drags</title>
<style>body { margin: 0; font: 16px sans-serif } div { box-sizing: border-box; height: 100px; padding: 16px } main { height: 100vh; background: #ddd }</style>
<div draggable="true" id="${pathToFileURL(dropped)}">a file</div>
<div draggable="true" id="https://example.org/">a web page</div>
<main></main>
<script type="module">
import { mendDrops } from './drops.js'
mendDrops(window)
const up = () => window._wails?.invoke?.('wails:event:emit:forge:window:ready') // the window waits for the word, as from the app
addEventListener('wails:runtime-config-ready', up)
up()
const tell = (what, body) => fetch(what, { method: 'POST', body })
addEventListener('dragstart', ({ target, dataTransfer }) => dataTransfer.setData('text/uri-list', target.id))
addEventListener('dragend', ({ dataTransfer }) => tell('ended', dataTransfer.dropEffect))
for (const at of ['dragenter', 'dragover', 'drop']) document.querySelector('main').addEventListener(at, (event) => event.preventDefault())
addEventListener('drop', async ({ dataTransfer }) => {
  const [file] = dataTransfer.files
  tell('dropped', file ? file.name + ': ' + (await file.text()).trim() : dataTransfer.getData('text/uri-list') || 'something')
})
</script>`

const server = createServer(async (request, response) => {
  if (request.method === 'POST') {
    let body = ''
    for await (const part of request) body += part
    appendFileSync(join(folder, request.url === '/ended' ? 'ended' : 'dropped'), `${body}\n`)
    return response.end()
  }
  const [type, body] = request.url === '/drops.js' ? ['text/javascript', drops] : ['text/html', page]
  response.writeHead(200, { 'Content-Type': type })
  response.end(body)
})
server.listen(0, '127.0.0.1', () => writeFileSync(join(folder, 'link'), `http://127.0.0.1:${server.address().port}/?token=smoke\n`))
