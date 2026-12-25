// A page of its own for smoke.sh, in place of the app's: two things to drag, and below them a ground that takes whatever is
// dropped on it. The first writes the address of a file into its drag, as any page can, the second that of a web page. FOLDER
// has the page's link (link) and, one a line, the addresses that were dropped (dropped).
//
//   node smoke-drags.mjs FOLDER
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [folder] = process.argv.slice(2)
mkdirSync(folder, { recursive: true })
const dropped = join(folder, 'dropped')
writeFileSync(dropped, '')

const page = `<!doctype html><title>Drags</title>
<style>body { margin: 0; font: 16px sans-serif } div { box-sizing: border-box; height: 100px; padding: 16px } main { height: 100vh; background: #ddd }</style>
<div draggable="true" id="${pathToFileURL(dropped)}">a file</div>
<div draggable="true" id="https://example.org/">a web page</div>
<main></main>
<script>
addEventListener('dragstart', ({ target, dataTransfer }) => dataTransfer.setData('text/uri-list', target.id))
for (const at of ['dragenter', 'dragover', 'drop']) document.querySelector('main').addEventListener(at, (event) => event.preventDefault())
addEventListener('drop', ({ dataTransfer }) => fetch('/dropped', { method: 'POST', body: dataTransfer.getData('text/uri-list') || 'something' }))
</script>`

const server = createServer(async (request, response) => {
  if (request.method === 'POST') {
    let body = ''
    for await (const part of request) body += part
    appendFileSync(dropped, `${body}\n`)
  }
  response.writeHead(200, { 'Content-Type': 'text/html' })
  response.end(request.method === 'POST' ? '' : page)
})
server.listen(0, '127.0.0.1', () => writeFileSync(join(folder, 'link'), `http://127.0.0.1:${server.address().port}/?token=smoke\n`))
